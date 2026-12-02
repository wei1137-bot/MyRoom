import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {MeshoptDecoder} from 'meshoptimizer';
import {getBounds} from '@gltf-transform/functions';
import {Box3,Vector3,Matrix4,Quaternion} from 'three';
import sharp from 'sharp';
import {gunzipSync} from 'node:zlib';
import {DemandLoop} from '../src/render/demand-loop';
import {bakeInputSignature,editedLayoutIds,lightWeights,type LightingManifest} from '../src/render/bake-state';
import {qualityPolicy} from '../src/render/quality';
import type {Scene} from '../src/domain/types';
// V3 light bases are archived transport for the unchanged V2 geometry.
const scene=JSON.parse(await readFile('data/archive/v2/scene.json','utf8')) as Scene;
const manifest=JSON.parse(await readFile('data/render-v3/manifest.json','utf8')) as LightingManifest;

test('a settled demand loop has no queued frame; bursts coalesce; disposal cancels callbacks',()=>{
  let next=0,draws=0;const callbacks=new Map<number,FrameRequestCallback>();
  const loop=new DemandLoop(()=>draws++,cb=>{callbacks.set(++next,cb);return next;},id=>{callbacks.delete(id);});
  for(let i=0;i<100;i++)loop.invalidate();assert.equal(callbacks.size,1);
  const [id,cb]=[...callbacks][0];callbacks.delete(id);cb(0);assert.equal(draws,1);assert.equal(callbacks.size,0);assert.equal(loop.pending,false);
  loop.invalidate();loop.flush();assert.equal(draws,2);assert.equal(callbacks.size,0);
  loop.invalidate();loop.dispose();assert.equal(callbacks.size,0);loop.invalidate();assert.equal(callbacks.size,0);
});

test('bake validity separates editable light weights from changes to transport and layout',()=>{
  assert.equal(bakeInputSignature(scene),manifest.inputSignature);
  const candidate=structuredClone(scene);candidate.lights[0].enabled.value=false;candidate.lights[0].colorTemperatureK.value=2700;
  assert.equal(bakeInputSignature(candidate),manifest.inputSignature);
  candidate.lights[0].output.value!.value*=2;assert.notEqual(bakeInputSignature(candidate),manifest.inputSignature);
  const base=scene.objects.find(o=>o.id==='object.chair')!.pose.value!,equivalent=structuredClone(base);equivalent.quaternionXyzw=equivalent.quaternionXyzw.map(v=>-v) as typeof equivalent.quaternionXyzw;
  assert.deepEqual(editedLayoutIds(scene,{objectPoses:[{objectId:'object.chair',pose:equivalent}],lightOverrides:[]}),[]);
  equivalent.positionM[0]+=.01;assert.deepEqual(editedLayoutIds(scene,{objectPoses:[{objectId:'object.chair',pose:equivalent}],lightOverrides:[]}),['object.chair']);
});

test('the default scheduler calls native-style callbacks without a class receiver',()=>{
  const oldRequest=globalThis.requestAnimationFrame,oldCancel=globalThis.cancelAnimationFrame;
  try{
    globalThis.requestAnimationFrame=function(callback){assert.equal(this,undefined);return 42;};
    globalThis.cancelAnimationFrame=function(id){assert.equal(this,undefined);assert.equal(id,42);};
    const loop=new DemandLoop(()=>{});loop.invalidate();assert.equal(loop.pending,true);loop.dispose();assert.equal(loop.pending,false);
  }finally{globalThis.requestAnimationFrame=oldRequest;globalThis.cancelAnimationFrame=oldCancel;}
});

test('per-light RGB controls remain independent and black when all lights are disabled',()=>{
  const ids=scene.lights.map(l=>l.id),empty={objectPoses:[],lightOverrides:scene.lights.map(l=>({lightId:l.id,enabled:false,multiplier:1,colorTemperatureK:null}))};
  assert.ok(lightWeights(scene,empty,ids).every(v=>v.every(c=>c===0)));
  const one={objectPoses:[],lightOverrides:[...empty.lightOverrides.filter(l=>l.lightId!==ids[0]),{lightId:ids[0],enabled:true,multiplier:1,colorTemperatureK:4000}]};
  const weights=lightWeights(scene,one,ids);assert.ok(weights[0].every(c=>c>0));assert.ok(weights.slice(1).every(v=>v.every(c=>c===0)));
  one.lightOverrides[one.lightOverrides.length-1].multiplier=2;
  const doubled=lightWeights(scene,one,ids);for(let i=0;i<3;i++)assert.ok(Math.abs(doubled[0][i]-2*weights[0][i])<1e-12);
});

