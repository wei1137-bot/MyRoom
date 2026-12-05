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

interface FiniteShell extends ShellSurface {inverse:Matrix4;worldPlane:Plane;axes:[number,number];polygon?:[number,number][];distances:Float64Array;localSamples:Vector3[];corners:Vector3[]}
export const cutawayThresholds={hideCoverage:.18,keepCoverage:.055,hideDistanceM:.025,keepDistanceM:.002,insetM:.018,retainMarginM:.035};
export const dollhousePolicy={wall:{hide:.10,keep:.035},shortWall:{hide:.025,keep:.006,screenHide:.012,screenKeep:.004},ceiling:{hide:.06,keep:.02,aboveHideM:.02,aboveKeepM:.005,downHide:.02,downKeep:.005}};
const smooth=(a:number,b:number,x:number)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
interface ShellMetric {hide:number;keep:number;distanceM:number;reason?:string;planeHide?:number;planeKeep?:number;screenOverlap?:number;foreground?:boolean;neighborsCut?:number;downward?:number}

/** Segment/finite solid test also catches the return's end cap when the eye is
 * almost coplanar with its broad face. No triangle or pixel ray tracing. */
function crossesBox(eye:Vector3,target:Vector3,box:Box3,inset:number):boolean{
  let first=0,last=1;
  for(let axis=0;axis<3;axis++){const a=eye.getComponent(axis),d=target.getComponent(axis)-a,min=box.min.getComponent(axis)+inset,max=box.max.getComponent(axis)-inset;if(min>max)return false;
    if(Math.abs(d)<1e-10){if(a<min||a>max)return false;continue;}
    const t1=(min-a)/d,t2=(max-a)/d;first=Math.max(first,Math.min(t1,t2));last=Math.min(last,Math.max(t1,t2));if(last<=first)return false;
  }
  return last>1e-5&&first<.99999;
}

/** A small cached set of interior sightlines, not a pixel/triangle visibility pass.
 * Outer walls, the short return and the roof have different display policies.
 * Spatial hysteresis requires neither timers nor an idle animation loop. */
