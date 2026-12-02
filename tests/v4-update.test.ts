import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {getBounds} from '@gltf-transform/functions';
import {MeshoptDecoder} from 'meshoptimizer';
import {Box3,Matrix4,Quaternion,Vector3} from 'three';
import {bakeInputSignature} from '../src/render/bake-state';
import {fixtureLightPose} from '../src/render/lighting';
import type {Scene} from '../src/domain/types';
const current=JSON.parse(await readFile('data/archive/v4/scene.json','utf8')) as Scene;
const previous=JSON.parse(await readFile('data/archive/v2/scene.json','utf8')) as Scene;
const layout=JSON.parse(await readFile('modeling/v4-layout.json','utf8'));
const object=(id:string)=>current.objects.find(o=>o.id===id)!;
const worldBox=(bounds:{min:number[];max:number[]},id:string)=>{const p=object(id).pose.value!;return new Box3(new Vector3().fromArray(bounds.min),new Vector3().fromArray(bounds.max)).applyMatrix4(new Matrix4().compose(new Vector3().fromArray(p.positionM),new Quaternion().fromArray(p.quaternionXyzw),new Vector3(1,1,1)));};

test('V4 removes the fictitious riser and preserves delivered assets and unrelated object facts',async()=>{
 assert.equal(current.objects.length,42);assert.ok(!object('object.laptop-riser'));
 assert.ok(!current.relationships.some(r=>[r.subjectId,r.objectId].includes('object.laptop-riser')));
 for(const asset of previous.assets)assert.equal(createHash('sha256').update(await readFile(asset.path)).digest('hex'),asset.sha256,asset.path);
 const affected=new Set([...layout.changedPoses,...layout.changedMeshes,layout.removedObjectId]);
 for(const before of previous.objects)if(!affected.has(before.id))assert.deepEqual(object(before.id),before,before.id);
});

test('both upright cupboard width axes parallel the door and openings face the door',()=>{
 const door=object('object.door-entry'),doorWidth=new Vector3(1,0,0).applyQuaternion(new Quaternion().fromArray(door.pose.value!.quaternionXyzw));
 for(const id of ['object.white-cabinet-near','object.white-cabinet']){
  const p=object(id).pose.value!,q=new Quaternion().fromArray(p.quaternionXyzw);
  assert.ok(Math.abs(new Vector3(1,0,0).applyQuaternion(q).dot(doorWidth))>.999999);
  assert.ok(new Vector3(0,1,0).applyQuaternion(q).dot(new Vector3(0,1,0))>.999999);
  const towards=new Vector3().fromArray(door.pose.value!.positionM).sub(new Vector3().fromArray(p.positionM)).setY(0).normalize();
  assert.ok(new Vector3(0,0,1).applyQuaternion(q).dot(towards)>.9);
  assert.equal(object(id).pose.status,'estimated','qualitative orientation confirmation does not confirm absolute position');
 }
 assert.deepEqual(object('object.white-cabinet-near').dimensionsM.value,[.5,.8,.3]);
 assert.deepEqual(object('object.white-cabinet').dimensionsM.value,[.34,1.16,.3]);
});

test('actual GLB bounds put the laptop on the cabinet and retain the nearby clear-shelf contact and desk gap',async()=>{
 const io=new NodeIO();const box=async(id:string)=>worldBox(getBounds((await io.read(current.assets.find(a=>a.id===object(id).assetId)!.path)).getRoot().listScenes()[0]),id);
 const [near,laptop,clear,desk]=await Promise.all(['object.white-cabinet-near','object.laptop','object.clear-shelf','object.desk'].map(box));
 assert.ok(Math.abs(laptop.min.y-near.max.y)<.001,'laptop base rests on 80cm top');
 assert.ok(Math.abs(clear.min.x-near.max.x)<.001,'clear shelf touches the cupboard side after rotation');
 assert.ok(Math.abs(desk.min.z-.015)<.001,'desk right edge near window wall');
 const supportX=Math.min(laptop.max.x,near.max.x)-Math.max(laptop.min.x,near.min.x),supportZ=Math.min(laptop.max.z,near.max.z)-Math.max(laptop.min.z,near.min.z);
 assert.ok(supportX>0&&supportZ>0,'laptop is physically supported, not just vertically aligned');
 assert.ok(Math.abs(object('object.laptop').pose.value!.positionM[2]-object('object.speaker-south').pose.value!.positionM[2])>.30);
 const source=await io.read(current.assets.find(a=>a.id===object('object.white-cabinet-near').assetId)!.path);
 const primitive=source.getRoot().listMeshes().flatMap(m=>m.listPrimitives()).find(p=>p.getMaterial()?.getName()==='material.bookcase-back');assert.ok(primitive,'exterior back has its own brown material');
 const positions=primitive.getAttribute('POSITION')!,skin=new Box3();for(let i=0;i<positions.getCount();i++)skin.expandByPoint(new Vector3().fromArray(positions.getElement(i,[])));
 assert.ok(skin.max.z<-.149,'brown skin belongs on the back, not above the cabinet');assert.ok(skin.max.z-skin.min.z<.001,'thin fibreboard skin, not a 7cm riser');
});

