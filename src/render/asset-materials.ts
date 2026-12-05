import {DataTexture,RGBAFormat,RepeatWrapping,SRGBColorSpace,TextureLoader,Vector2,Vector3,type Mesh,type MeshPhysicalMaterial,type Texture} from 'three';
import manifest from '../../data/render-v24/pbr-assets.json';

export type AssetMaterialMode='original'|'library';
/** Local, versioned CC0 derivatives; no remote requests in the room viewer. */
export async function createAssetMaterials(){
 const loader=new TextureLoader(),textures:Texture[]=[];
 const candidates=await Promise.all(manifest.assets.filter(s=>['carpet','wood'].includes(s.id)).map(async spec=>{
  const maps=await Promise.all(spec.files.map(async f=>{const t=await loader.loadAsync('/generated/pbr24/'+f.path.split('/').pop());t.wrapS=t.wrapT=RepeatWrapping;t.flipY=false;t.anisotropy=4;if(f.kind==='color')t.colorSpace=SRGBColorSpace;textures.push(t);return t;}));
  return{...spec,maps};
 }));
 const flat=new DataTexture(new Uint8Array([128,128,255,255]),1,1,RGBAFormat);flat.needsUpdate=true;textures.push(flat);
 const records:{enable:{value:number};id:string}[]=[];let mode:AssetMaterialMode='library';
 // One UV unit is not one metre on the original Blender cube unwrap. Recover
 // its metric derivatives from the largest triangle, without changing any UV.
 function metric(mesh:Mesh,index:number){
  const g=mesh.geometry,p=g.getAttribute('position'),uv=g.getAttribute('uv');if(!uv)return new Vector2(1,1);
  mesh.updateWorldMatrix(true,false);let max=0,result=new Vector2(1,1);const indices=g.index;
  const groups=g.groups.length?g.groups:[{start:0,count:indices?.count??p.count,materialIndex:0}];
  for(const group of groups){if(group.materialIndex!==index)continue;for(let i=group.start;i<group.start+group.count;i+=3){
   const ids=[0,1,2].map(j=>indices?indices.getX(i+j):i+j),v=ids.map(k=>new Vector3().fromBufferAttribute(p,k).applyMatrix4(mesh.matrixWorld)),u=ids.map(k=>new Vector2(uv.getX(k),uv.getY(k)));
   const a=v[1].sub(v[0]),b=v[2].sub(v[0]),area=a.clone().cross(b).length(),du=u[1].sub(u[0]),dv=u[2].sub(u[0]),det=du.x*dv.y-du.y*dv.x;
   if(area<=max||Math.abs(det)<1e-8)continue;max=area;
   result.set(a.clone().multiplyScalar(dv.y).addScaledVector(b,-du.y).length()/Math.abs(det),b.clone().multiplyScalar(du.x).addScaledVector(a,-dv.x).length()/Math.abs(det));
  }}return result;
 }
 function apply(mesh:Mesh,entityId:string,onClone:(source:MeshPhysicalMaterial,copy:MeshPhysicalMaterial)=>void){
  const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
  const next=materials.map((original,i)=>{
   const spec=candidates.find(s=>s.material===original.name&&s.id!=='woven');if(!spec)return original;
   const m=original.clone() as MeshPhysicalMaterial,enable={value:1};m.userData.assetTextures=spec.maps;
   onClone(original as MeshPhysicalMaterial,m);
   const isFabric=spec.id==='cotton';
   const scale=spec.tileM!;const metres=isFabric&&entityId==='object.duvet'?new Vector2(1.68/4,2.08/5):metric(mesh,i);
   const repeat=new Vector2(metres.x/scale[0],metres.y/scale[1]);
   // Preserve duvet23's broad crumple normal; add cotton only at the scan scale.
   m.normalMap??=flat;const before=m.onBeforeCompile;
   m.onBeforeCompile=(shader,r)=>{
    before.call(m,shader,r);Object.assign(shader.uniforms,{assetEnable:enable,assetRepeat:{value:repeat},assetColor:{value:spec.maps[0]},assetNormal:{value:spec.maps[1]},assetRough:{value:spec.maps[2]}});
    const decl='varying vec2 assetUv;';shader.vertexShader=decl+'\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nassetUv=uv;');
    shader.fragmentShader=`${decl}\nuniform float assetEnable;uniform vec2 assetRepeat;uniform sampler2D assetColor,assetNormal,assetRough;\n`+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
      vec3 assetAlbedo=texture2D(assetColor,assetUv*assetRepeat).rgb;
      diffuseColor.rgb=mix(diffuseColor.rgb,assetAlbedo,assetEnable);`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
      roughnessFactor=mix(roughnessFactor,texture2D(assetRough,assetUv*assetRepeat).g,assetEnable);`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec3 assetN=texture2D(assetNormal,assetUv*assetRepeat).xyz*2.-1.;
      assetN.xy*=${spec.normal};
      ${isFabric?'assetN.xy+=mapN.xy;assetN.z*=mapN.z;':''}
      normal=normalize(mix(normal,normalize(tbn*assetN),assetEnable));`);
   };
   m.customProgramCacheKey=()=>'asset-pbr24-'+spec.id;
   records.push({enable,id:spec.id});return m;
  });mesh.material=Array.isArray(mesh.material)?next:next[0];setMode(mode);
 }
 function setMode(next:AssetMaterialMode){mode=next;for(const r of records)r.enable.value=next==='original'?0:1;}
 return{apply,setMode,resources:()=>({assetMaterialMode:mode,assetMaterialCount:records.length,assetTextureBudgetMiB:+(textures.reduce((n,t)=>n+((t.image as {width?:number})?.width??1)*((t.image as {height?:number})?.height??1)*4*4/3,0)/1048576).toFixed(2)}),dispose:()=>textures.forEach(t=>t.dispose())};
}
