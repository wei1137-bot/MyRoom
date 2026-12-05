// Offline-only input resolution. Never writes the live workspace or assets.
import {readFile,writeFile} from 'node:fs/promises';
import {collectionPose,type CollectionManifest} from '../src/domain/collections';
import type {Scene,WorkspaceState} from '../src/domain/types';
import {kelvinColor} from '../src/render/lighting';
import {daylightTuning} from '../src/render/daylight';
const json=async(p:string)=>JSON.parse(await readFile(p,'utf8'));
const base=await json('data/scene.json') as Scene,pack=await json('data/local/collections23/manifest.json') as CollectionManifest;
const start=await json('artifacts/local/visual24/workspace-start.json'),workspace=structuredClone(start.workspace) as WorkspaceState;
workspace.lightOverrides=base.presets.find(p=>p.id==='preset.daylight')!.lightOverrides;
const scene={...base,objects:[...base.objects,...pack.objects]},roots=scene.objects.map(o=>({id:o.id,pose:collectionPose(o.id,scene,workspace,pack)}));
const browser=await json('artifacts/local/visual24/materials-browser.json'),camera=browser.shots['daylight-entry-library'].camera;
const light=base.lights.find(l=>l.id==='light.window')!,override=workspace.lightOverrides.find(o=>o.lightId===light.id)!;
await writeFile('artifacts/local/visual24/offline-input.json',JSON.stringify({version:1,baseCommit:'dcd3991',collections:'collections23',workspaceRevision:start.revision,workspace,roots,camera,
 window:{host:'object.window-blinds',...daylightTuning,color:kelvinColor(override.colorTemperatureK??light.colorTemperatureK.value??4000).toArray(),effectiveFlux:(light.output.value?.value??0)*(override.multiplier??1)*daylightTuning.fluxGain},
 baseMesh:JSON.parse(await readFile('data/runtime/manifest.json','utf8')).mesh.path,collectionMesh:'assets/local/collections23/'+pack.mesh.path,replace:pack.hostMeshes?.map(h=>h.hostId),
 exposure:.65,notes:'Numerically matched effective aperture radiance. RGB light units are a display baseline, not calibrated radiometry. Blender AgX differs from Three AgX; diagnose occlusion and bounce, not measured lux.'},null,2));
