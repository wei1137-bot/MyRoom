import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import path from 'node:path';
import raw from '../data/scene.json';
import rawCatalog from '../data/references/index.json';
import {bakeInputSignature} from '../src/render/bake-state';
import {collectionPose,mergeCollections,type CollectionManifest} from '../src/domain/collections';
import {collectionsMiddleware} from '../scripts/collections-server';
import {createLocalSync} from '../scripts/local-sync-server';
import type {Scene,ReferenceCatalog,WorkspaceState} from '../src/domain/types';
import {restoreLayout} from '../src/domain/persistence';
import {exportScene} from '../src/domain/state';
import {createObjectGroup,transformObjectGroup} from '../src/domain/groups';
const base=raw as unknown as Scene,catalog=rawCatalog as ReferenceCatalog;
function fixture():CollectionManifest{return{version:1,baseSignature:bakeInputSignature(base),objects:[{...structuredClone(base.objects.find(o=>o.id==='object.mouse')!),id:'object.synthetic-collection',label:'Synthetic test item'}],materials:[],assets:[],attachments:[{objectId:'object.synthetic-collection',hostId:'object.desk',localPose:{positionM:[.1,.75,0],quaternionXyzw:[0,0,0,1]}}],mesh:{path:'runtime/test.glb',bytes:4,sha256:'a'.repeat(64)}};}
test('optional collectibles preserve original records and reject mismatched, duplicated or escaping packages',()=>{
 const b=structuredClone(base);b.workspace={objectPoses:[{objectId:'object.desk',pose:{positionM:[1,0,1],quaternionXyzw:[0,0,0,1]}}],lightOverrides:[],objectGroups:[{id:'group.fixture',label:'fixture',objectIds:['object.desk','object.mouse']}]};
 const original=structuredClone(b),pack=fixture(),next=mergeCollections(b,pack,catalog);
 assert.deepEqual(b,original);assert.deepEqual(next.objects.slice(0,b.objects.length),b.objects);assert.deepEqual(next.lights,b.lights);assert.deepEqual(next.workspace,b.workspace);
 for(const change of [(p:CollectionManifest)=>p.baseSignature+='stale',(p:CollectionManifest)=>p.mesh.path='../../workspace.json',(p:CollectionManifest)=>p.objects[0].id='object.desk',(p:CollectionManifest)=>p.attachments[0].hostId='object.missing',(p:CollectionManifest)=>p.attachments.push(p.attachments[0])]){const invalid=fixture();change(invalid);assert.throws(()=>mergeCollections(b,invalid,catalog));}
});
test('attached item follows edited host rotation and explicit per-item movement wins',()=>{
 const pack=fixture(),scene=mergeCollections(base,pack,catalog),w:WorkspaceState={objectPoses:[{objectId:'object.desk',pose:{positionM:[1,.1,2],quaternionXyzw:[0,Math.SQRT1_2,0,Math.SQRT1_2]}}],lightOverrides:[]};
 const result=collectionPose(pack.objects[0].id,scene,w,pack)!;assert.ok(Math.abs(result.positionM[0]-1)<1e-8);assert.ok(Math.abs(result.positionM[1]-.85)<1e-8);assert.ok(Math.abs(result.positionM[2]-1.9)<1e-8);
 w.objectPoses.push({objectId:pack.objects[0].id,pose:{positionM:[9,8,7],quaternionXyzw:[0,0,0,1]}});assert.deepEqual(collectionPose(pack.objects[0].id,scene,w,pack),w.objectPoses[1].pose);
});
test('new item grouping and snapshot restoration retain old furniture and light edits',()=>{
 const pack=fixture(),scene=mergeCollections(base,pack,catalog),id=pack.objects[0].id;
 const w:WorkspaceState={objectPoses:[{objectId:'object.desk',pose:{positionM:[1,0,1],quaternionXyzw:[0,0,0,1]}}],lightOverrides:[{lightId:'light.floor',enabled:true,multiplier:.49,colorTemperatureK:4900}]};
 scene.objects.find(o=>o.id===id)!.pose.value=collectionPose(id,scene,w,pack);
 const grouped=createObjectGroup(w,[id,'object.desk'],'group.collections-fixture'),moved=transformObjectGroup(scene,grouped,id,{positionM:[1.2,.75,1],quaternionXyzw:[0,0,0,1]});
 assert.ok(Math.abs(moved.objectPoses.find(p=>p.objectId==='object.desk')!.pose.positionM[0]-1.1)<1e-8);assert.deepEqual(moved.lightOverrides,w.lightOverrides);
 scene.workspace=moved;const restored=restoreLayout(exportScene(scene),mergeCollections(base,pack,catalog),catalog);assert.deepEqual(restored.scene.workspace,moved);assert.equal(restored.scene.objects.length,base.objects.length+1);
});
test('local sync retains new item edits and only registered runtime file is exposed',async()=>{
 await mkdir('.cache',{recursive:true});const dir=await mkdtemp(path.resolve('.cache/collections-test-'));await mkdir(path.join(dir,'data/references'),{recursive:true});await mkdir(path.join(dir,'data/local/collections05'),{recursive:true});
 const pack=fixture();await writeFile(path.join(dir,'data/scene.json'),JSON.stringify(base));await writeFile(path.join(dir,'data/references/index.json'),JSON.stringify(catalog));await writeFile(path.join(dir,'data/local/collections05/manifest.json'),JSON.stringify(pack));
 const sync=await createLocalSync(dir),collections=collectionsMiddleware(dir),server=createServer((req,res)=>collections(req,res,()=>sync.middleware(req,res,()=>{res.statusCode=404;res.end();})));server.listen(0,'127.0.0.1');await once(server,'listening');const url='http://127.0.0.1:'+(server.address() as {port:number}).port;
 try{const initial=await(await fetch(url+'/__myroom_local_sync/workspace')).json() as {token:null};const w:WorkspaceState={objectPoses:[{objectId:pack.objects[0].id,pose:{positionM:[1,1,1],quaternionXyzw:[0,0,0,1]}}],lightOverrides:[]};
 const saved=await fetch(url+'/__myroom_local_sync/workspace',{method:'POST',headers:{'content-type':'application/json','x-myroom-local-sync':'1'},body:JSON.stringify({clientId:'test',baseToken:initial.token,workspace:w})});assert.equal(saved.status,200);assert.deepEqual((await saved.json() as {record:{workspace:WorkspaceState}}).record.workspace.objectPoses,w.objectPoses);
 assert.equal((await fetch(url+'/__myroom_collections/manifest')).status,200);assert.equal((await fetch(url+'/__myroom_collections/workspace.json')).status,404);assert.equal((await fetch(url+'/__myroom_collections/source/collections05.blend')).status,404);assert.equal((await fetch(url+'/__myroom_collections/manifest',{headers:{Origin:'https://example.invalid'}})).status,403);
 }finally{sync.close();server.close();await once(server,'close');}
});
