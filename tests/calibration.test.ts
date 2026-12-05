import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {assertCamera,fitCameraViewport,readCalibration,type CalibrationShot} from '../src/domain/calibration';
import {bakeInputSignature} from '../src/render/bake-state';
import type {Scene} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/scene.json','utf8')) as Scene;
const shot:CalibrationShot={version:1,label:'fixed view',savedAt:'2026-12-03T12:00:00+08:00',sceneSignature:bakeInputSignature(scene),camera:{positionM:[1.1,1.48,3.1],targetM:[1.8,.96,.35],up:[0,1,0],fovDegrees:68,aspect:4/3,nearM:.025,farM:50},workspace:{objectPoses:[],lightOverrides:[]},render:{lighting:'dynamic',quality:'balanced',toneMapping:'AgX',exposure:.65,drawingBuffer:[800,600]},reference:{sourceId:null,filename:null,sha256:null,widthPx:null,heightPx:null},acquisition:{device:null,iso:null,shutterSeconds:null,whiteBalanceK:null,cameraHeightM:null},alignment:'virtual-unmatched'};
test('fixed calibration shot preserves null capture values and refuses a changed physical baseline',()=>{
 const decoded=readCalibration(JSON.stringify(shot),scene);assert.deepEqual(decoded,shot);
 for(const contactMode of ['off','settled','always'] as const){const enhanced={...shot,render:{...shot.render,contactMode}};assert.equal(readCalibration(JSON.stringify(enhanced),scene).render.contactMode,contactMode);}
 assert.throws(()=>readCalibration(JSON.stringify({...shot,render:{...shot.render,contactMode:'invalid'}}),scene),/接触层次/);
 for(const daylightMode of ['legacy','diffuse'] as const){const enhanced={...shot,render:{...shot.render,daylightMode}};assert.equal(readCalibration(JSON.stringify(enhanced),scene).render.daylightMode,daylightMode);}
 assert.throws(()=>readCalibration(JSON.stringify({...shot,render:{...shot.render,daylightMode:'invalid'}}),scene),/窗外环境/);
 const changed=structuredClone(scene);changed.lights[0].pose.value!.positionM[0]+=.01;
 assert.throws(()=>readCalibration(JSON.stringify(shot),changed),/另一版/);
 const invalid=structuredClone(shot);invalid.reference.sha256='wrong';assert.throws(()=>readCalibration(JSON.stringify(invalid),scene),/指纹/);
});
test('camera import rejects degenerate view and fits a reference without stretching or changing its aspect',()=>{
 assert.throws(()=>assertCamera({...shot.camera,targetM:[...shot.camera.positionM]}),/方向/);
 assert.throws(()=>assertCamera({...shot.camera,aspect:0}),/参数/);
 const wide=fitCameraViewport(1000,600,4/3),tall=fitCameraViewport(400,800,16/9);
 assert.deepEqual(wide,{width:800,height:600});assert.equal(tall.width,400);assert.equal(tall.height,225);assert.deepEqual(fitCameraViewport(1000,600,null),{width:1000,height:600});
});