test('automatic device budgets cap pixels without deleting geometry; explicit high quality stays available',()=>{
  const office=qualityPolicy('auto','Intel Iris Xe',8,8),desktop=qualityPolicy('auto','NVIDIA RTX 4070',20,16),high=qualityPolicy('high');
  assert.equal(office.tier,'eco');assert.ok(office.maxPixels<desktop.maxPixels);assert.equal(office.transmission,false);assert.equal(high.transmission,true);assert.ok(high.maxPixels>desktop.maxPixels);
});

test('all derivative hashes match, basis coverage is complete and independently switched emitters stay separate',async()=>{
  await MeshoptDecoder.ready;
  for(const asset of [manifest.mesh,...manifest.lights.flatMap(l=>[l.diffuse,l.reflection])])assert.equal(createHash('sha256').update(await readFile(asset.path)).digest('hex'),asset.sha256,asset.path);
  for(const asset of manifest.lights.flatMap(l=>[l.diffuse,l.reflection])){
    const numeric=gunzipSync(await readFile(asset.path)),png=await sharp(asset.path.replace('.rgbm.bin','.png')).ensureAlpha().raw().toBuffer();
    assert.deepEqual(numeric,png,'RGBM alpha must survive as numeric data, without browser premultiplication');
  }
  assert.deepEqual(new Set(manifest.lights.map(l=>l.id)),new Set(scene.lights.map(l=>l.id)));
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
  const doc=await io.read(manifest.mesh.path),root=doc.getRoot();
  assert.ok(root.listMaterials().some(m=>m.getName()==='emit.halo-front'));assert.ok(root.listMaterials().some(m=>m.getName()==='emit.halo-back'));
  let triangles=0,uvArea=0;
  for(const mesh of root.listMeshes())for(const primitive of mesh.listPrimitives()){
    const uv=primitive.getAttribute('TEXCOORD_1');assert.ok(uv,'Every surface must retain secondary UV');
    const indices=primitive.getIndices()!;triangles+=indices.getCount()/3;
    for(let i=0;i<indices.getCount();i+=3){const a=uv.getElement(indices.getScalar(i),[]),b=uv.getElement(indices.getScalar(i+1),[]),c=uv.getElement(indices.getScalar(i+2),[]);uvArea+=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))*.5;}
  }
  assert.equal(triangles,267548,'No triangle simplification');assert.ok(uvArea>.2&&uvArea<.85,`Packed lightmap coverage ${uvArea}`);
  for(const object of scene.objects){
    const node=root.listNodes().find(n=>n.getName()===object.id);assert.ok(node,object.id);
    const source=await io.read(scene.assets.find(a=>a.id===object.assetId)!.path),bounds=getBounds(source.getRoot().listScenes()[0]);
    const pose=object.pose.value!,matrix=new Matrix4().compose(new Vector3().fromArray(pose.positionM),new Quaternion().fromArray(pose.quaternionXyzw),new Vector3(1,1,1));
    const expected=new Box3(new Vector3().fromArray(bounds.min),new Vector3().fromArray(bounds.max)).applyMatrix4(matrix),actual=getBounds(node);
    for(let i=0;i<3;i++){assert.ok(Math.abs(expected.min.getComponent(i)-actual.min[i])<.001,object.id);assert.ok(Math.abs(expected.max.getComponent(i)-actual.max[i])<.001,object.id);}
  }
  // Lossless WebP, never a base-color light bake: decoded source image pixels are unchanged.
  const uncompressed=await io.read('assets/runtime/lighting-v3/room-uv.glb');
  const hashes=await Promise.all(uncompressed.getRoot().listTextures().map(async t=>createHash('sha256').update(await sharp(t.getImage()!).ensureAlpha().raw().toBuffer()).digest('hex')));
  for(const texture of root.listTextures())assert.ok(hashes.includes(createHash('sha256').update(await sharp(texture.getImage()!).ensureAlpha().raw().toBuffer()).digest('hex')));
});
