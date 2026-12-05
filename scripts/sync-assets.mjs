import {readFile,writeFile,access,mkdir,copyFile,readdir,unlink,realpath} from 'node:fs/promises';
import path from 'node:path';
const scene=JSON.parse(await readFile('data/scene.json','utf8'));
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')),available=[];
for(const reference of catalog.sources)if(reference.thumbnailPath){try{await access(path.join('public',reference.thumbnailPath));available.push(reference.id);}catch(error){if(error.code!=='ENOENT')throw error;}}
await mkdir('public/generated',{recursive:true});await writeFile('public/generated/reference-availability.json',JSON.stringify({sourceIds:available}));
let count=0;
for(const asset of scene.assets.filter(a=>a.kind==='mesh')){
  if(!asset.path.startsWith('assets/runtime/')||asset.path.includes('..'))throw new Error('Invalid runtime asset path');
  const target=path.join('public/generated/models',asset.path.slice('assets/runtime/'.length));await mkdir(path.dirname(target),{recursive:true});await copyFile(asset.path,target);count++;
}
console.log(`Synced ${count} explicitly registered mesh assets for local web serving.`);
const runtime=JSON.parse(await readFile('data/runtime/manifest.json','utf8'));
if(!/^assets\/runtime\/v[456]\//.test(runtime.mesh.path)||runtime.mesh.path.includes('..'))throw new Error('Invalid current geometry pack path');
const currentTarget=path.join('public/generated',runtime.mesh.path.slice('assets/runtime/'.length));await mkdir(path.dirname(currentTarget),{recursive:true});await copyFile(runtime.mesh.path,currentTarget);
try{
  const manifest=JSON.parse(await readFile('data/render-v3/manifest.json','utf8'));
  for(const asset of [manifest.mesh,...manifest.lights.flatMap(l=>[l.diffuse,l.reflection])]){
    if(!asset.path.startsWith('assets/runtime/lighting-v3/')||asset.path.includes('..'))throw new Error('Invalid lighting asset path');
    const target=path.join('public/generated',asset.path.slice('assets/runtime/'.length));await mkdir(path.dirname(target),{recursive:true});await copyFile(asset.path,target);
  }
  console.log('Synced verified per-light render derivatives.');
  // Prune only obsolete, known generated encodings, never source/model files.
  const directory=await realpath('public/generated/lighting-v3'),workspace=await realpath('.');
  if(!directory.startsWith(workspace+path.sep))throw new Error('Generated directory escapes workspace');
  for(const entry of await readdir(directory,{withFileTypes:true}))if(entry.isFile()&&/^(floor|halo-front|halo-back|monitor|laptop|window|fan)(-probe)?\.(png|rgbm\.gz)$/.test(entry.name))await unlink(path.join(directory,entry.name));
}catch(error){if(error.code!=='ENOENT')throw error;}
for(const version of ['v1','v2','v4'])for(const camera of ['entry','overview','desk']){
  const target=`public/generated/renders/${version}/${camera}-cycles.png`;await mkdir(path.dirname(target),{recursive:true});
  try{await copyFile(`artifacts/${version}/${camera}-cycles.png`,target);}catch(error){if(error.code!=='ENOENT')throw error;}
}
const v5Lighting=JSON.parse(await readFile('data/render-v5/trial-01.json','utf8'));
for(const asset of [v5Lighting.mesh,...v5Lighting.lights.flatMap(l=>[l.diffuse,l.reflection])]){
 if(!asset.path.startsWith('assets/runtime/lighting-v5-trial-01/')||asset.path.includes('..'))throw new Error('Invalid V5 trial path');
 const target=path.join('public/generated',asset.path.slice('assets/runtime/'.length));await mkdir(path.dirname(target),{recursive:true});await copyFile(asset.path,target);
}
console.log('Synced V5 trial geometry and seven light bases; lighting remains opt-in.');
const pbr=JSON.parse(await readFile('data/render-v24/pbr-assets.json','utf8'));
for(const file of pbr.assets.flatMap(a=>a.files)){
 if(!/^assets\/runtime\/pbr24\/[a-z]+-(color|normal|rough)\.png$/.test(file.path))throw Error('Invalid PBR path');
 const target='public/generated/pbr24/'+path.basename(file.path);await mkdir(path.dirname(target),{recursive:true});await copyFile(file.path,target);
}
