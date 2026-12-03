import {Quaternion,Vector3} from 'three';
export const movementKeys=new Set(['Space','ShiftLeft','ShiftRight','KeyA','KeyD','KeyW','KeyS']);
/** WASD follows camera heading on the floor; Space/Shift always use world Y. */
export function cameraMovementDelta(rotation:Quaternion,keys:ReadonlySet<string>,distance:number):Vector3{
 const horizontal=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0);
 const vertical=(keys.has('Space')?1:0)-(keys.has('ShiftLeft')||keys.has('ShiftRight')?1:0);
 const depth=(keys.has('KeyW')?1:0)-(keys.has('KeyS')?1:0);
 const up=new Vector3(0,1,0),forward=new Vector3(0,0,-1).applyQuaternion(rotation);forward.y=0;
 // At a vertical view, use the camera's right vector to keep a stable floor heading.
 if(forward.lengthSq()<1e-8){const right=new Vector3(1,0,0).applyQuaternion(rotation);right.y=0;forward.crossVectors(up,right);}
 forward.normalize();const right=new Vector3().crossVectors(forward,up).normalize();
 const delta=right.multiplyScalar(horizontal).addScaledVector(forward,depth).addScaledVector(up,vertical);if(delta.lengthSq()>0)delta.normalize().multiplyScalar(distance);return delta;
}
