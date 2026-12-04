import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/scene.json';
import old from '../data/archive/v2/scene.json';
import references from '../data/references/index.json';
import {autosaveKey,snapshotKey,saveLayout,loadSavedLayout,restoreLayout} from '../src/domain/persistence';
import type {Scene,ReferenceCatalog} from '../src/domain/types';

const catalog=references as ReferenceCatalog;
const fresh=()=>structuredClone(raw) as unknown as Scene;
function storage(){const values=new Map<string,string>();return {values,getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value);}};}
function edited(){const scene=fresh();scene.updatedAt='2026-12-03T15:00:00Z';scene.workspace={objectPoses:[{objectId:'object.white-cabinet-near',pose:{positionM:[.31,0,1.2],quaternionXyzw:[0,Math.sin(Math.PI/24),0,Math.cos(Math.PI/24)]}}],lightOverrides:[{lightId:scene.lights[0].id,enabled:false,multiplier:.65,colorTemperatureK:3200}]};return scene;}

test('autosave restores object position, rotation and light settings without changing baseline',()=>{
 const store=storage(),base=fresh(),before=JSON.stringify(base),scene=edited();saveLayout(store,autosaveKey,scene,catalog);
 const result=loadSavedLayout(store,base,catalog);assert.equal(result.restored,true);assert.deepEqual(result.scene.workspace,scene.workspace);assert.equal(JSON.stringify(base),before);assert.deepEqual(result.scene.objects,base.objects);
});
test('legacy manual snapshot is restored and newest valid save wins',()=>{
 const store=storage(),scene=edited();saveLayout(store,snapshotKey,scene,catalog);
 assert.deepEqual(loadSavedLayout(store,fresh(),catalog).scene.workspace,scene.workspace);
 const newer=edited();newer.updatedAt='2026-12-03T16:00:00Z';newer.workspace!.objectPoses[0].pose.positionM[0]=.42;
 saveLayout(store,autosaveKey,newer,catalog);assert.equal(loadSavedLayout(store,fresh(),catalog).scene.workspace!.objectPoses[0].pose.positionM[0],.42);
 assert.equal(store.getItem(snapshotKey),JSON.stringify(scene,null,2)+'\n');
});
test('older layout is rebased onto current models and removed object overrides are skipped',()=>{
 const scene=structuredClone(old) as unknown as Scene;scene.workspace=edited().workspace;
 scene.workspace!.objectPoses.push({objectId:'object.laptop-riser',pose:{positionM:[1,1,1],quaternionXyzw:[0,0,0,1]}});
 const result=restoreLayout(JSON.stringify(scene),fresh(),catalog);assert.equal(result.skipped,1);assert.equal(result.scene.objects.length,raw.objects.length);assert.deepEqual(result.scene.assets,raw.assets);assert.deepEqual(result.scene.workspace,edited().workspace);
});
test('corrupt or incompatible saves never overwrite storage and valid manual save remains usable',()=>{
 const store=storage();store.setItem(autosaveKey,'{broken');saveLayout(store,snapshotKey,edited(),catalog);
 let result=loadSavedLayout(store,fresh(),catalog);assert.equal(result.restored,true);assert.equal(result.errors.length,1);assert.equal(store.getItem(autosaveKey),'{broken');
 const incompatible=edited();incompatible.id='room.different-project';store.setItem(snapshotKey,JSON.stringify(incompatible));
 result=loadSavedLayout(store,fresh(),catalog);assert.equal(result.restored,false);assert.equal(result.errors.length,2);assert.deepEqual(result.scene,fresh());
});
test('versioned collectible mesh replacement never rejects saved poses, lights or groups',()=>{
 const saved=edited(),base=fresh();saved.workspace!.objectGroups=[{id:'group.saved',label:'saved',objectIds:['object.desk','object.mouse']}];
 const asset=saved.assets.find(a=>a.kind==='mesh')!;asset.sha256='f'.repeat(64);asset.path='assets/local/collections05/old.glb';saved.assets.push({...structuredClone(asset),id:'asset.historical-only.mesh'});
 const result=restoreLayout(JSON.stringify(saved),base,catalog);assert.deepEqual(result.scene.workspace,saved.workspace);assert.deepEqual(result.scene.assets,base.assets);assert.deepEqual(result.scene.objects,base.objects);
});
test('invalid edits are rejected before writing and storage failures remain visible to caller',()=>{
 const store=storage(),scene=edited();scene.workspace!.objectPoses[0].pose.quaternionXyzw=[0,0,0,2];assert.throws(()=>saveLayout(store,autosaveKey,scene,catalog));assert.equal(store.values.size,0);
 const blocked={getItem:()=>null,setItem:()=>{throw new Error('quota exceeded');}};assert.throws(()=>saveLayout(blocked,autosaveKey,edited(),catalog),/quota exceeded/);
 const unreadable={getItem:()=>{throw new Error('storage disabled');},setItem:()=>{}};assert.equal(loadSavedLayout(unreadable,fresh(),catalog).errors.length,2);
});