test('device lights follow their corrected anchors without changing output or CCT',()=>{
 for(const [lightId,anchor] of [['light.monitor','object.monitor'],['light.halo-front','object.halo2'],['light.halo-back','object.halo2'],['light.laptop','object.laptop']]){
  const before=previous.lights.find(l=>l.id===lightId)!,after=current.lights.find(l=>l.id===lightId)!,base=previous.objects.find(o=>o.id===anchor)!.pose.value!,p=object(anchor).pose.value!;
  const expected=fixtureLightPose(before.pose.value!,base,new Matrix4().compose(new Vector3().fromArray(p.positionM),new Quaternion().fromArray(p.quaternionXyzw),new Vector3(1,1,1)));
  assert.deepEqual(after.pose.value,expected);assert.deepEqual(after.output,before.output);assert.deepEqual(after.colorTemperatureK,before.colorTemperatureK);
 }
});

test('outside-mounted blinds extend into the room and above the unchanged window frame',async()=>{
 const io=new NodeIO(),old=previous.assets.find(a=>a.id===previous.objects.find(o=>o.id==='object.window-blinds')!.assetId)!,now=current.assets.find(a=>a.id===object('object.window-blinds').assetId)!;
 const a=getBounds((await io.read(old.path)).getRoot().listScenes()[0]),b=getBounds((await io.read(now.path)).getRoot().listScenes()[0]);
 for(let axis=0;axis<3;axis++)assert.ok(Math.abs(a.min[axis]-b.min[axis])<1e-5,'frame and sill lower/rear bounds remain in place');
 assert.ok(b.max[2]-a.max[2]>.075,'blind head/cord project outside the former wall-mounted envelope');
 assert.ok(Math.abs(b.max[1]-a.max[1]-.04)<1e-5,'headrail above the unchanged frame');
 assert.deepEqual(object('object.window-blinds').pose,previous.objects.find(o=>o.id==='object.window-blinds')!.pose);
});

test('the current compressed geometry pack is valid while old V2 light transport stays invalidated',async()=>{
 const manifest=JSON.parse(await readFile('data/archive/v4/runtime-manifest.json','utf8')),bake=JSON.parse(await readFile('data/render-v3/manifest.json','utf8'));
 assert.equal(manifest.inputSignature,bakeInputSignature(current));assert.notEqual(bake.inputSignature,bakeInputSignature(current));assert.equal(bake.inputSignature,bakeInputSignature(previous));
 assert.equal(createHash('sha256').update(await readFile(manifest.mesh.path)).digest('hex'),manifest.mesh.sha256);
 await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder}),doc=await io.read(manifest.mesh.path),roots=doc.getRoot().listScenes()[0].listChildren();
 assert.equal(roots.length,42);assert.ok(!roots.some(n=>n.getExtras().entityId==='object.laptop-riser'));
 assert.ok(doc.getRoot().listMaterials().some(m=>m.getName()==='material.bookcase-back'));
 assert.ok(doc.getRoot().listMaterials().some(m=>m.getName()==='emit.halo-front'));assert.ok(doc.getRoot().listMaterials().some(m=>m.getName()==='emit.halo-back'));
 for(const record of current.objects){const root=roots.find(n=>n.getExtras().entityId===record.id);assert.ok(root,record.id);const original=await io.read(current.assets.find(a=>a.id===record.assetId)!.path),expected=worldBox(getBounds(original.getRoot().listScenes()[0]),record.id),actual=getBounds(root);for(let axis=0;axis<3;axis++){assert.ok(Math.abs(expected.min.getComponent(axis)-actual.min[axis])<.001,record.id);assert.ok(Math.abs(expected.max.getComponent(axis)-actual.max[axis])<.001,record.id);}}
 const triangles=doc.getRoot().listMeshes().reduce((sum,m)=>sum+m.listPrimitives().reduce((s,p)=>s+p.getIndices()!.getCount()/3,0),0);
 assert.equal(triangles,267372,'only the false riser is removed and a 12-triangle back skin added');
});
