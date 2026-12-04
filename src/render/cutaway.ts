import { Box3, Matrix4, Mesh, Object3D, PerspectiveCamera, Plane, Quaternion, Vector3 } from 'three';
import type { Pose, Scene } from '../domain/types';
import {insideFootprint} from '../domain/geometry';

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

/** Collectibles inherit the same shell cut as their host; otherwise opaque backs
 * remain floating in front of the cut wall. Retain meshes in shadow layer 1. */
export function attachedShell(id:string,parents:ReadonlyMap<string,string>=new Map()):string{
 const seen=new Set<string>();let current=id;
 while(!seen.has(current)){seen.add(current);if(shellAttachments[current])return shellAttachments[current];const parent=parents.get(current);if(!parent)return current;current=parent;}
 return id;
}

/** Hide only on the exterior side; an interior camera still sees a complete room. */
export function outsideShell(camera:Vector3,plane:Plane,world?:Matrix4):boolean {
  return (world?plane.clone().applyMatrix4(world):plane).distanceToPoint(camera)<-.005;
}

export function poseMatrix(pose:Pose):Matrix4 {
  return new Matrix4().compose(new Vector3().fromArray(pose.positionM),new Quaternion().fromArray(pose.quaternionXyzw),new Vector3(1,1,1));
}

export interface ShellSurface {bounds:Box3;plane:Plane}
/** Read real mesh extents once. Tall wall faces exclude the projecting skirting
 * when finding the room-facing surface, but keep it in the finite segment bounds. */
export function measureShell(root:Object3D,normal:Vector3):ShellSurface|null{
  root.updateMatrixWorld(true);const inverse=root.matrixWorld.clone().invert(),bounds=new Box3(),point=new Vector3(),local=new Matrix4();let front=-Infinity;
  root.traverse(child=>{if(!(child instanceof Mesh))return;const positions=child.geometry.getAttribute('position');if(!positions)return;local.multiplyMatrices(inverse,child.matrixWorld);
    for(let i=0;i<positions.count;i++){point.fromBufferAttribute(positions,i).applyMatrix4(local);bounds.expandByPoint(point);if(Math.abs(normal.y)>.5||point.y>.12)front=Math.max(front,normal.dot(point));}
  });
  return bounds.isEmpty()||!Number.isFinite(front)?null:{bounds,plane:new Plane(normal.clone(),-front)};
}

interface FiniteShell extends ShellSurface {inverse:Matrix4;worldPlane:Plane;axes:[number,number];polygon?:[number,number][];distances:Float64Array}
export const cutawayThresholds={hideCoverage:.18,keepCoverage:.055,hideDistanceM:.025,keepDistanceM:.002,insetM:.018,retainMarginM:.035};
const smooth=(a:number,b:number,x:number)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};

/** A small cached set of interior sightlines, not a pixel/triangle visibility pass.
 * Every shell is independent. Two finite-coverage thresholds provide spatial
 * hysteresis without timers or an idle animation loop. */
