import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/scene.json';
import old from '../data/archive/v2/scene.json';
import catalogRaw from '../data/references/index.json';
import {Quaternion,Vector3} from 'three';
import {createObjectGroup,currentPose,groupFor,transformObjectGroup} from '../src/domain/groups';
import {restoreLayout,loadSavedLayout,saveLayout,autosaveKey} from '../src/domain/persistence';
import {validateScene} from '../src/domain/validate';
import type {Scene,WorkspaceState,ReferenceCatalog,Pose} from '../src/domain/types';
const scene=raw as unknown as Scene,catalog=catalogRaw as ReferenceCatalog;
const fresh=():WorkspaceState=>({objectPoses:[],lightOverrides:[]});
const a='object.desk',b='object.monitor',c='object.chair',d='object.laptop';
const near=(a:number[],b:number[])=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<1e-9),`${a} != ${b}`);

test('group translation preserves member offsets, unrelated overrides and immutable source facts',()=>{
 const base=fresh();base.objectPoses.push({objectId:c,pose:{positionM:[1,2,3],quaternionXyzw:[0,0,0,1]}});
 const workspace=createObjectGroup(base,[a,b],'group.test'),before=JSON.stringify(workspace),facts=JSON.stringify(scene);
 const pose=structuredClone(currentPose(scene,workspace,a));pose.positionM[0]+=.3;pose.positionM[1]-=.1;
 const next=transformObjectGroup(scene,workspace,a,pose),oldB=currentPose(scene,workspace,b),newB=currentPose(scene,next,b);
 near(newB.positionM,[oldB.positionM[0]+.3,oldB.positionM[1]-.1,oldB.positionM[2]]);near(newB.quaternionXyzw,oldB.quaternionXyzw);
 assert.deepEqual(currentPose(scene,next,c),currentPose(scene,base,c));assert.equal(JSON.stringify(workspace),before);assert.equal(JSON.stringify(scene),facts);
});
test('rotation moves all members rigidly around the edited member and composes orientation',()=>{
 const workspace=createObjectGroup(fresh(),[a,b],'group.test'),oldA=currentPose(scene,workspace,a),oldB=currentPose(scene,workspace,b);
 const turn=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI/2),pose=structuredClone(oldA);
 pose.quaternionXyzw=turn.clone().multiply(new Quaternion().fromArray(oldA.quaternionXyzw)).toArray() as Pose['quaternionXyzw'];
 const next=transformObjectGroup(scene,workspace,a,pose),result=currentPose(scene,next,b);
 near(result.positionM,new Vector3().fromArray(oldB.positionM).sub(new Vector3().fromArray(oldA.positionM)).applyQuaternion(turn).add(new Vector3().fromArray(oldA.positionM)).toArray());
 assert.ok(Math.abs(new Quaternion().fromArray(result.quaternionXyzw).dot(turn.clone().multiply(new Quaternion().fromArray(oldB.quaternionXyzw))))>1-1e-9);
});
test('successive edits from different members do not double-apply earlier translations',()=>{
 let workspace:WorkspaceState=createObjectGroup(fresh(),[a,b],'group.test');const oldB=currentPose(scene,workspace,b),oldA=currentPose(scene,workspace,a);
 for(let i=0;i<10;i++){const p=structuredClone(currentPose(scene,workspace,a));p.positionM[0]+=.01;workspace=transformObjectGroup(scene,workspace,a,p);}
 const p=structuredClone(currentPose(scene,workspace,b));p.positionM[2]+=.2;workspace=transformObjectGroup(scene,workspace,b,p);
 near(currentPose(scene,workspace,a).positionM,[oldA.positionM[0]+.1,oldA.positionM[1],oldA.positionM[2]+.2]);near(currentPose(scene,workspace,b).positionM,[oldB.positionM[0]+.1,oldB.positionM[1],oldB.positionM[2]+.2]);
});
test('regrouping existing members merges groups without duplicates or changing poses',()=>{
 let workspace:WorkspaceState=createObjectGroup(fresh(),[a,b],'group.first');workspace=createObjectGroup(workspace,[c,d],'group.second');
 const next=createObjectGroup(workspace,[a,c],'group.combined');assert.equal(next.objectGroups!.length,1);assert.deepEqual(new Set(groupFor(next,d)!.objectIds),new Set([a,b,c,d]));assert.deepEqual(next.objectPoses,workspace.objectPoses);
 assert.throws(()=>createObjectGroup(fresh(),[a,a],'group.invalid'),/至少/);
});
test('groups survive autosave/import and old groups lose removed targets without invalid singletons',()=>{
 const candidate=structuredClone(scene);candidate.workspace=createObjectGroup(fresh(),[a,b],'group.saved');let text='';const storage={getItem:()=>text||null,setItem:(_key:string,value:string)=>{text=value;}};
 saveLayout(storage,autosaveKey,candidate,catalog);assert.deepEqual(loadSavedLayout(storage,scene,catalog).scene.workspace,candidate.workspace);
 const previous=structuredClone(old) as unknown as Scene;previous.workspace={...fresh(),objectGroups:[{id:'group.old',label:'旧组合',objectIds:[a,'object.laptop-riser']}]};
 assert.deepEqual(restoreLayout(JSON.stringify(previous),scene,catalog).scene.workspace!.objectGroups,[]);
});
test('dangling, duplicate, overlapping and singleton group membership is rejected',()=>{
 const candidate=structuredClone(scene);candidate.workspace=createObjectGroup(fresh(),[a,b],'group.valid');assert.deepEqual(validateScene(candidate,catalog),[]);
 candidate.workspace.objectGroups!.push({id:'group.other',label:'重复成员',objectIds:[b,c]});assert.match(validateScene(candidate,catalog).join(),/多个组合/);
 candidate.workspace.objectGroups=[{id:'group.broken',label:'错误',objectIds:['object.missing',a]}];assert.match(validateScene(candidate,catalog).join(),/悬空引用/);
 candidate.workspace.objectGroups![0].objectIds=[a,a];assert.ok(validateScene(candidate,catalog).length);
 candidate.workspace.objectGroups![0].objectIds=[a];assert.ok(validateScene(candidate,catalog).length);
});