export class FiniteCutaway {
  private readonly shells=new Map<string,FiniteShell>();
  private readonly hidden=new Set<string>();
  readonly samples:Vector3[]=[];
  private readonly weights:Float64Array;
  private readonly polygon:readonly (readonly [number,number])[];
  private readonly height:number;
  private readonly records:Map<string,Scene['objects'][number]>;
  private readonly right=new Vector3();private readonly up=new Vector3();private readonly forward=new Vector3();private readonly delta=new Vector3();
  private readonly metrics=new Map<string,ShellMetric>();
  private readonly localEye=new Vector3();
  private roomScreen=[0,0,0,0];private roomDepth=0;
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
      const short=id==='object.wall-recess-return';
      s={bounds:surface.bounds.clone(),plane:surface.plane.clone(),inverse:new Matrix4(),worldPlane:new Plane(),axes,distances:new Float64Array(this.samples.length),localSamples:short?this.samples.map(()=>new Vector3()):[],corners:short?Array.from({length:8},()=>new Vector3()):[]};
      if(id==='object.floor'||id==='object.ceiling'){const pose=this.records.get(id)?.pose.value;if(pose){const inverse=poseMatrix(pose).invert();s.polygon=this.polygon.map(([x,z])=>{const p=new Vector3(x,pose.positionM[1],z).applyMatrix4(inverse);return[p.x,p.z];});}}
      this.shells.set(id,s);
    }
    s.inverse.copy(world).invert();s.worldPlane.copy(s.plane).applyMatrix4(world);
    for(let i=0;i<this.samples.length;i++){s.distances[i]=s.worldPlane.distanceToPoint(this.samples[i]);s.localSamples[i]?.copy(this.samples[i]).applyMatrix4(s.inverse);}
    for(let i=0;i<s.corners.length;i++)s.corners[i].set(i&1?s.bounds.max.x:s.bounds.min.x,i&2?s.bounds.max.y:s.bounds.min.y,i&4?s.bounds.max.z:s.bounds.min.z).applyMatrix4(world);
  }
  private screenObstruction(s:FiniteShell,camera:PerspectiveCamera,tanX:number,tanY:number){
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity,depth=0;
    const points=s.corners.map(p=>{this.delta.subVectors(p,camera.position);const z=this.delta.dot(this.forward);depth+=z/8;return[this.delta.dot(this.right),this.delta.dot(this.up),z];});
    const add=(p:number[])=>{if(p[2]<camera.near||p[2]>camera.far)return;const x=p[0]/(p[2]*tanX),y=p[1]/(p[2]*tanY);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);};
    points.forEach(add);
    // Clip the twelve box edges to the near/far range before projection.
    for(let i=0;i<8;i++)for(const axis of [1,2,4])if(!(i&axis)){const a=points[i],b=points[i|axis];for(const z of [camera.near,camera.far])if((a[2]-z)*(b[2]-z)<0){const t=(z-a[2])/(b[2]-a[2]);add([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,z]);}}
    const[r0,r1,r2,r3]=this.roomScreen,area=Math.max(1e-8,(r2-r0)*(r3-r1)),overlap=Math.max(0,Math.min(1,r2,maxX)-Math.max(-1,r0,minX))*Math.max(0,Math.min(1,r3,maxY)-Math.max(-1,r1,minY))/area;
    return{overlap,foreground:depth>camera.near&&depth<this.roomDepth-.08};
  }
  evaluate(camera:PerspectiveCamera,enabled=true):ReadonlySet<string>{
    const eye=camera.position;this.inside=eye.y>=0&&eye.y<=this.height&&insideFootprint(eye.x,eye.z,this.polygon);
    if(!enabled||this.inside){this.hidden.clear();this.metrics.clear();return this.hidden;}
    camera.updateMatrixWorld();this.right.setFromMatrixColumn(camera.matrixWorld,0);this.up.setFromMatrixColumn(camera.matrixWorld,1);this.forward.setFromMatrixColumn(camera.matrixWorld,2).negate();
    const tanY=Math.tan(camera.fov*Math.PI/360),tanX=tanY*camera.aspect;let total=0,weightedDepth=0,minX=1,minY=1,maxX=-1,maxY=-1;
    for(let i=0;i<this.samples.length;i++){this.delta.subVectors(this.samples[i],eye);const depth=this.delta.dot(this.forward),edge=depth>camera.near&&depth<camera.far?Math.max(Math.abs(this.delta.dot(this.right))/(depth*tanX),Math.abs(this.delta.dot(this.up))/(depth*tanY)):Infinity;
      this.weights[i]=(1-smooth(.85,1.15,edge))/Math.max(1,this.delta.lengthSq());total+=this.weights[i];weightedDepth+=this.weights[i]*depth;
      if(this.weights[i]>0){const x=this.delta.dot(this.right)/(depth*tanX),y=this.delta.dot(this.up)/(depth*tanY);minX=Math.min(minX,Math.max(-1,x));maxX=Math.max(maxX,Math.min(1,x));minY=Math.min(minY,Math.max(-1,y));maxY=Math.max(maxY,Math.min(1,y));}
    }
    this.roomScreen=[minX,minY,maxX,maxY];this.roomDepth=total>0?weightedDepth/total:0;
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
      const metric:ShellMetric={hide:total>0?strict/total:0,keep:total>0?loose/total:0,distanceM:distance};
      if(id==='object.wall-recess-return'){
        metric.planeHide=metric.hide;metric.planeKeep=metric.keep;let solid=0,retained=0;this.localEye.copy(eye).applyMatrix4(s.inverse);
        for(let i=0;i<this.samples.length;i++)if(this.weights[i]>0){if(crossesBox(this.localEye,s.localSamples[i],s.bounds,cutawayThresholds.insetM))solid+=this.weights[i];if(crossesBox(this.localEye,s.localSamples[i],s.bounds,-cutawayThresholds.retainMarginM))retained+=this.weights[i];}
        metric.hide=Math.max(metric.hide,total>0?solid/total:0);metric.keep=Math.max(metric.keep,total>0?retained/total:0);
      }
      this.metrics.set(id,metric);
    }
    // First settle ordinary walls and the roof, so adjacency uses this frame's
    // decisions regardless of object order. Far-side backdrop walls stay intact.
    for(const[id,s]of this.shells){if(id==='object.wall-recess-return')continue;const m=this.metrics.get(id)!,was=this.hidden.has(id);let cut=false;
      if(id==='object.ceiling'){
        const p=dollhousePolicy.ceiling,downward=this.forward.dot(s.worldPlane.normal),openTop=total>0&&m.distanceM<-(was?p.aboveKeepM:p.aboveHideM)&&downward>(was?p.downKeep:p.downHide);m.downward=downward;
        cut=openTop||(was?m.keep>=p.keep:m.hide>=p.hide);m.reason=openTop?'overhead-opening':cut?'finite-roof-obstruction':'roof-backdrop';
      }else if(id==='object.floor'){
        cut=was?m.keep>=cutawayThresholds.keepCoverage:m.hide>=cutawayThresholds.hideCoverage;m.reason=cut?'finite-floor-obstruction':'floor-backdrop';
      }else{
        const p=dollhousePolicy.wall;cut=m.distanceM<-(was?cutawayThresholds.keepDistanceM:cutawayThresholds.hideDistanceM)&&(was?m.keep>=p.keep:m.hide>=p.hide);m.reason=cut?'finite-front-wall':'far-or-unobstructing-wall';
      }
      if(cut)this.hidden.add(id);else this.hidden.delete(id);
    }
    const short=this.shells.get('object.wall-recess-return');
    if(short){const id='object.wall-recess-return',m=this.metrics.get(id)!,was=this.hidden.has(id),p=dollhousePolicy.shortWall,screen=total>0?this.screenObstruction(short,camera,tanX,tanY):{overlap:0,foreground:false};
      const neighbors=Number(this.hidden.has('object.wall-entry'))+Number(this.hidden.has('object.wall-closet'));m.screenOverlap=screen.overlap;m.foreground=screen.foreground;m.neighborsCut=neighbors;
      const coverage=(was?m.keep>=p.keep:m.hide>=p.hide)&&(screen.foreground||m.hide>=.14);
      const inFront=screen.foreground&&screen.overlap>=(was?p.screenKeep:p.screenHide)&&(neighbors>0||was);
      const orphan=screen.foreground&&neighbors===2&&screen.overlap>=(was?.0005:.001);
      const cut=coverage||inFront||orphan;m.reason=orphan?'open-front-return':inFront?'screen-obstructing-return':coverage?'finite-solid-return':'background-or-clear-return';
      if(cut)this.hidden.add(id);else this.hidden.delete(id);
    }
    return this.hidden;
  }
  diagnostics(){return{inside:this.inside,samples:this.samples.length,shells:[...this.shells.keys()].map(id=>({id,hidden:this.hidden.has(id),...this.metrics.get(id)}))};}
}
