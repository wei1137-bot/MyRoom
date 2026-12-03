import {readFile,writeFile,mkdir,copyFile,access} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {getBounds} from '@gltf-transform/functions';
import {Color} from 'three';
import type {Scene,ReferenceCatalog,Fact,Vec3} from '../src/domain/types';
const archive='data/archive/v6-sill02',raw='data/raw/2026-12-04-details03/',hash=async(p:string)=>createHash('sha256').update(await readFile(p)).digest('hex');
if(process.argv[2]==='prepare'){
 await mkdir(archive,{recursive:true});try{await access(archive+'/scene.json');}catch{await copyFile('data/scene.json',archive+'/scene.json');await copyFile('data/runtime/manifest.json',archive+'/runtime-manifest.json');}
 const scene=JSON.parse(await readFile(archive+'/scene.json','utf8')) as Scene,catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog,sourceIds:string[]=[];
 for(const asset of scene.assets)if(await hash(asset.path)!==asset.sha256)throw Error('Delivered asset changed '+asset.path);
 for(const name of ['user-request.txt','mesh-chair-issue.png','fabric-chair-before.png','fabric-chair-photo.png','door-gap.png']){const data=await readFile(raw+name),sha256=await hash(raw+name),id='ref.'+sha256,png=name.endsWith('.png'),m=png?await sharp(data).metadata():null;sourceIds.push(id);if(!catalog.sources.some(s=>s.id===id))catalog.sources.push({id,kind:name==='fabric-chair-photo.png'?'photo':'document',path:raw+name,sha256,bytes:data.length,mimeType:png?'image/png':'text/plain',widthPx:m?.width??null,heightPx:m?.height??null,orientation:null,thumbnailPath:null,ingestedAt:new Date().toISOString(),capturedAt:null,batchId:'2026-12-04-details03',lightingState:null,reviewStatus:'reviewed',notes:'用户本轮椅子/门缝修正原件。仅fabric-chair-photo为实拍，其余为模型问题截图。'});}
 await writeFile('data/references/index.json',JSON.stringify(catalog,null,2)+'\n');
 const estimate=<T>(value:T,unit:string,error:number):Fact<T>=>({value,status:'estimated',sourceIds,method:'user-photo-constrained-local-model-details03',uncertainty:{absolute:error,unit},notes:'按用户灰色布椅实拍估计；未采样照片阴影作为颜色。'});
 scene.materials.push({id:'material.fabric-charcoal.details03',label:'灰色座椅细织软包',baseColorLinear:estimate(new Color('#505255').toArray() as Vec3,'linear-reflectance',.05),roughness:estimate(.96,'1',.08),metalness:estimate(0,'1',.02),transmission:estimate(0,'1',.02),ior:estimate(1.5,'1',.08),textureAssetIds:scene.materials.find(m=>m.id==='material.fabric-gray')!.textureAssetIds,notes:'复用原细织法线，不烘焙照片阴影。精确颜色与材料参数未测量。'});
 await writeFile('modeling/details03-prepared.json',JSON.stringify(scene,null,2)+'\n');await writeFile('modeling/details03-layout.json',JSON.stringify({sourceIds,changed:['object.chair','object.piano-chair','object.door-entry','object.door-closet'],source:'assets/source/v6/sill02/room-v6-sill02.blend',fabricMaterial:'material.fabric-charcoal.details03'},null,2)+'\n');
}else{
 const scene=JSON.parse(await readFile('modeling/details03-prepared.json','utf8')) as Scene,cfg=JSON.parse(await readFile('modeling/details03-layout.json','utf8')),io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
 for(const id of cfg.changed as string[]){const key=id.slice(7),o=scene.objects.find(o=>o.id===id)!,old=o.assetId!,source=`assets/source/v6/details03/${key}.blend`,runtime=`assets/runtime/v6/details03/${key}.glb`,sourceId=`asset.${key}.source.v6-details03`,meshId=`asset.${key}.mesh.v6-details03`,doc=await io.read(runtime);
  for(const m of doc.getRoot().listMaterials())if(m.getName()==='material.dexley-mesh.v6')m.setAlphaMode('MASK').setAlphaCutoff(.4).setDoubleSided(true);await io.write(runtime,doc);
  scene.assets.push({id:sourceId,label:o.label+' · details03可编辑源',kind:'editable-model',path:source,sha256:await hash(source),sourceIds:cfg.sourceIds,derivedFrom:['asset.room-full.source.v6-sill02',old],license:'Project-authored geometry',notes:'局部修正，全部旧交付资产保留。'},{id:meshId,label:o.label+' · details03',kind:'mesh',path:runtime,sha256:await hash(runtime),sourceIds:cfg.sourceIds,derivedFrom:[sourceId],license:'Project-authored geometry',notes:'米/Y-up，仅本对象修改；旧根位姿不动。'});o.assetId=meshId;const b=getBounds(doc.getRoot().listScenes()[0]);o.dimensionsM={...o.dimensionsM,value:b.max.map((v,i)=>v-b.min[i]) as Vec3,status:'estimated',method:'photo-fit-and-derived-glb-bounds-details03',sourceIds:[...o.dimensionsM.sourceIds,...cfg.sourceIds],notes:o.dimensionsM.notes+' details03实际网格外包，非现场实测。'};
  if(id==='object.chair')o.notes+=' details03：三条闭合边框改用真实闭环，删除曲线异常下垂长边，背部与头枕左右对称。';
  else if(id==='object.piano-chair'){o.materialIds=['material.fabric-charcoal.details03','material.black-plastic','material.dark-metal','material.rubber'];o.notes+=' details03按用户布椅照片改为有厚度的圆角坐垫/弧形软包靠背、包边缝线、中央升降柱、五爪带轮底座，无扶手。衣物遮挡下细节和具体型号未知，尺寸/曲率/轮座形式为估计。';}
  else o.notes+=' details03补齐黑色上门框内衬，封闭门叶与上框之间透光条缝，不改变门洞、门叶宽度或门根位姿。';
 }
 const source='assets/source/v6/details03/room-v6-details03.blend';scene.assets.push({id:'asset.room-full.source.v6-details03',label:'V6细节修正完整源',kind:'editable-model',path:source,sha256:await hash(source),sourceIds:cfg.sourceIds,derivedFrom:['asset.room-full.source.v6-sill02',...cfg.changed.map((id:string)=>`asset.${id.slice(7)}.source.v6-details03`)],license:'Project-authored geometry',notes:'保留降低的窗棱与所有原根位姿，只修网椅/布椅/双门顶部内衬。'});scene.revision++;scene.updatedAt=new Date().toISOString();await writeFile('data/scene.json',JSON.stringify(scene,null,2)+'\n');
}
