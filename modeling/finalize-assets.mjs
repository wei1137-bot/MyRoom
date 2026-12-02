import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';

const scene=JSON.parse(await readFile('modeling/v1-prepared-scene.json','utf8')),manifest=JSON.parse(await readFile('modeling/v1-build-manifest.json','utf8'));
const sha=async p=>createHash('sha256').update(await readFile(p)).digest('hex');
scene.assets=[];
const textureFiles=['carpet-normal.png','wood-normal.png','cloth-normal.png','mesh-normal.png','carpet-albedo.png','wood-albedo.png','cloth-albedo.png','display-content.png'];
const textureId=file=>'asset.texture.'+file.replace('.png','')+'.v1';
const textureSources=[...new Set(scene.materials.flatMap(m=>m.baseColorLinear.sourceIds))];
for(const file of textureFiles){const texturePath='assets/source/textures-v1/'+file;scene.assets.push({id:textureId(file),label:file,kind:'texture',path:texturePath,sha256:await sha(texturePath),sourceIds:textureSources,derivedFrom:[],license:file==='display-content.png'?'User-provided photographic reference; retained locally; underlying artwork rights not asserted':'Project-authored procedural material detail',notes:file==='display-content.png'?'Self-emitted screen content only; see assets/source/textures-v1/provenance.json.':'No room lighting or directional shadows baked into this texture. Material microstructure remains an estimate.'});}
const details={'carpet':'carpet','desk-wood':'wood','fabric-white':'cloth','fabric-gray':'cloth','black-mesh':'mesh','speaker-cloth':'mesh'};
for(const material of scene.materials){const key=material.id.split('.').slice(1).join('.'),detail=details[key];material.textureAssetIds=detail?[textureId(detail+'-normal.png')]:[];if(['carpet','desk-wood','fabric-white'].includes(key))material.textureAssetIds.push(textureId(detail+'-albedo.png'));}
for(const generated of manifest.objects){
  const object=scene.objects.find(o=>o.id===generated.id);if(!object)throw new Error('Missing metadata for '+generated.id);
  const key=generated.id.replace('object.',''),sourceId=`asset.${key}.source.v1`,meshId=`asset.${key}.mesh.v1`;
  const sourceIds=[...new Set([...object.pose.sourceIds,...object.dimensionsM.sourceIds])];
  const textureDependencies=[...new Set(generated.materials.flatMap(name=>scene.materials.find(m=>m.id===name)?.textureAssetIds??(name.startsWith('emit.monitor')||name.startsWith('emit.laptop')?[textureId('display-content.png')]:[])))];
  scene.assets.push({id:sourceId,label:object.label+' · editable Blender collection',kind:'editable-model',path:generated.source,sha256:await sha(generated.source),sourceIds,derivedFrom:textureDependencies,license:'Project-authored geometry; user references retained locally',notes:'由 modeling/build_room.py 和 v1-layout.json 可重建；本文件保存独立可编辑组件。'});
  scene.assets.push({id:meshId,label:object.label+' · runtime GLB',kind:'mesh',path:generated.runtime,sha256:await sha(generated.runtime),sourceIds,derivedFrom:[sourceId],license:'Project-authored geometry; display-content texture from user-provided photo',notes:'Meters, Y-up, unit scale; material groups merged only in runtime asset. Source keeps components and modifiers.'});
  object.assetId=meshId;
}
scene.assets.push({id:'asset.room-full.source.v1',label:'完整可编辑房间场景',kind:'editable-model',path:'assets/source/v1/room-v1.blend',sha256:await sha('assets/source/v1/room-v1.blend'),sourceIds:[...new Set(scene.objects.flatMap(o=>o.pose.sourceIds))],derivedFrom:manifest.objects.map(o=>'asset.'+o.id.replace('object.','')+'.source.v1'),license:'Project-authored source scene',notes:'包括独立物体、灯光、相机和可编辑材质；第一版布局/光度未标定。'});
scene.updatedAt=new Date().toISOString();
await writeFile('data/scene.json',JSON.stringify(scene,null,2)+'\n');
console.log(`Registered ${scene.assets.length} source/runtime assets with SHA-256.`);
