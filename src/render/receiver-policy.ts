import {ShaderChunk,type MeshPhysicalMaterial} from 'three';

/** Full diffuse atlas receivers must never accumulate analytic direct light.
 * Undefining the render equations also skips the direct-light/shadow loops.
 * Dynamic receivers use their original PBR + source-weighted bounce, without atlas.
 */
export function installBakedReceiverGuard(material:MeshPhysicalMaterial,isAtlasReceiver:()=>boolean){
 const previous=material.onBeforeCompile,key=material.customProgramCacheKey.bind(material);
 material.onBeforeCompile=(shader,renderer)=>{
  previous.call(material,shader,renderer);
  if(isAtlasReceiver())shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',`\n#undef RE_Direct\n#undef RE_Direct_RectArea\n${ShaderChunk.lights_fragment_begin}`);
 };
 material.customProgramCacheKey=()=>key()+'-receiver-v2-'+isAtlasReceiver();
}
