import type {RoomView} from './render/room';
import type {ReferenceCatalog,Scene,WorkspaceState} from './domain/types';
import {assertScene} from './domain/validate';
import {bakeInputSignature} from './render/bake-state';
import {estimatePhotoCamera,imageEdges} from './domain/photo-fit';
import {assertCamera,calibrationStorageKey,readCalibration,type CameraState,type CalibrationShot} from './domain/calibration';

/** Local-only comparison tool; imported photos and visual alignment never alter room facts. */
export function mountCalibrationPanel(view:RoomView,getScene:()=>Scene,catalog:ReferenceCatalog,applyWorkspace:(w:WorkspaceState)=>void){
 const inspector=document.querySelector('.inspector-panel')!,tabs=document.querySelector('.inspector-tabs')!,viewport=document.querySelector('#viewport')!;
 const tab=document.createElement('button');tab.textContent='照片校准';tab.dataset.panel='calibration';tab.setAttribute('aria-pressed','false');tabs.append(tab);
 const panel=document.createElement('section');panel.id='calibration-panel';panel.hidden=true;inspector.append(panel);
 const overlay=document.createElement('img');overlay.className='calibration-overlay';overlay.alt='本地参考照片叠加';overlay.hidden=true;viewport.append(overlay);
 const photos=catalog.sources.filter(s=>s.kind==='photo'&&s.thumbnailPath);
 panel.innerHTML=`<p class="calibration-note">使用已有照片或普通手机资料。自动估计观察角度，不需要固定机位或逐灯拍摄。</p>
<label>已有参考<select id="cal-reference"><option value="">选择照片，自动寻找视角</option>${photos.map((p,i)=>`<option value="${p.id}">参考 ${String(i+1).padStart(2,'0')} · ${p.sha256.slice(0,8)}</option>`).join('')}</select></label>
<label class="calibration-file">或读取照片 / 短视频<input id="cal-photo" type="file" accept="image/*,video/*"/></label><div id="cal-video-frames" class="calibration-actions"></div>
<button id="cal-autofit">自动寻找近似视角</button><label><input id="cal-overlay" type="checkbox" checked/> 叠加参考</label><label>叠加透明度<input id="cal-opacity" type="range" min="0" max="100" value="45"/></label><p id="cal-status" role="status"></p>
<details id="cal-advanced"><summary>高级：手动机位 / 严格对照（可选）</summary><label>对照名称<input id="cal-label" value="V5 照片对照"/></label><button id="cal-current" class="secondary">固定当前视角</button><label><input id="cal-lock" type="checkbox" checked/> 锁定机位与画幅</label><div class="calibration-fields">${['相机 X','相机 Y','相机 Z','目标 X','目标 Y','目标 Z','垂直视角 °'].map((label,i)=>`<label>${label}<input data-cal-field="${i}" type="number" step="${i===6?'0.1':'0.01'}"/></label>`).join('')}</div><label><input id="cal-aligned" type="checkbox"/> 已人工对齐参考（仍为估算）</label><details><summary>实拍记录（可留空）</summary>${[['device','设备','text'],['iso','ISO','number'],['shutterSeconds','快门秒数','number'],['whiteBalanceK','白平衡 K','number'],['cameraHeightM','镜头离地 m','number']].map(([id,label,type])=>`<label>${label}<input data-acquisition="${id}" type="${type}" step="any"/></label>`).join('')}</details><div class="calibration-actions"><button id="cal-save">保存当前对照</button><button id="cal-restore" class="secondary">恢复最近对照</button><button id="cal-export" class="secondary">导出 JSON</button><button id="cal-png" class="secondary">导出渲染 PNG</button><label class="calibration-file">导入对照 JSON<input id="cal-import" type="file" accept="application/json,.json"/></label></div></details><button id="cal-unlock" class="text-button">退出对照并解锁</button><p class="calibration-note">自动曝光、自动白平衡和不同机位都可以；自动对齐是粗略轮廓估计，缺少陈列品或大幅遮挡时可能不准。结果自动保留在本机，不用逐灯调参或导出记录。暂无必需补拍项。</p>`;
 const $=<T extends HTMLElement=HTMLElement>(s:string)=>panel.querySelector<T>(s)!;
 let camera:CameraState|undefined,reference:CalibrationShot['reference']={sourceId:null,filename:null,sha256:null,widthPx:null,heightPx:null},objectUrl:string|undefined,disposed=false,fitToken=0,photoToken=0,fitting=false,fitOrigin:CameraState|undefined;
 const status=(message:string)=>{$('#cal-status').textContent=message;};
 const guard=(fn:()=>void|Promise<void>)=>()=>{Promise.resolve().then(fn).catch(e=>status(String(e instanceof Error?e.message:e)));};
 function open(){for(const p of ['#objects-panel','#lights-panel'])document.querySelector<HTMLElement>(p)!.hidden=true;panel.hidden=false;for(const t of tabs.querySelectorAll('button')){t.classList.toggle('active',t===tab);t.setAttribute('aria-pressed',String(t===tab));}}
 tab.addEventListener('click',open);
 const otherTabs=[...tabs.querySelectorAll<HTMLButtonElement>('button')].filter(t=>t!==tab);const closePanel=()=>{panel.hidden=true;};otherTabs.forEach(t=>t.addEventListener('click',closePanel));
 function fields(){if(!camera)return;const values=[...camera.positionM,...camera.targetM,camera.fovDegrees];panel.querySelectorAll<HTMLInputElement>('[data-cal-field]').forEach((e,i)=>{if(e!==document.activeElement)e.value=values[i].toFixed(i===6?2:4);});}
 function lockViewButtons(locked:boolean){document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b=>{b.disabled=locked;b.title=locked?'先退出照片对照并解锁机位':'';});}
 function apply(){if(!camera)return;assertCamera(camera);const locked=$<HTMLInputElement>('#cal-lock').checked;view.setCameraState(camera,locked);lockViewButtons(locked);fields();}
 function seed(){camera=view.cameraState();if(reference.widthPx&&reference.heightPx)camera.aspect=reference.widthPx/reference.heightPx;$<HTMLInputElement>('#cal-lock').checked=true;apply();status('已固定当前画幅，可直接比较轮廓。');}
 function showOverlay(){overlay.style.opacity=String(Number($<HTMLInputElement>('#cal-opacity').value)/100);overlay.hidden=!$<HTMLInputElement>('#cal-overlay').checked||!overlay.src;}
 async function photo(src:string,meta:CalibrationShot['reference'],automatic=true){
  const token=++photoToken;fitToken++;delete panel.dataset.fitReport;status('正在读取本地参考…');
  const candidate=new Image();await new Promise<void>((resolve,reject)=>{candidate.onload=()=>resolve();candidate.onerror=()=>reject(Error('资料读取失败，可选择本地原图。'));candidate.src=src;});
  if(disposed||token!==photoToken)return;overlay.src=src;await overlay.decode();reference={...meta,widthPx:candidate.naturalWidth,heightPx:candidate.naturalHeight};seed();showOverlay();
  status(`已载入 ${reference.filename??'参考资料'}。`);if(automatic){while(fitting&&!disposed)await new Promise(r=>setTimeout(r,20));if(!disposed&&token===photoToken)await autoFit();}
 }

 async function autoFit(){
  if(!overlay.complete||!overlay.naturalWidth)throw Error('先选择一张参考照片或视频画面。');
  if(fitting){fitToken++;if(fitOrigin){camera=fitOrigin;apply();}status('已停止自动对齐。');return;}
  view.select(null);view.setTransformMode('none');view.setSelectionGroup?.([]);fitting=true;const token=++fitToken,before=view.cameraState(),button=$<HTMLButtonElement>('#cal-autofit');button.textContent='停止自动寻找';fitOrigin=before;
  const width=160,height=Math.max(60,Math.min(240,Math.round(width*overlay.naturalHeight/overlay.naturalWidth))),canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const ctx=canvas.getContext('2d',{willReadFrequently:true})!;ctx.drawImage(overlay,0,0,width,height);const edges=imageEdges(ctx.getImageData(0,0,width,height).data,width,height);
  try{
   const initial={...before,aspect:overlay.naturalWidth/overlay.naturalHeight};
   const result=await estimatePhotoCamera(initial,edges,async pose=>{view.setCameraState(pose,true);const bitmap=await createImageBitmap(await view.captureFrame());ctx.drawImage(bitmap,0,0,width,height);bitmap.close();return imageEdges(ctx.getImageData(0,0,width,height).data,width,height);},()=>disposed||token!==fitToken,(count)=>status(`正在按墙窗和家具轮廓寻找视角… ${count} 次局部比较`));
   if(disposed||token!==fitToken)return;panel.dataset.fitReport=JSON.stringify(result);camera=result.accepted?result.camera:before;apply();
   localStorage.setItem(calibrationStorageKey,JSON.stringify(shot()));status(result.accepted?`已自动估计近似视角并保存（${result.evaluations} 次比较）。曝光和白平衡不作为机位约束；本结果仍为估算。`:'画面遮挡或缺失细节较多，暂未找到可靠视角；已保留原视角。该照片仍可作为模型细节参考。');
  }catch(e){if(!disposed&&token===fitToken){camera=before;apply();status(String(e instanceof Error?e.message:e));}}finally{fitting=false;if(!disposed)button.textContent='自动寻找近似视角';}
 }
 $('#cal-autofit').addEventListener('click',guard(autoFit));
 $('#cal-current').addEventListener('click',guard(seed));
 $('#cal-reference').addEventListener('change',guard(async()=>{const source=photos.find(p=>p.id===$<HTMLSelectElement>('#cal-reference').value);if(!source)return;await photo('/'+source.thumbnailPath,{sourceId:source.id,filename:source.path,sha256:source.sha256,widthPx:null,heightPx:null});}));
 $('#cal-photo').addEventListener('change',guard(async()=>{
  const f=$<HTMLInputElement>('#cal-photo').files?.[0];if(!f)return;const video=f.type.startsWith('video/');if(f.size>(video?200:50)*1024*1024)throw Error(video?'请截取约半分钟的普通视频片段（200MB以内）。':'图片超过50MB，可提供普通手机JPEG；保留原件。');
  const hash=f.size<=50*1024*1024?[...new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()))].map(v=>v.toString(16).padStart(2,'0')).join(''):null;
  fitToken++;if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=URL.createObjectURL(f);$<HTMLSelectElement>('#cal-reference').value='';const frames=$('#cal-video-frames');frames.replaceChildren();
  const meta:CalibrationShot['reference']={sourceId:null,filename:f.name,sha256:hash,widthPx:null,heightPx:null};
  if(!video){await photo(objectUrl,meta);return;}
  status('正在本地提取少量视频画面…');const element=document.createElement('video');element.muted=true;element.preload='auto';
  await new Promise<void>((resolve,reject)=>{element.onloadedmetadata=()=>resolve();element.onerror=()=>reject(Error('浏览器暂不能读取此视频编码，可提供普通MP4或照片。'));element.src=objectUrl!;});if(!Number.isFinite(element.duration)||element.duration<.05)throw Error('视频时长不可读取，请提供普通短视频或照片。');
  const canvas=document.createElement('canvas');canvas.width=Math.min(1280,element.videoWidth);canvas.height=Math.round(canvas.width*element.videoHeight/element.videoWidth);const ctx=canvas.getContext('2d')!,samples:{url:string;time:number}[]=[];
  try{for(const fraction of [.1,.35,.65,.9]){const time=Math.min(Math.max(.01,element.duration*fraction),element.duration-.01);await new Promise<void>(resolve=>{element.onseeked=()=>resolve();element.currentTime=time;});ctx.drawImage(element,0,0,canvas.width,canvas.height);samples.push({url:canvas.toDataURL('image/jpeg',.9),time});}}finally{element.pause();element.removeAttribute('src');element.load();}
  for(const sample of samples){const button=document.createElement('button');button.className='secondary';button.textContent=sample.time.toFixed(1)+' 秒';button.addEventListener('click',guard(()=>photo(sample.url,{...meta,videoTimeSeconds:sample.time})));frames.append(button);}
  if(samples[0]&&!disposed)await photo(samples[0].url,{...meta,videoTimeSeconds:samples[0].time});
 }));
 for(const id of ['#cal-opacity','#cal-overlay'])$(id).addEventListener('input',showOverlay);
 $('#cal-lock').addEventListener('change',guard(()=>{if(camera)apply();else seed();}));
 panel.querySelectorAll<HTMLInputElement>('[data-cal-field]').forEach(input=>input.addEventListener('input',guard(()=>{if(!camera)camera=view.cameraState();const vals=[...panel.querySelectorAll<HTMLInputElement>('[data-cal-field]')].map(i=>i.valueAsNumber);if(!vals.every(Number.isFinite))return;const next={...camera,positionM:vals.slice(0,3) as CameraState['positionM'],targetM:vals.slice(3,6) as CameraState['targetM'],fovDegrees:vals[6]};assertCamera(next);camera=next;apply();})));
 function shot():CalibrationShot {if(!camera)seed();camera=view.cameraState();const acquisition={} as CalibrationShot['acquisition'];panel.querySelectorAll<HTMLInputElement>('[data-acquisition]').forEach(e=>{const key=e.dataset.acquisition as keyof typeof acquisition;(acquisition as Record<string,unknown>)[key]=e.value.trim()===''?null:key==='device'?e.value:e.valueAsNumber;if(typeof acquisition[key]==='number'&&(!Number.isFinite(acquisition[key])||Number(acquisition[key])<=0))throw Error('实拍记录含无效数值');});return{version:1,label:$<HTMLInputElement>('#cal-label').value,savedAt:new Date().toISOString(),sceneSignature:bakeInputSignature(getScene()),camera:structuredClone(camera),workspace:structuredClone(getScene().workspace??{objectPoses:[],lightOverrides:[]}),render:view.calibrationRenderState(),reference:{...reference},acquisition,alignment:$<HTMLInputElement>('#cal-aligned').checked&&reference.sha256?'estimated-visual-match':'virtual-unmatched'};}
 const download=(name:string,blob:Blob)=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 async function restore(text:string){
  const saved=readCalibration(text,getScene()),candidate={...getScene(),workspace:saved.workspace};assertScene(candidate,catalog);
  const display=view.calibrationRenderState();if(saved.render.toneMapping!==display.toneMapping||Math.abs(saved.render.exposure-display.exposure)>1e-8)throw Error('记录使用不同的色调映射/曝光；当前显示基准不支持无损恢复，请重新建立对照。');
  applyWorkspace(structuredClone(saved.workspace));view.setQuality(saved.render.quality as 'auto'|'eco'|'balanced'|'high');view.setLightingMode(saved.render.lighting);
  // Older v1 records predate SSAO; retain their original unoccluded display.
  const daylightMode=saved.render.daylightMode??'legacy';view.setDaylightMode(daylightMode);
  document.querySelector<HTMLSelectElement>('#daylight-mode')!.value=daylightMode;
  const assetMode=saved.render.assetMaterialMode??'original';view.setAssetMaterialMode(assetMode);document.querySelector<HTMLSelectElement>('#asset-material-mode')!.value=assetMode;
  const windowVisibility=saved.render.windowVisibility??false;view.setWindowVisibility(windowVisibility);document.querySelector<HTMLInputElement>('#window-visibility')!.checked=windowVisibility;
  view.setRoomReflection(saved.render.roomReflection??false);document.querySelector<HTMLInputElement>('#room-reflection')!.checked=saved.render.roomReflection??false;
  view.setStillSharp(saved.render.stillSharp??false);document.querySelector<HTMLInputElement>('#still-sharp')!.checked=saved.render.stillSharp??false;
  const contactMode=saved.render.contactMode??'off';view.setContactMode(contactMode);
  document.querySelector<HTMLSelectElement>('#contact-mode')!.value=contactMode;
  document.querySelector<HTMLSelectElement>('#quality')!.value=saved.render.quality;document.querySelector<HTMLSelectElement>('#lighting-mode')!.value=saved.render.lighting;document.querySelector<HTMLSelectElement>('#lighting-preset')!.value='';
  camera=structuredClone(saved.camera);$<HTMLInputElement>('#cal-label').value=saved.label;$<HTMLInputElement>('#cal-aligned').checked=saved.alignment==='estimated-visual-match';
  panel.querySelectorAll<HTMLInputElement>('[data-acquisition]').forEach(e=>{e.value=String(saved.acquisition?.[e.dataset.acquisition as keyof CalibrationShot['acquisition']]??'');});$<HTMLInputElement>('#cal-lock').checked=true;apply();
  const source=photos.find(p=>p.id===saved.reference.sourceId);$<HTMLSelectElement>('#cal-reference').value=source?.id??'';let photoNote='本地原图需重新选择同一文件。';
  if(source){try{await photo('/'+source.thumbnailPath,saved.reference,false);photoNote='已载入登记照片代理图。';}catch{overlay.hidden=true;reference={...saved.reference};photoNote='登记代理图不可用，可重新读取同一原图。';}camera=structuredClone(saved.camera);}
  else if(reference.sha256!==saved.reference.sha256){overlay.hidden=true;reference={...saved.reference};}
  apply();fields();status('已恢复固定机位、画幅与灯光；'+photoNote);
 }
 $('#cal-save').addEventListener('click',guard(()=>{localStorage.setItem(calibrationStorageKey,JSON.stringify(shot()));status('机位、灯光与照片指纹已保存在此浏览器；未保存照片像素。');}));
 $('#cal-restore').addEventListener('click',guard(async()=>{const text=localStorage.getItem(calibrationStorageKey);if(!text)throw Error('尚无保存的对照');await restore(text);}));
 $('#cal-export').addEventListener('click',guard(()=>download('myroom-v5-calibration.json',new Blob([JSON.stringify(shot(),null,2)],{type:'application/json'}))));
 $('#cal-import').addEventListener('change',guard(async()=>{const f=$<HTMLInputElement>('#cal-import').files?.[0];if(f)await restore(await f.text());}));
 $('#cal-png').addEventListener('click',guard(async()=>download('myroom-calibration-render.png',await view.captureFrame())));
 $('#cal-unlock').addEventListener('click',()=>{fitToken++;view.unlockCamera();lockViewButtons(false);overlay.hidden=true;$<HTMLInputElement>('#cal-lock').checked=false;status('已退出固定画幅并解锁；保存的对照仍保留。');});
 return()=>{disposed=true;fitToken++;photoToken++;lockViewButtons(false);if(objectUrl)URL.revokeObjectURL(objectUrl);overlay.remove();tab.remove();panel.remove();otherTabs.forEach(t=>t.removeEventListener('click',closePanel));};
}
