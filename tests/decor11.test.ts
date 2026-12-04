import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {getBounds} from '@gltf-transform/functions';import sharp from 'sharp';
import {Vector3,Matrix4} from 'three';
import {attachedShell} from '../src/render/cutaway';import type {CollectionManifest} from '../src/domain/collections';
const pack=await readFile('data/local/collections11/manifest.json','utf8').then(s=>JSON.parse(s) as CollectionManifest).catch(e=>{if(e.code==='ENOENT')return null;throw e;});
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS),id=(s:string)=>'object.collection.'+s;
const attachment=(s:string)=>pack!.attachments.find(a=>a.objectId===id(s))!;
async function model(s:string){const o=pack!.objects.find(o=>o.id===id(s))!,asset=pack!.assets.find(a=>a.id===o.assetId)!;return io.read(asset.path);}
test('shell cut propagates to board-hosted collectibles, independent of the addon version',()=>{
 const parents=new Map([['patch','object.felt-board'],['detail','object.felt-board'],['subpatch','patch'],['riser','object.white-cabinet']]);
 for(const child of ['patch','detail','subpatch'])assert.equal(attachedShell(child,parents),'object.wall-east');
 assert.equal(attachedShell('riser',parents),'object.white-cabinet');assert.equal(attachedShell('object.door-entry',parents),'object.wall-entry');
 assert.equal(attachedShell('a',new Map([['a','b'],['b','a']])),'a');
});
test('all eight cabinet pieces sit on two actual riser levels, aligned in pairs and clear of cabinet shelves',{skip:!pack},async()=>{
 for(const [key,shelf,levels] of [['upper',.782,[.135,.04]],['middle',.402,[.14,.03]]] as const){
  const d=await model('riser-cabinet-'+key),riser=attachment('riser-cabinet-'+key);assert.equal(riser.localPose.positionM[1],shelf);
  const surfaces=d.getRoot().listNodes().filter(n=>n.getName().startsWith('Clear two-tier acrylic platform')).map(n=>getBounds(n).max[1]).sort((a,b)=>b-a);
  for(let i=0;i<2;i++)assert.ok(Math.abs(surfaces[i]-levels[i])<1e-6);
  const prefix=key==='upper'?'cabinet-art-block-':'cabinet-shikishi-';
  for(let i=1;i<=4;i++){const a=attachment(prefix+i),b=getBounds((await model(prefix+i)).getRoot().getDefaultScene()!),row=i<=2?0:1;
   assert.ok(Math.abs(a.localPose.positionM[1]+b.min[1]-(shelf+levels[row]))<.002,'base supported '+prefix+i);
   assert.ok(a.localPose.positionM[1]+b.max[1]<(key==='middle'?.778:1.13));
   if(i%2===0){const left=attachment(prefix+(i-1));assert.equal(a.localPose.positionM[1],left.localPose.positionM[1]);assert.equal(a.localPose.positionM[2],left.localPose.positionM[2]);}
   assert.ok(a.localPose.positionM[1]+b.min[1]>shelf+.02,'not directly on cabinet glass');
  }
 }
});
test('four shikishi have actual 20-degree backward tilt and a small front/back overlap',{skip:!pack},async()=>{
 const bounds=[];
 for(let i=1;i<=4;i++){
  const d=await model('cabinet-shikishi-'+i),face=d.getRoot().listNodes().find(n=>n.getName().includes('printed face'))!,primitive=face.getMesh()!.listPrimitives()[0],matrix=new Matrix4().fromArray(face.getWorldMatrix()),pos=primitive.getAttribute('POSITION')!,indices=primitive.getIndices()!;
  const points=[0,1,2].map(j=>new Vector3().fromArray(pos.getElement(indices.getScalar(j),[])).applyMatrix4(matrix)),normal=points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
  assert.ok(Math.abs(Math.acos(normal.z)*180/Math.PI-20)<.001);assert.ok(normal.y>0,'top tilts backward, normal tilts upward');
  const b=getBounds(face),a=attachment('cabinet-shikishi-'+i);bounds.push({min:b.min[1]+a.localPose.positionM[1],max:b.max[1]+a.localPose.positionM[1]});
 }
 for(let col=0;col<2;col++){const overlap=bounds[2+col].max-bounds[col].min;assert.ok(overlap>.018&&overlap<.029);}
});
test('square perler retains its dark printed regions; physical frame, cut acrylic and perforations exist',{skip:!pack},async()=>{
 const p=pack!.assets.find(a=>a.id==='asset.collection.felt-patch-4.texture')!,{data,info}=await sharp(p.path).ensureAlpha().raw().toBuffer({resolveWithObject:true});let opaque=0;
 for(let y=10;y<info.height-10;y++)for(let x=10;x<info.width-10;x++)if(data[(y*info.width+x)*4+3]>127)opaque++;
 assert.ok(opaque/((info.width-20)*(info.height-20))>.99,'dark square background must not become holes');
 const felt=await model('felt-panel-detail');assert.ok(felt.getRoot().listNodes().some(n=>n.getName().includes('recessed groove')));assert.ok(felt.getRoot().listTextures().length>=2);
 const acrylic=await model('cabinet-art-block-1');assert.ok(acrylic.getRoot().listNodes().some(n=>n.getName().includes('Beveled clear acrylic rim')));
 const peg=await model('pegboard-cabinet-side');assert.ok(peg.getRoot().listNodes().some(n=>n.getName().includes('Actual open rounded pegboard slots')));assert.equal(attachment('pegboard-cabinet-side').hostId,'object.white-cabinet-near');
});
test('only the requested sixteen old collectibles change; the other thirty-six assets and IDs are retained',{skip:!pack},async()=>{
 const prior=JSON.parse(await readFile('data/local/collections08/manifest.json','utf8')) as CollectionManifest;
 assert.equal(pack!.objects.length,56);
 for(const o of prior.objects){assert.ok(pack!.objects.some(n=>n.id===o.id));if(/felt-patch|cabinet-(art-block|shikishi)/.test(o.id))continue;
  assert.deepEqual(pack!.objects.find(n=>n.id===o.id),o);const a=prior.assets.find(a=>a.id===o.assetId)!,b=pack!.assets.find(a=>a.id===o.assetId)!;assert.equal(a.sha256,b.sha256);assert.equal(a.path,b.path);
 }
});
