import { Matrix4, Plane, Quaternion, Vector3 } from 'three';
import type { Pose, Scene } from '../domain/types';

/** Room-facing planes in each shell object's own coordinates (meters, Y-up). */
export function shellPlanes(data:Scene):Map<string,Plane> {
  const planes=new Map<string,Plane>();
  for(const object of data.objects){
    const size=object.dimensionsM.value;if(!size)continue;
    const definitions:Record<string,[number,number,number,number]>={
      'object.wall-west':[1,0,0,-size[0]/2],
      'object.wall-east':[-1,0,0,-size[0]/2],
      'object.wall-window':[0,0,1,-size[2]/2],
      'object.wall-entry':[0,0,-1,-size[2]/2],
      'object.wall-closet':[0,0,-1,-size[2]/2],
      'object.wall-recess-return':[-1,0,0,-size[0]/2],
      'object.ceiling':[0,-1,0,0],
      'object.floor':[0,1,0,-size[1]],
    };
    const p=definitions[object.id];if(p)planes.set(object.id,new Plane(new Vector3(p[0],p[1],p[2]),p[3]));
  }
  return planes;
}

export const shellAttachments:Record<string,string>={
  'object.door-entry':'object.wall-entry',
  'object.door-closet':'object.wall-closet',
  'object.window-blinds':'object.wall-window',
  'object.fan':'object.ceiling',
  'object.ceiling-vent':'object.ceiling',
  'object.felt-board':'object.wall-east',
};

/** Hide only on the exterior side; an interior camera still sees a complete room. */
export function outsideShell(camera:Vector3,plane:Plane,world?:Matrix4):boolean {
  return (world?plane.clone().applyMatrix4(world):plane).distanceToPoint(camera)<-.005;
}

export function poseMatrix(pose:Pose):Matrix4 {
  return new Matrix4().compose(new Vector3().fromArray(pose.positionM),new Quaternion().fromArray(pose.quaternionXyzw),new Vector3(1,1,1));
}
