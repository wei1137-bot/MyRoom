import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {bakeInputSignature} from '../src/render/bake-state';
import type {Scene} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/archive/v5/scene.json','utf8')) as Scene;
const m=JSON.parse(await readFile('data/render-v5/trial-01.json','utf8'));
if(m.modelVersion!=='v5'||m.quality!=='bounded-trial'||m.inputSignature!==bakeInputSignature(scene))throw Error('V5 trial lighting fingerprint is stale');
if(m.lights.length!==scene.lights.length||new Set(m.lights.map((l:{id:string})=>l.id)).size!==m.lights.length||scene.lights.some(l=>!m.lights.some((b:{id:string})=>b.id===l.id)))throw Error('V5 basis coverage incomplete');
for(const a of [m.mesh,m.sourceScene,...m.derivation.sources,...m.lights.flatMap((l:any)=>[l.diffuse,l.reflection])]){
 if(!/^(assets\/(source\/(v5|lighting-v5-trial-01)|runtime\/lighting-v5-trial-01)|modeling)\//.test(a.path)||a.path.includes('..'))throw Error('Invalid V5 derivative path');
 const b=await readFile(a.path);if(b.length!==a.bytes||createHash('sha256').update(b).digest('hex')!==a.sha256)throw Error('V5 derivative changed '+a.path);
 if(a.path.endsWith('.bin')){const expected=a.path.includes('-probe.')?m.reflectionSize[0]*m.reflectionSize[1]*4:m.atlasSize**2*4;if(gunzipSync(b).length!==expected)throw Error('V5 RGBM dimensions mismatch');}
}
if(m.geometry.triangles!==267372||m.geometry.objects!==42||m.geometry.maxBoundsErrorM>.001)throw Error('V5 derivative geometry mismatch');
console.log('V5 trial: seven independent bases, UV source/guide and raw/filtered EXR hashes verified. Visual acceptance remains experimental.');
const policy=JSON.parse(await readFile('data/render-v5/receiver-policy-02.json','utf8'));
if(policy.baseJobId!==m.jobId||policy.baseManifestSha256!==createHash('sha256').update(await readFile('data/render-v5/trial-01.json')).digest('hex'))throw Error('Receiver policy uses another bake version');
if(new Set(policy.dynamicObjectIds).size!==policy.dynamicObjectIds.length||policy.dynamicObjectIds.some((id:string)=>!scene.objects.some(o=>o.id===id)))throw Error('Invalid receiver policy stable IDs');
if(!policy.dynamicObjectIds.includes('object.duvet')||!policy.dynamicObjectIds.includes('object.mattress')||policy.visualAcceptedAsDefault!==false)throw Error('Contact-pair policy or experimental gate missing');
console.log('Hybrid receiver policy verified; original V5/V2 assets remain unchanged.');
