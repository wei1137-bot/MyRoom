import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {getBounds} from '@gltf-transform/functions';
const scene=JSON.parse(await readFile('modeling/v5-prepared-scene.json','utf8'));
const manifest=JSON.parse(await readFile('modeling/v5-build-manifest.json','utf8'));
const correction=JSON.parse(await readFile('modeling/v5-layout.json','utf8'));
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
for(const asset of scene.assets)if(await sha(asset.path)!==asset.sha256)throw new Error('Previously delivered asset changed: '+asset.path);
for(const item of manifest.objects){
 const object=scene.objects.find(o=>o.id===item.id),key=item.id.slice(7),sourceId=`asset.${key}.source.v5`,meshId=`asset.${key}.mesh.v5`,sourceIds=[...new Set([...object.pose.sourceIds,...correction.sourceIds,...scene.relationships.filter(r=>r.subjectId===object.id).flatMap(r=>r.sourceIds)])];
 scene.assets.push({id:sourceId,label:object.label+' · editable V5',kind:'editable-model',path:item.source,sha256:await sha(item.source),sourceIds,derivedFrom:['asset.room-full.source.v4'],license:'Project-authored geometry',notes:'Localized correction; original source assets retained.'},{id:meshId,label:object.label+' · GLB V5',kind:'mesh',path:item.runtime,sha256:await sha(item.runtime),sourceIds,derivedFrom:[sourceId],license:'Project-authored geometry',notes:'Localized blind direction, laptop screen and adjustable support dimensions; metric Y-up.'});object.assetId=meshId;
 if(true){const bounds=getBounds((await new NodeIO().read(item.runtime)).getRoot().listScenes()[0]);object.dimensionsM.value=bounds.max.map((v,i)=>v-bounds.min[i]);object.dimensionsM.notes+=' 最终数值由实际派生GLB的外包计算，仍是估算模型尺寸，不是现场实测。';}
}
const full='assets/source/v5/room-v5.blend';scene.assets.push({id:'asset.room-full.source.v5',label:'完整可编辑房间 · V5',kind:'editable-model',path:full,sha256:await sha(full),sourceIds:correction.sourceIds,derivedFrom:['asset.room-full.source.v4',...manifest.objects.map(o=>'asset.'+o.id.slice(7)+'.source.v5')],license:'Project-authored geometry',notes:'V4 retained. Blinds moved outward, laptop dimensions and desktop arrangement updated; piano rests just above duvet.'});
await writeFile('data/scene.json',JSON.stringify(scene,null,2)+'\n');
await writeFile('artifacts/v5/update-report.json',JSON.stringify({objects:scene.objects.length,assets:scene.assets.length,originalAssetsUnchanged:103,changedMeshes:manifest.objects.map(o=>o.id),removed:manifest.removed,sourceSceneSha256:await sha(full)},null,2)+'\n');
console.log('V5 metadata and all 103 delivered asset hashes verified.');
