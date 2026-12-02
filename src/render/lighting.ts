import {Color,Matrix4,Quaternion,SRGBColorSpace,Vector3} from 'three';
import type {Pose} from '../domain/types';

/** Approximate white-light chromaticity; not a spectral or colorimeter calibration. */
export function kelvinColor(kelvin:number):Color {
  const t=kelvin/100;
  const red=t<=66?255:329.698727446*Math.pow(t-60,-.1332047592);
  const green=t<=66?99.4708025861*Math.log(t)-161.1195681661:288.1221695283*Math.pow(t-60,-.0755148492);
  const blue=t>=66?255:t<=19?0:138.5177312231*Math.log(t-10)-305.0447927307;
  return new Color().setRGB(Math.min(255,Math.max(0,red))/255,Math.min(255,Math.max(0,green))/255,Math.min(255,Math.max(0,blue))/255,SRGBColorSpace);
}
/** Uniform cone approximation; penumbra and real measured IES are not represented. */
export function spotCandela(lumens:number,fullConeAngle:number):number {
  if(lumens<0||fullConeAngle<=0||fullConeAngle>Math.PI)throw new Error('Invalid luminous output or full cone angle');
  return lumens/(2*Math.PI*(1-Math.cos(fullConeAngle/2)));
}
export function fixtureLightPose(light:Pose,base:Pose,current:Matrix4):Pose {
  const matrix=(pose:Pose)=>new Matrix4().compose(new Vector3().fromArray(pose.positionM),new Quaternion().fromArray(pose.quaternionXyzw),new Vector3(1,1,1));
  const position=new Vector3(),rotation=new Quaternion();current.clone().multiply(matrix(base).invert()).multiply(matrix(light)).decompose(position,rotation,new Vector3());
  return {positionM:position.toArray() as Pose['positionM'],quaternionXyzw:rotation.toArray() as Pose['quaternionXyzw']};
}
