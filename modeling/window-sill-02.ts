import {readFile,writeFile,mkdir,copyFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {getBounds} from '@gltf-transform/functions';
import type {Scene,ReferenceCatalog,Pose} from '../src/domain/types';
const io=new NodeIO(),archive='data/archive/v6-sill01',configPath='modeling/window-sill-02.json';
const hash=async(path:string)=>createHash('sha256').update(await readFile(path)).digest('hex');
const object=(scene:Scene,id:string)=>scene.objects.find(o=>o.id===id)!;
const load=async(scene:Scene,id:string)=>io.read(scene.assets.find(a=>a.id===object(scene,id).assetId)!.path);
if(process.argv[2]==='prepare'){
 await mkdir(archive,{recursive:true});
 try{await access(archive+'/scene.json');}catch{await copyFile('data/scene.json',archive+'/scene.json');await copyFile('data/runtime/manifest.json',archive+'/runtime-manifest.json');}
 const scene=JSON.parse(await readFile(archive+'/scene.json','utf8')) as Scene;
 for(const a of scene.assets)if(await hash(a.path)!==a.sha256)throw Error('Delivered V6 asset changed: '+a.path);
 const workspace=JSON.parse(await readFile('data/local/workspace.json','utf8')).workspace;
 const pose=(id:string):Pose=>workspace.objectPoses.find((o:{objectId:string})=>o.objectId===id)?.pose??object(scene,id).pose.value!;
 const worldBounds=async(id:string)=>{const d=await load(scene,id),s=d.getRoot().listScenes()[0],p=pose(id),n=d.createNode().setTranslation(p.positionM).setRotation(p.quaternionXyzw);for(const c of [...s.listChildren()])n.addChild(c);s.addChild(n);return getBounds(s);};
 const cart=await worldBounds('object.trolley'),desk=await worldBounds('object.desk'),window=await load(scene,'object.window-blinds');
 const sill=window.getRoot().listMeshes().flatMap(m=>m.listPrimitives()).filter(p=>p.getMaterial()?.getName()==='material.window-charcoal.v6');
 const vertices=sill.flatMap(p=>{const a=p.getAttribute('POSITION')!;return Array.from({length:a.getCount()},(_,i)=>a.getElement(i,[] as number[]));});
 const min=Math.min(...vertices.map(v=>v[1])),max=Math.max(...vertices.map(v=>v[1])),gap=.01,delta=cart.max[1]+gap-pose('object.window-blinds').positionM[1]-min;
 if(delta>=0||cart.max[1]+gap+(max-min)>=desk.max[1])throw Error('Sill must move down and remain below the desk');
 const source='data/raw/2026-12-04/window-sill-correction-03.txt',catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog,bytes=await readFile(source),sha256=await hash(source),sourceId='ref.'+sha256;
 if(!catalog.sources.some(s=>s.id===sourceId))catalog.sources.push({id:sourceId,kind:'document',path:source,sha256,bytes:bytes.length,mimeType:'text/plain',widthPx:null,heightPx:null,orientation:null,thumbnailPath:null,ingestedAt:new Date().toISOString(),capturedAt:null,batchId:'2026-12-04-sill02',lightingState:null,reviewStatus:'reviewed',notes:'最新用户要求：窄窗棱降低到推车最高点上方，且低于桌面；缝隙为视觉估计。'});
 await writeFile('data/references/index.json',JSON.stringify(catalog,null,2)+'\n');
 const cfg={sourceId,deltaYM:delta,gapM:gap,uncertaintyM:.01,cartTopM:cart.max[1],deskTopM:desk.max[1],sillBottomM:cart.max[1]+gap,sillTopM:cart.max[1]+gap+max-min,notes:'Estimated visual fit using current synchronized placement, not a physical measurement. Only the existing sill translates; no white window geometry or user root poses change.'};
 await writeFile(configPath,JSON.stringify(cfg,null,2)+'\n');console.log(cfg);
}else{
 const scene=JSON.parse(await readFile(archive+'/scene.json','utf8')) as Scene,cfg=JSON.parse(await readFile(configPath,'utf8')),window=object(scene,'object.window-blinds'),oldMeshId=window.assetId!,doc=await load(scene,window.id);
 // Copy only the dark sill's position accessors. White geometry, indices, normals and UVs are unchanged.
 for(const m of doc.getRoot().listMeshes())for(const p of m.listPrimitives())if(p.getMaterial()?.getName()==='material.window-charcoal.v6'){
  const a=p.getAttribute('POSITION')!.clone(),values=new Float32Array(a.getArray()!);for(let i=1;i<values.length;i+=3)values[i]+=cfg.deltaYM;a.setArray(values);p.setAttribute('POSITION',a);
 }
 await mkdir('assets/runtime/v6/sill02',{recursive:true});const runtime='assets/runtime/v6/sill02/window-blinds.glb';await io.write(runtime,doc);
 const newAssets=[{id:'asset.window-blinds.source.v6-sill02',path:'assets/source/v6/sill02/window-blinds.blend',kind:'editable-model' as const,derivedFrom:['asset.window-blinds.source.v6',oldMeshId]},{id:'asset.window-blinds.mesh.v6-sill02',path:runtime,kind:'mesh' as const,derivedFrom:['asset.window-blinds.source.v6-sill02']},{id:'asset.room-full.source.v6-sill02',path:'assets/source/v6/sill02/room-v6-sill02.blend',kind:'editable-model' as const,derivedFrom:['asset.room-full.source.v6','asset.window-blinds.source.v6-sill02']}];
 for(const a of newAssets)scene.assets.push({...a,label:a.id,sha256:await hash(a.path),sourceIds:[cfg.sourceId],license:'Project-authored geometry',notes:'Only existing black sill translated downward; all previously delivered assets and root poses preserved.'});
 window.assetId=newAssets[1].id;const b=getBounds(doc.getRoot().listScenes()[0]);window.dimensionsM={...window.dimensionsM,value:b.max.map((v,i)=>v-b.min[i]) as [number,number,number],sourceIds:[...window.dimensionsM.sourceIds,cfg.sourceId],method:'sill-only-lowering-and-derived-glb-bounds',notes:window.dimensionsM.notes+' 2026-12-04仅窄窗棱降低；下沿约在推车顶上1cm，间隙估计误差约1cm，非实测。'};window.notes+=' 2026-12-04最新要求覆盖此前窗棱高度不变：仅黑色窄窗棱下降约'+(-cfg.deltaYM*100).toFixed(2)+'cm，窗框/百叶/对象根位姿不变，无新板带或踢脚线。';
 scene.revision++;scene.updatedAt=new Date().toISOString();await writeFile('data/scene.json',JSON.stringify(scene,null,2)+'\n');
}
