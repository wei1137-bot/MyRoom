import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {getBounds} from '@gltf-transform/functions';
import {MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';
import {bakeInputSignature} from '../src/render/bake-state';
import type {Scene} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/archive/v5/scene.json','utf8')) as Scene;
const manifest=JSON.parse(await readFile('data/render-v5/trial-01.json','utf8'));

test('V5 bake stays bound to archived V5 transport, seven distinct bases and its acceptance gate',()=>{
 assert.equal(manifest.inputSignature,bakeInputSignature(scene));
 assert.deepEqual(manifest.lights.map((l:{id:string})=>l.id).sort(),scene.lights.map(l=>l.id).sort());
 assert.equal(new Set(manifest.lights.map((l:{diffuse:{path:string}})=>l.diffuse.path)).size,7);
 assert.equal(manifest.validation.visualAccepted,false);
 const report=manifest.derivation;assert.equal(report.samples,64);assert.equal(report.filter.gutter,2);
 assert.equal(manifest.sourceScene.path,'assets/source/v5/room-v5.blend');
});

test('V5 UV runtime preserves all object bounds, triangles and material image pixels',async()=>{
 await MeshoptDecoder.ready;
 const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
 const [before,after]=await Promise.all([io.read('assets/runtime/v5/room.glb'),io.read(manifest.mesh.path)]);
 const roots=new Map(before.getRoot().listScenes()[0].listChildren().map(n=>[n.getExtras().entityId as string,getBounds(n)]));
 assert.equal(roots.size,42);assert.equal(after.getRoot().listScenes()[0].listChildren().length,42);
 for(const node of after.getRoot().listScenes()[0].listChildren()){
  const id=node.getExtras().entityId as string,expected=roots.get(id);assert.ok(expected,id);
  const actual=getBounds(node);for(const key of ['min','max'] as const)for(let i=0;i<3;i++)assert.ok(Math.abs(expected[key][i]-actual[key][i])<.0001,id+' geometry bounds');
 }
 let triangles=0;
 for(const mesh of after.getRoot().listMeshes())for(const p of mesh.listPrimitives()){
  triangles+=p.getIndices()!.getCount()/3;const uv=p.getAttribute('TEXCOORD_1');assert.ok(uv);
  for(let i=0;i<uv.getCount();i++)assert.ok(uv.getElement(i,[]).every(v=>v>=-.00001&&v<=1.00001),'UV outside atlas');
  assert.ok(p.getAttribute('TEXCOORD_0'),'primary material UV retained');
 }
 assert.equal(triangles,267372);
 const images=async(doc:typeof before)=>new Set(await Promise.all(doc.getRoot().listTextures().map(async t=>createHash('sha256').update(await sharp(t.getImage()!).ensureAlpha().raw().toBuffer()).digest('hex'))));
 assert.deepEqual(await images(after),await images(before),'light must not be written into material images');
});
