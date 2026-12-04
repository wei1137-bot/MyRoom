import {Quaternion,Vector3} from 'three';
import type {Scene,Pose,ReferenceCatalog,WorkspaceState} from './types';
import {assertScene} from './validate';
import {bakeInputSignature} from '../render/bake-state';

export const collectionPrefix='/__myroom_collections/';
export interface CollectionManifest {
 version:1;baseSignature:string;
 objects:Scene['objects'];materials:Scene['materials'];assets:Scene['assets'];
 measurements?:Scene['measurements'];
 hostMeshes?:{hostId:string;assetId:string}[];
 attachments:{objectId:string;hostId:string;localPose:Pose}[];
 mesh:{path:string;bytes:number;sha256:string};
}
export function mergeCollections(base:Scene,pack:CollectionManifest,catalog:ReferenceCatalog):Scene {
 if(pack.version!==1||pack.baseSignature!==bakeInputSignature(base))throw Error('周边包与当前主体模型版本不匹配');
 if(!/^runtime\/[a-z0-9-]+\.glb$/.test(pack.mesh.path)||!Number.isSafeInteger(pack.mesh.bytes)||pack.mesh.bytes<1||!/^[a-f0-9]{64}$/.test(pack.mesh.sha256))throw Error('周边包路径或校验信息无效');
 const ids=new Set(pack.objects.map(o=>o.id)),hosts=new Set(base.objects.map(o=>o.id));
 if(ids.size!==pack.objects.length||pack.attachments.length!==ids.size||new Set(pack.attachments.map(a=>a.objectId)).size!==ids.size)throw Error('周边挂接关系不完整');
 for(const a of pack.attachments)if(!ids.has(a.objectId)||!hosts.has(a.hostId)||!a.localPose.positionM.every(Number.isFinite)||!a.localPose.quaternionXyzw.every(Number.isFinite)||a.localPose.positionM.length!==3||a.localPose.quaternionXyzw.length!==4||Math.abs(Math.hypot(...a.localPose.quaternionXyzw)-1)>1e-5)throw Error('周边挂接位姿无效');
 const replacements=pack.hostMeshes??[];
 if(new Set(replacements.map(r=>r.hostId)).size!==replacements.length||replacements.some(r=>!hosts.has(r.hostId)||!pack.assets.some(a=>a.id===r.assetId&&a.kind==='mesh')))throw Error('局部宿主网格替换无效');
 const next=structuredClone(base);next.objects.push(...structuredClone(pack.objects));next.materials.push(...structuredClone(pack.materials));next.assets.push(...structuredClone(pack.assets));
 next.measurements.push(...structuredClone(pack.measurements??[]));
 assertScene(next,catalog);return next;
}
/** Default attachment follows the host's virtual edit; an explicit item edit wins. */
export function collectionPose(id:string,scene:Scene,workspace:WorkspaceState,pack?:CollectionManifest):Pose|null {
 const edited=workspace.objectPoses.find(p=>p.objectId===id)?.pose;if(edited)return edited;
 const attachment=pack?.attachments.find(a=>a.objectId===id),record=scene.objects.find(o=>o.id===id);
 if(!attachment)return record?.pose.value??null;
 const host=workspace.objectPoses.find(p=>p.objectId===attachment.hostId)?.pose??scene.objects.find(o=>o.id===attachment.hostId)?.pose.value;if(!host)return null;
 const q=new Quaternion().fromArray(host.quaternionXyzw),local=attachment.localPose;
 return {positionM:new Vector3().fromArray(local.positionM).applyQuaternion(q).add(new Vector3().fromArray(host.positionM)).toArray(),quaternionXyzw:q.multiply(new Quaternion().fromArray(local.quaternionXyzw)).toArray()};
}
