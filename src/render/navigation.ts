import {Euler,Quaternion,Vector3} from 'three';
import {assertCamera,type CameraState} from '../domain/calibration';
export type NavigationMode='fly'|'orbit';
export interface NavigationState {mode:NavigationMode;speedMps:number;locked:boolean;pointerLocked:boolean;selected:boolean}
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

/** No positional component: mouse look rotates at the eye, independently of any pivot. */
export function flyLook(rotation:Quaternion,dx:number,dy:number):void{
 const angles=new Euler().setFromQuaternion(rotation,'YXZ');
 angles.y-=dx*.0025;angles.x=Math.max(-Math.PI/2+.001,Math.min(Math.PI/2-.001,angles.x-dy*.0025));
 rotation.setFromEuler(angles);
}
export const clampFlySpeed=(speed:number)=>Math.max(.1,Math.min(8,Number.isFinite(speed)?speed:1.8));
export const wheelFlySpeed=(speed:number,deltaPixels:number)=>clampFlySpeed(speed*Math.exp(-Math.max(-240,Math.min(240,deltaPixels))*.002));

/** Use RAF's stable presentation clock, not jittery CPU submission time + a timer.
 * Retain fractional phase at high refresh rates; a settled loop has no pending work. */
export class PresentationGate {
 private last:number|null=null;
 accept(timestamp:number|undefined,period=1000/60){
  if(timestamp===undefined)return true;
  if(this.last===null||timestamp-this.last>250){this.last=timestamp;return true;}
  const elapsed=timestamp-this.last;if(elapsed<period-.75)return false;
  this.last+=Math.max(1,Math.floor((elapsed+.75)/period))*period;return true;
 }
}

/** Integrate at input edges as well as frames. Idle time never enters a new key press;
 * key release between frames still accounts for the final held interval. No 50ms cap. */
export class FlightMotion {
 readonly keys=new Set<string>();
 speedMps=1.8;
 private last:number|null=null;
 private pending=new Vector3();
 private advance(now:number,rotation:Quaternion){
  if(this.last!==null){const dt=Math.max(0,now-this.last)/1000,delta=cameraMovementDelta(rotation,this.keys,dt);
   delta.x*=this.speedMps;delta.z*=this.speedMps;delta.y*=this.speedMps*1.3/1.8;this.pending.add(delta);}
  this.last=this.keys.size?now:null;
 }
 setKey(code:string,down:boolean,now:number,rotation:Quaternion){this.advance(now,rotation);if(down)this.keys.add(code);else this.keys.delete(code);this.last=this.keys.size?now:null;}
 setSpeed(speed:number,now:number,rotation:Quaternion){this.advance(now,rotation);this.speedMps=clampFlySpeed(speed);}
 takeDelta(now:number,rotation:Quaternion){this.advance(now,rotation);const delta=this.pending.clone();this.pending.set(0,0,0);return delta;}
 clear(){this.keys.clear();this.last=null;this.pending.set(0,0,0);}
}

export interface SavedNavigation {version:1;projectId:string;mode:NavigationMode;speedMps:number;camera:CameraState}
export const navigationStorageKey=(id:string)=>'room-twin.navigation.v1:'+id;
export function readNavigation(text:string|null,projectId:string):SavedNavigation|null{
 try{if(!text||text.length>8192)return null;const saved=JSON.parse(text) as SavedNavigation;
  if(saved.version!==1||saved.projectId!==projectId||!['fly','orbit'].includes(saved.mode)||!Number.isFinite(saved.speedMps)||saved.speedMps<.1||saved.speedMps>8)return null;
  assertCamera(saved.camera);return saved;
 }catch{return null;}
}
