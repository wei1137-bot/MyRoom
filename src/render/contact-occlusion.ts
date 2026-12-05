import {
  Color, DepthTexture, HalfFloatType, Material, Mesh, MeshDepthMaterial, NearestFilter, NoBlending,
  RGBAFormat, ShaderMaterial, UnsignedIntType, Vector2, WebGLRenderTarget,
  type MeshPhysicalMaterial, type PerspectiveCamera, type Scene, type WebGLRenderer,
} from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

export type ContactMode='off'|'settled'|'always';

// Short-range SSAO from an alpha-aware depth pass. No accumulated/temporal frames,
// no full-colour composer, and no multiplication of direct or emissive lighting.
export function createContactOcclusion(renderer:WebGLRenderer,scene:Scene,camera:PerspectiveCamera){
  let depth:WebGLRenderTarget|undefined,raw:WebGLRenderTarget|undefined,ao:WebGLRenderTarget|undefined,signature='';
  const enabled={value:0},map={value:null as WebGLRenderTarget['texture']|null};
  const screen={value:new Vector2(1,1)},texel={value:new Vector2(1,1)};
  const records:{mesh:Mesh;original:Material|Material[];depth:Material|Material[]}[]=[];
  const materials=new Map<Material,MeshDepthMaterial>();
  const supported=renderer.extensions.has('EXT_color_buffer_float');let depthPasses=0;
  const shader=new ShaderMaterial({
    depthTest:false,depthWrite:false,blending:NoBlending,toneMapped:false,
    uniforms:{tDepth:{value:null},inverseProjection:{value:camera.projectionMatrixInverse},
      projection:{value:camera.projectionMatrix},texel, radius:{value:.16}},
    vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`
      uniform sampler2D tDepth;
      uniform mat4 inverseProjection,projection;
      uniform vec2 texel;
      uniform float radius;
      varying vec2 vUv;
      vec3 positionAt(vec2 uv){
        vec4 p=inverseProjection*vec4(uv*2.-1.,texture2D(tDepth,uv).r*2.-1.,1.);
        return p.xyz/p.w;
      }
      void main(){
        float z=texture2D(tDepth,vUv).r;
        if(z>=.999999){gl_FragColor=vec4(1.);return;}
        vec3 p=positionAt(vUv);
        vec3 l=p-positionAt(vUv-vec2(texel.x,0.)),r=positionAt(vUv+vec2(texel.x,0.))-p;
        vec3 b=p-positionAt(vUv-vec2(0.,texel.y)),t=positionAt(vUv+vec2(0.,texel.y))-p;
        vec3 n=normalize(cross(abs(l.z)<abs(r.z)?l:r,abs(b.z)<abs(t.z)?b:t));
        float pixelRadius=clamp(radius*projection[1][1]/max(-p.z,.02)*.5/texel.y,2.,64.);
        float rotation=mod(gl_FragCoord.x+2.*gl_FragCoord.y,4.)*.196349541;
        float obscurance=0.;
        for(int i=0;i<8;i++){
          float angle=(float(i)+.5)*.785398163+rotation;
          vec2 direction=vec2(cos(angle),sin(angle));
          float horizon=0.;
          for(int j=0;j<3;j++){
            float stepRadius=(float(j)+.7)/3.;
            vec2 uv=vUv+direction*texel*pixelRadius*stepRadius*stepRadius;
            if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))continue;
            vec3 delta=positionAt(uv)-p;
            float d2=dot(delta,delta);
            // A real-distance bias removes flat-surface self occlusion. The range
            // limit prevents a foreground silhouette darkening a distant wall.
            float contribution=max(0.,(dot(n,delta)-.0035)*inversesqrt(max(d2,.00001)));
            contribution*=max(0.,1.-d2/(radius*radius));
            horizon=max(horizon,contribution);
          }
          obscurance+=horizon;
        }
        float visibility=clamp(1.-obscurance*(1.25/8.),.50,1.);
        // Alpha stores linear view depth for bilateral reconstruction in PBR.
        gl_FragColor=vec4(vec3(visibility),-p.z);
      }`,
  });
  const filter=new ShaderMaterial({depthTest:false,depthWrite:false,blending:NoBlending,toneMapped:false,
    uniforms:{tRaw:{value:null},texel},vertexShader:shader.vertexShader,
    fragmentShader:`uniform sampler2D tRaw;uniform vec2 texel;varying vec2 vUv;
      void main(){vec4 center=texture2D(tRaw,vUv);float total=0.,weights=0.;
        for(int x=-2;x<=2;x++)for(int y=-2;y<=2;y++){
          vec4 s=texture2D(tRaw,vUv+vec2(float(x),float(y))*texel);
          float w=exp(-float(x*x+y*y)*.45-abs(s.a-center.a)*45.);
          total+=s.r*w;weights+=w;
        }
        gl_FragColor=vec4(vec3(total/max(weights,.001)),center.a);
      }`});
  const quad=new FullScreenQuad(shader),filterQuad=new FullScreenQuad(filter),clearColor=new Color();
  function release(){depth?.dispose();raw?.dispose();ao?.dispose();depth=raw=ao=undefined;map.value=null;signature='';enabled.value=0;}
  function depthMaterial(original:Material){
    let result=materials.get(original);if(result)return result;
    const source=original as MeshPhysicalMaterial;
    result=new MeshDepthMaterial({side:source.side,alphaTest:source.alphaTest,
      map:source.alphaTest>0?source.map:null,alphaMap:source.alphaMap});
    result.visible=source.visible&&!source.transparent&&!(source.transmission>.3)&&!source.userData.thinClearDisplay;
    result.colorWrite=false;materials.set(original,result);return result;
  }
  function register(mesh:Mesh){
    records.push({mesh,original:mesh.material,depth:Array.isArray(mesh.material)?mesh.material.map(depthMaterial):depthMaterial(mesh.material)});
  }
  function render(active:boolean,revision:string){
    enabled.value=0;if(!active||!supported)return;
    const w=renderer.domElement.width,h=renderer.domElement.height;screen.value.set(w,h);
    const scale=Math.min(.5,480/w,360/h),width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    if(!depth||depth.width!==width||depth.height!==height){
      release();depth=new WebGLRenderTarget(width,height,{format:RGBAFormat,minFilter:NearestFilter,magFilter:NearestFilter});
      depth.depthTexture=new DepthTexture(width,height,UnsignedIntType);
      ao=new WebGLRenderTarget(width,height,{type:HalfFloatType,depthBuffer:false,minFilter:NearestFilter,magFilter:NearestFilter});
      raw=ao.clone();filter.uniforms.tRaw.value=raw.texture;
      texel.value.set(1/width,1/height);shader.uniforms.tDepth.value=depth.depthTexture;map.value=ao.texture;
    }
    camera.updateMatrixWorld();
    const next=[revision,...camera.matrixWorld.elements,...camera.projectionMatrix.elements].join(',');
    if(signature!==next){
      const target=renderer.getRenderTarget(),background=scene.background,shadow=renderer.shadowMap.enabled;
      const autoClear=renderer.autoClear,alpha=renderer.getClearAlpha();renderer.getClearColor(clearColor);
      const hidden:{object:Mesh;visible:boolean}[]=[];
      // Only registered room meshes participate; editor gizmos are never occluders.
      scene.traverse(o=>{if(o instanceof Mesh&&!o.userData.entityId){hidden.push({object:o,visible:o.visible});o.visible=false;}});
      try{
        for(const record of records)record.mesh.material=record.depth;
        scene.background=null;renderer.shadowMap.enabled=false;renderer.autoClear=true;
        renderer.setClearColor(0xffffff,1);renderer.setRenderTarget(depth);renderer.clear();renderer.render(scene,camera);
        renderer.setRenderTarget(raw!);quad.render(renderer);
        renderer.setRenderTarget(ao!);filterQuad.render(renderer);signature=next;depthPasses++;
      }finally{
        for(const record of records)record.mesh.material=record.original;
        for(const record of hidden)record.object.visible=record.visible;
        scene.background=background;renderer.shadowMap.enabled=shadow;renderer.autoClear=autoClear;
        renderer.setClearColor(clearColor,alpha);renderer.setRenderTarget(target);
      }
    }
    enabled.value=1;
  }
  function install(material:MeshPhysicalMaterial,isBaked:()=>boolean){
    // Transparent panes have no stable screen-space depth and must remain clear.
    if(material.transparent||material.transmission>.3||material.userData.thinClearDisplay)return;
    const original=material.onBeforeCompile,key=material.customProgramCacheKey.bind(material);
    material.onBeforeCompile=(shader,r)=>{
      original.call(material,shader,r);
      shader.uniforms.roomContactEnabled=enabled;shader.uniforms.roomContactMap=map;
      shader.uniforms.roomContactScreen=screen;shader.uniforms.roomContactTexel=texel;
      shader.fragmentShader=`uniform float roomContactEnabled;
        uniform sampler2D roomContactMap;
        uniform vec2 roomContactScreen,roomContactTexel;
        float roomContactVisibility(float viewDepth){
          vec2 uv=gl_FragCoord.xy/roomContactScreen;
          vec2 base=(floor(uv/roomContactTexel-.5)+.5)*roomContactTexel;
          vec2 f=clamp((uv-base)/roomContactTexel,0.,1.);
          float total=0.,weightSum=0.;
          for(int x=0;x<2;x++)for(int y=0;y<2;y++){
            vec2 offset=vec2(float(x),float(y));
            vec4 s=texture2D(roomContactMap,base+offset*roomContactTexel);
            float weight=(x==0?1.-f.x:f.x)*(y==0?1.-f.y:f.y);
            weight*=exp(-abs(s.a-viewDepth)*70.);
            total+=s.r*weight;weightSum+=weight;
          }
          return weightSum>.001?total/weightSum:1.;
        }\n`+shader.fragmentShader;
      // Run after source-weighted bounce / indirect maps, before BRDF integration.
      // Baked lightmaps already contain occlusion, so they explicitly bypass SSAO.
      if(!isBaked())shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',
        'if(roomContactEnabled>.5) irradiance*=roomContactVisibility(-geometryPosition.z);\n#include <lights_fragment_end>');
    };
    material.customProgramCacheKey=()=>key()+'-contact-v1-'+isBaked();
  }
  return{register,render,install,release,suspend:()=>{enabled.value=0;},resources:()=>({contactAoSize:ao?[ao.width,ao.height]:null,
    contactAoTargetBudgetMiB:depth?+(depth.width*depth.height*24/1048576).toFixed(3):0,
    contactAoSupported:supported,contactAoDepthPasses:depthPasses,contactAoActive:enabled.value===1}),
    dispose(){release();quad.dispose();filterQuad.dispose();shader.dispose();filter.dispose();for(const material of materials.values())material.dispose();}};
}
