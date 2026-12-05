import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {NodeIO,type Document} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {getBounds} from '@gltf-transform/functions';
import {Matrix4,Ray,Vector3} from 'three';
import {mergeCollections,type CollectionManifest} from '../src/domain/collections';
import type {Scene,ReferenceCatalog} from '../src/domain/types';

const pack=await readFile('data/local/collections23/manifest.json','utf8').then(s=>JSON.parse(s) as CollectionManifest).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS),source='assets/local/collections20/models/bed-duvet-pillow-rise.glb',target='assets/local/collections23/models/bed-duvet-pillow-rise.glb';
function points(d:Document){return d.getRoot().listNodes().flatMap(n=>(n.getMesh()?.listPrimitives()??[]).flatMap(p=>{const a=p.getAttribute('POSITION')!,m=new Matrix4().fromArray(n.getWorldMatrix());return Array.from({length:a.getCount()},(_,i)=>new Vector3().fromArray(a.getElement(i,[])).applyMatrix4(m));}));}
function top(d:Document,x:number,z:number){const ray=new Ray(new Vector3(x,1,z),new Vector3(0,-1,0)),hit=new Vector3();let result=-Infinity;for(const n of d.getRoot().listNodes())for(const p of n.getMesh()?.listPrimitives()??[]){const a=p.getAttribute('POSITION')!,idx=p.getIndices()!,m=new Matrix4().fromArray(n.getWorldMatrix());for(let i=0;i<idx.getCount();i+=3){const v=[0,1,2].map(j=>new Vector3().fromArray(a.getElement(idx.getScalar(i+j),[])).applyMatrix4(m));if(ray.intersectTriangle(v[0],v[1],v[2],false,hit))result=Math.max(result,hit.y);}}return result;}

test('duvet23 preserves all unrelated assets, existing IDs, topology/UV and the entire covered-pillow region',{skip:!pack},async()=>{
 const previous=JSON.parse(await readFile('data/local/collections20/manifest.json','utf8')) as CollectionManifest;
 assert.deepEqual(pack!.objects,previous.objects);assert.deepEqual(pack!.attachments,previous.attachments);
 for(const a of previous.assets)if(a.id!=='asset.collections20.source'&&a.id!=='asset.collection.bed-duvet-pillow-rise.mesh')assert.deepEqual(pack!.assets.find(n=>n.id===a.id),a);
 const base=JSON.parse(await readFile('data/scene.json','utf8')) as Scene,catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
 const merged=mergeCollections(base,pack!,catalog);assert.equal(merged.objects.length,108);assert.deepEqual(merged.lights,base.lights);
 const a=await io.read(source),b=await io.read(target),old=points(a),next=points(b);assert.equal(old.length,next.length);
 const key=(v:Vector3)=>v.toArray().map(x=>x.toFixed(6)).join(','),lookup=new Set(next.map(key));let protectedCount=0;
 for(const v of old)if(Math.hypot(v.x/.55,(v.z+.64)/.5)<=1.05){assert(lookup.has(key(v)),'covered pillow support moved');protectedCount++;}assert(protectedCount>2500);
 const ap=a.getRoot().listMeshes()[0].listPrimitives()[0],bp=b.getRoot().listMeshes()[0].listPrimitives()[0];assert.equal(ap.getIndices()!.getCount(),bp.getIndices()!.getCount());assert.deepEqual(ap.getAttribute('TEXCOORD_0')!.getArray(),bp.getAttribute('TEXCOORD_0')!.getArray());
 assert.deepEqual(a.getRoot().listMaterials()[0].getBaseColorFactor(),b.getRoot().listMaterials()[0].getBaseColorFactor());assert.deepEqual(a.getRoot().listMaterials()[0].getBaseColorTexture()!.getImage(),b.getRoot().listMaterials()[0].getBaseColorTexture()!.getImage());
 assert.deepEqual(b.getRoot().listMaterials()[0].getNormalTexture()!.getSize(),[512,512]);assert.deepEqual(b.getRoot().listMaterials()[0].getEmissiveFactor(),[0,0,0]);
 assert.equal(pack!.assets.find(a=>a.id==='asset.collection.duvet.base20.mesh')!.path,source);
});

test('refined cover stays over the central mattress and within the original room/foot envelope',{skip:!pack},async()=>{
 const b=await io.read(target),bounds=getBounds(b.getRoot().getDefaultScene()!);assert(bounds.min[0]>=-.785&&bounds.max[0]<=.785);assert(bounds.min[1]>-.43);assert(bounds.max[1]<.183);assert(bounds.max[2]<1.05);
 for(const x of [-.60,-.30,0,.30,.60])for(const z of [-.16,.16,.45,.74])assert(top(b,x,z)>.048,'central cloth intersects mattress');
 const previous=await io.read(source);assert.equal(top(b,0,-.64),top(previous,0,-.64));
});
