import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {getBounds} from '@gltf-transform/functions';
import type {Scene} from '../src/domain/types';
const scene=JSON.parse(await readFile('modeling/v6-prepared-scene.json','utf8')) as Scene,config=JSON.parse(await readFile('modeling/v6-layout.json','utf8')),manifest=JSON.parse(await readFile('modeling/v6-build-manifest.json','utf8'));
const hash=async(p:string)=>createHash('sha256').update(await readFile(p)).digest('hex');
for(const asset of scene.assets)if(await hash(asset.path)!==asset.sha256)throw Error('Delivered asset changed '+asset.path);
const io=new NodeIO();
for(const item of manifest.objects){
 const doc=await io.read(item.runtime);for(const m of doc.getRoot().listMaterials())if(m.getName()===config.materials.mesh)m.setAlphaMode('MASK').setAlphaCutoff(.4).setDoubleSided(true);
 await io.write(item.runtime,doc);
 const key=item.id.slice(7),object=scene.objects.find(o=>o.id===item.id)!,sourceId=`asset.${key}.source.v6`,meshId=`asset.${key}.mesh.v6`;
 const sourceIds=[...new Set([...config.sourceIds,...object.pose.sourceIds,...object.dimensionsM.sourceIds,...object.materialIds.flatMap(id=>scene.materials.find(m=>m.id===id)!.baseColorLinear.sourceIds)])];
 scene.assets.push({id:sourceId,label:object.label+' · editable V6',kind:'editable-model',path:item.source,sha256:await hash(item.source),sourceIds,derivedFrom:item.id==='object.footstool'?[]:['asset.room-full.source.v5'],license:'Project-authored geometry',notes:'Localized V6 correction; earlier assets and stable object roots preserved.'},{id:meshId,label:object.label+' · GLB V6',kind:'mesh',path:item.runtime,sha256:await hash(item.runtime),sourceIds,derivedFrom:[sourceId],license:'Project-authored geometry',notes:'Metric Y-up. Mesh seat/back/headrest use fine RGBA weave alpha mask; no room illumination in material images.'});object.assetId=meshId;
 // Recolor-only trolley keeps its confirmed physical dimensions and their provenance.
 if(item.id!=='object.trolley'){const bounds=getBounds(doc.getRoot().listScenes()[0]);object.dimensionsM={...object.dimensionsM,value:bounds.max.map((v,i)=>v-bounds.min[i]) as [number,number,number],status:'estimated',uncertainty:object.dimensionsM.uncertainty??{absolute:.03,unit:'m'},method:'user-correction-and-derived-glb-bounds-v6',sourceIds,notes:object.dimensionsM.notes+' V6实际GLB外包；并非现场实测。'};}
}
const texture='assets/source/v6/dexley-weave.png';scene.assets.push({id:'asset.texture.dexley-weave.v6',label:'Dexley细织网布RGBA',kind:'texture',path:texture,sha256:await hash(texture),sourceIds:config.sourceIds,derivedFrom:['asset.chair.source.v6'],license:'Project-authored procedural texture',notes:'Neutral fiber color + repeated cutout weave. No photographed shadows.'});scene.materials.find(m=>m.id===config.materials.mesh)!.textureAssetIds.push('asset.texture.dexley-weave.v6');
const full='assets/source/v6/room-v6.blend';scene.assets.push({id:'asset.room-full.source.v6',label:'完整可编辑房间 · V6',kind:'editable-model',path:full,sha256:await hash(full),sourceIds:config.sourceIds,derivedFrom:['asset.room-full.source.v5',...manifest.objects.map((o:{id:string})=>'asset.'+o.id.slice(7)+'.source.v6')],license:'Project-authored geometry',notes:'AM400G arm, Dexley chair, confirmed footstool and localized dark materials. Existing root poses unchanged.'});
await writeFile('data/scene.json',JSON.stringify(scene,null,2)+'\n');await writeFile('artifacts/v6/update-report.json',JSON.stringify({objects:scene.objects.length,assets:scene.assets.length,preservedAssetCount:116,changed:config.changedMeshes,newObjects:['object.footstool'],rootPosesChanged:[],oldLighting:'V5 and V2 remain archived; current V6 uses dynamic fallback.'},null,2)+'\n');
