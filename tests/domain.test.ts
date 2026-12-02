import test from 'node:test';
import assert from 'node:assert/strict';
import initial from './fixtures/m0-scene.json';
import { validateScene } from '../src/domain/validate';
import { exportScene, importScene, replaceObject } from '../src/domain/state';
import type { Fact, Pose, ReferenceCatalog, RoomObject, Scene } from '../src/domain/types';

// Synthetic metadata is confined to tests. It is never an actual room estimate.
const catalog:ReferenceCatalog={schemaVersion:'1.0.0',sources:[{id:'ref.test',kind:'measurement',path:'data/raw/test.json',sha256:'a'.repeat(64),bytes:1,mimeType:'application/json',widthPx:null,heightPx:null,orientation:null,thumbnailPath:null,ingestedAt:'2026-12-02T00:00:00+08:00',capturedAt:null,batchId:null,lightingState:null,reviewStatus:'reviewed',notes:'synthetic test fixture'}]};
const fresh=()=>structuredClone(initial) as Scene;
const unknown=<T>():Fact<T>=>({value:null,status:'unknown',sourceIds:[],uncertainty:null,method:'not-collected',notes:''});
const confirmed=<T>(value:T):Fact<T>=>({value,status:'confirmed',sourceIds:['ref.test'],uncertainty:null,method:'synthetic-test',notes:'synthetic fixture, not real room data'});
const item=(id:string):RoomObject=>({id,label:id,category:'test',pose:unknown<Pose>(),dimensionsM:unknown(),assetId:null,materialIds:[],modelingStatus:'unmodeled',notes:''});

test('M0 contains no fabricated dimensions, objects, lights or assets',()=>{
  const scene=fresh();assert.deepEqual(validateScene(scene,catalog),[]);
  assert.equal(scene.room.widthM.value,null);assert.equal(scene.room.depthM.value,null);assert.equal(scene.room.heightM.value,null);
  assert.deepEqual(scene.objects,[]);assert.deepEqual(scene.lights,[]);assert.deepEqual(scene.assets,[]);
});
test('non-meter scenes and incompatible versions are rejected',()=>{
  const scene=structuredClone(initial) as Record<string,unknown>;scene.units='mm';assert.ok(validateScene(scene,catalog).length);
  scene.units='m';scene.schemaVersion='2.0.0';assert.ok(validateScene(scene,catalog).length);
});
test('unknown status cannot hide a numeric assertion',()=>{const scene=fresh();scene.room.widthM.value=1;assert.match(validateScene(scene,catalog).join(),/unknown/);});
test('known facts need sources and acquisition method',()=>{const scene=fresh();scene.room.widthM={...confirmed(1),sourceIds:[],method:''};assert.match(validateScene(scene,catalog).join(),/来源及获取方法/);});
test('measured and estimated facts need uncertainty',()=>{for(const status of ['measured','estimated'] as const){const scene=fresh();scene.room.widthM={...confirmed(1),status};assert.match(validateScene(scene,catalog).join(),/绝对误差/);}});
test('fabricated source IDs are rejected',()=>{const scene=fresh();scene.room.widthM={...confirmed(1),sourceIds:['ref.missing']};assert.match(validateScene(scene,catalog).join(),/悬空引用/);});
test('negative dimensions and zero dimensions are rejected',()=>{for(const value of [-1,0]){const scene=fresh();scene.room.heightM=confirmed(value);assert.match(validateScene(scene,catalog).join(),/尺寸必须大于零/);}});
test('placing geometry before origin calibration is rejected',()=>{
  const scene=fresh(), object=item('object.test');object.pose=confirmed({positionM:[0,0,0],quaternionXyzw:[0,0,0,1]});scene.objects.push(object);
  assert.match(validateScene(scene,catalog).join(),/坐标原点/);
});
test('non-normalized rotations are rejected after origin calibration',()=>{
  const scene=fresh();scene.coordinateSystem.origin=confirmed('test');const object=item('object.test');object.pose=confirmed({positionM:[0,0,0],quaternionXyzw:[0,0,0,2]});scene.objects.push(object);
  assert.match(validateScene(scene,catalog).join(),/四元数/);
});
test('IDs are globally unique and object references cannot dangle',()=>{
  const scene=fresh();scene.objects=[item('object.test'),item('object.test')];assert.match(validateScene(scene,catalog).join(),/重复 ID/);
  scene.objects=[item('object.test')];scene.objects[0].materialIds=['material.missing'];assert.match(validateScene(scene,catalog).join(),/悬空引用/);
});
test('an unmodeled object cannot be marked accepted',()=>{const scene=fresh();scene.objects=[{...item('object.test'),modelingStatus:'accepted'}];assert.match(validateScene(scene,catalog).join(),/验收物体/);});
test('asset paths and dependency cycles are checked',()=>{
  const scene=fresh();scene.assets=[{id:'asset.a',label:'test',kind:'mesh',path:'assets/../private.glb',sha256:'a'.repeat(64),sourceIds:[],derivedFrom:['asset.b'],license:'test',notes:''},{id:'asset.b',label:'test',kind:'mesh',path:'assets/runtime/test.glb',sha256:'b'.repeat(64),sourceIds:[],derivedFrom:['asset.a'],license:'test',notes:''}];
  const errors=validateScene(scene,catalog).join();assert.match(errors,/相对路径/);assert.match(errors,/循环/);
});
test('JSON round trips without inventing defaults',()=>{const scene=fresh();assert.deepEqual(importScene(exportScene(scene),catalog),scene);});
test('local replacement preserves other entities and original state',()=>{
  const scene=fresh();scene.objects=[item('object.a'),item('object.b')];const original=exportScene(scene), next=replaceObject(scene,{...scene.objects[0],notes:'new evidence'},catalog);
  assert.equal(next.objects[0].notes,'new evidence');assert.deepEqual(next.objects[1],scene.objects[1]);assert.equal(exportScene(scene),original);assert.equal(next.revision,scene.revision+1);
});
test('failed updates and imports leave the caller scene untouched',()=>{
  const scene=fresh();scene.objects=[item('object.a')];const before=exportScene(scene);
  assert.throws(()=>replaceObject(scene,{...scene.objects[0],dimensionsM:confirmed([-1,1,1])},catalog));
  assert.throws(()=>replaceObject(scene,item('object.missing'),catalog));assert.throws(()=>importScene('{broken',catalog));assert.equal(exportScene(scene),before);
});
test('executable or traversing reference paths are rejected',()=>{const bad=structuredClone(catalog);bad.sources[0].path='https://example.com/private.jpg';assert.ok(validateScene(fresh(),bad).length);bad.sources[0].path='../private.jpg';assert.ok(validateScene(fresh(),bad).length);});
