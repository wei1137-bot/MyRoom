import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {NodeIO,type Document} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {getBounds} from '@gltf-transform/functions';
import {MeshoptDecoder} from 'meshoptimizer';
import {Matrix4,Ray,Vector3} from 'three';
import sharp from 'sharp';
import {mergeCollections,collectionPose,type CollectionManifest} from '../src/domain/collections';
import type {Scene,ReferenceCatalog} from '../src/domain/types';

const pack=await readFile('data/local/collections20/manifest.json','utf8').then(s=>JSON.parse(s) as CollectionManifest).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
const model=(key:string)=>io.read(pack!.assets.find(a=>a.id==='asset.collection.'+key+'.mesh')!.path);
const points=(d:Document)=>d.getRoot().listNodes().flatMap(n=>(n.getMesh()?.listPrimitives()??[]).flatMap(p=>{const a=p.getAttribute('POSITION')!,m=new Matrix4().fromArray(n.getWorldMatrix());return Array.from({length:a.getCount()},(_,i)=>new Vector3().fromArray(a.getElement(i,[])).applyMatrix4(m));}));
function upperSurface(d:Document,x:number,z:number){
 const ray=new Ray(new Vector3(x,1,z),new Vector3(0,-1,0)),hit=new Vector3();let top=-Infinity;
 for(const n of d.getRoot().listNodes())for(const p of n.getMesh()?.listPrimitives()??[]){const a=p.getAttribute('POSITION')!,idx=p.getIndices(),m=new Matrix4().fromArray(n.getWorldMatrix()),count=idx?.getCount()??a.getCount();for(let i=0;i<count;i+=3){const v=[0,1,2].map(j=>new Vector3().fromArray(a.getElement(idx?idx.getScalar(i+j):i+j,[])).applyMatrix4(m));if(ray.intersectTriangle(v[0],v[1],v[2],false,hit))top=Math.max(top,hit.y);}}
 return top;
}

test('bed20 preserves all previous objects and lights; only adds two objects and a duvet replacement',{skip:!pack},async()=>{
 const previous=JSON.parse(await readFile('data/local/collections17/manifest.json','utf8')) as CollectionManifest;
 assert.equal(pack!.objects.length,65);for(const o of previous.objects){assert.deepEqual(pack!.objects.find(n=>n.id===o.id),o);const a=previous.assets.find(a=>a.id===o.assetId)!;assert.deepEqual(pack!.assets.find(n=>n.id===a.id),a);}
 assert.deepEqual(pack!.hostMeshes!.filter(r=>r.hostId!=='object.duvet'),previous.hostMeshes);
 const base=JSON.parse(await readFile('data/scene.json','utf8')) as Scene,catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
 const scene=mergeCollections(base,pack!,catalog);assert.equal(scene.objects.length,108);assert.deepEqual(scene.objects.slice(0,43),base.objects);assert.deepEqual(scene.lights,base.lights);
});

test('cuddling puppies have cloth volume, separate tan/white pile and embroidered details in bounded draw batches',{skip:!pack},async()=>{
 const d=await model('bed-cuddle-puppies'),b=getBounds(d.getRoot().getDefaultScene()!);assert.ok(b.max[0]-b.min[0]>.28&&b.max[0]-b.min[0]<.32);assert.ok(b.max[1]>.24&&b.max[1]<.28);assert.ok(b.max[2]-b.min[2]>.13);
 const mats=d.getRoot().listMaterials();for(const name of ['honey-tan-curly-pile','ivory-white-curly-pile','black-embroidered-thread','brown-embroidered-thread'])assert.ok(mats.some(m=>m.getName().includes(name)&&m.getNormalTexture()),name);
 for(const m of mats){assert.deepEqual(m.getEmissiveFactor(),[0,0,0]);if(m.getName().includes('curly-pile'))assert.ok(m.getBaseColorTexture());}
 const tan=await sharp(mats.find(m=>m.getName().includes('honey-tan-curly-pile'))!.getBaseColorTexture()!.getImage()!).stats(),white=await sharp(mats.find(m=>m.getName().includes('ivory-white-curly-pile'))!.getBaseColorTexture()!.getImage()!).stats();
 assert.ok(tan.channels[0].mean>tan.channels[2].mean*1.4,'tan puppy must not export as white');assert.ok(white.channels[0].mean>tan.channels[0].mean+30);
 assert.ok(d.getRoot().listMeshes().reduce((n,m)=>n+m.listPrimitives().length,0)<=9);
});

test('duvet preserves original material, UVs and remote folds while raising only the head region',{skip:!pack},async()=>{
 const old=await io.read('assets/runtime/v1/duvet.glb'),next=await model('bed-duvet-pillow-rise'),a=points(old),b=points(next);assert.equal(a.length,b.length);
 const key=(v:Vector3)=>v.toArray().map(x=>x.toFixed(5)).join(','),oldPoints=new Set(a.map(key));
 for(const v of b)if(v.z>-.18||Math.abs(v.x)>.521)assert.ok(oldPoints.has(key(v)),'remote fold changed');
 assert.equal(next.getRoot().listMaterials()[0].getName(),old.getRoot().listMaterials()[0].getName());
 assert.deepEqual(next.getRoot().listMaterials()[0].getBaseColorFactor(),old.getRoot().listMaterials()[0].getBaseColorFactor());
 assert.ok(getBounds(next.getRoot().getDefaultScene()!).max[1]>getBounds(old.getRoot().getDefaultScene()!).max[1]+.04);
 const primitive=next.getRoot().listMeshes()[0].listPrimitives()[0];assert.ok(primitive.getAttribute('TEXCOORD_0'));
});

test('pillow remains below the actual cover, and both additions follow an edited duvet without changing it',{skip:!pack},async()=>{
 const duvet=await model('bed-duvet-pillow-rise'),pillow=await model('bed-covered-pillow'),attachment=pack!.attachments.find(a=>a.objectId.endsWith('bed-covered-pillow'))!;
 const vs=points(pillow),position=new Vector3().fromArray(attachment.localPose.positionM);let tested=0;
 for(let i=0;i<vs.length;i+=29){const p=vs[i].clone().add(position),top=upperSurface(duvet,p.x,p.z);assert.ok(Number.isFinite(top));assert.ok(p.y<top-.005,'pillow penetrates cover');tested++;}assert.ok(tested>40);
 const base=JSON.parse(await readFile('data/scene.json','utf8')) as Scene,scene={...base,objects:[...base.objects,...pack!.objects]},ws={objectPoses:[{objectId:'object.duvet',pose:{positionM:[2,.6,1] as [number,number,number],quaternionXyzw:[0,0,0,1] as [number,number,number,number]}}],lightOverrides:[]};
 const untouched=JSON.stringify(ws);for(const id of ['object.collection.bed-cuddle-puppies','object.collection.bed-covered-pillow']){const a=pack!.attachments.find(a=>a.objectId===id)!,p=collectionPose(id,scene,ws,pack!)!;assert.deepEqual(p.positionM,new Vector3(2,.6,1).add(new Vector3().fromArray(a.localPose.positionM)).toArray());}assert.equal(JSON.stringify(ws),untouched);
 await MeshoptDecoder.ready;const runtime=await io.read('assets/local/collections20/'+pack!.mesh.path);assert.equal(runtime.getRoot().getDefaultScene()!.listChildren().length,67);
});
