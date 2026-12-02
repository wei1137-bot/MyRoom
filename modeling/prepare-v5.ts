import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {NodeIO} from '@gltf-transform/core';
import {getBounds} from '@gltf-transform/functions';
import {Matrix4,Quaternion,Vector3} from 'three';
import {fixtureLightPose} from '../src/render/lighting';
import type {Fact,Pose,Scene,ReferenceCatalog,Vec3} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/archive/v4/scene.json','utf8')) as Scene;
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
const sourcePaths=['data/raw/2026-12-03-v5/user-correction.txt','data/raw/2026-12-03-v5/asus-spec-notes.txt','图片/32a24323ebe2e38234f3ecf96ef0e06d.jpg'];
const sourceIds=await Promise.all(sourcePaths.map(async p=>{const hash=createHash('sha256').update(await readFile(p)).digest('hex'),ref=catalog.sources.find(s=>s.sha256===hash);if(!ref)throw new Error('Unregistered source '+p);return ref.id;}));
const object=(id:string)=>scene.objects.find(o=>o.id===id)!;
const estimated=<T>(value:T,notes:string,unit='m',error=.03):Fact<T>=>({value,status:'estimated',sourceIds,uncertainty:{absolute:error,unit},method:'photo-and-user-correction-v5',notes});
const oldPoses=new Map(scene.objects.map(o=>[o.id,structuredClone(o.pose.value!)]));
function position(id:string,values:Vec3){const o=object(id);o.pose=estimated({...o.pose.value!,positionM:values},'用户定性关系和参考照片约束；绝对位置仍估算。');}
const io=new NodeIO();
const bounds=async(id:string)=>getBounds((await io.read(scene.assets.find(a=>a.id===object(id).assetId)!.path)).getRoot().listScenes()[0]);
const duvet=await bounds('object.duvet'),piano=await bounds('object.piano');
const duvetTop=object('object.duvet').pose.value!.positionM[1]+duvet.max[1],pianoGap=.02,pianoBase=duvetTop+pianoGap-piano.max[1],oldPianoBase=object('object.piano').pose.value!.positionM[1];
position('object.piano',[object('object.piano').pose.value!.positionM[0],pianoBase,object('object.piano').pose.value!.positionM[2]]);
const rest=object('object.music-rest').pose.value!.positionM;position('object.music-rest',[rest[0],rest[1]+pianoBase-oldPianoBase,rest[2]]);
object('object.piano-stand').dimensionsM=estimated([1.13,pianoBase,.43],'X架高度随琴体支撑调整，几何最终外包从导出文件读取，型号与调节档位未实测。');
for(const id of ['object.speaker-stand-south','object.speaker-stand-north'])object(id).dimensionsM=estimated([.17,.20,.19],'照片中支架+音箱顶面高于27寸显示器；支架高度从13cm改估20cm（±3cm），音箱标称尺寸不改。');
for(const id of ['object.speaker-south','object.speaker-north']){const p=object(id).pose.value!.positionM;position(id,[p[0],.95,p[2]]);}
position('object.monitor',[.32,.75,.675]);position('object.halo2',[.30,1.115,.675]);
object('object.computer-keyboard').dimensionsM=estimated([.36,.035,.13],'按新正面照片与27寸屏幕的相对尺度修正；具体型号未确认。','m',.025);
position('object.computer-keyboard',[.495,.75,.675]);position('object.tablet',[.65,.75,.675]);
object('object.laptop').label='ASUS 天选4 · 15.6英寸';
object('object.laptop').dimensionsM=estimated([.354,.24,.32],'15.6英寸由用户与官方系列资料确认，16:9；机身35.4×25.1cm参照同系列，SKU未确认。最终打开状态外包由GLB计算，不是闭合机身尺寸。','m',.015);
object('object.laptop').notes='用户确认华硕天选4、15.6寸（16寸为约称）。屏幕按15.6in/16:9有效对角线建模；机身/开合角与具体SKU仍估算。直接由80cm BAGGEBO柜顶支撑，无垫高盒。';
object('object.window-blinds').notes='V5覆盖此前方向误解：用户确认向墙外、远离床头/床尾（世界-Z）退。帘片、顶盒、梯带和拉绳相对V4向-Z移动20cm，保留此前上移4cm；相对V2为向外10cm。厘米数仍估算，窗框/窗台不动。';
for(const [lightId,anchor] of [['light.monitor','object.monitor'],['light.halo-front','object.halo2'],['light.halo-back','object.halo2']]){
 const light=scene.lights.find(l=>l.id===lightId)!,p=object(anchor).pose.value!,m=new Matrix4().compose(new Vector3().fromArray(p.positionM),new Quaternion().fromArray(p.quaternionXyzw),new Vector3(1,1,1));light.pose=estimated(fixtureLightPose(light.pose.value!,oldPoses.get(anchor)!,m),'跟随设备刚体移动，未更改强度/色温。');
}
const diagonal=15.6*.0254,screenW=diagonal*16/Math.sqrt(337),screenH=diagonal*9/Math.sqrt(337);
const laptopLight=scene.lights.find(l=>l.id==='light.laptop')!;laptopLight.sizeM=estimated([screenW,screenH,0] as Vec3,'按15.6英寸16:9换算发光面积。','m',.001);
// The tilted display centre, converted from local to the existing world pose.
const p=object('object.laptop').pose.value!,centre=new Vector3(0,.036+screenH/Math.sqrt(1+.28**2)/2,-.104+.002-screenH/Math.sqrt(1+.28**2)/2*.28).applyQuaternion(new Quaternion().fromArray(p.quaternionXyzw)).add(new Vector3().fromArray(p.positionM));laptopLight.pose=estimated({...laptopLight.pose.value!,positionM:centre.toArray() as Vec3},'更新笔记本有效屏幕几何中心，方向保持原估算。');
const changedMeshes=['object.window-blinds','object.laptop','object.speaker-stand-south','object.speaker-stand-north','object.computer-keyboard','object.piano-stand'];
for(const id of changedMeshes)object(id).assetId='asset.'+id.slice(7)+'.mesh.v5';
scene.label='个人房间 · V5 外退百叶帘、桌面比例与低位琴架';scene.revision=5;scene.updatedAt=new Date().toISOString();scene.workspace={objectPoses:[],lightOverrides:[]};
await writeFile('modeling/v5-prepared-scene.json',JSON.stringify(scene,null,2)+'\n');
await writeFile('modeling/v5-layout.json',JSON.stringify({sourceIds,changedMeshes,changedPoses:['object.piano','object.music-rest','object.monitor','object.halo2','object.speaker-south','object.speaker-north','object.computer-keyboard','object.tablet'],blindDeltaFromV4ZM:-.20,pianoBaseM:pianoBase,duvetTopM:duvetTop,pianoTopGapM:pianoGap,laptopScreen:{diagonalIn:15.6,widthM:screenW,heightM:screenH,ratio:'16:9'},estimated:true},null,2)+'\n');
console.log('Prepared V5; piano top',duvetTop+pianoGap,'m, duvet',duvetTop,'m; laptop screen',screenW,screenH);
