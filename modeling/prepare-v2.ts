import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Matrix4,Quaternion,Vector3} from 'three';
import {fixtureLightPose} from '../src/render/lighting';
import {assertScene} from '../src/domain/validate';
import type {Fact,Pose,Scene,ReferenceCatalog,Vec3} from '../src/domain/types';

const patch=JSON.parse(await readFile('modeling/v2-patch.json','utf8'));
const scene=JSON.parse(await readFile(patch.baseScene,'utf8')) as Scene;
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
const sourceIds:string[]=await Promise.all(patch.sources.map(async(p:string)=>{const hash=createHash('sha256').update(await readFile(p)).digest('hex');const source=catalog.sources.find(s=>s.sha256===hash);if(!source)throw new Error('Missing source '+p);return source.id;}));
const object=(id:string)=>{const o=scene.objects.find(o=>o.id===id);if(!o)throw new Error(id);return o;};
const confirmed=<T>(value:T,notes:string):Fact<T>=>({value,status:'confirmed',sourceIds,uncertainty:null,method:'user-confirmed-product-nominal',notes});
const estimate=<T>(value:T,notes:string):Fact<T>=>({value,status:'estimated',sourceIds,uncertainty:{absolute:.08,unit:'m'},method:'user-corrected-photo-layout',notes});
const rotation=(yaw:number):Pose['quaternionXyzw']=>new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw*Math.PI/180).toArray() as Pose['quaternionXyzw'];
const oldLaptop=structuredClone(object('object.laptop').pose.value!);
for(const [id,position] of Object.entries(patch.positions)){
  const o=object(id),old=o.pose.value!;
  o.pose=estimate({positionM:position as Vec3,quaternionXyzw:patch.yawDegrees[id]!==undefined?rotation(patch.yawDegrees[id]):old.quaternionXyzw},'用户确认相对排列；绝对位置仍按新照片拟合，旋转另估 ±10°。');
}
const near=patch.newCabinet;
scene.objects.push({id:near.id,label:near.label,category:'furniture',pose:estimate({positionM:near.position,quaternionXyzw:rotation(near.yawDegrees)},near.notes),dimensionsM:confirmed(near.size,'用户确认 BAGGEBO bookcase 宽50、深30、高80cm；局部轴 X/Y/Z=宽/高/深。'),assetId:'asset.white-cabinet-near.mesh.v2',materialIds:['material.white-foil'],modelingStatus:'draft',notes:near.notes});
const foil=structuredClone(scene.materials.find(m=>m.id==='material.white-metal')!);foil.id='material.white-foil';foil.label='BAGGEBO 白色纸箔板';foil.metalness=confirmed(0,'厂家说明板材覆纸箔，非金属。');foil.roughness=estimate(.65,'纸箔表面视觉估计；本值不确定性使用无量纲单位。');foil.roughness.uncertainty={absolute:.15,unit:'1'};foil.notes='外观未做色卡校准；板厚和倒角仍为近似。';scene.materials.push(foil);
const tall=object('object.white-cabinet');tall.label='IKEA BAGGEBO glass door · 白色玻璃展示柜';tall.dimensionsM=confirmed([.34,1.16,.30],'用户确认型号，34×30×116cm；保留既有独立网格。');
const trolley=object('object.trolley');trolley.label='IKEA RÅSKOG 小推车 · 28×38×61 cm';trolley.dimensionsM=confirmed(patch.trolleySize,'用户确认型号与28×38×61cm；X宽38cm、Y高61cm、Z深28cm。');trolley.assetId='asset.trolley.mesh.v2';trolley.notes='替换原 RÅSHULT 候选；重新生成61cm源网格，保留轮/托盘形状而非整体非等比拉伸。';
const laptop=object('object.laptop').pose.value!,matrix=new Matrix4().compose(new Vector3().fromArray(laptop.positionM),new Quaternion().fromArray(laptop.quaternionXyzw),new Vector3(1,1,1));
const light=scene.lights.find(l=>l.id==='light.laptop')!;light.pose=estimate(fixtureLightPose(light.pose.value!,oldLaptop,matrix),'屏幕发光面按笔记本刚体位姿同步变换；绝对光度仍未标定。');
for(const id of [near.id,tall.id,trolley.id])for(const [axis,index] of [['width',0],['height',1],['depth',2]] as const)scene.measurements.push({id:`measurement.${id.slice(7)}.${axis}.v2`,targetId:id,property:`dimensions.${axis}`,reading:confirmed(object(id).dimensionsM.value![index],'用户确认产品标称尺寸；并非带工具误差的现场测量。'),unit:'m'});
const unknown:Fact<number>={value:null,status:'unknown',sourceIds:[],uncertainty:null,method:'not-measured',notes:'定性关系已确认，具体间距未实测。'};
scene.relationships.push(
  {id:'relationship.laptop-cabinet.v2',subjectId:'object.laptop',predicate:'supported-by',objectId:near.id,distanceM:unknown,sourceIds,notes:'用户确认笔记本在靠电脑白柜上；照片中的垫高盒单独保留。'},
  {id:'relationship.riser-cabinet.v2',subjectId:'object.laptop-riser',predicate:'supported-by',objectId:near.id,distanceM:unknown,sourceIds,notes:'垫高盒底面落在80cm柜顶。'},
  {id:'relationship.clear-cabinet.v2',subjectId:'object.clear-shelf',predicate:'aligned-with',objectId:near.id,distanceM:estimate(0,'用户描述贴边；按名义尺寸相接，不表示实测零间隙。'),sourceIds,notes:'透明架背侧贴近白柜朝室内的一面，不再孤立于白柜之外。'},
  {id:'relationship.laptop-speaker-stagger.v2',subjectId:'object.laptop',predicate:'distance-to',objectId:'object.speaker-south',distanceM:unknown,sourceIds,notes:'笔记本在音箱左侧且前后错开，避免原模型的重叠遮挡；不移动两只音箱。'}
);
const issue=scene.issues.find(i=>i.id==='issue.ikea-identification')!;issue.status='resolved';issue.sourceIds=sourceIds;issue.targetIds.push(near.id);issue.acceptance='用户已确认两个 BAGGEBO 和 RÅSKOG 的型号/标称尺寸。板厚、托盘细节与位置尚未实测。';
scene.revision=2;scene.label='个人房间 · V2 桌边布局修正';scene.updatedAt=new Date().toISOString();scene.workspace={objectPoses:[],lightOverrides:[]};
// Mesh registrations are finalized only after actual source/GLB generation.
await mkdir('modeling',{recursive:true});await writeFile('modeling/v2-prepared-scene.json',JSON.stringify(scene,null,2)+'\n');
console.log(`Prepared localized V2 update, ${scene.objects.length} objects; baseline binary assets retained.`);
