import './style.css';
import './room.css';
import {startLocalSync} from './local-sync';
import {mountCalibrationPanel} from './calibration-panel';
import rawScene from '../data/scene.json';
import rawCatalog from '../data/references/index.json';
import { assertScene, validateCatalog } from './domain/validate';
import {groupFor,groupMembers,createObjectGroup,transformObjectGroup} from './domain/groups';
import { exportScene } from './domain/state';
import {autosaveKey,snapshotKey,loadSavedLayout,restoreLayout,saveLayout} from './domain/persistence';
import type { Pose, ReferenceCatalog, RoomLight, Scene, WorkspaceState } from './domain/types';
import type { CameraView, RoomView } from './render/room';
import type {NavigationMode,NavigationState} from './render/navigation';
import {Euler,Quaternion} from 'three';
import {collectionPrefix,mergeCollections,collectionPose,type CollectionManifest} from './domain/collections';

const catalog=rawCatalog as ReferenceCatalog;
const app=document.querySelector<HTMLDivElement>('#app')!;
const escape=(value:unknown)=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const $=<T extends Element=HTMLElement>(selector:string)=>document.querySelector<T>(selector)!;
let scene:Scene,view:RoomView|undefined,selectedId:string|null=null,generation=0,soloLight:string|null=null;
let collections:CollectionManifest|undefined,projectBase:Scene;
let calibrationCleanup:(()=>void)|undefined;
let localSync:ReturnType<typeof startLocalSync>|undefined,syncMessage='正在连接本机同步…',syncError=false;
let grouping=false;const draftGroupIds=new Set<string>();
let saveTimer:ReturnType<typeof setTimeout>|undefined,dirty=false,saveMessage='自动保存已就绪',saveError=false;
function saveStatus(text:string,error=false){saveMessage=text;saveError=error;const status=document.querySelector('#save-status');if(status){status.textContent=text;status.classList.toggle('error',error);}}
function syncStatus(text:string,error=false){syncMessage=text;syncError=error;const e=document.querySelector('#local-sync-status');if(e){e.textContent=text;e.setAttribute('title',text);e.classList.toggle('error',error);}}
function flushAutosave(force=false){
  if(saveTimer)clearTimeout(saveTimer);saveTimer=undefined;if(!dirty&&!force){localSync?.flush();return true;}
  try{saveLayout(localStorage,autosaveKey,scene,catalog);dirty=false;saveStatus('已自动保存 · '+new Date().toLocaleTimeString('zh-CN'));localSync?.flush();return true;}
  catch(error){saveStatus('自动保存失败，请导出 JSON 备份：'+String(error),true);return false;}
}
const workspace=():WorkspaceState=>scene.workspace??(scene.workspace={objectPoses:[],lightOverrides:[]});
function refreshCollectionDefaults(){if(!collections)return;const hostEdits={...workspace(),objectPoses:workspace().objectPoses.filter(p=>!collections!.objects.some(o=>o.id===p.objectId))};for(const record of collections.objects){const target=scene.objects.find(o=>o.id===record.id);if(target)target.pose.value=collectionPose(record.id,scene,hostEdits,collections);}}
function notice(text:string,error=false){$('#notice').textContent=error?text:'';$('#notice').classList.toggle('error',error);}
function revised(){scene.revision++;scene.updatedAt=new Date().toISOString();$('#revision').textContent=`修订 ${scene.revision}`;}
function changed(){refreshCollectionDefaults();soloLight=null;const soloStatus=document.querySelector('#solo-status');if(soloStatus)soloStatus.textContent='';document.querySelectorAll('[data-solo]').forEach(b=>b.setAttribute('aria-pressed','false'));revised();view?.update(workspace());dirty=true;localSync?.edited();saveStatus('正在等待自动保存…');if(saveTimer)clearTimeout(saveTimer);saveTimer=setTimeout(()=>flushAutosave(),400);}
function download(name:string,text:string){const url=URL.createObjectURL(new Blob([text],{type:'application/json'})),anchor=document.createElement('a');anchor.href=url;anchor.download=name;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function lightState(light:RoomLight){return workspace().lightOverrides.find(o=>o.lightId===light.id)??{lightId:light.id,enabled:light.enabled.value??false,multiplier:1,colorTemperatureK:light.colorTemperatureK.value??4000};}
function updateLight(id:string,patch:Partial<WorkspaceState['lightOverrides'][number]>){const light=scene.lights.find(l=>l.id===id)!;const next={...lightState(light),...patch};workspace().lightOverrides=workspace().lightOverrides.filter(o=>o.lightId!==id);workspace().lightOverrides.push(next);changed();}
function setObjectPose(id:string,pose:Pose){scene.workspace=transformObjectGroup(scene,workspace(),id,pose);changed();syncInspectorPose(id,pose);}
function showPanel(name:string){document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach(b=>{b.classList.toggle('active',b.dataset.panel===name);b.setAttribute('aria-pressed',String(b.dataset.panel===name));});$('#objects-panel').hidden=name!=='objects';$('#lights-panel').hidden=name!=='lights';const calibration=document.querySelector<HTMLElement>('#calibration-panel');if(calibration)calibration.hidden=name!=='calibration';}
function selectObject(id:string|null){
 if(id)showPanel('objects');
 if(grouping&&id){const members=groupMembers(workspace(),[id]),remove=draftGroupIds.has(id);members.forEach(member=>remove?draftGroupIds.delete(member):draftGroupIds.add(member));if(remove){view?.select(null);return;}}
 selectedId=id;$<HTMLSelectElement>('#object-select').value=id??'';fillInspector(id);renderGroupControls();
}
function renderGroupControls(){
 const group=groupFor(workspace(),selectedId),members=grouping?[...draftGroupIds]:group?.objectIds??[];
 $('#group-controls').innerHTML=`<div class="group-actions"><button id="group-toggle" class="${grouping?'':'secondary'}" aria-pressed="${grouping}">${grouping?'结束组合':'开始组合'}</button>${grouping?'<button id="group-cancel" class="secondary">取消</button>':group?'<button id="group-dissolve" class="secondary">解除组合</button>':''}</div><p id="group-status" role="status">${grouping?'已选 '+members.length+' 个物体':group?escape(group.label)+' · '+members.length+' 个物体':''}</p><div class="group-members">${members.map(id=>`<button class="group-member" data-member="${id}" title="${escape(scene.objects.find(o=>o.id===id)!.label)}">${escape(scene.objects.find(o=>o.id===id)!.label)}${grouping?' ×':''}</button>`).join('')}</div>`;
 view?.setSelectionGroup?.(members);
 $('#group-toggle').addEventListener('click',()=>{
  if(!grouping){grouping=true;draftGroupIds.clear();if(document.querySelector('[data-view="first-person"].active')){view?.setView('pan');document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view==='pan'));}view?.setTransformMode('none');view?.select(null);renderGroupControls();fillInspector(null);return;}
  if(draftGroupIds.size<2){$('#group-status').textContent='至少选择两个物体';return;}
  scene.workspace=createObjectGroup(workspace(),draftGroupIds,'group.'+crypto.randomUUID());const anchor=selectedId&&draftGroupIds.has(selectedId)?selectedId:[...draftGroupIds][0];grouping=false;draftGroupIds.clear();changed();view?.select(anchor);renderGroupControls();
 });
 $('#group-cancel')?.addEventListener('click',()=>{grouping=false;draftGroupIds.clear();renderGroupControls();fillInspector(selectedId);});
 $('#group-dissolve')?.addEventListener('click',()=>{workspace().objectGroups=workspace().objectGroups?.filter(g=>g.id!==group!.id);changed();renderGroupControls();});
 document.querySelectorAll<HTMLButtonElement>('[data-member]').forEach(button=>button.addEventListener('click',()=>view?.select(button.dataset.member!)));
}
function syncInspectorPose(id:string,pose:Pose){
  if(selectedId!==id)return;
  const angles=new Euler().setFromQuaternion(new Quaternion().fromArray(pose.quaternionXyzw),'YXZ');
  const values=[...pose.positionM,angles.y*180/Math.PI,angles.x*180/Math.PI,angles.z*180/Math.PI];
  document.querySelectorAll<HTMLInputElement>('.position-field,#yaw,#pitch,#roll').forEach((input,i)=>{if(input!==document.activeElement)input.value=values[i].toFixed(i<3?4:1);});
}
function fillInspector(id:string|null){
  const object=scene.objects.find(o=>o.id===id),box=$('#object-inspector');
  if(!object||grouping){box.innerHTML='';return;}
  const pose=collectionPose(id!,scene,workspace(),collections)!;
  const angles=new Euler().setFromQuaternion(new Quaternion().fromArray(pose.quaternionXyzw),'YXZ');
  box.innerHTML=`<h3>${escape(object.label)}</h3><div class="transform-actions"><button data-transform="translate" class="secondary">移动</button><button data-transform="rotate" class="secondary">旋转</button><button data-transform="none" class="secondary">隐藏操作轴</button></div><div class="editor-fields">${['X','Y','Z'].map((axis,i)=>`<label>${axis} · m<input class="position-field" data-axis="${i}" type="number" step="0.01" value="${pose.positionM[i].toFixed(4)}" aria-label="物体 ${axis} 位置" /></label>`).join('')}<label>旋转 Y · °<input id="yaw" type="number" step="1" value="${(angles.y*180/Math.PI).toFixed(1)}" aria-label="物体绕 Y 轴旋转"/></label><label>旋转 X · °<input id="pitch" type="number" step="1" value="${(angles.x*180/Math.PI).toFixed(1)}" aria-label="物体绕 X 轴旋转"/></label><label>旋转 Z · °<input id="roll" type="number" step="1" value="${(angles.z*180/Math.PI).toFixed(1)}" aria-label="物体绕 Z 轴旋转"/></label></div><button id="reset-object" class="text-button">恢复基准位置</button>`;
  const applyFields=()=>{
    const inputs=[...document.querySelectorAll<HTMLInputElement>('.position-field,#yaw,#pitch,#roll')];
    const values=inputs.map(input=>input.valueAsNumber);
    inputs.forEach((input,i)=>input.setAttribute('aria-invalid',String(!Number.isFinite(values[i]))));
    // Empty/partial input remains editable; keep the last valid transform until it is complete.
    if(!values.every(Number.isFinite))return;
    const [x,y,z,yaw,pitch,roll]=values;
    const rotation=new Quaternion().setFromEuler(new Euler(pitch*Math.PI/180,yaw*Math.PI/180,roll*Math.PI/180,'YXZ'));
    setObjectPose(id!,{positionM:[x,y,z],quaternionXyzw:rotation.toArray() as Pose['quaternionXyzw']});
  };
  document.querySelectorAll<HTMLInputElement>('.position-field,#yaw,#pitch,#roll').forEach(input=>input.addEventListener('input',applyFields));
  for(const button of document.querySelectorAll<HTMLButtonElement>('[data-transform]'))button.addEventListener('click',()=>{view?.setTransformMode(button.dataset.transform as 'translate'|'rotate'|'none');document.querySelectorAll('[data-transform]').forEach(b=>b.classList.toggle('active',b===button));});
  $('#reset-object').addEventListener('click',()=>{if(groupFor(workspace(),id)){setObjectPose(id!,object.pose.value!);return;}workspace().objectPoses=workspace().objectPoses.filter(o=>o.objectId!==id);changed();syncInspectorPose(id!,object.pose.value!);});
}
function renderLightControls(){
  const expanded=new Set([...document.querySelectorAll<HTMLDetailsElement>('.temperature-control[open]')].map(d=>d.closest<HTMLElement>('.light-row')!.dataset.light));
  const extraOpen=document.querySelector<HTMLDetailsElement>('.additional-lights')?.open??false;
  $('#light-controls').innerHTML=scene.lights.map((light,index)=>{const state=lightState(light);return `${index===3?'<details class=additional-lights><summary>屏幕与其他光源</summary>':''}<div class="light-row" data-light="${light.id}"><div class="light-heading"><label class="light-switch"><input type="checkbox" class="light-enabled" data-light="${light.id}" ${state.enabled?'checked':''}/><span>${escape(light.label)}</span></label><button class="solo-button" data-solo="${light.id}" aria-label="单独预览${escape(light.label)}" aria-pressed="false">单独看</button></div><div class="light-adjust"><label>亮度 <output id="output-${light.id}">${Math.round(state.multiplier*100)}%</output><input class="light-brightness" data-light="${light.id}" aria-label="${escape(light.label)}亮度" type="range" min="0" max="200" value="${Math.round(state.multiplier*100)}"/></label><details class="temperature-control"><summary>色温 <output id="temperature-${light.id}">${state.colorTemperatureK??light.colorTemperatureK.value} K</output></summary><label><span class="sr-only">色温</span><input class="light-temperature" data-light="${light.id}" aria-label="${escape(light.label)}色温" type="range" min="2700" max="6500" step="100" value="${state.colorTemperatureK??light.colorTemperatureK.value}"/></label><span class="range-ends">暖黄 <span>冷白</span></span></details></div></div>`;}).join('')+(scene.lights.length>3?'</details>':'');
  document.querySelectorAll<HTMLDetailsElement>('.temperature-control').forEach(d=>{d.open=expanded.has(d.closest<HTMLElement>('.light-row')!.dataset.light);});
  const extra=document.querySelector<HTMLDetailsElement>('.additional-lights');if(extra)extra.open=extraOpen;
  document.querySelectorAll<HTMLInputElement>('.light-enabled').forEach(input=>input.addEventListener('change',()=>{updateLight(input.dataset.light!,{enabled:input.checked});notice('已切换这盏灯，调整会自动保存。');}));
  document.querySelectorAll<HTMLInputElement>('.light-brightness').forEach(input=>input.addEventListener('input',()=>{const value=Number(input.value);document.getElementById(`output-${input.dataset.light}`)!.textContent=`${value}%`;updateLight(input.dataset.light!,{multiplier:value/100});}));
  document.querySelectorAll<HTMLInputElement>('.light-temperature').forEach(input=>input.addEventListener('input',()=>{const value=Number(input.value);document.getElementById(`temperature-${input.dataset.light}`)!.textContent=`${value} K`;updateLight(input.dataset.light!,{colorTemperatureK:value});}));
  document.querySelectorAll<HTMLButtonElement>('[data-solo]').forEach(button=>button.addEventListener('click',()=>{soloLight=soloLight===button.dataset.solo?null:button.dataset.solo!;const preview=structuredClone(workspace());if(soloLight)preview.lightOverrides=scene.lights.map(l=>({...lightState(l),enabled:l.id===soloLight}));view?.update(preview);document.querySelectorAll<HTMLButtonElement>('[data-solo]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.solo===soloLight)));$('#solo-status').textContent=soloLight?'单独预览：'+scene.lights.find(l=>l.id===soloLight)!.label+' · 再点返回':'';notice(soloLight?'正在单独预览这盏灯；再次点击返回。预览不会改动已保存的灯光。':'已返回原来的灯光组合。');}));
}
function navigationUI(state:NavigationState){
  $<HTMLSelectElement>('#navigation-mode').value=state.mode;$<HTMLSelectElement>('#navigation-mode').disabled=state.locked;
  $<HTMLInputElement>('#fly-speed').value=String(state.speedMps);$<HTMLInputElement>('#fly-speed').disabled=state.locked||state.mode!=='fly';
  $('#fly-speed-output').textContent=state.speedMps.toFixed(2)+' m/s';
  $<HTMLButtonElement>('#focus-selected').disabled=state.locked||!state.selected;
  $<HTMLButtonElement>('#pointer-look').disabled=state.locked;$('#pointer-look').textContent=state.pointerLocked?'释放鼠标 · Esc':'锁定鼠标';$('#pointer-look').setAttribute('aria-pressed',String(state.pointerLocked));
}
async function startRenderer(ticket:number){
  try {
    const baseline=import.meta.env.DEV&&new URLSearchParams(location.search).has('render-baseline');
    const rendererModule=baseline?await import('../benchmarks/v2/room'):await import('./render/room');
    const createRoomView=rendererModule.createRoomView as unknown as typeof import('./render/room').createRoomView;if(ticket!==generation)return;
    const instance=await createRoomView($('#viewport'),scene,{selected:selectObject,transformed:setObjectPose,progress:(n,total)=>{if(ticket===generation)$('#loading').textContent=`载入独立模型 ${n} / ${total}`;},performance:value=>{if(ticket===generation)$('#performance-report').textContent=JSON.stringify(value,null,2);},status:text=>{if(ticket===generation)$('#viewer-status').textContent=text;},stats:text=>{if(ticket===generation)$('#render-stats').textContent=text;},navigation:state=>{if(ticket===generation)navigationUI(state);}},collections);
    if(ticket!==generation){instance.dispose();return;}view=instance;instance.update(workspace());calibrationCleanup=mountCalibrationPanel(instance,()=>scene,catalog,w=>{scene.workspace=w;changed();renderLightControls();});renderGroupControls();$('#loading').remove();if(baseline){$<HTMLElement>('.navigation-bar').hidden=true;$('#viewer-status').textContent='性能基线 V2 · 连续重绘';$<HTMLSelectElement>('#lighting-mode').disabled=true;$<HTMLSelectElement>('#quality').value='high';}$('#viewer-status').classList.add('ready');
  } catch(error){if(ticket===generation){$('#loading').textContent=`场景载入失败：${String(error)}`;notice('模型载入失败，资料和快照仍可使用。',true);}}
}
function render(){
  const ticket=++generation;calibrationCleanup?.();calibrationCleanup=undefined;view?.dispose();view=undefined;selectedId=null;grouping=false;draftGroupIds.clear();
  const modelVersion=scene.assets.some(a=>a.id==='asset.room-full.source.v6')?'v6':scene.assets.some(a=>a.id==='asset.room-full.source.v5')?'v5':scene.assets.some(a=>a.id==='asset.room-full.source.v4')?'v4':scene.assets.some(a=>a.id==='asset.room-full.source.v2')?'v2':'v1';
  const referenceVersion=['v5','v6'].includes(modelVersion)?'v4':modelVersion;
  const photos=catalog.sources.filter(s=>s.kind==='photo');
  app.innerHTML=`<header class="workspace-header"><a class="brand" href="#top"><span class="brand-mark">R</span> ROOM</a><span id="revision" class="sr-only">修订 ${scene.revision}</span><p id="save-status" role="status" aria-live="polite" class="${saveError?'error':''}">${escape(saveMessage)}</p><p id="local-sync-status" role="status" title="${escape(syncMessage)}" class="${syncError?'error':''}">${escape(syncMessage)}</p><div class="actions"><button id="save">保存快照</button><button id="restore" class="secondary">恢复快照</button><button id="export" class="secondary">导出 JSON</button><button id="import-button" class="secondary">导入 JSON</button><input id="import" type="file" accept="application/json,.json" hidden/></div></header><main id="top" class="twin-main"><section class="twin-workspace"><div class="scene-column"><div class="viewer-panel"><div class="viewer-toolbar"><nav aria-label="场景视角"><button data-view="entry" class="active">室内</button><button data-view="desk">桌面</button><button data-view="storage">柜架</button><button data-view="overview">剖切总览</button><button data-view="plan">俯视</button><button data-view="pan" title="保持当前机位进入自由飞行；左键拖动原地转头、滚轮调速">自由飞行</button><button data-view="first-person">碰撞行走</button></nav><details class="render-options"><summary>画面设置</summary><div class="render-options-body"><label>光照方式<select id="lighting-mode" aria-label="照明计算模式"><option value="dynamic">独立光源 · 实时</option><option value="baked">V5 混合照明 · 试验</option></select></label><label>画面质量<select id="quality" aria-label="实时渲染质量"><option value="auto">自动适配</option><option value="eco">办公省电</option><option value="balanced">均衡</option><option value="high">精细</option></select></label><label title="随灯光面板中的自然窗光开关生效">窗外环境<select id="daylight-mode" aria-label="窗外环境"><option value="diffuse">漫射日光</option><option value="legacy">原窗光 · 对照</option></select></label><label><input id="room-reflection" type="checkbox"/>房间反射</label><label><input id="still-sharp" type="checkbox"/>静止清晰</label><label><input id="window-visibility" type="checkbox" checked/>窗光遮挡</label><label>表面材质<select id="asset-material-mode" aria-label="表面材质"><option value="library">细节增强</option><option value="original">原材质 · 对照</option></select></label><label>接触层次<select id="contact-mode" aria-label="接触层次"><option value="settled">静止增强 · 省电</option><option value="always">持续增强</option><option value="off">关闭</option></select></label><label><input id="auto-cutaway" type="checkbox" checked/>房外自动剖切</label><label><input id="uncertainty" type="checkbox"/>显示估算范围</label><button id="references" class="text-button">参考照片</button><button id="diagnostics" class="text-button">渲染诊断</button><button id="cycles" class="text-button">Cycles 离线参照</button></div></details></div><div class="navigation-bar" aria-label="相机控制"><label class="sr-only" for="navigation-mode">观察方式</label><select id="navigation-mode"><option value="fly">自由飞行</option><option value="orbit">环绕观察</option></select><button id="focus-selected" class="secondary" disabled title="选中物体后，以它为环绕中心；快捷键 F">聚焦选中</button><button id="pointer-look" class="secondary" aria-pressed="false">锁定鼠标</button><label class="fly-speed">速度 <input id="fly-speed" type="range" min="0.1" max="8" step="0.1" value="1.8" aria-label="飞行速度"/><output id="fly-speed-output">1.8 m/s</output></label></div><div id="viewport" class="room-viewport"><div id="loading">正在载入…</div></div></div></div><aside class="inspector-panel"><div class="inspector-tabs"><button data-panel="lights" class="active" aria-pressed="true">灯光氛围</button><button data-panel="objects" aria-pressed="false">物体摆放</button></div><section id="objects-panel" hidden><label class="select-label" for="object-select">选择物体</label><select id="object-select"><option value="">点击场景或选择物体</option>${scene.objects.map(o=>`<option value="${o.id}">${escape(o.label)}</option>`).join('')}</select><div id="group-controls"></div><div id="object-inspector"></div></section><section id="lights-panel"><label class="select-label" for="lighting-preset">灯光组合</label><select id="lighting-preset"><option value="">当前设置</option><option value="cozy-night">温柔夜晚 · 暖光</option>${scene.presets.filter(p=>p.kind==='lighting').map(p=>`<option value="${p.id}">${escape(p.label)}</option>`).join('')}</select><p id="solo-status" role="status"></p><div id="light-controls"></div></section></aside></section><p id="notice" role="alert"></p></main><dialog id="diagnostics-dialog"><button class="close-dialog secondary">关闭</button><div class="performance-panel"><div class="viewer-bottom"><span id="viewer-status">准备渲染器</span><span id="render-stats">载入后显示性能</span></div><label for="performance-label">采样场景</label><select id="performance-label"><option>静止</option><option>转动视角</option><option>调灯</option><option>移动物体</option></select><button id="performance-sample">自动采样5秒</button><button id="lighting-validate">校验光照合成</button><button id="performance-capture">导出当前视角 PNG</button><pre id="performance-report" aria-live="polite">尚未采样</pre></div></dialog><dialog id="library-dialog"><button class="close-dialog secondary">关闭</button><section id="evidence" class="evidence"><div class="gallery">${photos.map((s,i)=>`<button class="photo-card ${i>=10?'extra-photo':''}" data-source="${s.id}" aria-label="查看参考 ${i+1}，${escape(s.path)}" ${i>=10?'hidden':''}><div class="photo-wrap"><img loading="lazy" src="/${escape(s.thumbnailPath)}" alt="真实房间参考 ${i+1}"/><span>${String(i+1).padStart(2,'0')}</span></div><div class="photo-caption"><strong>${s.sha256.slice(0,12)}</strong><span>${s.widthPx} × ${s.heightPx}</span></div><p>采集批次与灯光状态待核实</p></button>`).join('')}</div><button id="show-all-photos" class="secondary">展开全部 ${photos.length} 张参考</button></section></dialog>
<dialog id="reference-dialog"><button class="close-dialog secondary">关闭</button><img id="reference-preview" alt="所选参考照片"/><h2 id="reference-title"></h2><p id="reference-path"></p></dialog><dialog id="cycles-dialog"><button class="close-dialog secondary">关闭</button><h2>Cycles 路径追踪 · ${referenceVersion.toUpperCase()} 历史基准</h2><p>V4 历史参照，未包含当前修改。</p><div class="cycles-images">${['entry','overview','desk'].map((name,i)=>`<figure><img src="/generated/renders/${referenceVersion}/${name}-cycles.png" alt="${['室内','剖切总览','桌面'][i]} Cycles 参照" loading="lazy"/><figcaption>${['室内基准','剖切总览','桌面细节'][i]}</figcaption></figure>`).join('')}</div></dialog>`;
  fillInspector(null);renderLightControls();renderGroupControls();
  $('#object-select').addEventListener('change',()=>view?.select($<HTMLSelectElement>('#object-select').value||null));
  document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach(button=>button.addEventListener('click',()=>{showPanel(button.dataset.panel!);}));
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(button=>button.addEventListener('click',()=>{view?.setView(button.dataset.view as CameraView);document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b===button));notice(button.dataset.view==='first-person'?'已启用碰撞近似；左键拖动转头，WASD 水平移动，Space / Shift 竖直升降。':'左键拖动转头；WASD 水平移动，Space / Shift 升降；飞行时滚轮调速，可低至 0.1 m/s。');}));
  $('#navigation-mode').addEventListener('change',()=>view?.setNavigationMode($<HTMLSelectElement>('#navigation-mode').value as NavigationMode));
  $('#fly-speed').addEventListener('input',()=>view?.setFlySpeed($<HTMLInputElement>('#fly-speed').valueAsNumber));
  $('#focus-selected').addEventListener('click',()=>view?.focusSelected());
  $('#pointer-look').addEventListener('click',()=>{if(document.pointerLockElement){document.exitPointerLock();return;}void view?.requestPointerLook().catch(error=>notice(String(error),true));});
  $('#lighting-validate').addEventListener('click',()=>{$('#performance-report').textContent=JSON.stringify(view?.validateLighting?.(),null,2);});
  $('#performance-sample').addEventListener('click',()=>view?.samplePerformance($<HTMLSelectElement>('#performance-label').value));
  $('#performance-capture').addEventListener('click',async()=>{try{if(!view)return;const blob=await view.captureFrame(),url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download='room-view.png';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){notice(String(error),true);}});
  $('#lighting-mode').addEventListener('change',()=>view?.setLightingMode($<HTMLSelectElement>('#lighting-mode').value as 'baked'|'dynamic'));
  $('#daylight-mode').addEventListener('change',()=>view?.setDaylightMode($<HTMLSelectElement>('#daylight-mode').value as 'legacy'|'diffuse'));
  $('#room-reflection').addEventListener('change',()=>view?.setRoomReflection($<HTMLInputElement>('#room-reflection').checked));
  $('#still-sharp').addEventListener('change',()=>view?.setStillSharp($<HTMLInputElement>('#still-sharp').checked));
  $('#window-visibility').addEventListener('change',()=>view?.setWindowVisibility($<HTMLInputElement>('#window-visibility').checked));
  $('#asset-material-mode').addEventListener('change',()=>view?.setAssetMaterialMode($<HTMLSelectElement>('#asset-material-mode').value as 'original'|'library'));
  $('#contact-mode').addEventListener('change',()=>view?.setContactMode($<HTMLSelectElement>('#contact-mode').value as 'off'|'settled'|'always'));
  $('#quality').addEventListener('change',()=>view?.setQuality($<HTMLSelectElement>('#quality').value as 'auto'|'eco'|'balanced'|'high'));
  $('#auto-cutaway').addEventListener('change',()=>view?.setCutaway($<HTMLInputElement>('#auto-cutaway').checked));
  $('#uncertainty').addEventListener('change',()=>view?.setUncertainty($<HTMLInputElement>('#uncertainty').checked));
  $('#lighting-preset').addEventListener('change',()=>{const choice=$<HTMLSelectElement>('#lighting-preset').value;if(choice==='cozy-night'){const settings:Record<string,[number,number]>={'light.floor':[.85,3300],'light.halo-front':[.85,3700],'light.halo-back':[.75,3300],'light.monitor':[.55,6500],'light.laptop':[.35,6500]};workspace().lightOverrides=scene.lights.map(l=>({lightId:l.id,enabled:!!settings[l.id],multiplier:settings[l.id]?.[0]??1,colorTemperatureK:settings[l.id]?.[1]??l.colorTemperatureK.value}));changed();renderLightControls();notice('已应用温柔夜晚；这是可编辑的灯光方案，不是实测光度。');return;}const preset=scene.presets.find(p=>p.id===choice);if(preset){workspace().lightOverrides=structuredClone(preset.lightOverrides);changed();renderLightControls();notice('已应用灯光组合；不会改动物体布局。');}});
  $('#save').addEventListener('click',()=>{try{saveLayout(localStorage,snapshotKey,scene,catalog);const saved=flushAutosave(true);notice(saved?'已保存手动快照；之后的调整继续自动保存。':'手动快照已保存，但自动保存失败，请导出 JSON 备份。',!saved);}catch(error){saveStatus('保存失败，请导出 JSON 备份。',true);notice(`保存失败：${String(error)}`,true);}});
  $('#restore').addEventListener('click',()=>{try{const saved=localStorage.getItem(snapshotKey);if(!saved)throw new Error('没有已保存的手动快照');scene=restoreLayout(saved,projectBase,catalog).scene;render();changed();notice('已恢复手动快照中的布局和灯光，工程基准保持最新。');}catch(error){notice(`恢复失败，当前数据保持不变：${String(error)}`,true);}});
  $('#export').addEventListener('click',()=>download(`room-layout-r${scene.revision}.json`,exportScene(scene)));
  $('#import-button').addEventListener('click',()=>$<HTMLInputElement>('#import').click());
  $('#import').addEventListener('change',async event=>{const input=event.target as HTMLInputElement,file=input.files?.[0];if(!file)return;try{if(file.size>10*1024*1024)throw new Error('JSON 超过 10 MB');scene=restoreLayout(await file.text(),projectBase,catalog).scene;render();changed();notice('已导入布局与灯光，并将自动保存；工程基准保持最新。');}catch(error){notice(`导入失败，当前数据保持不变：${String(error)}`,true);input.value='';}});
  for(const button of document.querySelectorAll<HTMLButtonElement>('.photo-card'))button.addEventListener('click',()=>{const source=catalog.sources.find(s=>s.id===button.dataset.source)!;$<HTMLImageElement>('#reference-preview').src='/'+source.thumbnailPath;$('#reference-title').textContent=source.id;$('#reference-path').textContent=source.path;$<HTMLDialogElement>('#reference-dialog').showModal();});
  $('#show-all-photos').addEventListener('click',()=>{document.querySelectorAll<HTMLElement>('.extra-photo').forEach(p=>p.hidden=false);$('#show-all-photos').remove();});
  $('#diagnostics').addEventListener('click',()=>$<HTMLDialogElement>('#diagnostics-dialog').showModal());
  $('#references').addEventListener('click',()=>$<HTMLDialogElement>('#library-dialog').showModal());
  $('#cycles').addEventListener('click',()=>$<HTMLDialogElement>('#cycles-dialog').showModal());
  document.querySelectorAll<HTMLButtonElement>('.close-dialog').forEach(button=>button.addEventListener('click',()=>button.closest('dialog')!.close()));
  void fetch('/generated/reference-availability.json').then(r=>r.ok?r.json():null).then((availability:{sourceIds:string[]}|null)=>{
    if(ticket!==generation||!availability)return;
    const available=new Set(availability.sourceIds);$<HTMLButtonElement>('#references').disabled=available.size===0;
    if(!available.size)$('#references').setAttribute('title','参考照片仅保存在本地，此工程包未包含预览');
    document.querySelectorAll<HTMLButtonElement>('.photo-card').forEach(card=>{if(!available.has(card.dataset.source!))card.remove();});
  }).catch(()=>{});
  void startRenderer(ticket);
}
try{
  const errors=validateCatalog(catalog);if(errors.length)throw new Error(errors.join('\n'));assertScene(rawScene,catalog);let base=structuredClone(rawScene) as Scene;
  if(!new URLSearchParams(location.search).has('collections-off')){try{const response=await fetch(collectionPrefix+'manifest');if(response.ok){const pack=await response.json() as CollectionManifest;base=mergeCollections(base,pack,catalog);collections=pack;}else if(response.status!==404)console.warn('本机周边包暂不可用',response.status);}catch(error){console.warn('保留主体模型，周边包未加载',error);}}
  projectBase=structuredClone(base);scene=structuredClone(base);
  let hasBrowserSave=false,browserSavedAt:number|null=null;let startup='位置、旋转和灯光调整会自动保存，下次打开自动恢复。';
  try{const saved=loadSavedLayout(localStorage,base,catalog);scene=saved.scene;hasBrowserSave=saved.restored;browserSavedAt=saved.savedAt;if(saved.restored)startup='已自动恢复上次保存的位置、旋转和灯光。'+(saved.skipped?'已忽略'+saved.skipped+'个已移除目标的旧调整。':'');if(saved.errors.length){startup+=' 部分存档无法读取，原记录保留；请检查浏览器存储或导入 JSON。';saveStatus('存档读取异常，请检查或导入 JSON。',true);}}
  catch(error){startup='浏览器存储不可用，调整后请导出 JSON 备份。';saveStatus(startup,true);}
  refreshCollectionDefaults();render();notice(startup,saveError);
  localSync=startLocalSync({getScene:()=>scene,catalog,hasBrowserSave,browserSavedAt,status:syncStatus,apply:w=>{
    scene.workspace=w;refreshCollectionDefaults();revised();view?.update(w);renderLightControls();renderGroupControls();
    if(selectedId){const pose=w.objectPoses.find(o=>o.objectId===selectedId)?.pose??scene.objects.find(o=>o.id===selectedId)?.pose.value;if(pose)syncInspectorPose(selectedId,pose);}
    dirty=true;flushAutosave();
  }});
}catch(error){app.textContent=`工程数据校验失败：${String(error)}`;}
window.addEventListener('pagehide',()=>{flushAutosave();view?.dispose();});
document.addEventListener('visibilitychange',()=>{if(document.hidden)flushAutosave();});





if(import.meta.hot)import.meta.hot.dispose(()=>{flushAutosave();localSync?.dispose();});
