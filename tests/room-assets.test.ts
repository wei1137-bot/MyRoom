import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Box3,Matrix4,Quaternion,Vector3} from 'three';
import {fixtureLightPose,spotCandela} from '../src/render/lighting';
import {validateScene} from '../src/domain/validate';
import {exportScene,importScene} from '../src/domain/state';
import {insideFootprint} from '../src/domain/geometry';
import type {Scene,ReferenceCatalog} from '../src/domain/types';

const scene=JSON.parse(await readFile('data/scene.json','utf8')) as Scene;
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
function parseGlb(bytes:Buffer){assert.equal(bytes.readUInt32LE(0),0x46546c67);assert.equal(bytes.readUInt32LE(4),2);assert.equal(bytes.readUInt32LE(8),bytes.length);const length=bytes.readUInt32LE(12);return JSON.parse(bytes.subarray(20,20+length).toString('utf8'));}
function boundsOf(gltf:any):Box3 {
  const bounds=new Box3();
  const visit=(index:number,parent:Matrix4)=>{
    const node=gltf.nodes[index],local=node.matrix?new Matrix4().fromArray(node.matrix):new Matrix4().compose(new Vector3().fromArray(node.translation??[0,0,0]),new Quaternion().fromArray(node.rotation??[0,0,0,1]),new Vector3().fromArray(node.scale??[1,1,1]));const world=parent.clone().multiply(local);
    if(node.mesh!==undefined)for(const primitive of gltf.meshes[node.mesh].primitives){const accessor=gltf.accessors[primitive.attributes.POSITION];assert.ok(accessor.min&&accessor.max);for(let bits=0;bits<8;bits++){const point=new Vector3(...[0,1,2].map(axis=>bits&(1<<axis)?accessor.max[axis]:accessor.min[axis]) as [number,number,number]).applyMatrix4(world);bounds.expandByPoint(point);}}
    for(const child of node.children??[])visit(child,world);
  };
  for(const node of gltf.scenes[gltf.scene??0].nodes)visit(node,new Matrix4());return bounds;
}
test('first room is a traceable draft and every modeled object has independent editable and GLB assets',()=>{
  assert.deepEqual(validateScene(scene,catalog),[]);assert.ok(scene.objects.length>=40);assert.equal(scene.room.widthM.status,'estimated');assert.equal(scene.coordinateSystem.origin.status,'estimated');
  for(const object of scene.objects){assert.notEqual(object.modelingStatus,'accepted');assert.equal(object.pose.status,'estimated');const mesh=scene.assets.find(a=>a.id===object.assetId);assert.equal(mesh?.kind,'mesh');assert.equal(mesh?.derivedFrom.length,1);assert.equal(scene.assets.find(a=>a.id===mesh!.derivedFrom[0])?.kind,'editable-model');}
});
test('runtime assets are self-contained glTF 2.0 files and preserve physical sizes after actual node transforms',async()=>{
  const known:Record<string,number[]>={'object.desk':[1.397,.75,.7112],'object.mattress':[1.5,.23,2],'object.black-shelf':[.299974,1.65989,.48006],'object.clear-shelf':[.39878,.6096,.29972],'object.speaker-north':[.178,.335,.220],'object.speaker-south':[.178,.335,.220],'object.piano':[1.307,.122,.332],'object.halo2':[.50,.109,.143],'object.white-cabinet-near':[.50,.80,.30],'object.trolley':[.38,.61,.28]};
  for(const object of scene.objects){const mesh=scene.assets.find(a=>a.id===object.assetId)!;const gltf=parseGlb(await readFile(mesh.path));assert.equal(gltf.asset.version,'2.0');for(const image of gltf.images??[])assert.equal(image.uri,undefined,`${object.id} must not rely on an external image path`);for(const buffer of gltf.buffers)assert.equal(buffer.uri,undefined);const bounds=boundsOf(gltf);assert.ok(!bounds.isEmpty());
    if(known[object.id]){const size=bounds.getSize(new Vector3()).toArray();for(let axis=0;axis<3;axis++)assert.ok(Math.abs(size[axis]-known[object.id][axis])<.004,`${object.id} axis ${axis}: ${size[axis]} vs ${known[object.id][axis]}`);}
  }
});
test('scenario edits round trip without changing the recorded physical poses or baseline lamp state',()=>{
  const candidate=structuredClone(scene),object=candidate.objects.find(o=>o.id==='object.desk')!,base=structuredClone(object.pose),light=structuredClone(candidate.lights[0].enabled);
  candidate.workspace={objectPoses:[{objectId:object.id,pose:{positionM:[1,0,1],quaternionXyzw:[0,0,0,1]}}],lightOverrides:[{lightId:candidate.lights[0].id,enabled:false,multiplier:.3,colorTemperatureK:2700}]};
  const restored=importScene(exportScene(candidate),catalog);assert.deepEqual(restored.objects.find(o=>o.id===object.id)!.pose,base);assert.deepEqual(restored.lights[0].enabled,light);assert.equal(restored.workspace?.lightOverrides[0].enabled,false);
});
test('scenario targets and rotations still obey scene integrity checks',()=>{
  const candidate=structuredClone(scene);candidate.workspace={objectPoses:[{objectId:'object.nonexistent',pose:{positionM:[0,0,0],quaternionXyzw:[0,0,0,2]}}],lightOverrides:[]};const errors=validateScene(candidate,catalog).join();assert.match(errors,/悬空引用/);assert.match(errors,/四元数/);
});
test('moving and rotating a fixture carries its light by the same rigid transform',()=>{
  const base={positionM:[1,0,0] as [number,number,number],quaternionXyzw:[0,0,0,1] as [number,number,number,number]},light={positionM:[1,1,.2] as [number,number,number],quaternionXyzw:[0,0,0,1] as [number,number,number,number]};
  const current=new Matrix4().compose(new Vector3(2,0,1),new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI/2),new Vector3(1,1,1));const moved=fixtureLightPose(light,base,current);
  assert.ok(new Vector3().fromArray(moved.positionM).distanceTo(new Vector3(2.2,1,1))<1e-8);assert.ok(Math.abs(moved.quaternionXyzw[1]-Math.SQRT1_2)<1e-8);
});
test('a fixed luminous flux produces higher on-axis intensity when narrowed',()=>{assert.ok(spotCandela(1000,Math.PI/3)>spotCandela(1000,Math.PI/2));assert.equal(spotCandela(0,1),0);assert.throws(()=>spotCandela(1,0));assert.throws(()=>spotCandela(-1,1));});
test('latest user room dimensions constrain the non-rectangular footprint without pretending the derived length was measured',()=>{
  assert.equal(scene.room.widthM.value,140*.0254);assert.equal(scene.room.widthM.status,'estimated');assert.match(scene.room.depthM.method,/derived/);
  const outline=scene.room.outlineXZ!.value!;assert.ok(insideFootprint(.5,3.6,outline));assert.ok(!insideFootprint(2,3.6,outline));assert.ok(insideFootprint(2,3,outline));
  assert.ok(Math.abs(outline[4][1]-outline[3][1]-20*.0254)<1e-8);
  assert.equal(scene.measurements.find(m=>m.id==='measurement.bed-door-clearance')!.reading.value,46*.0254);
  assert.ok(Math.abs(scene.measurements.find(m=>m.id==='measurement.door-entry.casing-width')!.reading.value!-41*.0254)<1e-8);
});
test('a snapshot cannot silently load a different binary model version',()=>{
  const candidate=structuredClone(scene);candidate.assets.find(a=>a.kind==='mesh')!.sha256='0'.repeat(64);
  assert.throws(()=>importScene(exportScene(candidate),catalog,scene.assets),/模型版本/);
  assert.deepEqual(importScene(exportScene(scene),catalog,scene.assets),scene);
});
