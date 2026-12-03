import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {getBounds} from '@gltf-transform/functions';
import sharp from 'sharp';
import type {Scene,ReferenceCatalog} from '../src/domain/types';
import {bakeInputSignature} from '../src/render/bake-state';
import {normalizeWorkspace} from '../src/domain/local-workspace';
import rawCatalog from '../data/references/index.json';
// Frozen V6 sill02 regression; later local model generations have separate checks.
const current=JSON.parse(await readFile('data/archive/v6-sill02/scene.json','utf8')) as Scene,old=JSON.parse(await readFile('data/archive/v5/scene.json','utf8')) as Scene,io=new NodeIO();
const object=(scene:Scene,id:string)=>scene.objects.find(o=>o.id===id)!;
const doc=async(id:string,scene=current)=>io.read(scene.assets.find(a=>a.id===object(scene,id).assetId)!.path);
const points=async(id:string)=>{const d=await doc(id);return d.getRoot().listMeshes().flatMap(m=>m.listPrimitives().flatMap(p=>{const a=p.getAttribute('POSITION')!;return Array.from({length:a.getCount()},(_,i)=>a.getElement(i,[]));}));};
test('V6 preserves all V5 asset bytes, unrelated objects, materials and existing root poses',async()=>{
 for(const a of old.assets)assert.equal(createHash('sha256').update(await readFile(a.path)).digest('hex'),a.sha256,a.path);
 const changed=new Set(['object.monitor','object.chair','object.felt-board','object.window-blinds']);
 for(const o of old.objects){assert.deepEqual(object(current,o.id).pose,o.pose,o.id+' root pose');if(!changed.has(o.id))assert.deepEqual(object(current,o.id),o,o.id);}
 for(const m of old.materials)assert.deepEqual(current.materials.find(n=>n.id===m.id),m,m.id);
 assert.deepEqual(current.room,old.room);assert.deepEqual(current.lights,old.lights);assert.equal(current.objects.length,43);
 const overrides={objectPoses:[{objectId:'object.monitor',pose:{positionM:[.23,.75,.825] as [number,number,number],quaternionXyzw:[0,Math.SQRT1_2,0,Math.SQRT1_2] as [number,number,number,number]}}],lightOverrides:[]};
 assert.deepEqual(normalizeWorkspace(overrides,current,rawCatalog as ReferenceCatalog),overrides,'bare synced workspace remains usable after geometry versions change');
});
test('monitor has no tabletop pedestal; arm connects below screen while preserving 27in active panel',async()=>{
 const p=await points('object.monitor');assert.equal(p.filter(v=>v[1]>=0&&v[1]<.035&&Math.abs(v[0])<.13&&v[2]>-.08).length,0,'old central base must be removed');
 assert.ok(p.some(v=>v[1]<-.05&&v[2]<-.15),'desk clamp extends under the back edge');
 assert.ok(Math.min(...p.map(v=>.23+v[2]))>0,'clamp must stay in front of wall at the synchronized monitor pose');
 const d=await doc('object.monitor'),screen=d.getRoot().listMeshes().flatMap(m=>m.listPrimitives()).find(p=>p.getMaterial()?.getName()==='emit.monitor')!,a=screen.getAttribute('POSITION')!;
 const b=getBounds(d.getRoot().listScenes()[0]);assert.ok(Math.abs(b.max[0]-b.min[0]-.615)<.001);let min=[Infinity,Infinity],max=[-Infinity,-Infinity];for(let i=0;i<a.getCount();i++){const v=a.getElement(i,[]);for(let j=0;j<2;j++){min[j]=Math.min(min[j],v[j]);max[j]=Math.max(max[j],v[j]);}}assert.ok(Math.abs(Math.hypot(max[0]-min[0],max[1]-min[1])-27*.0254)<.002);
});
test('Dexley uses true cutout weave rather than the old coarse solid grid and upholstered seat',async()=>{
 const d=await doc('object.chair'),m=d.getRoot().listMaterials().find(m=>m.getName()==='material.dexley-mesh.v6')!;assert.ok(m);assert.equal(m.getAlphaMode(),'MASK');assert.ok(m.getDoubleSided());assert.equal(m.getAlphaCutoff(),.4);
 const tex=await sharp(m.getBaseColorTexture()!.getImage()!).ensureAlpha().raw().toBuffer();let empty=0,solid=0;for(let i=3;i<tex.length;i+=4){if(tex[i]===0)empty++;if(tex[i]===255)solid++;}assert.ok(empty>1000&&solid>1000);
 const bounds=getBounds(d.getRoot().listScenes()[0]);assert.ok(bounds.max[1]>1.15&&bounds.max[1]<1.25);assert.ok(bounds.min[1]>=-.001&&bounds.min[1]<.005);
});
test('footstool stands on floor; felt is dark while white trolley is preserved byte for byte',async()=>{
 const d=await doc('object.footstool'),b=getBounds(d.getRoot().listScenes()[0]);assert.ok(Math.abs(b.min[1])<.002);for(const [axis,size]of [.38,.35,.30].entries())assert.ok(Math.abs(b.max[axis]-b.min[axis]-size)<.005);assert.ok(object(current,'object.footstool').pose.value!.positionM[0]<.5);
 for(const m of (await doc('object.felt-board')).getRoot().listMaterials())assert.ok(Math.max(...m.getBaseColorFactor().slice(0,3))<.13,'felt has a localized dark material');
 assert.deepEqual(object(current,'object.trolley'),object(old,'object.trolley'),'white trolley retains its original asset, pose, dimensions and materials');
 assert.ok((await doc('object.trolley')).getRoot().listMaterials().some(m=>m.getName()==='material.white-metal'&&Math.min(...m.getBaseColorFactor().slice(0,3))>.6));
});
test('only the narrow sill is lowered just above the trolley; white window parts and delivered V6 assets stay intact',async()=>{
 const whitePoints=async(scene:Scene)=>{const d=await doc('object.window-blinds',scene);return new Set(d.getRoot().listMeshes().flatMap(m=>m.listPrimitives().filter(p=>p.getMaterial()?.getName()==='material.blind-white').flatMap(p=>{const a=p.getAttribute('POSITION')!;return Array.from({length:a.getCount()},(_,i)=>a.getElement(i,[] as number[])).filter(v=>v[1]>.075).map(v=>v.map(n=>n.toFixed(4)).join(','));})));};
 assert.deepEqual(await whitePoints(current),await whitePoints(old));const m=(await doc('object.window-blinds')).getRoot().listMaterials();assert.ok(m.some(m=>m.getName()==='material.window-charcoal.v6'));
 const previous=JSON.parse(await readFile('data/archive/v6-sill01/scene.json','utf8')) as Scene;
 for(const a of previous.assets)assert.equal(createHash('sha256').update(await readFile(a.path)).digest('hex'),a.sha256,'preserved V6 '+a.path);
 for(const o of previous.objects)if(o.id!=='object.window-blinds')assert.deepEqual(object(current,o.id),o);
 const before=await doc('object.window-blinds',previous),after=await doc('object.window-blinds');
 const primitives=(d:typeof after)=>d.getRoot().listMeshes().flatMap(m=>m.listPrimitives());const beforePrimitives=primitives(before),afterPrimitives=primitives(after);assert.equal(beforePrimitives.length,afterPrimitives.length);
 const sillY:number[]=[];for(const [i,p]of afterPrimitives.entries()){const a=p.getAttribute('POSITION')!,b=beforePrimitives[i].getAttribute('POSITION')!,dark=p.getMaterial()?.getName()==='material.window-charcoal.v6';assert.equal(a.getCount(),b.getCount());for(let j=0;j<a.getCount();j++){const v=a.getElement(j,[] as number[]),oldV=b.getElement(j,[] as number[]);assert.equal(v[0],oldV[0]);assert.equal(v[2],oldV[2]);if(dark){assert.ok(v[1]<oldV[1]);sillY.push(v[1]+object(current,'object.window-blinds').pose.value!.positionM[1]);}else assert.deepEqual(v,oldV,'white frame and blinds do not move');}}
 const cart=getBounds((await doc('object.trolley')).getRoot().listScenes()[0]),cartTop=cart.max[1]+object(current,'object.trolley').pose.value!.positionM[1],bottom=Math.min(...sillY),top=Math.max(...sillY);
 assert.ok(Math.abs(bottom-cartTop-.01)<.00001,'sill lower edge clears highest trolley vertex by 1cm');assert.ok(Math.abs(top-bottom-.035)<.00001,'same narrow 35mm sill');assert.ok(top<.74,'below synchronized desktop');
 const bake=JSON.parse(await readFile('data/render-v5/trial-01.json','utf8'));assert.equal(bake.inputSignature,bakeInputSignature(old));assert.notEqual(bake.inputSignature,bakeInputSignature(current));
});
