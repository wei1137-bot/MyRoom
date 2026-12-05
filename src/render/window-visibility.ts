import {Color,DoubleSide,FloatType,HalfFloatType,LinearFilter,Matrix4,Mesh,MeshDepthMaterial,NoBlending,PerspectiveCamera,RGFormat,ShaderChunk,ShaderMaterial,Vector2,Vector3,WebGLRenderTarget,type Material,type MeshPhysicalMaterial,type Scene,type WebGLRenderer} from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {daylightTuning} from './daylight';

/** Three representative aperture points, cached in room space. This attenuates
 * the existing LTC light, never creates additional direct or ambient energy.
 * It approximates visibility, not an exact integration over the whole window. */
export function createWindowVisibility(renderer:WebGLRenderer,scene:Scene){
 const size=256,enabled={value:0},position={value:new Vector3()};
 const cameras=[0,1,2].map(()=>{const c=new PerspectiveCamera(150,1,.04,12);c.layers.enable(1);return c;});
 const matrices=cameras.map(()=>({value:new Matrix4()})),map={value:null as WebGLRenderTarget['texture']|null};
 const records:{mesh:Mesh;original:Material|Material[];depth:Material|Material[]}[]=[],materials=new Map<Material,MeshDepthMaterial>();
 let targets:WebGLRenderTarget[]=[],active=false,allowed=true,signature='',pose='',passes=0;
 const clearColor=new Color();
 const supported=renderer.extensions.has('EXT_color_buffer_float');
 const type=renderer.extensions.has('OES_texture_float_linear')?FloatType:HalfFloatType;
 const blur=new ShaderMaterial({depthTest:false,depthWrite:false,blending:NoBlending,toneMapped:false,
  uniforms:{source:{value:null as WebGLRenderTarget['texture']|null},direction:{value:new Vector2()}},
  vertexShader:'varying vec2 uvWindow;void main(){uvWindow=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`uniform sampler2D source;uniform vec2 direction;varying vec2 uvWindow;
   void main(){float tile=floor(uvWindow.x*3.);vec2 lo=vec2((tile+.5/256.)/3.,.5/256.),hi=vec2((tile+255.5/256.)/3.,255.5/256.);
    vec2 sum=vec2(0.);float weights=0.;for(int i=-4;i<=4;i++){float w=exp(-float(i*i)/7.);sum+=texture2D(source,clamp(uvWindow+float(i)*direction,lo,hi)).rg*w;weights+=w;}
    gl_FragColor=vec4(sum/weights,0.,1.);}`});
 const quad=new FullScreenQuad(blur);
 function release(){targets.forEach(t=>t.dispose());targets=[];map.value=null;signature='';enabled.value=0;}
 function configure(matrix:Matrix4,on:boolean){
  active=on;if(!active||!allowed||!supported){release();return;}
  const next=matrix.elements.join(',');if(next===pose)return;pose=next;signature='';
  const center=new Vector3(...daylightTuning.localCenter),direction=new Vector3(0,0,1).transformDirection(matrix),up=new Vector3(0,1,0).transformDirection(matrix);
  position.value.copy(center).applyMatrix4(matrix);
  for(const[i,c]of cameras.entries()){
   const offset=[[-.52,.21],[.52,.21],[0,-.35]][i];c.position.copy(center).add(new Vector3(offset[0],offset[1],.015)).applyMatrix4(matrix);c.up.copy(up);c.lookAt(c.position.clone().add(direction));c.updateMatrixWorld();
   matrices[i].value.multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse);
  }
 }
 function depthMaterial(original:Material){
  let m=materials.get(original);if(m)return m;const p=original as MeshPhysicalMaterial;
  m=new MeshDepthMaterial({side:DoubleSide,alphaTest:p.alphaTest,map:p.alphaTest>0?p.map:null,alphaMap:p.alphaMap});
  m.onBeforeCompile=shader=>{
   shader.vertexShader='varying float windowLinearDepth;\n'+shader.vertexShader;
   shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nwindowLinearDepth=-mvPosition.z/12.;');
   shader.fragmentShader='varying float windowLinearDepth;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );','float d=windowLinearDepth;gl_FragColor=vec4(d,d*d,0.,1.);');
  };m.customProgramCacheKey=()=>'window-moments24';
  m.visible=p.visible&&!p.transparent&&!(p.transmission>.3)&&!p.userData.thinClearDisplay;materials.set(original,m);return m;
 }
 function register(mesh:Mesh){records.push({mesh,original:mesh.material,depth:Array.isArray(mesh.material)?mesh.material.map(depthMaterial):depthMaterial(mesh.material)});}
 function render(revision:number){
  enabled.value=0;if(!active||!allowed||!supported)return;
  const next=pose+';'+revision;
  if(next!==signature){
   if(!targets.length){targets=[new WebGLRenderTarget(size*3,size,{format:RGFormat,type,minFilter:LinearFilter,magFilter:LinearFilter})];targets.push(new WebGLRenderTarget(size*3,size,{format:RGFormat,type,minFilter:LinearFilter,magFilter:LinearFilter,depthBuffer:false}));targets.push(targets[1].clone());map.value=targets[2].texture;}
   const previous=renderer.getRenderTarget(),background=scene.background,shadow=renderer.shadowMap.enabled,auto=renderer.autoClear,alpha=renderer.getClearAlpha();renderer.getClearColor(clearColor);
   const hidden:{o:Mesh;visible:boolean}[]=[];scene.traverse(o=>{if(o instanceof Mesh&&!o.userData.entityId){hidden.push({o,visible:o.visible});o.visible=false;}});
   try{
    for(const r of records)r.mesh.material=r.depth;
    scene.background=null;renderer.shadowMap.enabled=false;renderer.autoClear=true;renderer.setClearColor(0xffffff,1);
    targets[0].scissorTest=true;cameras.forEach((c,i)=>{targets[0].viewport.set(i*size,0,size,size);targets[0].scissor.set(i*size,0,size,size);renderer.setRenderTarget(targets[0]);renderer.clear();renderer.render(scene,c);passes++;});
    blur.uniforms.source.value=targets[0].texture;blur.uniforms.direction.value.set(1/(size*3),0);renderer.setRenderTarget(targets[1]);quad.render(renderer);
    blur.uniforms.source.value=targets[1].texture;blur.uniforms.direction.value.set(0,1/size);renderer.setRenderTarget(targets[2]);quad.render(renderer);signature=next;
   }finally{
    for(const r of records)r.mesh.material=r.original;for(const r of hidden)r.o.visible=r.visible;
    scene.background=background;renderer.shadowMap.enabled=shadow;renderer.autoClear=auto;renderer.setClearColor(clearColor,alpha);renderer.setRenderTarget(previous);
   }
  }enabled.value=1;
 }
 function install(material:MeshPhysicalMaterial,isBaked:()=>boolean){
  const before=material.onBeforeCompile,key=material.customProgramCacheKey.bind(material);
  material.onBeforeCompile=(shader,r)=>{
   before.call(material,shader,r);shader.uniforms.windowVisibilityEnabled=enabled;shader.uniforms.windowVisibilityPosition=position;
   shader.uniforms.windowDepth=map;for(let i=0;i<3;i++)shader.uniforms['windowDepthMatrix'+i]=matrices[i];
   shader.fragmentShader=`uniform float windowVisibilityEnabled;uniform vec3 windowVisibilityPosition;
    uniform sampler2D windowDepth;uniform mat4 windowDepthMatrix0,windowDepthMatrix1,windowDepthMatrix2;
    float apertureVisibility(mat4 projection,vec3 p,float tile){
     vec4 h=projection*vec4(p,1.);vec3 q=h.xyz/h.w*.5+.5;
     if(h.w<=0.||any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))return 1.;
     vec2 uv=clamp(q.xy,vec2(.5/256.),vec2(255.5/256.));
     vec2 moments=texture2D(windowDepth,vec2((uv.x+tile)/3.,uv.y)).rg;
     float d=h.w/12.-.0012;if(d<=moments.x)return 1.;
     float variance=max(moments.y-moments.x*moments.x,.000002);
     float probability=variance/(variance+(d-moments.x)*(d-moments.x));
     return clamp((probability-.25)/.75,0.,1.);
    }\n`+shader.fragmentShader;
   if(!isBaked())shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',ShaderChunk.lights_fragment_begin.replace('rectAreaLight = rectAreaLights[ i ];',`rectAreaLight = rectAreaLights[ i ];
     if(windowVisibilityEnabled>.5&&distance(rectAreaLight.position,(viewMatrix*vec4(windowVisibilityPosition,1.)).xyz)<.001){
      vec3 world=(vec4(geometryPosition-viewMatrix[3].xyz,0.)*viewMatrix).xyz;
      vec3 n=inverseTransformDirection(nonPerturbedNormal,viewMatrix);
      vec3 receiver=world+n*.012;
      float visibility=(apertureVisibility(windowDepthMatrix0,receiver,0.)+apertureVisibility(windowDepthMatrix1,receiver,1.)+apertureVisibility(windowDepthMatrix2,receiver,2.))/3.;
      rectAreaLight.color*=visibility;
     }`));
  };material.customProgramCacheKey=()=>key()+'-window-visibility24-'+isBaked();
 }
 return{configure,register,render,install,setAllowed(value:boolean){allowed=value;if(!value)release();},resources:()=>({windowVisibilityActive:enabled.value===1,windowVisibilityDepthPasses:passes,windowVisibilitySize:targets.length?[3,size,size]:null,windowVisibilityTargetBudgetMiB:targets.length?3*size*size*(4+3*(type===FloatType?8:4))/1048576:0}),dispose(){release();quad.dispose();blur.dispose();for(const m of materials.values())m.dispose();}};
}
