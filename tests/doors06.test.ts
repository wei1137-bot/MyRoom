import test from 'node:test';import assert from 'node:assert/strict';import{readFile}from'node:fs/promises';import{createHash}from'node:crypto';import{NodeIO}from'@gltf-transform/core';import{ALL_EXTENSIONS}from'@gltf-transform/extensions';import{getBounds}from'@gltf-transform/functions';import{Ray,Vector3}from'three';import type{Scene}from'../src/domain/types';
const current=JSON.parse(await readFile('data/scene.json','utf8'))as Scene,previous=JSON.parse(await readFile('data/archive/v6-mouse04/scene.json','utf8'))as Scene,io=new NodeIO().registerExtensions(ALL_EXTENSIONS),object=(s:Scene,id:string)=>s.objects.find(o=>o.id===id)!;
test('door correction preserves delivered assets, room footprint, lighting and unrelated objects',async()=>{
 for(const a of previous.assets)assert.equal(createHash('sha256').update(await readFile(a.path)).digest('hex'),a.sha256,a.path);
 const changed=new Set(['object.door-entry','object.door-closet','object.wall-entry','object.wall-closet']);for(const o of previous.objects)if(!changed.has(o.id))assert.deepEqual(object(current,o.id),o,o.id);
 assert.deepEqual(current.room,previous.room);assert.deepEqual(current.lights,previous.lights);assert.equal(current.objects.length,previous.objects.length);
 for(const id of ['object.door-entry','object.door-closet'])assert.equal(object(current,id).assetId,object(previous,id).assetId,'reuse original intact door leaf/frame/header geometry');
});
test('actual outer frame bounds meet photo-left 4.5in and photo-right 8in corner clearances',async()=>{
 const corner=object(current,'object.wall-recess-return').pose.value!.positionM[0]+.05;
 for(const[id,gap,side]of [['object.door-closet',.1143,1],['object.door-entry',.2032,-1]]as const){const o=object(current,id),a=current.assets.find(a=>a.id===o.assetId)!,d=await io.read(a.path),b=getBounds(d.getRoot().listScenes()[0]),x=o.pose.value!.positionM[0],actual=side===1?x-b.max[0]-corner:corner-(x-b.min[0]);assert.ok(Math.abs(actual-gap)<.00001,`${id}: ${actual}`);}
});
test('wall openings align with corrected door centers and fill the old closet opening',async()=>{
 for(const[wallId,doorId]of [['object.wall-entry','object.door-entry'],['object.wall-closet','object.door-closet']]){const wall=object(current,wallId),door=object(current,doorId),a=current.assets.find(a=>a.id===wall.assetId)!,d=await io.read(a.path);const x=door.pose.value!.positionM[0]-wall.pose.value!.positionM[0];
 const hit=(px:number,py:number)=>{const ray=new Ray(new Vector3(px,py,-1),new Vector3(0,0,1)),v=[new Vector3(),new Vector3(),new Vector3()],out=new Vector3();for(const m of d.getRoot().listMeshes())for(const p of m.listPrimitives()){const pos=p.getAttribute('POSITION')!,idx=p.getIndices();for(let i=0;i<(idx?.getCount()??pos.getCount());i+=3){for(let j=0;j<3;j++)v[j].fromArray(pos.getElement(idx?idx.getScalar(i+j):i+j,[]));if(ray.intersectTriangle(v[0],v[1],v[2],false,out))return true;}}return false;};
 for(const y of [.3,1.1,1.9])assert.equal(hit(x,y),false,wallId+' new opening');if(doorId==='object.door-closet')assert.equal(hit(object(previous,doorId).pose.value!.positionM[0]-wall.pose.value!.positionM[0],1),true,'old opening is solid wall');}
});
