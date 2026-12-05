import {Color,DataTexture,EquirectangularReflectionMapping,FloatType,PMREMGenerator,RGBAFormat,ShaderChunk,Vector3,type MeshPhysicalMaterial,type WebGLRenderer,type WebGLRenderTarget} from 'three';
import type {RoomLight,Scene} from '../domain/types';

/** Display tuning for unmetered source estimates, not edits to measured room facts. */
export const nightTuning={exposure:.65,finiteRadiusM:.30,gains:{'light.floor':.18,'light.halo-front':.30,'light.halo-back':.10,'light.monitor':.7,'light.laptop':.7,'light.window':.24,'light.fan':.24} as Record<string,number>};
export function sourceFlux(record:RoomLight,output:number){
 return record.output.value?.unit==='cd/m2'?output*Math.PI*(record.sizeM.value?.[0]??0)*(record.sizeM.value?.[1]??0):record.output.value?.unit==='cd'?output*2*Math.PI:output;
}
export function bounceEnergy(flux:number,surfaceArea:number){return Math.max(0,flux)*.55/(Math.max(surfaceArea,1)*(1-.55));}

/** Low-frequency, source-weighted approximation. No tracing, occlusion or baked direct light. */
export function createNightLighting(renderer:WebGLRenderer,data:Scene,invalidate=()=>{}){
 const count=data.lights.length,width=data.room.widthM.value!,height=data.room.heightM.value!,depth=data.room.depthM.value!;
 const area=2*(width*depth+width*height+depth*height),positions=data.lights.map(()=>new Vector3()),colors=data.lights.map(()=>new Color(0));
 const enabled={value:1},positionUniform={value:positions},colorUniform={value:colors};
 let pmrem:PMREMGenerator|undefined,target:WebGLRenderTarget|undefined,lastReflection='',lastRefresh=-Infinity,refreshTimer:ReturnType<typeof setTimeout>|undefined;
 const release=()=>{if(refreshTimer)clearTimeout(refreshTimer);refreshTimer=undefined;target?.dispose();target=undefined;pmrem?.dispose();pmrem=undefined;lastReflection='';};
 const reflected=data.lights.map(()=>({direction:new Vector3(),color:new Color(0)}));
 function setSource(index:number,record:RoomLight,position:Vector3,direction:Vector3,color:Color,output:number,neutralWindow=false){
  // First room-shell intersection only; furniture occlusion/multiple bounces are not solved.
  let distance=Infinity;
  for(let axis=0;axis<3;axis++){const d=direction.getComponent(axis);if(Math.abs(d)<1e-6)continue;const bound=d>0?[width,height,depth][axis]:0;const t=(bound-position.getComponent(axis))/d;if(t>.02)distance=Math.min(distance,t);}
  const hit=position.clone().addScaledVector(direction,Number.isFinite(distance)?distance:1);
  positions[index].copy(hit).lerp(new Vector3(width/2,height/2,depth/2),.16);
  const energy=bounceEnergy(sourceFlux(record,output),area);
  // Warm neutral average shell reflectance, applied only to bounced light.
  colors[index].copy(color).multiply(new Color().setRGB(1,neutralWindow?.985:.94,neutralWindow?.96:.85)).multiplyScalar(energy);
  reflected[index].direction.copy(positions[index]).sub(new Vector3(width/2,height/2,depth/2)).normalize();
  reflected[index].color.copy(colors[index]).multiplyScalar(.32);
 }
 function environment(active:boolean){
  if(!active){release();return null;}
  const signature=reflected.map(v=>[v.color.r,v.color.g,v.color.b,...v.direction.toArray()].join(',')).join(';');
  if(signature===lastReflection)return target?.texture??null;
  const dark=reflected.every(source=>source.color.r===0&&source.color.g===0&&source.color.b===0);
  if(!dark&&target&&performance.now()-lastRefresh<180){if(!refreshTimer)refreshTimer=setTimeout(()=>{refreshTimer=undefined;invalidate();},180-(performance.now()-lastRefresh));return target.texture;}
  if(refreshTimer)clearTimeout(refreshTimer);refreshTimer=undefined;lastRefresh=performance.now();
  lastReflection=signature;const w=64,h=32,pixels=new Float32Array(w*h*4),direction=new Vector3();
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const phi=(x+.5)/w*Math.PI*2,theta=(y+.5)/h*Math.PI;
   direction.set(-Math.sin(theta)*Math.cos(phi),Math.cos(theta),Math.sin(theta)*Math.sin(phi));
   let red=0,green=0,blue=0;for(const source of reflected){const weight=.35+.65*Math.pow(Math.max(0,direction.dot(source.direction)),4);red+=source.color.r*weight;green+=source.color.g*weight;blue+=source.color.b*weight;}
   const i=(y*w+x)*4;pixels[i]=red;pixels[i+1]=green;pixels[i+2]=blue;pixels[i+3]=1;
  }
  const texture=new DataTexture(pixels,w,h,RGBAFormat,FloatType);texture.mapping=EquirectangularReflectionMapping;texture.needsUpdate=true;
  pmrem??=new PMREMGenerator(renderer);const next=pmrem.fromEquirectangular(texture);texture.dispose();target?.dispose();target=next;return target.texture;
 }
 function install(material:MeshPhysicalMaterial,isBaked:()=>boolean){
  const original=material.onBeforeCompile,key=material.customProgramCacheKey.bind(material);
  material.onBeforeCompile=(shader,r)=>{
   original.call(material,shader,r);shader.uniforms.roomBouncePositions=positionUniform;shader.uniforms.roomBounceColors=colorUniform;shader.uniforms.roomBounceEnabled=enabled;
   shader.fragmentShader=`uniform vec3 roomBouncePositions[${count}];\nuniform vec3 roomBounceColors[${count}];\nuniform float roomBounceEnabled;\n`+shader.fragmentShader;
   // Finite-emitter near-field regularization; inverse-square far field remains.
   if(!isBaked())shader.fragmentShader=shader.fragmentShader.replace('#include <lights_pars_begin>',ShaderChunk.lights_pars_begin.replace('max( pow( lightDistance, decayExponent ), 0.01 )',`( pow( lightDistance, decayExponent ) + ${nightTuning.finiteRadiusM**2} )`));
   const indirect=`\n#if defined(RE_IndirectDiffuse)\n// Transform view-space position back to world using the inverse rigid view transform.\nvec3 roomPosition = (vec4(geometryPosition - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;\nvec3 roomNormal = inverseTransformDirection(geometryNormal, viewMatrix);\nfor(int roomI=0;roomI<${count};roomI++){\nvec3 delta=roomBouncePositions[roomI]-roomPosition;\nfloat distance2=dot(delta,delta);\nfloat facing=.55+.45*max(0.0,dot(roomNormal,delta*inversesqrt(max(distance2,.001))));\nirradiance += roomBounceEnabled*roomBounceColors[roomI]*facing/(1.0+.09*distance2);\n}\n#endif\n`;
   shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_maps>',(isBaked()?'':indirect)+ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );','// Diffuse comes from source-weighted bounce or lightmaps; this probe is specular only.'));
  };
  material.customProgramCacheKey=()=>key()+'-room-night-v1-'+isBaked();
 }
 return {setSource,environment,install,setEnabled:(active:boolean)=>{enabled.value=active?1:0;if(!active)release();},resourceEstimate:()=>({nightReflectionTargetMiB:target?target.width*target.height*6*8*4/3/1048576:0,nightReflectionScratchBudgetMiB:target?target.width*target.height*6*8*4/3/1048576:0}),dispose:release};
}
