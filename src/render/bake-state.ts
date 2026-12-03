import type {Scene,WorkspaceState,Pose} from '../domain/types';
import {kelvinColor} from './lighting';

export function bakeInputSignature(scene:Scene):string {
  const sorted=<T extends {id:string}>(items:T[])=>[...items].sort((a,b)=>a.id.localeCompare(b.id));
  return JSON.stringify({objects:sorted(scene.objects).map(o=>({id:o.id,assetId:o.assetId,pose:o.pose.value,materials:o.materialIds})),meshes:sorted(scene.assets.filter(a=>a.kind==='mesh')).map(a=>({id:a.id,sha256:a.sha256})),materials:sorted(scene.materials).map(m=>({id:m.id,color:m.baseColorLinear.value,roughness:m.roughness.value,metalness:m.metalness.value,transmission:m.transmission.value,ior:m.ior.value,textures:m.textureAssetIds})),lights:sorted(scene.lights).map(l=>({id:l.id,kind:l.kind,pose:l.pose.value,output:l.output.value,distribution:l.distribution.value,size:l.sizeM.value}))});
}
export function samePose(a:Pose,b:Pose,epsilon=1e-6):boolean {
  return a.positionM.every((v,i)=>Math.abs(v-b.positionM[i])<epsilon)&&Math.abs(Math.abs(a.quaternionXyzw.reduce((sum,v,i)=>sum+v*b.quaternionXyzw[i],0))-1)<epsilon;
}
export function editedLayoutIds(scene:Scene,workspace:WorkspaceState):string[]{
  return workspace.objectPoses.filter(o=>{const base=scene.objects.find(r=>r.id===o.objectId)?.pose.value;return !base||!samePose(o.pose,base);}).map(o=>o.objectId);
}
export function lightWeights(scene:Scene,workspace:WorkspaceState,ids:string[]):[number,number,number][]{
  return ids.map(id=>{const light=scene.lights.find(l=>l.id===id);if(!light)return[0,0,0];const state=workspace.lightOverrides.find(l=>l.lightId===id);if(!(state?.enabled??light.enabled.value))return[0,0,0];return kelvinColor(state?.colorTemperatureK??light.colorTemperatureK.value??4000).multiplyScalar(state?.multiplier??1).toArray() as [number,number,number];});
}
export interface RenderAsset {path:string;sha256:string;bytes:number;}
export interface LightingManifest {
  version:1;inputSignature:string;atlasSize:number;exposure:number;mesh:RenderAsset;
  reflectionSize?:[number,number];toneMapping?:'AgX'|'ACES';modelVersion?:string;quality?:string;jobId?:string;
  lights:{id:string;diffuse:RenderAsset&{range:number};reflection:RenderAsset&{range:number}}[];
  sourceScene:RenderAsset;geometry:{triangles:number;maxBoundsErrorM:number};
}
