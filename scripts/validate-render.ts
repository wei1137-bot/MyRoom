import {readFile,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {bakeInputSignature,type LightingManifest} from '../src/render/bake-state';
import type {Scene} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/scene.json','utf8')) as Scene;
const manifest=JSON.parse(await readFile('data/render-v3/manifest.json','utf8')) as LightingManifest;
const bakeScene=JSON.parse(await readFile('data/archive/v2/scene.json','utf8')) as Scene;
if(manifest.version!==1||manifest.inputSignature!==bakeInputSignature(bakeScene))throw new Error('Archived light bases no longer match their preserved V2 source facts.');
if(new Set(manifest.lights.map(l=>l.id)).size!==scene.lights.length||scene.lights.some(l=>!manifest.lights.some(b=>b.id===l.id)))throw new Error('Missing/duplicate light basis');
for(const asset of [manifest.mesh,manifest.sourceScene,...manifest.lights.flatMap(l=>[l.diffuse,l.reflection])]){
 if(!/^assets\/(runtime\/lighting-v3|source\/v2)\//.test(asset.path)||asset.path.includes('..'))throw new Error('Invalid derivative path');
 const bytes=await readFile(asset.path);if(bytes.length!==asset.bytes||createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw new Error('Hash/size mismatch: '+asset.path);
 if(asset.path.endsWith('.bin')){const expected=asset.path.includes('-probe.')?512*256*4:manifest.atlasSize**2*4;if(gunzipSync(bytes).length!==expected)throw new Error('RGBM size mismatch: '+asset.path);}
}
const report=JSON.parse(await readFile('artifacts/performance/bake-report.json','utf8'));
if(report.sourceSceneSha256!==manifest.sourceScene.sha256)throw new Error('Bake source changed during asset build');
const files=['modeling/bake_lighting.py','modeling/filter_bakes.py','modeling/lightmap_filter.py','modeling/lightmap_encoding.py','modeling/finalize-lighting.ts'];
for(const file of files)await stat(file);
const provenance=(manifest as LightingManifest&{derivation:{sources:{path:string;bytes:number;sha256:string}[]}}).derivation;
for(const asset of provenance.sources){if(!/^(modeling|assets\/source\/lighting-v3|assets\/runtime\/lighting-v3)\//.test(asset.path)||asset.path.includes('..'))throw new Error('Invalid provenance path');const bytes=await readFile(asset.path);if(bytes.length!==asset.bytes||createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw new Error('Changed build input: '+asset.path);}
console.log(`Verified ${manifest.lights.length} independent bases, UV mesh, source SHA, compressed bytes and bake fingerprint.`);
const runtime=JSON.parse(await readFile('data/runtime/manifest.json','utf8'));
if(runtime.version!==1||runtime.inputSignature!==bakeInputSignature(scene))throw new Error('Current geometry pack is stale. Run model:build.');
for(const asset of [runtime.mesh,...runtime.sources]){if(!/^(modeling|assets\/source\/v[456]|assets\/runtime\/v[456])\//.test(asset.path)||asset.path.includes('..'))throw new Error('Invalid runtime source path');const bytes=await readFile(asset.path);if(bytes.length!==asset.bytes||createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw new Error('Current runtime source changed: '+asset.path);}
console.log('Current geometry pack verified; V2 lightmaps are intentionally unavailable for the changed current layout.');
await import('./validate-lighting-v5');
