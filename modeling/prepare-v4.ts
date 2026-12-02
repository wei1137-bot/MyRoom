import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Matrix4,Quaternion,Vector3} from 'three';
import {fixtureLightPose} from '../src/render/lighting';
import type {Fact,Pose,Scene,ReferenceCatalog,Vec3} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/archive/v2/scene.json','utf8')) as Scene;
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
const sourcePaths=['data/raw/2026-12-03-v4/user-correction.txt','data/raw/2026-12-03-v4/cabinet-orientation-confirmation.txt'];
const sourceIds=await Promise.all(sourcePaths.map(async p=>{const hash=createHash('sha256').update(await readFile(p)).digest('hex');const ref=catalog.sources.find(s=>s.sha256===hash);if(!ref)throw new Error('Unregistered correction '+p);return ref.id;}));
const object=(id:string)=>scene.objects.find(o=>o.id===id)!;
const oldPoses=new Map(scene.objects.map(o=>[o.id,structuredClone(o.pose.value!)]));
const estimated=<T>(value:T,notes:string,unit='m',error=.08):Fact<T>=>({value,status:'estimated',sourceIds,uncertainty:{absolute:error,unit},method:'user-corrected-layout-v4',notes});
const place=(id:string,position:Vec3,yaw?:number)=>{const o=object(id),evidence=[...new Set([...o.pose.sourceIds,...sourceIds])];o.pose=estimated({positionM:position,quaternionXyzw:yaw===undefined?o.pose.value!.quaternionXyzw:new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw*Math.PI/180).toArray() as Pose['quaternionXyzw']},'朝向/定性关系按用户确认；绝对坐标及间距为既有照片、旧定位与标称尺寸约束下的估算，非实测。');o.pose.sourceIds=evidence;};
const gap=.015,desk=object('object.desk'),width=desk.dimensionsM.value![0];
const deskZ=width/2+gap,delta=deskZ-desk.pose.value!.positionM[2];
const deskGroup=['object.desk','object.chair','object.monitor','object.speaker-south','object.speaker-north','object.speaker-stand-south','object.speaker-stand-north','object.halo2','object.halo2-controller','object.computer-keyboard','object.mousepad','object.mouse','object.tablet'];
for(const id of deskGroup){const p=[...object(id).pose.value!.positionM] as Vec3;p[2]+=delta;place(id,p);}
place('object.pegboard',[.42,.75,.04]);
const nearZ=deskZ+width/2+.02+.15;
place('object.white-cabinet-near',[.27,0,nearZ],0);
const tallZ=nearZ+.30+.02;
place('object.white-cabinet',[.19,0,tallZ],0);
// Preserve the existing approximately 2cm tall-cabinet/black-shelf adjacency,
// instead of leaving a fictitious gap after correcting footprint directions.
place('object.black-shelf',[.18,0,tallZ+.15+.02+object('object.black-shelf').dimensionsM.value![2]/2]);
place('object.clear-shelf',[.27+.25+object('object.clear-shelf').dimensionsM.value![2]/2,0,nearZ],90);
place('object.laptop',[.27,.8,nearZ],90);
scene.objects=scene.objects.filter(o=>o.id!=='object.laptop-riser');
scene.relationships=scene.relationships.filter(r=>r.subjectId!=='object.laptop-riser'&&r.objectId!=='object.laptop-riser');
scene.measurements=scene.measurements.filter(m=>m.targetId!=='object.laptop-riser');
for(const issue of scene.issues)issue.targetIds=issue.targetIds.filter(id=>id!=='object.laptop-riser');
const unknown:Fact<number>={value:null,status:'unknown',sourceIds:[],uncertainty:null,method:'not-measured',notes:'用户仅确认定性关系，数值尚未实测。'};
const support=scene.relationships.find(r=>r.id==='relationship.laptop-cabinet.v2')!;support.sourceIds=sourceIds;support.notes='用户明确否认垫高盒：笔记本直接由80cm BAGGEBO书柜顶面支撑；棕色部分是柜子外背板。';
const clear=scene.relationships.find(r=>r.id==='relationship.clear-cabinet.v2')!;clear.sourceIds=[...new Set([...clear.sourceIds,...sourceIds])];clear.notes='白柜转向后，透明架仍贴在书柜朝房间中间的侧板；按标称外包相接。';
for(const id of ['object.white-cabinet','object.white-cabinet-near'])scene.relationships.push({id:'relationship.'+id.slice(7)+'.door-direction.v4',subjectId:id,predicate:'aligned-with',objectId:'object.door-entry',distanceM:unknown,sourceIds,notes:'用户确认俯视宽边平行门面，柜门/开口朝黑门；高度保持直立。'});
scene.relationships.push({id:'relationship.desk-window-wall.v4',subjectId:'object.desk',predicate:'distance-to',objectId:'object.wall-window',distanceM:estimated(gap,'用户确认几乎无空隙；1.5cm为可修改的装配估算，不是实测。','m',.015),sourceIds,notes:'左右以坐在电脑前为准：桌面右端接近窗墙。'});
const brown=structuredClone(scene.materials.find(m=>m.id==='material.cardboard')!),colorEvidence=[...new Set([...brown.baseColorLinear.sourceIds,...sourceIds])];brown.id='material.bookcase-back';brown.label='BAGGEBO 外露棕色纤维板背面';brown.baseColorLinear=estimated([.32,.18,.105] as Vec3,'用户确认棕色背板；具体RGB仍按既有照片估计，非色卡实测。','1',.12);brown.baseColorLinear.sourceIds=colorEvidence;brown.roughness=estimated(.65,'外露纤维板粗糙度估计。','1',.15);brown.roughness.sourceIds=colorEvidence;brown.notes='薄背板外侧棕色、柜内一侧白色；不是独立垫高盒。';scene.materials.push(brown);
object('object.white-cabinet-near').materialIds.push(brown.id);object('object.white-cabinet-near').notes+=' 用户2026-12-03确认背板外侧棕色；柜体直立，开口朝门。';
object('object.white-cabinet-near').assetId='asset.white-cabinet-near.mesh.v4';
const blind=object('object.window-blinds'),blindEvidence=[...new Set([...blind.dimensionsM.sourceIds,...sourceIds])];blind.assetId='asset.window-blinds.mesh.v4';blind.dimensionsM=estimated([1.985,1.57,.185],'外装帘片/顶盒与保留窗框的派生外包；不是窗洞尺寸，待实测。');blind.dimensionsM.sourceIds=blindEvidence;blind.notes+=' 用户确认百叶帘在墙面外；按室内侧外装处理，帘片/顶盒向室内平移约10cm、上移约4cm使顶盒位于窗框上方，窗框/窗台不动。偏移量为估算。';
for(const [lightId,anchor] of [['light.monitor','object.monitor'],['light.halo-front','object.halo2'],['light.halo-back','object.halo2'],['light.laptop','object.laptop']]){
 const light=scene.lights.find(l=>l.id===lightId)!,evidence=[...new Set([...light.pose.sourceIds,...object(anchor).pose.sourceIds,...sourceIds])];const p=object(anchor).pose.value!,matrix=new Matrix4().compose(new Vector3().fromArray(p.positionM),new Quaternion().fromArray(p.quaternionXyzw),new Vector3(1,1,1));light.pose=estimated(fixtureLightPose(light.pose.value!,oldPoses.get(anchor)!,matrix),'随所属设备刚体位姿移动；灯光强度与原配光参数不改。');light.pose.sourceIds=evidence;
}
scene.label='个人房间 · V4 柜向、桌边与外装百叶帘修正';scene.revision=4;scene.updatedAt=new Date().toISOString();scene.workspace={objectPoses:[],lightOverrides:[]};
await writeFile('modeling/v4-prepared-scene.json',JSON.stringify(scene,null,2)+'\n');
await writeFile('modeling/v4-layout.json',JSON.stringify({sourceIds,deskWindowGapM:gap,deskShiftZM:delta,blindRoomwardOffsetM:.10,blindUpwardOffsetM:.04,positionsEstimated:true,removedObjectId:'object.laptop-riser',changedMeshes:['object.white-cabinet-near','object.window-blinds'],changedPoses:[...deskGroup,'object.pegboard','object.white-cabinet-near','object.white-cabinet','object.black-shelf','object.clear-shelf','object.laptop'],notes:'白柜朝向用户确认；绝对位置、1.5/2cm名义间隙、10cm外凸与4cm上移均待实测。'},null,2)+'\n');
console.log('Prepared V4 local correction:',scene.objects.length,'objects; workstation deltaZ',delta);
