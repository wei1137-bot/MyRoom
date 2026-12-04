import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {getBounds} from '@gltf-transform/functions';import type {CollectionManifest} from '../src/domain/collections';
const read=async(batch:string)=>JSON.parse(await readFile('data/local/'+batch+'/manifest.json','utf8')) as CollectionManifest;
const pack=await read('collections13').catch(e=>{if(e.code==='ENOENT')return null;throw e;}),io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
async function doc(p:CollectionManifest,id:string){const o=p.objects.find(o=>o.id===id)!,a=p.assets.find(a=>a.id===o.assetId)!;return io.read(a.path);}
const surfaces=async(p:CollectionManifest,key:string)=>(await doc(p,'object.collection.riser-cabinet-'+key)).getRoot().listNodes().filter(n=>n.getName().startsWith('Clear two-tier acrylic platform')).map(n=>getBounds(n).max[1]).sort((a,b)=>b-a);
test('white cabinet actual platform differences are reduced to two thirds, with the display pieces still supported',{skip:!pack},async()=>{
 const prior=await read('collections12');
 for(const key of ['upper','middle']){const old=await surfaces(prior,key),now=await surfaces(pack!,key);assert.ok(Math.abs(now[1]-old[1])<1e-6);assert.ok(Math.abs((now[0]-now[1])/(old[0]-old[1])-2/3)<1e-5);
  const support=pack!.attachments.find(a=>a.objectId==='object.collection.riser-cabinet-'+key)!.localPose.positionM[1];
  for(let i=1;i<=4;i++){const id='object.collection.'+(key==='upper'?'cabinet-art-block-':'cabinet-shikishi-')+i,a=pack!.attachments.find(a=>a.objectId===id)!,bounds=getBounds((await doc(pack!,id)).getRoot().getDefaultScene()!);assert.ok(Math.abs(a.localPose.positionM[1]+bounds.min[1]-support-now[i<=2?0:1])<.002);
   const oldObject=prior.objects.find(o=>o.id===id)!,newObject=pack!.objects.find(o=>o.id===id)!;const oldMesh=prior.assets.find(a=>a.id===oldObject.assetId)!,newMesh=pack!.assets.find(a=>a.id===newObject.assetId)!;assert.equal(newMesh.sha256,oldMesh.sha256);assert.equal(newMesh.path,oldMesh.path,'pose-only adjustment must not regenerate the art');
  }
 }
});
test('both mounting strips are shorter while the pegboard, black risers and unrelated objects stay intact',{skip:!pack},async()=>{
 const prior=await read('collections12'),id='object.collection.pegboard-cabinet-side';
 const before=await doc(prior,id),after=await doc(pack!,id),rails=(d:Awaited<ReturnType<typeof doc>>)=>d.getRoot().listNodes().filter(n=>n.getName().startsWith('Cabinet side mounting rail')).map(n=>getBounds(n));
 const a=rails(before),b=rails(after);assert.equal(a.length,2);assert.equal(b.length,2);for(let i=0;i<2;i++){assert.ok(Math.abs(a[i].max[1]-b[i].max[1]-.03)<1e-6);assert.ok(Math.abs(a[i].min[1]-b[i].min[1])<1e-6);}
 assert.deepEqual(pack!.attachments.find(a=>a.objectId===id),prior.attachments.find(a=>a.objectId===id));
 const changed=new Set([id,'object.collection.riser-cabinet-upper','object.collection.riser-cabinet-middle',...['cabinet-art-block-','cabinet-shikishi-'].flatMap(prefix=>[1,2].map(i=>'object.collection.'+prefix+i))]);
 for(const o of prior.objects)if(!changed.has(o.id)){assert.deepEqual(pack!.objects.find(n=>n.id===o.id),o);assert.deepEqual(pack!.attachments.find(a=>a.objectId===o.id),prior.attachments.find(a=>a.objectId===o.id));const n=pack!.assets.find(a=>a.id===o.assetId)!,old=prior.assets.find(a=>a.id===o.assetId)!;assert.equal(n.sha256,old.sha256);assert.equal(n.path,old.path);}
 for(const key of ['riser-black-upper','riser-black-badges'])assert.deepEqual(pack!.objects.find(o=>o.id==='object.collection.'+key),prior.objects.find(o=>o.id==='object.collection.'+key));
});
