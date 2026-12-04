import test from 'node:test';import assert from 'node:assert/strict';import{readFile}from'node:fs/promises';import{createHash}from'node:crypto';import{NodeIO}from'@gltf-transform/core';import{ALL_EXTENSIONS}from'@gltf-transform/extensions';import{getBounds}from'@gltf-transform/functions';import type{Scene}from'../src/domain/types';
const scene=JSON.parse(await readFile('data/archive/v6-mouse04/scene.json','utf8'))as Scene,old=JSON.parse(await readFile('data/archive/v6-details03/scene.json','utf8'))as Scene,object=(s:Scene,id:string)=>s.objects.find(o=>o.id===id)!;
test('MX3S update preserves delivered bytes, all root poses, unrelated objects and lighting',async()=>{
 for(const a of old.assets)assert.equal(createHash('sha256').update(await readFile(a.path)).digest('hex'),a.sha256,a.path);
 for(const o of old.objects){assert.deepEqual(object(scene,o.id).pose,o.pose,o.id);if(o.id!=='object.mouse')assert.deepEqual(object(scene,o.id),o);}
 assert.deepEqual(scene.room,old.room);assert.deepEqual(scene.lights,old.lights);assert.equal(scene.objects.length,43);
});
test('MX3S actual mesh has manufacturer envelope, light shell, left thumb wing and two metallic rollers',async()=>{
 const mouse=object(scene,'object.mouse'),asset=scene.assets.find(a=>a.id===mouse.assetId)!,d=await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(asset.path),b=getBounds(d.getRoot().listScenes()[0]);
 for(const[i,size]of [.0843,.051,.1249].entries())assert.ok(Math.abs(b.max[i]-b.min[i]-size)<.00001,'manufacturer nominal axis '+i);assert.ok(Math.abs(b.min[1]+.001)<.00001,'underside fits existing pad without changing mouse root');
 assert.ok(d.getRoot().listMaterials().some(m=>m.getName()==='material.mx3s-shell.v6'&&Math.min(...m.getBaseColorFactor().slice(0,3))>.7));
 const positions=(name:string)=>d.getRoot().listMeshes().flatMap(m=>m.listPrimitives().filter(p=>p.getMaterial()?.getName()===name).flatMap(p=>{const a=p.getAttribute('POSITION')!;return Array.from({length:a.getCount()},(_,i)=>a.getElement(i,[] as number[]));}));
 const metal=positions('material.mx3s-metal.v6');assert.ok(metal.filter(v=>v[0]>-.01&&v[2]<0&&v[1]>.02).length>100,'main steel wheel');assert.ok(metal.filter(v=>v[0]<-.015&&v[1]>.015).length>100,'separate side steel wheel');
 assert.ok(positions('material.mx3s-grip.v6').some(v=>v[0]<-.033&&v[1]<.02&&v[2]>.01),'left thumb support extends outside main palm');assert.equal(mouse.dimensionsM.method,'manufacturer-published-nominal-bounding-box');
});