export class FiniteCutaway {
  private readonly shells=new Map<string,FiniteShell>();
  private readonly hidden=new Set<string>();
  readonly samples:Vector3[]=[];
  private readonly weights:Float64Array;
  private readonly polygon:readonly (readonly [number,number])[];
  private readonly height:number;
  private readonly records:Map<string,Scene['objects'][number]>;
  private readonly right=new Vector3();private readonly up=new Vector3();private readonly forward=new Vector3();private readonly delta=new Vector3();
  private readonly metrics=new Map<string,{hide:number;keep:number;distanceM:number}>();
  private inside=false;
  constructor(data:Scene){
    this.polygon=data.room.outlineXZ?.value??[];this.height=data.room.heightM.value??2.44;this.records=new Map(data.objects.map(o=>[o.id,o]));
    if(this.polygon.length){const xs=this.polygon.map(p=>p[0]),zs=this.polygon.map(p=>p[1]),minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
      for(let j=0;j<8;j++)for(let i=0;i<7;i++){const x=minX+(i+.5)/7*(maxX-minX),z=minZ+(j+.5)/8*(maxZ-minZ);
        if(![[0,0],[.13,0],[-.13,0],[0,.13],[0,-.13]].every(([dx,dz])=>insideFootprint(x+dx,z+dz,this.polygon)))continue;
        for(const y of [.22,.50,.77])this.samples.push(new Vector3(x,this.height*y,z));
      }
    }
    this.weights=new Float64Array(this.samples.length);
  }
  setShell(id:string,surface:ShellSurface,world:Matrix4){
    let s=this.shells.get(id);
    if(!s){const n=surface.plane.normal,normalAxis=Math.abs(n.x)>.5?0:Math.abs(n.y)>.5?1:2,axes=[0,1,2].filter(i=>i!==normalAxis) as [number,number];
      s={bounds:surface.bounds.clone(),plane:surface.plane.clone(),inverse:new Matrix4(),worldPlane:new Plane(),axes,distances:new Float64Array(this.samples.length)};
      if(id==='object.floor'||id==='object.ceiling'){const pose=this.records.get(id)?.pose.value;if(pose){const inverse=poseMatrix(pose).invert();s.polygon=this.polygon.map(([x,z])=>{const p=new Vector3(x,pose.positionM[1],z).applyMatrix4(inverse);return[p.x,p.z];});}}
      this.shells.set(id,s);
    }
    s.inverse.copy(world).invert();s.worldPlane.copy(s.plane).applyMatrix4(world);
    for(let i=0;i<this.samples.length;i++)s.distances[i]=s.worldPlane.distanceToPoint(this.samples[i]);
  }
  evaluate(camera:PerspectiveCamera,enabled=true):ReadonlySet<string>{
    const eye=camera.position;this.inside=eye.y>=0&&eye.y<=this.height&&insideFootprint(eye.x,eye.z,this.polygon);
    if(!enabled||this.inside){this.hidden.clear();this.metrics.clear();return this.hidden;}
    camera.updateMatrixWorld();this.right.setFromMatrixColumn(camera.matrixWorld,0);this.up.setFromMatrixColumn(camera.matrixWorld,1);this.forward.setFromMatrixColumn(camera.matrixWorld,2).negate();
    const tanY=Math.tan(camera.fov*Math.PI/360),tanX=tanY*camera.aspect;let total=0;
    for(let i=0;i<this.samples.length;i++){this.delta.subVectors(this.samples[i],eye);const depth=this.delta.dot(this.forward),edge=depth>camera.near&&depth<camera.far?Math.max(Math.abs(this.delta.dot(this.right))/(depth*tanX),Math.abs(this.delta.dot(this.up))/(depth*tanY)):Infinity;
      this.weights[i]=(1-smooth(.85,1.15,edge))/Math.max(1,this.delta.lengthSq());total+=this.weights[i];
    }
    for(const[id,s]of this.shells){const distance=s.worldPlane.distanceToPoint(eye),e=s.inverse.elements,minU=s.bounds.min.getComponent(s.axes[0]),maxU=s.bounds.max.getComponent(s.axes[0]),minV=s.bounds.min.getComponent(s.axes[1]),maxV=s.bounds.max.getComponent(s.axes[1]);let strict=0,loose=0;
      if(total>1e-9)for(let i=0;i<this.samples.length;i++){const weight=this.weights[i];if(weight===0)continue;const denominator=distance-s.distances[i];if(Math.abs(denominator)<1e-9)continue;const t=distance/denominator;if(t<=0||t>=1)continue;
        const p=this.samples[i],x=eye.x+(p.x-eye.x)*t,y=eye.y+(p.y-eye.y)*t,z=eye.z+(p.z-eye.z)*t;
        const a=e[0]*x+e[4]*y+e[8]*z+e[12],b=e[1]*x+e[5]*y+e[9]*z+e[13],c=e[2]*x+e[6]*y+e[10]*z+e[14];
        if(s.polygon&&!insideFootprint(a,c,s.polygon))continue;
        // The two tangent coordinates, not an unbounded half-space.
        const u=s.axes[0]===0?a:b,v=s.axes[1]===1?b:c;
        const edge=Math.min(u-minU,maxU-u,v-minV,maxV-v);
        if(edge>=-cutawayThresholds.retainMarginM)loose+=weight;
        if(edge>=cutawayThresholds.insetM)strict+=weight;
      }
      const hide=total>0?strict/total:0,keep=total>0?loose/total:0;this.metrics.set(id,{hide,keep,distanceM:distance});
      // Either side can occlude another lobe of a concave room. The actual ray
      // crossing and segment extent determine this, rather than normal sign alone.
      if(this.hidden.has(id)){if(keep<cutawayThresholds.keepCoverage||Math.abs(distance)<cutawayThresholds.keepDistanceM)this.hidden.delete(id);}
      else if(hide>=cutawayThresholds.hideCoverage&&Math.abs(distance)>=cutawayThresholds.hideDistanceM)this.hidden.add(id);
    }
    return this.hidden;
  }
  diagnostics(){return{inside:this.inside,samples:this.samples.length,shells:[...this.shells.keys()].map(id=>({id,hidden:this.hidden.has(id),...this.metrics.get(id)}))};}
}
