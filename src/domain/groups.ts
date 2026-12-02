import {Matrix4,Quaternion,Vector3} from 'three';
import type {Pose,Scene,WorkspaceState} from './types';

export function groupFor(workspace:WorkspaceState,id:string|null){return id?workspace.objectGroups?.find(g=>g.objectIds.includes(id)):undefined;}
export function currentPose(scene:Scene,workspace:WorkspaceState,id:string):Pose{
 const pose=workspace.objectPoses.find(p=>p.objectId===id)?.pose??scene.objects.find(o=>o.id===id)?.pose.value;
 if(!pose)throw new Error('物体没有可编辑位姿：'+id);return pose;
}
export function groupMembers(workspace:WorkspaceState,ids:Iterable<string>):string[]{
 const members=new Set(ids);for(const group of workspace.objectGroups??[])if(group.objectIds.some(id=>members.has(id)))group.objectIds.forEach(id=>members.add(id));return [...members];
}
export function createObjectGroup(workspace:WorkspaceState,ids:Iterable<string>,id:string){
 const objectIds=groupMembers(workspace,ids);if(objectIds.length<2)throw new Error('至少选择两个物体');
 const retained=(workspace.objectGroups??[]).filter(g=>!g.objectIds.some(id=>objectIds.includes(id)));
 const group={id,label:'组合 '+((workspace.objectGroups?.length??0)+1),objectIds};
 return {...workspace,objectGroups:[...retained,group]};
}
/** Apply one rigid world transform to independent entities; never merge/reparent source meshes. */
export function transformObjectGroup(scene:Scene,workspace:WorkspaceState,id:string,pose:Pose):WorkspaceState{
 const ids=groupFor(workspace,id)?.objectIds??[id];
 const matrix=(p:Pose)=>new Matrix4().compose(new Vector3().fromArray(p.positionM),new Quaternion().fromArray(p.quaternionXyzw),new Vector3(1,1,1));
 const delta=matrix(pose).multiply(matrix(currentPose(scene,workspace,id)).invert());
 const updated=ids.map(objectId=>{
  if(objectId===id)return {objectId,pose:structuredClone(pose)};
  const position=new Vector3(),rotation=new Quaternion();delta.clone().multiply(matrix(currentPose(scene,workspace,objectId))).decompose(position,rotation,new Vector3());
  return {objectId,pose:{positionM:position.toArray() as Pose['positionM'],quaternionXyzw:rotation.normalize().toArray() as Pose['quaternionXyzw']}};
 });
 return {...workspace,objectPoses:[...workspace.objectPoses.filter(p=>!ids.includes(p.objectId)),...updated]};
}
