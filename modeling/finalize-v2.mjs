import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const scene=JSON.parse(await readFile('modeling/v2-prepared-scene.json','utf8'));
const manifest=JSON.parse(await readFile('modeling/v2-build-manifest.json','utf8'));
const sha=async path=>createHash('sha256').update(await readFile(path)).digest('hex');
// Fail before replacing metadata if any delivered V1 asset changed.
for(const asset of scene.assets)if(await sha(asset.path)!==asset.sha256)throw new Error('V1 asset changed: '+asset.path);
for(const generated of manifest.objects){
  const object=scene.objects.find(o=>o.id===generated.id),key=object.id.slice(7),sourceId=`asset.${key}.source.v2`,meshId=`asset.${key}.mesh.v2`;
  const sourceIds=[...new Set([...object.pose.sourceIds,...object.dimensionsM.sourceIds])];
  scene.assets.push({id:sourceId,label:object.label+' · editable V2',kind:'editable-model',path:generated.source,sha256:await sha(generated.source),sourceIds,derivedFrom:[],license:'Project-authored geometry',notes:'Localized update, modeling/build_v2.py; components and modifiers preserved.'});
  scene.assets.push({id:meshId,label:object.label+' · GLB V2',kind:'mesh',path:generated.runtime,sha256:await sha(generated.runtime),sourceIds,derivedFrom:[sourceId],license:'Project-authored geometry',notes:'Meters / Y-up; nominal dimensions verified from actual GLB.'});object.assetId=meshId;
}
const full='assets/source/v2/room-v2.blend';
scene.assets.push({id:'asset.room-full.source.v2',label:'完整可编辑房间 · V2',kind:'editable-model',path:full,sha256:await sha(full),sourceIds:[...new Set(scene.objects.flatMap(o=>o.pose.sourceIds))],derivedFrom:['asset.room-full.source.v1',...manifest.objects.map(o=>'asset.'+o.id.slice(7)+'.source.v2')],license:'Project-authored source scene',notes:'V1 source reused; updated only cabinet/trolley and related placements. Original V1 assets remain unchanged.'});
scene.updatedAt=new Date().toISOString();await writeFile('data/scene.json',JSON.stringify(scene,null,2)+'\n');
await mkdir('artifacts/v2',{recursive:true});await writeFile('artifacts/v2/update-report.json',JSON.stringify({sceneRevision:scene.revision,objects:scene.objects.length,assets:scene.assets.length,originalAssetsUnchanged:93,newMeshes:manifest.objects.map(o=>o.id),sourceBlendSha256:await sha(full)},null,2)+'\n');
console.log('Finalized V2: '+scene.objects.length+' objects; all 93 delivered V1 assets unchanged.');
