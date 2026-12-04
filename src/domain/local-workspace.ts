import type {ReferenceCatalog,Scene,WorkspaceState} from './types';
import {assertScene} from './validate';

export const emptyWorkspace=():WorkspaceState=>({objectPoses:[],lightOverrides:[]});
export function workspaceKey(value:WorkspaceState){
 return JSON.stringify({objectPoses:[...value.objectPoses].sort((a,b)=>a.objectId.localeCompare(b.objectId)),lightOverrides:[...value.lightOverrides].sort((a,b)=>a.lightId.localeCompare(b.lightId)),objectGroups:[...(value.objectGroups??[])].map(g=>({...g,objectIds:[...g.objectIds].sort()})).sort((a,b)=>a.id.localeCompare(b.id))});
}
/** User overrides survive model additions; removed IDs cannot recreate geometry. */
export function normalizeWorkspace(input:unknown,scene:Scene,catalog:ReferenceCatalog):WorkspaceState{
 const w=input as WorkspaceState;
 if(!w||!Array.isArray(w.objectPoses)||!Array.isArray(w.lightOverrides)||(w.objectGroups!==undefined&&!Array.isArray(w.objectGroups)))throw Error('本机布局格式无效');
 const ids=new Set(scene.objects.map(o=>o.id)),lights=new Set(scene.lights.map(l=>l.id));
 const next={...structuredClone(w),objectPoses:w.objectPoses.filter(o=>o&&ids.has(o.objectId)),lightOverrides:w.lightOverrides.filter(o=>o&&lights.has(o.lightId))};
 if(w.objectGroups)next.objectGroups=w.objectGroups.map(g=>{if(!g||!Array.isArray(g.objectIds))throw Error('本机组合格式无效');return{...g,objectIds:g.objectIds.filter(id=>ids.has(id))};}).filter(g=>g.objectIds.length>=2);
 assertScene({...scene,workspace:next},catalog);return next;
}

/** Three-way merge. Foreground edits win same-entry conflicts; server keeps the
 * prior complete file in history. Unchanged local entries never erase remote edits.
 */
export function mergeWorkspaces(base:WorkspaceState,local:WorkspaceState,remote:WorkspaceState,options:{allowRemovals?:boolean}={}){
 const conflicts:string[]=[];
 const merge=<T>(b:T[],l:T[],r:T[],id:(v:T)=>string)=>{
  const before=new Map(b.map(v=>[id(v),v])),ours=new Map(l.map(v=>[id(v),v])),result=new Map(r.map(v=>[id(v),v]));
  for(const key of new Set([...before.keys(),...ours.keys()])){
   if(options.allowRemovals===false&&!ours.has(key))continue;
   const old=JSON.stringify(before.get(key)),next=JSON.stringify(ours.get(key)),other=JSON.stringify(result.get(key));if(old===next)continue;
   if(other!==old&&other!==next)conflicts.push(key);
   if(ours.has(key))result.set(key,ours.get(key)!);else result.delete(key);
  }
  return [...result.values()];
 };
 const objectPoses=merge(base.objectPoses,local.objectPoses,remote.objectPoses,o=>o.objectId);
 const lightOverrides=merge(base.lightOverrides,local.lightOverrides,remote.lightOverrides,o=>o.lightId);
 let groups=merge(base.objectGroups??[],local.objectGroups??[],remote.objectGroups??[],g=>g.id);
 // Concurrent grouping cannot leave an object in two groups. Changed local groups
 // take priority; unrelated remote groups remain. Undersized remainders dissolve.
 const prior=new Map((base.objectGroups??[]).map(g=>[g.id,JSON.stringify(g)]));
 const changed=new Set((local.objectGroups??[]).filter(g=>JSON.stringify(g)!==prior.get(g.id)).map(g=>g.id));
 groups.sort((a,b)=>Number(changed.has(b.id))-Number(changed.has(a.id)));
 const used=new Set<string>(),resolved:typeof groups=[];for(const group of groups){const g={...group,objectIds:group.objectIds.filter(id=>!used.has(id))};if(g.objectIds.length<2)continue;g.objectIds.forEach(id=>used.add(id));resolved.push(g);}groups=resolved;
 const workspace:WorkspaceState={objectPoses,lightOverrides};if(groups.length||base.objectGroups||local.objectGroups||remote.objectGroups)workspace.objectGroups=groups;
 return{workspace,conflicts};
}

/** Missing entries in a startup snapshot are never interpreted as delete commands. */
export function initialWorkspace(base:WorkspaceState,local:WorkspaceState,remote:WorkspaceState,options:{hasBrowserSave:boolean;browserSavedAt?:number|null;remoteSavedAt?:number;pending:boolean}){
 if(!options.pending&&(!options.hasBrowserSave||(options.browserSavedAt!==undefined&&options.browserSavedAt!==null&&options.remoteSavedAt!==undefined&&options.browserSavedAt<options.remoteSavedAt)))return{workspace:structuredClone(remote),conflicts:[] as string[]};
 return mergeWorkspaces(base,local,remote,{allowRemovals:false});
}
export function workspaceRemovals(base:WorkspaceState,next:WorkspaceState){return{objectIds:base.objectPoses.filter(p=>!next.objectPoses.some(n=>n.objectId===p.objectId)).map(p=>p.objectId),lightIds:base.lightOverrides.filter(p=>!next.lightOverrides.some(n=>n.lightId===p.lightId)).map(p=>p.lightId),groupIds:(base.objectGroups??[]).filter(g=>!next.objectGroups?.some(n=>n.id===g.id)).map(g=>g.id)};}
