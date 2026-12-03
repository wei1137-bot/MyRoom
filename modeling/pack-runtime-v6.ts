import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Document,NodeIO,PropertyType} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {mergeDocuments,unpartition,dedup,meshopt,textureCompress,getBounds} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';
import {bakeInputSignature} from '../src/render/bake-state';
import type {Scene} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/scene.json','utf8')) as Scene;
await MeshoptEncoder.ready;await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const doc=new Document(),assembled=doc.createScene('Room V6 runtime');
for(const object of scene.objects){
 const asset=scene.assets.find(a=>a.id===object.assetId)!;const source=await io.read(asset.path),sourceScene=source.getRoot().getDefaultScene()??source.getRoot().listScenes()[0];
 const map=mergeDocuments(doc,source),imported=map.get(sourceScene)! as typeof assembled;
 const root=doc.createNode(object.id).setExtras({entityId:object.id,modelingStatus:object.modelingStatus}).setTranslation(object.pose.value!.positionM).setRotation(object.pose.value!.quaternionXyzw);assembled.addChild(root);
 for(const child of [...imported.listChildren()])root.addChild(child);imported.dispose();
}
doc.getRoot().setDefaultScene(assembled);await doc.transform(unpartition());
const triangleCount=()=>doc.getRoot().listMeshes().reduce((sum,m)=>sum+m.listPrimitives().reduce((s,p)=>s+(p.getIndices()?.getCount()??p.getAttribute('POSITION')!.getCount())/3,0),0);
const triangles=triangleCount(),bounds=new Map(assembled.listChildren().map(n=>[n.getName(),getBounds(n)]));
await doc.transform(dedup({propertyTypes:[PropertyType.ACCESSOR,PropertyType.TEXTURE]}),textureCompress({encoder:sharp,targetFormat:'webp',lossless:true}),meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:16}));
if(triangleCount()!==triangles)throw new Error('Runtime pack changed triangle count');
const sill02=scene.assets.some(a=>a.id==='asset.room-full.source.v6-sill02');
const details03=scene.assets.some(a=>a.id==='asset.room-full.source.v6-details03');
const mouse04=scene.assets.some(a=>a.id==='asset.room-full.source.v6-mouse04');
const path=mouse04?'assets/runtime/v6/mouse04/room.glb':details03?'assets/runtime/v6/details03/room.glb':sill02?'assets/runtime/v6/sill02/room.glb':'assets/runtime/v6/room.glb';await mkdir(path.slice(0,path.lastIndexOf('/')),{recursive:true});await io.write(path,doc);const decoded=await io.read(path);let maxBoundsErrorM=0;
for(const node of decoded.getRoot().listScenes()[0].listChildren()){const before=bounds.get(node.getName())!,after=getBounds(node);for(const key of ['min','max'] as const)for(let i=0;i<3;i++)maxBoundsErrorM=Math.max(maxBoundsErrorM,Math.abs(before[key][i]-after[key][i]));}
if(maxBoundsErrorM>.001)throw new Error('Compression exceeds 1mm bbox tolerance');
const asset=async(path:string)=>({path,bytes:(await stat(path)).size,sha256:createHash('sha256').update(await readFile(path)).digest('hex')});
const manifest={version:1,modelVersion:'v6',inputSignature:bakeInputSignature(scene),mesh:await asset(path),geometry:{objects:scene.objects.length,triangles,maxBoundsErrorM},sources:await Promise.all((mouse04?['assets/source/v6/mouse04/room-v6-mouse04.blend','modeling/build_mouse04.py','modeling/build_room.py','modeling/mouse04.ts','modeling/mouse04-layout.json','modeling/mouse04-prepared.json','modeling/pack-runtime-v6.ts']:details03?['assets/source/v6/details03/room-v6-details03.blend','modeling/build_details03.py','modeling/build_room.py','modeling/details03.ts','modeling/details03-layout.json','modeling/details03-prepared.json','modeling/pack-runtime-v6.ts']:sill02?['assets/source/v6/sill02/room-v6-sill02.blend','modeling/lower_window_sill.py','modeling/window-sill-02.ts','modeling/window-sill-02.json','modeling/pack-runtime-v6.ts']:['assets/source/v6/room-v6.blend','modeling/prepare-v6.ts','modeling/v6-layout.json','modeling/build_v6.py','modeling/build_room.py','modeling/lightmap_encoding.py','modeling/finalize-v6.ts','modeling/pack-runtime-v6.ts']).map(asset)),notes:'Geometry-only lossless texture/Meshopt derivative. No stale V2 baked illumination; source assets and independent object IDs retained.'};
await mkdir('data/runtime',{recursive:true});await writeFile('data/runtime/manifest.json',JSON.stringify(manifest,null,2)+'\n');await writeFile('artifacts/v6/runtime-pack.json',JSON.stringify(manifest.geometry,null,2)+'\n');
console.log('Current geometry runtime pack ready',manifest.geometry,manifest.mesh.bytes,'bytes');
