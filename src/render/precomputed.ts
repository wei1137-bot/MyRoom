import {
  DataTexture,DataUtils,RGBAFormat,UnsignedByteType,EquirectangularReflectionMapping,HalfFloatType,LinearFilter,LinearSRGBColorSpace,
  Mesh,OrthographicCamera,PlaneGeometry,PMREMGenerator,Scene as ThreeScene,ShaderMaterial,
  Texture,Vector3,WebGLRenderer,WebGLRenderTarget,
} from 'three';
import type {LightingManifest,RenderAsset} from './bake-state';

export async function verifiedBytes(asset:RenderAsset):Promise<ArrayBuffer>{
  const response=await fetch('/generated/'+asset.path.slice('assets/runtime/'.length)+'?v='+asset.sha256.slice(0,12));
  if(!response.ok)throw new Error(`${asset.path}: HTTP ${response.status}`);
  const bytes=await response.arrayBuffer(),hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
  if(hash!==asset.sha256)throw new Error('派生运行资产哈希不匹配: '+asset.path);return bytes;
}
async function basisPixels(asset:RenderAsset,width:number,height:number,flipY:boolean):Promise<Uint8Array>{
  // RGBM alpha is numeric data. Bypass HTML image alpha/color conversions entirely.
  const bytes=await verifiedBytes(asset),stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const raw=new Uint8Array(await new Response(stream).arrayBuffer());
  if(raw.length!==width*height*4)throw new Error('Invalid RGBM byte dimensions: '+asset.path);
  if(flipY)for(let y=0;y<height/2;y++){const a=y*width*4,b=(height-1-y)*width*4,row=raw.slice(a,a+width*4);raw.copyWithin(a,b,b+width*4);raw.set(row,b);}
  return raw;
}
const samplePoints=Array.from({length:64},(_,i)=>[(i%8+.5)/8,(Math.floor(i/8)+.5)/8]);
async function basisTexture(renderer:WebGLRenderer,asset:RenderAsset,width:number,height:number,flipY:boolean):Promise<DataTexture>{
  const raw=await basisPixels(asset,width,height,flipY),texture=new DataTexture(raw,width,height,RGBAFormat,UnsignedByteType);
  texture.userData.samples=samplePoints.map(([u,v])=>Array.from(raw.subarray((Math.floor(v*height)*width+Math.floor(u*width))*4,(Math.floor(v*height)*width+Math.floor(u*width))*4+4)));
  texture.flipY=false;texture.generateMipmaps=false;texture.minFilter=LinearFilter;texture.magFilter=LinearFilter;
  // GPU upload is complete before onUpdate. Keep only 64 diagnostic samples;
  // context restoration reloads the verified compressed backing asset on demand.
  texture.onUpdate=()=>{texture.image.data=null;};texture.needsUpdate=true;renderer.initTexture(texture);return texture;
}
export async function createPrecomputedLighting(renderer:WebGLRenderer,manifest:LightingManifest,onRestored:()=>void=()=>{}){
  if(!renderer.extensions.has('EXT_color_buffer_float'))throw new Error('此设备不支持浮点光照合成目标，使用动态低开销预览。');
  const count=manifest.lights.length;
  const [probeWidth,probeHeight]=manifest.reflectionSize??[512,256];
  if(count>8)throw new Error('当前合成器最多8个独立基底；请扩展分批累加，不能静默漏灯。');
  const load=async(assets:RenderAsset[],width:number,height:number,flip:boolean)=>{
    const results=await Promise.allSettled(assets.map(a=>basisTexture(renderer,a,width,height,flip))),failed=results.find(r=>r.status==='rejected');
    if(failed){for(const result of results)if(result.status==='fulfilled')result.value.dispose();throw failed.reason;}
    return results.map(r=>(r as PromiseFulfilledResult<DataTexture>).value);
  };
  const diffuse=await load(manifest.lights.map(l=>l.diffuse),manifest.atlasSize,manifest.atlasSize,false);
  let probes:DataTexture[];
  try{probes=await load(manifest.lights.map(l=>l.reflection),probeWidth,probeHeight,true);}catch(error){for(const t of diffuse)t.dispose();throw error;}
  const uniforms:Record<string,{value:unknown}>={};
  for(let i=0;i<count;i++){uniforms['basis'+i]={value:diffuse[i]};uniforms['range'+i]={value:manifest.lights[i].diffuse.range};uniforms['weight'+i]={value:new Vector3()};}
  const material=new ShaderMaterial({toneMapped:false,depthTest:false,depthWrite:false,uniforms,vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:`varying vec2 vUv;${manifest.lights.map((_,i)=>`uniform sampler2D basis${i};uniform float range${i};uniform vec3 weight${i};`).join('')}void main(){vec3 sum=vec3(0.);${manifest.lights.map((_,i)=>`{vec4 t=texture2D(basis${i},vUv);sum+=t.rgb*t.a*range${i}*weight${i};}`).join('')}gl_FragColor=vec4(sum,1.);}`});
  const quad=new Mesh(new PlaneGeometry(2,2),material),scene=new ThreeScene(),camera=new OrthographicCamera(-1,1,1,-1,0,1);scene.add(quad);
  const target=(w:number,h:number)=>{const t=new WebGLRenderTarget(w,h,{type:HalfFloatType,minFilter:LinearFilter,magFilter:LinearFilter,depthBuffer:false,stencilBuffer:false});t.texture.colorSpace=LinearSRGBColorSpace;return t;};
  const lightmap=target(manifest.atlasSize,manifest.atlasSize),probeTarget=target(probeWidth,probeHeight);probeTarget.texture.mapping=EquirectangularReflectionMapping;
  const pmrem=new PMREMGenerator(renderer);let reflection:ReturnType<PMREMGenerator['fromEquirectangular']>|null=null,dirty=true,probeDirty=true;
  let weightKey='',lastProbe=-Infinity,disposed=false;
  const restore=async()=>{
    try{
      await Promise.all(manifest.lights.flatMap((l,i)=>[[l.diffuse,diffuse[i],manifest.atlasSize,manifest.atlasSize,false],[l.reflection,probes[i],probeWidth,probeHeight,true]].map(async entry=>{
        const [asset,texture,w,h,flip]=entry as [RenderAsset,DataTexture,number,number,boolean];const raw=await basisPixels(asset,w,h,flip);if(disposed)return;texture.image.data=raw;texture.needsUpdate=true;renderer.initTexture(texture);
      })));
      if(!disposed){dirty=probeDirty=true;onRestored();}
    }catch(error){console.error('光照纹理恢复失败，请重新载入场景',error);}
  };
  renderer.domElement.addEventListener('webglcontextrestored',restore);
  const weights:Vector3[]=manifest.lights.map(()=>new Vector3());
  const compose=(textures:Texture[],ranges:number[],destination:WebGLRenderTarget,scale:number)=>{
    for(let i=0;i<count;i++){uniforms['basis'+i].value=textures[i];uniforms['range'+i].value=ranges[i]*scale;(uniforms['weight'+i].value as Vector3).copy(weights[i]);}
    const previous=renderer.getRenderTarget();renderer.setRenderTarget(destination);renderer.render(scene,camera);renderer.setRenderTarget(previous);
  };
  return {
    texture:lightmap.texture,
    get environment(){return reflection?.texture??null;},
    validate(){
      let maxAbsoluteError=0,signal=0,error=0,outsideHalfFloatTolerance=0;const pixel=new Uint16Array(4),size=manifest.atlasSize;
      for(const [index,[u,v]] of samplePoints.entries()){
        const x=Math.floor(u*size),y=Math.floor(v*size);renderer.readRenderTargetPixels(lightmap,x,y,1,1,pixel);
        for(let c=0;c<3;c++){let expected=0;for(let i=0;i<count;i++){const bytes=diffuse[i].userData.samples[index] as number[];expected+=bytes[c]/255*bytes[3]/255*manifest.lights[i].diffuse.range*weights[i].getComponent(c)*Math.PI;}
          const actual=DataUtils.fromHalfFloat(pixel[c]),delta=Math.abs(actual-expected);maxAbsoluteError=Math.max(maxAbsoluteError,delta);signal+=expected**2;error+=delta**2;
          // Binary16 has ten fraction bits. Bright V5 texels need a relative bound;
          // the absolute floor only covers float arithmetic and subnormal values.
          if(!Number.isFinite(actual)||delta>Math.max(1e-6,Math.abs(expected)/1024))outsideHalfFloatTolerance++;}
      }
      return {maxAbsoluteError,signal,relativeRmse:Math.sqrt(error/Math.max(signal,1e-20)),outsideHalfFloatTolerance,passed:outsideHalfFloatTolerance===0,description:'64 GPU atlas readbacks versus CPU linear RGB basis sum; per-channel bound max(1e-6, abs(expected)/1024) for binary16 precision'};
    },
    setWeights(value:[number,number,number][]){const key=JSON.stringify(value);if(key===weightKey)return;weightKey=key;value.forEach((v,i)=>weights[i].fromArray(v));dirty=probeDirty=true;},
    render(reflections:boolean,forceProbe=false){
      if(dirty){compose(diffuse,manifest.lights.map(l=>l.diffuse.range),lightmap,Math.PI);dirty=false;}
      if(reflections&&probeDirty&&(forceProbe||performance.now()-lastProbe>180)){
        compose(probes,manifest.lights.map(l=>l.reflection.range),probeTarget,1);
        reflection=pmrem.fromEquirectangular(probeTarget.texture,reflection??undefined);lastProbe=performance.now();probeDirty=false;
      }
      return reflections&&probeDirty;
    },
    resourceEstimate(){return {basisTextureMiB:+((manifest.atlasSize**2*4*count+probeWidth*probeHeight*4*count)/1048576).toFixed(2),compositeTargetsMiB:+((manifest.atlasSize**2*8+probeWidth*probeHeight*8)/1048576).toFixed(2),reflectionProbeMiB:reflection?+(reflection.width*reflection.height*8/1048576).toFixed(2):0,estimateNote:'GPU byte budget estimate; not driver-measured VRAM'};},
    dispose(){disposed=true;renderer.domElement.removeEventListener('webglcontextrestored',restore);for(const t of [...diffuse,...probes])t.dispose();lightmap.dispose();probeTarget.dispose();reflection?.dispose();pmrem.dispose();quad.geometry.dispose();material.dispose();},
  };
}
