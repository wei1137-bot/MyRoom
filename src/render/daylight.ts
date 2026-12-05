import {Color,Matrix4,RectAreaLight,Vector3,type MeshPhysicalMaterial,type Scene} from 'three';

export type DaylightMode='legacy'|'diffuse';
/** Effective transmitted aperture, not an additional fixture or measured daylight. */
export const daylightTuning={widthM:1.83,heightM:1.45,localCenter:[0,.80,.055] as const,
  fluxGain:.18,slatTransmission:.010};

export function createDaylight(scene:Scene){
  const sky=new RectAreaLight();sky.name='window.sky-effective-aperture';
  const inverse={value:new Matrix4()},transmitted={value:new Color(0)};
  let active=false,mode:DaylightMode='diffuse';
  function configure(matrix:Matrix4,enabled:boolean,color:Color,flux:number,nextMode:DaylightMode){
    enabled=enabled&&nextMode!=='legacy';
    active=enabled;mode=nextMode;inverse.value.copy(matrix).invert();
    if(!enabled){scene.remove(sky);transmitted.value.setRGB(0,0,0);return 0;}
    if(!sky.parent)scene.add(sky);
    const center=new Vector3(...daylightTuning.localCenter).applyMatrix4(matrix);
    const facing=new Vector3(0,0,1).transformDirection(matrix);
    const up=new Vector3(0,1,0).transformDirection(matrix);
    sky.position.copy(center);sky.up.copy(up);sky.lookAt(center.clone().add(facing));
    sky.width=daylightTuning.widthM;sky.height=daylightTuning.heightM;
    const effectiveFlux=flux*daylightTuning.fluxGain;
    // The diffuse component represents sky scattered through the closed slats.
    sky.color.copy(color);sky.power=effectiveFlux;
    // The visible slat luminance is distinct from flux transmitted into the room.
    transmitted.value.copy(color).multiplyScalar(flux/(Math.PI*sky.width*sky.height)*daylightTuning.slatTransmission);
    return effectiveFlux;
  }
  function installSlatTransmission(material:MeshPhysicalMaterial,isBaked:()=>boolean){
    const before=material.onBeforeCompile,key=material.customProgramCacheKey.bind(material);
    material.onBeforeCompile=(shader,r)=>{
      before.call(material,shader,r);shader.uniforms.windowInverse=inverse;shader.uniforms.windowTransmitted=transmitted;
      shader.fragmentShader='uniform mat4 windowInverse;\nuniform vec3 windowTransmitted;\n'+shader.fragmentShader;
      if(!isBaked())shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        vec3 windowWorld=(vec4(-vViewPosition-viewMatrix[3].xyz,0.)*viewMatrix).xyz;
        vec3 windowLocal=(windowInverse*vec4(windowWorld,1.)).xyz;
        vec3 windowNormal=mat3(windowInverse)*inverseTransformDirection(normal,viewMatrix);
        // Packed material also contains the frame; only the actual slat band
        // receives thin-sheet backscatter. Original albedo / normals stay intact.
        float slat=step(windowLocal.z,-.045)*step(.055,windowLocal.y)*step(windowLocal.y,1.49)*step(abs(windowLocal.x),.92);
        float slatFace=.25+.75*abs(windowNormal.y);
        totalEmissiveRadiance+=diffuseColor.rgb*windowTransmitted*slat*slatFace;`);
    };
    material.customProgramCacheKey=()=>key()+'-window-transmitted-v1-'+isBaked();
  }
  return{configure,installSlatTransmission,resources:()=>({daylightActive:active,daylightMode:mode,
    daylightSkyPower:active?sky.power:0,daylightPositionM:active?sky.position.toArray():null}),
    dispose(){scene.remove(sky);sky.dispose();}};
}
