import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {getBounds} from '@gltf-transform/functions';
import {Box3,Matrix4,Quaternion,Vector3} from 'three';
import {cameraMovementDelta} from '../src/render/navigation';
import type {Scene} from '../src/domain/types';
const current=JSON.parse(await readFile('data/archive/v5/scene.json','utf8')) as Scene,old=JSON.parse(await readFile('data/archive/v4/scene.json','utf8')) as Scene;
const io=new NodeIO();
const object=(s:Scene,id:string)=>s.objects.find(o=>o.id===id)!;
async function box(s:Scene,id:string){const o=object(s,id),p=o.pose.value!,bounds=getBounds((await io.read(s.assets.find(a=>a.id===o.assetId)!.path)).getRoot().listScenes()[0]);return new Box3(new Vector3().fromArray(bounds.min),new Vector3().fromArray(bounds.max)).applyMatrix4(new Matrix4().compose(new Vector3().fromArray(p.positionM),new Quaternion().fromArray(p.quaternionXyzw),new Vector3(1,1,1)));}

test('V5 preserves delivered asset bytes, room geometry and unrelated object facts',async()=>{
 for(const a of old.assets)assert.equal(createHash('sha256').update(await readFile(a.path)).digest('hex'),a.sha256,a.path);
 const changed=new Set(['object.window-blinds','object.laptop','object.piano','object.piano-stand','object.music-rest','object.speaker-stand-south','object.speaker-stand-north','object.speaker-south','object.speaker-north','object.monitor','object.halo2','object.computer-keyboard','object.tablet']);
 for(const o of old.objects)if(!changed.has(o.id))assert.deepEqual(object(current,o.id),o,o.id);
 assert.deepEqual(current.room,old.room);assert.equal(current.objects.length,42);
});
test('blind surface moves outward -Z while the room and window frame keep their position',async()=>{
 const primitiveBox=async(s:Scene,name:string)=>{const o=object(s,'object.window-blinds'),d=await io.read(s.assets.find(a=>a.id===o.assetId)!.path),box=new Box3();for(const p of d.getRoot().listMeshes().flatMap(m=>m.listPrimitives()).filter(p=>p.getMaterial()?.getName()===name)){const a=p.getAttribute('POSITION')!;for(let i=0;i<a.getCount();i++){const v=new Vector3().fromArray(a.getElement(i,[]));if(v.y>1.54)box.expandByPoint(v);}}return box;};
 const a=await primitiveBox(old,'material.blind-white'),b=await primitiveBox(current,'material.blind-white');
 assert.ok(Math.abs((b.max.z-a.max.z)+.20)<.001);assert.ok(Math.abs(b.max.y-a.max.y)<.001);
 assert.deepEqual(object(current,'object.window-blinds').pose,object(old,'object.window-blinds').pose);
});
test('piano actual top is 2cm above duvet and lowered stand remains connected',async()=>{
 const [piano,duvet,stand]=await Promise.all(['object.piano','object.duvet','object.piano-stand'].map(id=>box(current,id)));
 assert.ok(Math.abs(piano.max.y-duvet.max.y-.02)<.001);assert.ok(Math.abs(stand.max.y-piano.min.y)<.002);assert.ok(stand.min.y>=0);assert.deepEqual(object(current,'object.piano').dimensionsM,object(old,'object.piano').dimensionsM);
});
test('laptop active screen has a true 15.6in diagonal and keyboard/tablet do not overlap',async()=>{
 const laptop=object(current,'object.laptop'),d=await io.read(current.assets.find(a=>a.id===laptop.assetId)!.path),p=d.getRoot().listMeshes().flatMap(m=>m.listPrimitives()).find(p=>p.getMaterial()?.getName()==='emit.laptop')!,a=p.getAttribute('POSITION')!;
 const points=Array.from({length:a.getCount()},(_,i)=>new Vector3().fromArray(a.getElement(i,[])));let diagonal=0;for(const x of points)for(const y of points)diagonal=Math.max(diagonal,x.distanceTo(y));assert.ok(Math.abs(diagonal-15.6*.0254)<.001);
 const [keyboard,tablet,desk,cabinet,body]=await Promise.all(['object.computer-keyboard','object.tablet','object.desk','object.white-cabinet-near','object.laptop'].map(id=>box(current,id)));
 assert.ok(keyboard.max.x<=tablet.min.x+.001);assert.ok(tablet.max.x<=desk.max.x+.015,'chassis rests on desk; stylus may overhang up to 15mm');assert.ok(Math.abs(body.min.y-cabinet.max.y)<.001);
 for(const id of ['object.speaker-south','object.speaker-north'])assert.deepEqual(object(current,id).dimensionsM,object(old,id).dimensionsM);
});
test('WASD follows heading while Space/Shift stay vertical, including pitched and top-down views',()=>{
 const identity=new Quaternion(),yaw=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI/2);
 for(const [key,expected]of [['KeyA',[-1,0,0]],['KeyD',[1,0,0]],['KeyW',[0,0,-1]],['KeyS',[0,0,1]],['Space',[0,1,0]],['ShiftLeft',[0,-1,0]],['ShiftRight',[0,-1,0]]]as const)assert.ok(cameraMovementDelta(identity,new Set([key]),1).distanceTo(new Vector3(...expected))<1e-10);
 assert.ok(cameraMovementDelta(yaw,new Set(['KeyW']),1).distanceTo(new Vector3(-1,0,0))<1e-10);
 assert.ok(cameraMovementDelta(yaw,new Set(['KeyD']),1).distanceTo(new Vector3(0,0,-1))<1e-10);
 for(const pitch of [-Math.PI/2,-.8,.8,Math.PI/2]){const q=yaw.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),pitch));assert.equal(cameraMovementDelta(q,new Set(['KeyW']),1).y,0);assert.ok(cameraMovementDelta(q,new Set(['KeyW']),1).length()>.99);assert.equal(cameraMovementDelta(q,new Set(['Space']),1).y,1);assert.equal(cameraMovementDelta(q,new Set(['ShiftLeft']),1).y,-1);}
 assert.ok(Math.abs(cameraMovementDelta(yaw,new Set(['KeyW','KeyD','Space']),1).length()-1)<1e-10);
 assert.equal(cameraMovementDelta(yaw,new Set(['KeyW','KeyS','KeyA','KeyD','Space','ShiftLeft']),1).length(),0);
 assert.equal(cameraMovementDelta(yaw,new Set(['ShiftLeft','ShiftRight']),1).y,-1);
 assert.equal(cameraMovementDelta(yaw,new Set(),1).length(),0);
});
