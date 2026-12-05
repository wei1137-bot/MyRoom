import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import sharp from 'sharp';
import {warp,matte,homography,project,darkFeltMatte,perlerMatte,exposePrint} from '../modeling/collections-textures.mjs';
const option=process.argv.indexOf('--batch');let batch=option>=0?process.argv[option+1]:null;if(!batch){try{batch=JSON.parse(await readFile('data/local/collections-active.json','utf8')).batch;}catch(e){if(e.code!=='ENOENT')throw e;batch='collections05';}}if(!/^collections\d+$/.test(batch))throw Error('无效的周边批次');
const root=process.cwd(),dir=path.resolve('assets/local',batch),dataDir=path.resolve('data/local',batch),inventory=JSON.parse(await readFile(path.join(dataDir,'inventory.json'),'utf8'));
const targets=inventory.buildTargets?new Set(inventory.buildTargets):null;
const poseTargets=new Set(inventory.poseTargets??[]);
let reusedPrepared,reusedManifest;const reusedSourceAssets=new Map();
if(targets){if(!/^collections\d+$/.test(inventory.reuseBatch)||inventory.reuseBatch===batch)throw Error('无效的周边复用版本');reusedPrepared=JSON.parse(await readFile(`data/local/${inventory.reuseBatch}/prepared.json`,'utf8'));reusedManifest=JSON.parse(await readFile(`data/local/${inventory.reuseBatch}/manifest.json`,'utf8'));}
await mkdir(path.join(dir,'textures'),{recursive:true});await mkdir(path.join(dir,'models'),{recursive:true});await mkdir(path.join(dir,'source'),{recursive:true});
const images=new Map(),items=[];
for(const entry of inventory.items){
 if(targets&&!targets.has(entry.id)){const prior=reusedPrepared.items.find(e=>e.id===entry.id),object=reusedManifest.objects.find(o=>o.id===entry.id),replacement=reusedManifest.hostMeshes?.find(r=>r.hostId===entry.replaceHostId),asset=reusedManifest.assets.find(a=>a.id===(object?.assetId??replacement?.assetId));if(!prior||!asset)throw Error('复用对象缺失 '+entry.id);const source=reusedManifest.assets.find(a=>a.id===asset.derivedFrom[0]&&a.kind==='editable-model');if(!source)throw Error('复用源缺失 '+entry.id);reusedSourceAssets.set(source.id,source);let placement={};if(poseTargets.has(entry.id)){const p=structuredClone(entry.localPose);if(entry.coordinateFrame==='display'){const[x,y,z]=p.positionM;p.positionM=[z,y,-x];}placement={localPose:p,notes:entry.notes,sourceIds:entry.sourceIds};}items.push({...prior,...placement,reuseModelPath:asset.path,reuseSourceId:source.id});continue;}
 if(['riser','box','felt-frame','pegboard','desk-pegboard','plush','cuddle-plush','pillow','duvet-pillow'].includes(entry.kind)){let p=structuredClone(entry.localPose);if(entry.coordinateFrame==='display'){const[x,y,z]=p.positionM;p.positionM=[z,y,-x];}items.push({...entry,localPose:p,texturePath:null,textureSize:[0,0],baseTexturePath:null});continue;}
 const key=entry.sourcePath+JSON.stringify(entry.prewarp??null);let cached=images.get(key);
 if(!cached){let pipeline=sharp(entry.sourcePath).rotate();if(!entry.useOriginal)pipeline=pipeline.resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true});let{data,info}=await pipeline.png().toBuffer({resolveWithObject:true});let preQuad=entry.prewarp?.quad;if(preQuad&&entry.useOriginal)preQuad=preQuad.map(p=>p.map(v=>v*info.width/1600));if(entry.prewarp)data=await warp(data,preQuad,...entry.prewarp.size);cached={data,preQuad};images.set(key,cached);}
 const source=cached.data;let native=entry.quad;if(entry.prewarp){const[sw,sh]=entry.prewarp.size,map=homography([[0,0],[sw-1,0],[sw-1,sh-1],[0,sh-1]],cached.preQuad);native=entry.quad.map(p=>project(map,...p));}
 const nativeMax=Math.max(...native.map((p,i)=>Math.hypot(p[0]-native[(i+1)%4][0],p[1]-native[(i+1)%4][1])));
 const [w,h]=entry.sizeM,max=Math.min(entry.textureMax??(entry.kind==='patch'?256:512),Math.max(64,2**Math.ceil(Math.log2(nativeMax))));
 const width=Math.max(64,Math.round(max*Math.min(1,w/h))),height=Math.max(64,Math.round(max*Math.min(1,h/w)));
 let outline=entry.outline??[[0,0],[1,0],[1,1],[0,1]];
 outline=outline.map(p=>p.map(v=>Math.max(0,Math.min(1,v))));
 if(entry.kind==='badge')outline=Array.from({length:64},(_,i)=>[.5+.5*Math.cos(i*Math.PI/32),.5+.5*Math.sin(i*Math.PI/32)]);
 const uvMap=homography(entry.quad,[[0,0],[1,0],[1,1],[0,1]]),holes=[...(entry.holes??[]),...(entry.occluders??[]).map(poly=>poly.map(p=>project(uvMap,...p)))];
 let texture=await warp(source,entry.quad,width,height);texture=await matte(texture,outline,holes);
 if(entry.textureExposureEV)texture=await exposePrint(texture,entry.textureExposureEV);
 if(entry.kind==='patch'&&entry.removeDarkFelt!==false){const mask=await(entry.perlerContour?perlerMatte(texture):darkFeltMatte(texture));texture=mask.image;outline=mask.outline;}
 const name=entry.id.replace('object.collection.',''),texturePath=path.join(dir,'textures',name+'.png');await writeFile(texturePath,texture);
 // Positions are expressed in the host root, including its existing internal shelf orientation.
 let p=structuredClone(entry.localPose);if(entry.coordinateFrame==='display'){const[x,y,z]=p.positionM;p.positionM=[z,y,-x];}
 let baseTexturePath=null;if(entry.baseQuad){baseTexturePath=path.join(dir,'textures',name+'-base.png');await writeFile(baseTexturePath,await warp(source,entry.baseQuad,256,192));baseTexturePath=path.relative(root,baseTexturePath).replaceAll('\\','/');}
 items.push({...entry,localPose:p,outline,texturePath:path.relative(root,texturePath).replaceAll('\\','/'),textureSize:[width,height],baseTexturePath});
}
await writeFile(path.join(dataDir,'prepared.json'),JSON.stringify({...inventory,items,reusedSourceAssets:[...reusedSourceAssets.values()]},null,2)+'\n');
if(!process.argv.includes('--textures-only')){
 const blender=path.join(root,'.cache/tools/blender-5.2.5-windows-x64/blender.exe');
 for(const[command,args]of [[blender,['--background','--threads','4','--python-exit-code','1','--python','modeling/build_collections.py','--',batch]],[process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/finalize-collections.ts',batch,...process.argv.includes('--no-activate')?['--no-activate']:[]]]]){const r=spawnSync(command,args,{stdio:'inherit',windowsHide:true});if(r.status!==0)throw Error('周边构建失败 '+r.status);}
}
console.log(`Prepared ${items.length} independent photo-derived items; originals/workspace unchanged.`);
