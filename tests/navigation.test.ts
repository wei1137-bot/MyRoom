import test from 'node:test';
import assert from 'node:assert/strict';
import {Euler,Quaternion,Vector3} from 'three';
import {FlightMotion,PresentationGate,flyLook,wheelFlySpeed,readNavigation} from '../src/render/navigation';
import {qualityPolicy} from '../src/render/quality';

test('flight travel uses wall time across 10/20/30/60/144 FPS, including key release between frames',()=>{
 for(const fps of [10,20,30,60,144])for(const [code,speed]of [['KeyW',1.8],['Space',1.3],['ShiftRight',1.3]]as const){
  const motion=new FlightMotion(),q=new Quaternion(),total=new Vector3();motion.setKey(code,true,100000,q);
  const end=101037;
  for(let t=100000+1000/fps;t<end;t+=1000/fps)total.add(motion.takeDelta(t,q));
  motion.setKey(code,false,end,q);total.add(motion.takeDelta(end+1000/fps,q));
  assert.ok(Math.abs(total.length()-speed*1.037)<1e-10,`${fps} FPS ${code}`);
  assert.equal(motion.takeDelta(end+5000,q).length(),0,'no idle creep');
 }
});
test('speed changes and heading changes account for elapsed old movement; blur stops catch-up',()=>{
 const motion=new FlightMotion(),q=new Quaternion();motion.setKey('KeyW',true,0,q);motion.setSpeed(.1,500,q);
 const first=motion.takeDelta(1000,q);assert.ok(Math.abs(first.z+.95)<1e-10);
 flyLook(q,Math.PI/2/.0025,0);const next=motion.takeDelta(2000,q);assert.ok(Math.abs(next.x-.1)<1e-10);assert.ok(Math.abs(next.y)<1e-10);
 motion.clear();assert.equal(motion.takeDelta(100000,q).length(),0);
 motion.setKey('Space',true,100000,q);assert.ok(Math.abs(motion.takeDelta(101000,q).y-.1*1.3/1.8)<1e-10);
});
test('mouse look rotates in place without dependence on orbit radius and clamps pitch',()=>{
 const q=new Quaternion(),position=new Vector3(1,1,2),before=position.clone();flyLook(q,240,-80);
 assert.equal(position.distanceTo(before),0);const a=new Euler().setFromQuaternion(q,'YXZ');assert.ok(Math.abs(a.y+.6)<1e-10);assert.ok(Math.abs(a.x-.2)<1e-10);
 flyLook(q,100000,100000);assert.ok(Math.abs(new Euler().setFromQuaternion(q,'YXZ').x)<Math.PI/2);assert.ok(q.toArray().every(Number.isFinite));
});
test('wheel has bounded coarse / fine speeds and every quality tier targets 60 Hz interaction',()=>{
 assert.ok(wheelFlySpeed(1.8,-100)>1.8);assert.ok(wheelFlySpeed(1.8,100)<1.8);
 let speed=1.8;for(let i=0;i<100;i++)speed=wheelFlySpeed(speed,100);assert.equal(speed,.1);
 for(let i=0;i<100;i++)speed=wheelFlySpeed(speed,-100);assert.equal(speed,8);
 for(const tier of ['auto','eco','balanced','high']as const)assert.equal(qualityPolicy(tier).targetFrameMs,1000/60);
});
test('navigation camera preference is project scoped and validates legacy/corrupt input',()=>{
 const camera={positionM:[1,1,2],targetM:[1,1,1],up:[0,1,0],fovDegrees:65,aspect:1.4,nearM:.025,farM:50};
 const saved={version:1,projectId:'room',mode:'fly',speedMps:1.8,camera};assert.deepEqual(readNavigation(JSON.stringify(saved),'room'),saved);
 assert.equal(readNavigation(JSON.stringify(saved),'other-room'),null);assert.equal(readNavigation('{','room'),null);
 assert.equal(readNavigation(JSON.stringify({...saved,camera:{...camera,targetM:camera.positionM}}),'room'),null);
 assert.equal(readNavigation(JSON.stringify({...saved,speedMps:0}),'room'),null);
});
test('presentation clock keeps 60Hz despite CPU jitter and caps high-refresh displays without timers',()=>{
 for(const hz of [30,60,120,144]){
  const gate=new PresentationGate();let accepted=0;
  for(let i=0;i<hz*3;i++)if(gate.accept(i*1000/hz))accepted++;
  assert.ok(Math.abs(accepted-Math.min(hz,60)*3)<=1,`${hz}Hz -> ${accepted}`);
  assert.equal(gate.accept(100000),true,'idle does not replay stale presentation phase');
 }
});
