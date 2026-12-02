import {Quaternion,Vector3} from 'three';
/** Camera-plane translation. W/S = screen up/down, A/D = screen left/right. */
export function cameraPanDelta(rotation:Quaternion,keys:ReadonlySet<string>,distance:number):Vector3{
 const horizontal=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0);
 const vertical=(keys.has('KeyW')?1:0)-(keys.has('KeyS')?1:0);
 const local=new Vector3(horizontal,vertical,0);if(local.lengthSq()>0)local.normalize().multiplyScalar(distance).applyQuaternion(rotation);return local;
}
