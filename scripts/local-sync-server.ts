import {readFile,mkdir,writeFile,rename,readdir,unlink} from 'node:fs/promises';
import {watch,type FSWatcher} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Plugin} from 'vite';
import type {Scene,ReferenceCatalog,WorkspaceState} from '../src/domain/types';
import {normalizeWorkspace,workspaceKey,workspaceRemovals} from '../src/domain/local-workspace';
import {readCollections} from './collections-server';
import {mergeCollections} from '../src/domain/collections';

const prefix='/__myroom_local_sync';
interface RecordFile{version:1;revision:number;updatedAt:string;clientId:string;workspace:WorkspaceState}
export async function createLocalSync(root:string,directory=path.join(root,'data/local')){
 const dir=path.resolve(directory),file=path.join(dir,'workspace.json'),history=path.join(dir,'workspace-history');
 await mkdir(dir,{recursive:true});const projectId=createHash('sha256').update(path.resolve(root)+'\0'+dir).digest('hex').slice(0,20);
 const clients=new Set<ServerResponse>();let watcher:FSWatcher|undefined,timer:ReturnType<typeof setTimeout>|undefined,closed=false,queue=Promise.resolve();
 const schema=async()=>{let scene=JSON.parse(await readFile(path.join(root,'data/scene.json'),'utf8')) as Scene;const catalog=JSON.parse(await readFile(path.join(root,'data/references/index.json'),'utf8')) as ReferenceCatalog,pack=await readCollections(root);if(pack)scene=mergeCollections(scene,pack,catalog);return{scene,catalog};};
 const read=async()=>{
  try{const bytes=await readFile(file),record=JSON.parse(bytes.toString('utf8')) as RecordFile;if(record.version!==1||!Number.isSafeInteger(record.revision)||record.revision<1||!Number.isFinite(Date.parse(record.updatedAt))||typeof record.clientId!=='string')throw Error('本机存档头无效');const {scene,catalog}=await schema();return{record:{...record,workspace:normalizeWorkspace(record.workspace,scene,catalog)},token:createHash('sha256').update(bytes).digest('hex'),raw:bytes};}
  catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}
 };
 const state=async()=>{const value=await read();return{projectId,record:value?.record??null,token:value?.token??null};};
 const broadcast=()=>{for(const response of clients)response.write('event: changed\ndata: {}\n\n');};
 watcher=watch(dir,(_,name)=>{if(String(name)!=='workspace.json'||closed)return;if(timer)clearTimeout(timer);timer=setTimeout(broadcast,80);});watcher.unref();
 const json=(res:ServerResponse,status:number,value:unknown)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
 const middleware=(req:IncomingMessage,res:ServerResponse,next:()=>void)=>{
  const url=new URL(req.url??'/','http://localhost');if(!url.pathname.startsWith(prefix)){next();return;}
  // Loopback + exact Origin checks also cover explicitly exposed Vite servers.
  const address=req.socket.remoteAddress,host=req.headers.host??'';
  if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address??'')||!/^((127\.0\.0\.1|localhost)(:\d+)?|\[::1\](:\d+)?)$/.test(host)||req.headers.origin&&req.headers.origin!==`http://${host}`){json(res,403,{error:'只接受本机同源连接'});return;}
  if(req.method==='GET'&&url.pathname===prefix+'/events'){
   res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive'});res.write(': connected\n\n');clients.add(res);req.on('close',()=>clients.delete(res));return;
  }
  if(req.method==='GET'&&url.pathname===prefix+'/workspace'){void state().then(s=>json(res,200,s)).catch(e=>json(res,422,{error:String(e.message)}));return;}
  if(req.method!=='POST'||url.pathname!==prefix+'/workspace'){json(res,405,{error:'不支持的同步操作'});return;}
  if(req.headers['x-myroom-local-sync']!=='1'||!req.headers['content-type']?.startsWith('application/json')){json(res,403,{error:'缺少本机同步请求标记'});return;}
  let text='',large=false;req.on('data',chunk=>{text+=chunk;if(Buffer.byteLength(text)>256*1024){large=true;text='';}});
  req.on('end',()=>{
   if(large){json(res,413,{error:'布局记录过大'});return;}
   // Serialize read/compare/write as one operation across tabs and requests.
   queue=queue.then(async()=>{
    const body=JSON.parse(text);if(typeof body.clientId!=='string'||body.clientId.length>100||!(body.baseToken===null||typeof body.baseToken==='string'))throw Error('同步请求格式无效');
    const current=await read();if(body.baseToken!==(current?.token??null)){json(res,409,await state());return;}
    const {scene,catalog}=await schema(),workspace=normalizeWorkspace(body.workspace,scene,catalog);
    if(current){const removed=workspaceRemovals(current.record.workspace,workspace);if((Object.keys(removed) as (keyof typeof removed)[]).some(key=>removed[key].some(id=>!Array.isArray(body.removals?.[key])||!body.removals[key].includes(id)))){json(res,422,{error:'旧页面或不完整存档不能删除已有调整，请刷新页面后重试。'});return;}}
    if(current&&workspaceKey(workspace)===workspaceKey(current.record.workspace)){json(res,200,await state());return;}
    if(current){await mkdir(history,{recursive:true});await writeFile(path.join(history,`${Date.now()}-${current.token.slice(0,12)}.json`),current.raw);}
    const record:RecordFile={version:1,revision:(current?.record.revision??0)+1,updatedAt:new Date().toISOString(),clientId:body.clientId,workspace};
    const temp=path.join(dir,'workspace-'+randomUUID()+'.tmp');try{await writeFile(temp,JSON.stringify(record,null,2)+'\n',{flag:'wx'});await rename(temp,file);}finally{await unlink(temp).catch(()=>{});}
    json(res,200,await state());broadcast();
    // Only prune this service's bounded history files, never source/model files.
    const names=(await readdir(history).catch(()=>[])).filter(n=>/^\d+-[a-f0-9]{12}\.json$/.test(n)).sort();for(const name of names.slice(0,-30))await unlink(path.join(history,name));
   }).catch(e=>{if(!res.headersSent)json(res,422,{error:String(e.message)});});
  });
 };
 return{middleware,file,close(){if(closed)return;closed=true;if(timer)clearTimeout(timer);watcher?.close();for(const c of clients)c.end();clients.clear();}};
}
export function localSyncPlugin():Plugin{
 const services=new Set<Awaited<ReturnType<typeof createLocalSync>>>();
 return{name:'myroom-local-workspace',async configureServer(server){const service=await createLocalSync(server.config.root,process.env.MYROOM_SYNC_DIR);services.add(service);server.middlewares.use(service.middleware);server.httpServer?.once('close',()=>{service.close();services.delete(service);});},async configurePreviewServer(server){const service=await createLocalSync(server.config.root,process.env.MYROOM_SYNC_DIR);services.add(service);server.middlewares.use(service.middleware);server.httpServer.once('close',()=>{service.close();services.delete(service);});},closeBundle(){for(const service of services)service.close();services.clear();}};
}
