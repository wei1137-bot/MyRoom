import type {Scene,ReferenceCatalog,WorkspaceState} from './domain/types';
import {emptyWorkspace,mergeWorkspaces,normalizeWorkspace,workspaceKey,initialWorkspace,workspaceRemovals} from './domain/local-workspace';

interface State{projectId:string;token:string|null;record:{workspace:WorkspaceState;revision:number;updatedAt:string}|null}
interface Options{getScene:()=>Scene;catalog:ReferenceCatalog;hasBrowserSave:boolean;browserSavedAt?:number|null;apply:(w:WorkspaceState)=>void;status:(text:string,error?:boolean)=>void}
const endpoint='/__myroom_local_sync';

/** Event-driven local file bridge. No frame loop, filesystem access or cloud upload
 * in the browser; static/non-loopback deployments retain browser-only autosave.
 */
export function startLocalSync(options:Options){
 let disposed=false,busy=false,ready=false,pending=false,pullAgain=false,unsupported=false,base=emptyWorkspace(),token:string|null=null,projectId='',source:EventSource|undefined;
 let timer:ReturnType<typeof setTimeout>|undefined,retry:ReturnType<typeof setTimeout>|undefined,retryMs=2000,conflicts=0;
 const current=()=>normalizeWorkspace(options.getScene().workspace??emptyWorkspace(),options.getScene(),options.catalog);
 const valid=(w:unknown)=>normalizeWorkspace(w,options.getScene(),options.catalog);
 const storeKey=()=>`room-twin.local-sync.v1.${projectId}`;
 let clientId:string=crypto.randomUUID();try{clientId=localStorage.getItem('room-twin.local-client.v1')??clientId;localStorage.setItem('room-twin.local-client.v1',clientId);}catch{}
 const persist=()=>{try{localStorage.setItem(storeKey(),JSON.stringify({token,workspace:base}));}catch{}};
 const apply=(workspace:WorkspaceState)=>{if(workspaceKey(workspace)!==workspaceKey(current()))options.apply(workspace);};
 const announce=()=>options.status(conflicts?'已同步到本机 · 冲突前版本已备份':pending?'正在同步到本机…':'已同步到本机');
 const reconcile=(state:State,initial=false)=>{
  const remote=valid(state.record?.workspace??emptyWorkspace());
  if(!initial&&!state.record){base=emptyWorkspace();token=null;pending=workspaceKey(current())!==workspaceKey(base);persist();return;}
  if(initial){projectId=state.projectId;let saved:WorkspaceState|undefined;try{const entry=JSON.parse(localStorage.getItem(storeKey())??'null');if(entry?.workspace)saved=valid(entry.workspace);}catch{}
   base=state.record?(saved??emptyWorkspace()):emptyWorkspace();
   const merged=initialWorkspace(base,current(),remote,{hasBrowserSave:options.hasBrowserSave,browserSavedAt:options.browserSavedAt,remoteSavedAt:state.record?Date.parse(state.record.updatedAt):undefined,pending});conflicts+=merged.conflicts.length;apply(valid(merged.workspace));
  }else if(pending){const merged=mergeWorkspaces(base,current(),remote);conflicts+=merged.conflicts.length;apply(valid(merged.workspace));}
  else apply(remote);
  base=remote;token=state.token;ready=true;pending=workspaceKey(current())!==workspaceKey(base);persist();
 };
 const fetchState=async()=>{
  const response=await fetch(endpoint+'/workspace',{cache:'no-store'});
  if(!response.headers.get('content-type')?.includes('application/json')){unsupported=true;throw Error('当前服务未启用本机同步');}
  const value=await response.json();if(!response.ok)throw Error(value.error??'无法读取本机存档');return value as State;
 };
 const connectEvents=()=>{
  if(source||disposed)return;source=new EventSource(endpoint+'/events');
  source.addEventListener('changed',()=>{pullAgain=true;void pump();});
  source.onopen=()=>{pullAgain=true;void pump();};
  source.onerror=()=>{if(!disposed)options.status('本机连接重试中');};
 };
 const pump=async()=>{
  if(disposed||busy||unsupported)return;busy=true;
  try{
   if(!ready){reconcile(await fetchState(),true);connectEvents();}
   for(let attempt=0;attempt<5&&!disposed;attempt++){
    if(pullAgain){pullAgain=false;reconcile(await fetchState());}
    if(!pending)break;
    const sent=current();const response=await fetch(endpoint+'/workspace',{method:'POST',headers:{'Content-Type':'application/json','X-MyRoom-Local-Sync':'1'},body:JSON.stringify({clientId,baseToken:token,workspace:sent,removals:workspaceRemovals(base,sent)})});
    const state=await response.json();if(response.status===409){reconcile(state);continue;}if(!response.ok)throw Error(state.error??'本机写入失败');
    // Edits made during this request stay pending; acknowledging a previous write
    // must never replace a newer in-memory drag/slider position.
    base=valid(state.record.workspace);token=state.token;persist();pending=workspaceKey(current())!==workspaceKey(sent);
   }
   retryMs=2000;if(retry)clearTimeout(retry);retry=undefined;announce();
  }catch(error){options.status('本机同步未完成：'+String(error instanceof Error?error.message:error),true);
   if(!unsupported&&!disposed&&!retry)retry=setTimeout(()=>{retry=undefined;void pump();},retryMs);retryMs=Math.min(30000,retryMs*2);
  }finally{busy=false;if(!disposed&&(pending||pullAgain)&&!retry&&!unsupported){if(timer)clearTimeout(timer);timer=setTimeout(()=>void pump(),200);}}
 };
 const edited=()=>{pending=true;if(timer)clearTimeout(timer);timer=setTimeout(()=>void pump(),400);};
 const flush=()=>{if(timer)clearTimeout(timer);timer=undefined;void pump();};
 const focus=()=>{if(disposed)return;unsupported=false;pullAgain=true;flush();};
 const pagehide=()=>{if(!pending||!ready)return;const sent=current();void fetch(endpoint+'/workspace',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json','X-MyRoom-Local-Sync':'1'},body:JSON.stringify({clientId,baseToken:token,workspace:sent,removals:workspaceRemovals(base,sent)})}).catch(()=>{});};
 if(['127.0.0.1','localhost','[::1]'].includes(location.hostname)&&location.protocol==='http:'){
  options.status('正在连接本机同步…');window.addEventListener('focus',focus);window.addEventListener('pagehide',pagehide);void pump();
 }else{unsupported=true;options.status('仅浏览器保存');}
 return{edited,flush,dispose(){disposed=true;source?.close();if(timer)clearTimeout(timer);if(retry)clearTimeout(retry);window.removeEventListener('focus',focus);window.removeEventListener('pagehide',pagehide);}};
}
