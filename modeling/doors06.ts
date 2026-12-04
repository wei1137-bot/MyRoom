import {readFile,writeFile,mkdir,copyFile,access,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {getBounds} from '@gltf-transform/functions';
import type {Scene,ReferenceCatalog} from '../src/domain/types';
const archive='data/archive/v6-mouse04',raw='data/raw/2026-12-04-doors-risers06',sha=async(p:string)=>createHash('sha256').update(await readFile(p)).digest('hex');
if(process.argv[2]==='prepare'){
 await mkdir(archive,{recursive:true});try{await access(archive+'/scene.json');}catch{await copyFile('data/scene.json',archive+'/scene.json');await copyFile('data/runtime/manifest.json',archive+'/runtime-manifest.json');}
 const scene=JSON.parse(await readFile(archive+'/scene.json','utf8')) as Scene,catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog,sourceIds:string[]=[],refs:Record<string,string>={};
 for(const a of scene.assets)if(await sha(a.path)!==a.sha256)throw Error('Historical asset changed '+a.path);
 for(const name of await readdir(raw)){const p=raw+'/'+name,bytes=await readFile(p),hash=await sha(p),id='ref.'+hash,isPhoto=name.endsWith('.jpg'),image=isPhoto||name.endsWith('.png'),meta=image?await sharp(bytes).metadata():null;sourceIds.push(id);refs[name]=id;
 if(!catalog.sources.some(s=>s.id===id)){let thumb:string|null=null;if(isPhoto){thumb='generated/references/'+hash.slice(0,16)+'.webp';await mkdir('public/generated/references',{recursive:true});await sharp(bytes).rotate().resize({width:800,height:800,fit:'inside'}).webp({quality:84}).toFile('public/'+thumb);}
 catalog.sources.push({id,kind:isPhoto?'photo':image?'product':'document',path:p,sha256:hash,bytes:bytes.length,mimeType:isPhoto?'image/jpeg':image?'image/png':'text/plain',widthPx:meta?.width??null,heightPx:meta?.height??null,orientation:meta?.orientation??null,thumbnailPath:thumb,ingestedAt:new Date().toISOString(),capturedAt:null,batchId:'2026-12-04-doors-risers06',lightingState:null,reviewStatus:'reviewed',notes:'用户新增：透明两级增高架/纸盒侧视、标称尺寸及双门拐角距离。原件仅本机。'});}}
 await writeFile('data/references/index.json',JSON.stringify(catalog,null,2)+'\n');
 const cornerX=scene.objects.find(o=>o.id==='object.wall-recess-return')!.pose.value!.positionM[0]+.05,halfFrame=scene.objects.find(o=>o.id==='object.door-entry')!.dimensionsM.value![0]/2;
 const config={sourceIds,refs,source:'assets/source/v6/mouse04/room-v6-mouse04.blend',cornerX,frameHalfWidthM:halfFrame,leftPhoto:{id:'object.door-closet',gapM:4.5*.0254,centerX:cornerX+4.5*.0254+halfFrame},rightPhoto:{id:'object.door-entry',gapM:8*.0254,centerX:cornerX-8*.0254-halfFrame},changedMeshes:['object.wall-entry','object.wall-closet'],runtimePath:'assets/runtime/v6/doors06/room.glb'};
 for(const [side,wallId]of [[config.leftPhoto,'object.wall-closet'],[config.rightPhoto,'object.wall-entry']] as const){const door=scene.objects.find(o=>o.id===side.id)!;door.pose.value!.positionM[0]=side.centerX;door.pose.sourceIds=[...new Set([...door.pose.sourceIds,refs['user-request.txt'],refs['93414b995b237f8fda856748db31a230.jpg']])];door.pose.method='user-reported-frame-edge-clearance-to-visible-perpendicular-return-face';door.pose.notes+=' doors06: 左/右按照片视角，距最靠拐角的外门框边；绝对原点及Z仍估计。';
 scene.measurements.push({id:'measurement.doors06.'+side.id.slice(7),targetId:side.id,property:'outer-frame-edge-clearance-to-return-wall-visible-face',reading:{value:side.gapM,status:'confirmed',sourceIds:[refs['user-request.txt']],uncertainty:null,method:'user-reported-inch-distance-times-0.0254',notes:'用户给定；门框外缘解释按附图，非新增现场仪器测量。'},unit:'m'});
 scene.objects.find(o=>o.id===wallId)!.notes+=' doors06: 仅随对应门位重建开口和原有分段/踢脚线，墙端点/高度不变。';}
 await writeFile('modeling/doors06-layout.json',JSON.stringify(config,null,2)+'\n');await writeFile('modeling/doors06-prepared.json',JSON.stringify(scene,null,2)+'\n');
}else{
 const scene=JSON.parse(await readFile('modeling/doors06-prepared.json','utf8')) as Scene,cfg=JSON.parse(await readFile('modeling/doors06-layout.json','utf8')),io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
 for(const id of cfg.changedMeshes){const o=scene.objects.find(o=>o.id===id)!,key=id.slice(7),src=`assets/source/v6/doors06/${key}.blend`,mesh=`assets/runtime/v6/doors06/${key}.glb`,old=o.assetId!,doc=await io.read(mesh),bounds=getBounds(doc.getRoot().getDefaultScene()??doc.getRoot().listScenes()[0]);
 const sid=`asset.${key}.source.v6-doors06`,mid=`asset.${key}.mesh.v6-doors06`;for(const [aid,p,kind,parents]of [[sid,src,'editable-model',['asset.room-full.source.v6-mouse04',old]],[mid,mesh,'mesh',[sid]]] as const)scene.assets.push({id:aid,label:o.label+' doors06',kind,path:p,sha256:await sha(p),sourceIds:cfg.sourceIds,derivedFrom:[...parents],license:'Project-authored geometry',notes:'新版本门洞，历史资产原字节保留。'});o.assetId=mid;o.dimensionsM.value=bounds.max.map((v,i)=>v-bounds.min[i]) as [number,number,number];}
 const src='assets/source/v6/doors06/room-v6-doors06.blend';scene.assets.push({id:'asset.room-full.source.v6-doors06',label:'V6 双门位置修正完整源',kind:'editable-model',path:src,sha256:await sha(src),sourceIds:cfg.sourceIds,derivedFrom:['asset.room-full.source.v6-mouse04',...cfg.changedMeshes.map((id:string)=>`asset.${id.slice(7)}.source.v6-doors06`)],license:'Project-authored geometry',notes:'只动双门根X及对应门洞，所有其他根/几何/灯光保持。'});
 scene.revision++;scene.updatedAt=new Date().toISOString();await writeFile('data/scene.json',JSON.stringify(scene,null,2)+'\n');
}
