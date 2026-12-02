import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Matrix4,Plane,Quaternion,Vector3} from 'three';
import {shellPlanes,outsideShell,poseMatrix,shellAttachments} from '../src/render/cutaway';
import type {Scene} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/archive/v2/scene.json','utf8')) as Scene;
const previous=JSON.parse(await readFile('data/archive/v1/scene.json','utf8')) as Scene;
const obj=(id:string)=>scene.objects.find(o=>o.id===id)!;

test('exterior camera opens the near wall or ceiling, interior camera keeps surrounding main planes',()=>{
  const planes=shellPlanes(scene);
  const outside=(id:string,p:number[])=>outsideShell(new Vector3().fromArray(p),planes.get(id)!,poseMatrix(obj(id).pose.value!));
  assert.equal(outside('object.wall-west',[-1,1.5,2]),true);
  assert.equal(outside('object.wall-east',[5,1.5,2]),true);
  assert.equal(outside('object.wall-window',[1.5,1.5,-1]),true);
  assert.equal(outside('object.wall-entry',[.6,1.5,5]),true);
  assert.equal(outside('object.wall-closet',[2,1.5,5]),true);
  assert.equal(outside('object.ceiling',[2,4,2]),true);
  assert.equal(outside('object.floor',[2,-1,2]),true);
  for(const id of ['object.wall-west','object.wall-east','object.wall-window','object.wall-entry','object.wall-closet','object.ceiling','object.floor'])assert.equal(outside(id,[1,1.5,1]),false,id);
  assert.equal(shellAttachments['object.window-blinds'],'object.wall-window');
  assert.equal(shellAttachments['object.door-entry'],'object.wall-entry');
});

test('cutaway plane follows a translated and rotated shell object rather than fixed global room bounds',()=>{
  const plane=new Plane(new Vector3(1,0,0),0);
  const world=new Matrix4().compose(new Vector3(2,0,3),new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI/2),new Vector3(1,1,1));
  assert.equal(outsideShell(new Vector3(2,1,4),plane,world),true);
  assert.equal(outsideShell(new Vector3(2,1,2),plane,world),false);
});

test('V2 keeps all delivered V1 source and mesh bytes, and all unrelated object records',async()=>{
  for(const asset of previous.assets)assert.equal(createHash('sha256').update(await readFile(asset.path)).digest('hex'),asset.sha256,asset.path);
  const changed=new Set(['object.black-shelf','object.white-cabinet','object.clear-shelf','object.laptop','object.laptop-riser','object.trolley']);
  for(const before of previous.objects)if(!changed.has(before.id))assert.deepEqual(obj(before.id),before,before.id);
  for(const before of previous.objects.filter(o=>o.id!=='object.trolley'))assert.equal(obj(before.id).assetId,before.assetId,before.id);
});

test('confirmed dual cabinets, supported laptop and touching clear shelf preserve actual size and stagger',()=>{
  const near=obj('object.white-cabinet-near'),tall=obj('object.white-cabinet'),clear=obj('object.clear-shelf'),laptop=obj('object.laptop'),riser=obj('object.laptop-riser'),speaker=obj('object.speaker-south');
  assert.deepEqual(near.dimensionsM.value,[.5,.8,.3]);assert.equal(near.dimensionsM.status,'confirmed');
  assert.deepEqual(tall.dimensionsM.value,[.34,1.16,.3]);assert.deepEqual(obj('object.trolley').dimensionsM.value,[.38,.61,.28]);
  assert.ok(Math.abs(riser.pose.value!.positionM[1]-.8)<1e-8);
  assert.ok(Math.abs(laptop.pose.value!.positionM[1]-(.8+.07))<1e-8);
  const cabinetFront=near.pose.value!.positionM[0]+near.dimensionsM.value![2]/2;
  const clearBack=clear.pose.value!.positionM[0]-clear.dimensionsM.value![2]/2;
  assert.ok(Math.abs(cabinetFront-clearBack)<1e-8);
  assert.ok(Math.abs(laptop.pose.value!.positionM[2]-speaker.pose.value!.positionM[2])>.35);
  assert.ok(scene.relationships.some(r=>r.subjectId===laptop.id&&r.predicate==='supported-by'&&r.objectId===near.id));
});
