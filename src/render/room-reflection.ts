import {CubeCamera,HalfFloatType,Mesh,PMREMGenerator,ShaderChunk,Vector3,WebGLCubeRenderTarget,type MeshPhysicalMaterial,type Object3D,type Scene,type WebGLRenderer,type WebGLRenderTarget} from 'three';

/** Optional room capture. Six 64px faces after edits settle, specular only.
 * Room shell is represented by a box for parallax correction; concave doors
 * and nearby objects cannot be reconstructed by a single reflection probe. */
export function createRoomReflection(renderer:WebGLRenderer,scene:Scene,bounds:[number,number,number],invalidate:()=>void){
 const center=new Vector3(bounds[0]/2,1.30,bounds[2]/2),enabled={value:0};
 const min={value:new Vector3(0,0,0)},max={value:new Vector3(...bounds)},position={value:center};
 const receivers=new Set<MeshPhysicalMaterial>();
 let cube:WebGLCubeRenderTarget|undefined,pmrem:PMREMGenerator|undefined,target:WebGLRenderTarget|undefined;
 let allowed=false,dirty=true,deadline=0,timer:ReturnType<typeof setTimeout>|undefined,captures=0;
 function release(){if(timer)clearTimeout(timer);timer=undefined;enabled.value=0;for(const m of receivers)if(m.envMap){m.envMap=null;m.needsUpdate=true;}target?.dispose();target=undefined;cube?.dispose();cube=undefined;pmrem?.dispose();pmrem=undefined;dirty=true;}
 function changed(){dirty=true;deadline=performance.now()+280;if(timer)clearTimeout(timer);if(allowed)timer=setTimeout(()=>{timer=undefined;invalidate();},300);}
 function register(material:MeshPhysicalMaterial){
  if(receivers.has(material))return;
  receivers.add(material);const before=material.onBeforeCompile,key=material.customProgramCacheKey.bind(material);
  material.onBeforeCompile=(shader,r)=>{
   before.call(material,shader,r);shader.uniforms.roomProbeEnabled=enabled;shader.uniforms.roomProbeMin=min;shader.uniforms.roomProbeMax=max;shader.uniforms.roomProbePosition=position;
   shader.fragmentShader='uniform float roomProbeEnabled;uniform vec3 roomProbeMin,roomProbeMax,roomProbePosition;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <envmap_physical_pars_fragment>',ShaderChunk.envmap_physical_pars_fragment.replace('reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );',`reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );
    if(roomProbeEnabled>.5){
     vec3 p=(vec4(-vViewPosition-viewMatrix[3].xyz,0.)*viewMatrix).xyz;
     vec3 safeDirection=mix(vec3(-1.),vec3(1.),step(vec3(0.),reflectVec))*max(abs(reflectVec),vec3(.0001));
     vec3 hit=max((roomProbeMin-p)/safeDirection,(roomProbeMax-p)/safeDirection);
     float t=max(0.,min(hit.x,min(hit.y,hit.z)));
     reflectVec=normalize(p+reflectVec*t-roomProbePosition);
    }`));
  };material.customProgramCacheKey=()=>key()+'-room-box-probe24';
 }
 function render(active:boolean,supported:boolean){
  if(!allowed||!supported){if(target)release();return;}
  if(!dirty||active||performance.now()<deadline)return;
  cube??=new WebGLCubeRenderTarget(64,{type:HalfFloatType,generateMipmaps:false});
  const camera=new CubeCamera(.035,12,cube);camera.position.copy(center);camera.layers.enable(1);for(const c of camera.children)c.layers.enable(1);
  const hidden:{o:Object3D;visible:boolean}[]=[];scene.traverse(o=>{if((o instanceof Mesh||'isLine'in o)&&!o.userData.entityId){hidden.push({o,visible:o.visible});o.visible=false;}});
  // Never feed the previous room capture into the next one. Source-weighted
  // diffuse bounce stays active; screen-space contact shading is suspended by caller.
  enabled.value=0;for(const m of receivers)m.envMap=null;
  try{camera.update(renderer,scene);pmrem??=new PMREMGenerator(renderer);const next=pmrem.fromCubemap(cube.texture);target?.dispose();target=next;captures++;dirty=false;}
  finally{for(const h of hidden)h.o.visible=h.visible;for(const m of receivers){m.envMap=target?.texture??null;m.needsUpdate=true;}enabled.value=target?1:0;}
 }
 // Three r187 PMREM is a six-face cubemap, minimum 256px, with a retained
 // source mip chain. Budget both, conservatively including the full mip tail.
 const pmremBudget=()=>target?target.width*target.height*6*8*4/3/1048576:0;
 return{register,changed,render,setAllowed(value:boolean){allowed=value;if(!value)release();else changed();},resources:()=>({roomReflectionActive:enabled.value===1,roomReflectionCaptures:captures,roomReflectionFaceSize:cube?64:null,roomReflectionPmremFaceSize:target?.width??null,roomReflectionPmremBudgetMiB:pmremBudget(),roomReflectionScratchBudgetMiB:pmremBudget(),roomReflectionTargetBudgetMiB:+((cube?64*64*6*12/1048576:0)+2*pmremBudget()).toFixed(3)}),dispose(){release();}};
}
