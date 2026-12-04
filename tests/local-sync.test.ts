import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile,readdir} from 'node:fs/promises';
import {createServer} from 'node:http';
import {once} from 'node:events';
import path from 'node:path';
import raw from '../data/scene.json';
import catalogRaw from '../data/references/index.json';
import type {Scene,ReferenceCatalog,WorkspaceState} from '../src/domain/types';
import {emptyWorkspace,mergeWorkspaces,normalizeWorkspace,workspaceKey,initialWorkspace,workspaceRemovals} from '../src/domain/local-workspace';
import {createLocalSync} from '../scripts/local-sync-server';
const scene=raw as unknown as Scene,catalog=catalogRaw as ReferenceCatalog;
const pose=(id='object.chair',x=1):WorkspaceState['objectPoses'][number]=>({objectId:id,pose:{positionM:[x,0,1],quaternionXyzw:[0,0,0,1]}});
test('startup fallback cannot interpret missing furniture, lights and groups as deletions',()=>{
 const remote:WorkspaceState={objectPoses:[pose('object.chair'),pose('object.desk',2)],lightOverrides:[{lightId:'light.floor',enabled:true,multiplier:.85,colorTemperatureK:4800}],objectGroups:[{id:'group.user',label:'user',objectIds:['object.chair','object.desk']}]};
 const sparse:WorkspaceState={objectPoses:[pose('object.desk',3)],lightOverrides:[]};
 const result=initialWorkspace(remote,sparse,remote,{hasBrowserSave:true,pending:false});assert.equal(result.workspace.objectPoses.length,2);assert.equal(result.workspace.objectPoses.find(p=>p.objectId==='object.desk')!.pose.positionM[0],3);assert.deepEqual(result.workspace.lightOverrides,remote.lightOverrides);assert.deepEqual(result.workspace.objectGroups,remote.objectGroups);
 assert.deepEqual(initialWorkspace(remote,sparse,remote,{hasBrowserSave:true,browserSavedAt:100,remoteSavedAt:200,pending:false}).workspace,remote);
 assert.equal(mergeWorkspaces(remote,emptyWorkspace(),remote).workspace.objectPoses.length,0,'explicit current-session resets still work');
 assert.deepEqual(workspaceRemovals(remote,sparse),{objectIds:['object.chair'],lightIds:['light.floor'],groupIds:['group.user']});
});

test('first empty browser cannot erase file; independent edits merge and reset remains an edit',()=>{
 const remote={...emptyWorkspace(),objectPoses:[pose()]};assert.deepEqual(mergeWorkspaces(emptyWorkspace(),emptyWorkspace(),remote).workspace.objectPoses,remote.objectPoses);
 const base=structuredClone(remote),local={...emptyWorkspace(),objectPoses:[pose('object.chair',2)]},other={...remote,lightOverrides:[{lightId:'light.floor',enabled:false,multiplier:.6,colorTemperatureK:3200}]};
 const merged=mergeWorkspaces(base,local,other);assert.deepEqual(merged.workspace.objectPoses,local.objectPoses);assert.deepEqual(merged.workspace.lightOverrides,other.lightOverrides);assert.equal(merged.conflicts.length,0);
 assert.equal(mergeWorkspaces(base,emptyWorkspace(),remote).workspace.objectPoses.length,0);
 const conflict=mergeWorkspaces(base,local,{...remote,objectPoses:[pose('object.chair',3)]});assert.deepEqual(conflict.conflicts,['object.chair']);assert.equal(conflict.workspace.objectPoses[0].pose.positionM[0],2);
});
test('bare workspace survives model additions/removals and validates actual poses',()=>{
 const changed=structuredClone(scene);changed.objects.push({...structuredClone(scene.objects[0]),id:'object.synthetic-sync-new'});
 const workspace={...emptyWorkspace(),objectPoses:[pose(),pose('object.removed-sync-fixture')]};const restored=normalizeWorkspace(workspace,changed,catalog);assert.deepEqual(restored.objectPoses,[pose()]);assert.equal(changed.objects.length,scene.objects.length+1);
 const invalid=structuredClone(restored);invalid.objectPoses[0].pose.quaternionXyzw=[0,0,0,2];assert.throws(()=>normalizeWorkspace(invalid,changed,catalog));
});
test('concurrent groups retain unique membership and dissolve undersized leftovers',()=>{
 const a='object.chair',b='object.desk',c='object.monitor';const local={...emptyWorkspace(),objectGroups:[{id:'group.a',label:'local',objectIds:[a,b]}]},remote={...emptyWorkspace(),objectGroups:[{id:'group.b',label:'remote',objectIds:[a,c]}]};const merged=mergeWorkspaces(emptyWorkspace(),local,remote);assert.equal(merged.workspace.objectGroups?.length,1);assert.deepEqual(merged.workspace.objectGroups?.[0].objectIds,[a,b]);normalizeWorkspace(merged.workspace,scene,catalog);
});
test('local API validates origin, serializes CAS, backs up and refuses corrupted files',async()=>{
 await mkdir('artifacts/local',{recursive:true});const dir=await mkdtemp(path.resolve('artifacts/local/sync-test-')),service=await createLocalSync(process.cwd(),dir);
 const server=createServer((req,res)=>service.middleware(req,res,()=>{res.writeHead(404);res.end();}));server.listen(0,'127.0.0.1');await once(server,'listening');const address=server.address();assert.ok(address&&typeof address!=='string');const url=`http://127.0.0.1:${address.port}/__myroom_local_sync/workspace`;
 const get=async()=>{const r=await fetch(url);return{status:r.status,...await r.json()};};
 const post=(token:string|null,w:WorkspaceState,origin?:string)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json','X-MyRoom-Local-Sync':'1',...(origin?{Origin:origin}:{})},body:JSON.stringify({clientId:'unit-test',baseToken:token,workspace:w})});
 try{
  const initial=await get();assert.equal(initial.record,null);assert.equal(initial.token,null);
  const first=await post(null,{...emptyWorkspace(),objectPoses:[pose()]});assert.equal(first.status,200);const state=await first.json();assert.equal(state.record.revision,1);
  assert.equal((await post(state.token,emptyWorkspace())).status,422,'legacy/fallback client cannot silently erase adjustments');assert.equal((await get()).record.revision,1);
  assert.equal((await post(state.token,emptyWorkspace(),'https://unrelated.invalid')).status,403);
  const a={...emptyWorkspace(),objectPoses:[pose('object.chair',2)]},b={...emptyWorkspace(),objectPoses:[pose('object.chair',3)]};const responses=await Promise.all([post(state.token,a),post(state.token,b)]);assert.deepEqual(responses.map(r=>r.status).sort(),[200,409]);
  const latest=await get();assert.equal(latest.record.revision,2);const noop=await post(latest.token,latest.record.workspace);assert.equal((await noop.json()).record.revision,2);
  const history=await readdir(path.join(dir,'workspace-history'));assert.equal(history.length,1);assert.equal(workspaceKey(JSON.parse(await readFile(path.join(dir,'workspace-history',history[0]),'utf8')).workspace),workspaceKey(state.record.workspace));
  const invalid=structuredClone(a);invalid.objectPoses[0].pose.quaternionXyzw=[0,0,0,2];assert.equal((await post(latest.token,invalid)).status,422);assert.equal((await get()).token,latest.token);
  await writeFile(service.file,'{broken');assert.equal((await get()).status,422);assert.equal((await post(latest.token,a)).status,422);assert.equal(await readFile(service.file,'utf8'),'{broken');
 }finally{service.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
