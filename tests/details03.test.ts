import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {getBounds} from '@gltf-transform/functions';
import {Ray,Vector3} from 'three';
import type {Scene} from '../src/domain/types';
const current=JSON.parse(await readFile('data/archive/v6-details03/scene.json','utf8')) as Scene,previous=JSON.parse(await readFile('data/archive/v6-sill02/scene.json','utf8')) as Scene,io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const object=(scene:Scene,id:string)=>scene.objects.find(o=>o.id===id)!;
const doc=async(id:string,scene=current)=>io.read(scene.assets.find(a=>a.id===object(scene,id).assetId)!.path);
const primitives=(d:Awaited<ReturnType<typeof doc>>)=>d.getRoot().listMeshes().flatMap(m=>m.listPrimitives());

test('details03 keeps every delivered asset, root pose and unrelated object including the lowered sill',async()=>{
 for(const a of previous.assets)assert.equal(createHash('sha256').update(await readFile(a.path)).digest('hex'),a.sha256,a.path);
 const changed=new Set(['object.chair','object.piano-chair','object.door-entry','object.door-closet']);
 for(const o of previous.objects){assert.deepEqual(object(current,o.id).pose,o.pose);if(!changed.has(o.id))assert.deepEqual(object(current,o.id),o);}
 assert.equal(current.objects.length,previous.objects.length);assert.deepEqual(current.room,previous.room);assert.deepEqual(current.lights,previous.lights);
});

test('corrected upper mesh chair is mirror symmetric and fabric chair has upholstered material and grounded casters',async()=>{
 const d=await doc('object.chair'),upper=primitives(d).flatMap(p=>{const a=p.getAttribute('POSITION')!;return Array.from({length:a.getCount()},(_,i)=>a.getElement(i,[] as number[]));}).filter(p=>p[1]>.72);assert.ok(upper.length>1000);
 for(const p of upper){let distance=Infinity;for(const q of upper)distance=Math.min(distance,Math.hypot(p[0]+q[0],p[1]-q[1],p[2]-q[2]));assert.ok(distance<.00001,'upper back/headrest must have a mirrored counterpart');}
 const fabric=await doc('object.piano-chair'),m=fabric.getRoot().listMaterials().find(m=>m.getName()==='material.fabric-charcoal.details03')!;
 assert.ok(m);assert.ok(m.getRoughnessFactor()>.9);assert.ok(m.getNormalTexture(),'real woven normal map');assert.equal(m.getAlphaMode(),'OPAQUE');
 const b=getBounds(fabric.getRoot().listScenes()[0]);assert.ok(b.min[1]>=-.001&&b.min[1]<.005,'casters meet floor');assert.ok(b.max[1]>.84&&b.max[1]<.92,'photo-scale backrest');
 const parts=JSON.parse(await readFile('artifacts/v6-details03/source-parts.json','utf8'));
 assert.equal(parts['object.piano-chair'].filter((p:{name:string})=>p.name.startsWith('Fabric chair twin caster')).length,10);
 assert.ok(parts['object.chair'].find((p:{name:string})=>p.name==='Dexley rounded headrest frame').minY>1.06,'no erroneous long left return edge');
});

test('both door header gaps are physically closed by opaque geometry from either side',async()=>{
 for(const id of ['object.door-entry','object.door-closet']){
  const triangles=async(scene:Scene)=>primitives(await doc(id,scene)).flatMap(p=>{const a=p.getAttribute('POSITION')!,ix=p.getIndices()!;return Array.from({length:ix.getCount()/3},(_,i)=>[0,1,2].map(j=>new Vector3().fromArray(a.getElement(ix.getScalar(i*3+j),[] as number[]))));});
  const before=await triangles(previous),after=await triangles(current);let oldMisses=0;
  for(const x of [-.4,-.2,0,.2,.4])for(const y of [2.047,2.055,2.08,2.11,2.128])for(const sign of [-1,1]){
   const ray=new Ray(new Vector3(x,y,sign*.3),new Vector3(0,0,-sign)),hit=(tri:Vector3[][])=>tri.some(t=>ray.intersectTriangle(t[0],t[1],t[2],false,new Vector3())!==null);
   if(!hit(before))oldMisses++;assert.ok(hit(after),id+' has no open ray through upper gap');
  }
  assert.ok(oldMisses>0,'comparison must include the actual old open strip');
 }
});
