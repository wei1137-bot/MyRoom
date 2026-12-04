import {readFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import type {Plugin} from 'vite';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {collectionPrefix,mergeCollections,type CollectionManifest} from '../src/domain/collections';
import type {Scene,ReferenceCatalog} from '../src/domain/types';
export async function activeCollectionBatch(root:string){try{const value=JSON.parse(await readFile(path.join(root,'data/local/collections-active.json'),'utf8'));if(value.version!==1||!/^collections\d+$/.test(value.batch))throw Error('周边版本指针无效');return value.batch as string;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return 'collections05';throw e;}}

export async function readCollections(root:string):Promise<CollectionManifest|null>{
 try {const batch=await activeCollectionBatch(root),pack=JSON.parse(await readFile(path.join(root,'data/local',batch,'manifest.json'),'utf8')) as CollectionManifest;
 const base=JSON.parse(await readFile(path.join(root,'data/scene.json'),'utf8')) as Scene,catalog=JSON.parse(await readFile(path.join(root,'data/references/index.json'),'utf8')) as ReferenceCatalog;
 mergeCollections(base,pack,catalog);return pack;}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return null;throw e;}
}
export function collectionsMiddleware(root:string){return(req:IncomingMessage,res:ServerResponse,next:()=>void)=>{
 const pathname=new URL(req.url??'/','http://localhost').pathname;if(!pathname.startsWith(collectionPrefix)){next();return;}
 const host=req.headers.host??'',address=req.socket.remoteAddress;
 if(req.method!=='GET'||!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address??'')||!/^((localhost|127\.0\.0\.1)(:\d+)?|\[::1\](:\d+)?)$/.test(host)||req.headers.origin&&req.headers.origin!==`http://${host}`){res.writeHead(403);res.end();return;}
 void (async()=>{const pack=await readCollections(root);if(!pack){res.writeHead(404);res.end();return;}
 res.setHeader('Cache-Control','no-store');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 if(pathname===collectionPrefix+'manifest'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(pack));return;}
 if(pathname!==collectionPrefix+pack.mesh.path){res.writeHead(404);res.end();return;}
 const dir=await realpath(path.join(root,'assets/local',await activeCollectionBatch(root))),file=await realpath(path.join(dir,pack.mesh.path));if(!file.startsWith(dir+path.sep))throw Error('周边文件越界');
 const bytes=await readFile(file);if(bytes.length!==pack.mesh.bytes||createHash('sha256').update(bytes).digest('hex')!==pack.mesh.sha256)throw Error('周边包内容与清单不一致');
 res.setHeader('Content-Type','model/gltf-binary');res.end(bytes);
 })().catch(()=>{if(!res.headersSent)res.writeHead(422);res.end('本机周边包不可用，请检查构建记录');});
};}
export function collectionsPlugin():Plugin{return{name:'myroom-local-collections',configureServer(server){server.middlewares.use(collectionsMiddleware(server.config.root));},configurePreviewServer(server){server.middlewares.use(collectionsMiddleware(server.config.root));}};}
