import { readFile, writeFile } from 'node:fs/promises';
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Fact, Material, Pose, ReferenceCatalog, RoomLight, Scene, Vec3 } from '../src/domain/types';
import { assertScene } from '../src/domain/validate';

const layout=JSON.parse(await readFile('modeling/v1-layout.json','utf8'));
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
const userSource=catalog.sources.find(s=>s.path==='data/raw/2026-12-02-v1/user-report.txt')!.id;
const productSource=catalog.sources.find(s=>s.path==='data/raw/2026-12-02-v1/product-specifications.json')!.id;
const geometrySource=catalog.sources.find(s=>s.path==='data/raw/2026-12-02-v1/user-room-followup.txt')!.id;
let photoMap:Record<string,string>;
try {photoMap=JSON.parse(await readFile('modeling/v1-reference-map.json','utf8'));}
catch {photoMap=Object.fromEntries(catalog.sources.filter(s=>s.kind==='photo').map((s,i)=>[String(i+1),s.id]));await writeFile('modeling/v1-reference-map.json',JSON.stringify(photoMap,null,2)+'\n');}
const fact=<T>(value:T,sources:string[],method:string,uncertainty:{absolute:number;unit:string}|null=null,notes='',status:Fact<T>['status']=uncertainty?'estimated':'confirmed'):Fact<T>=>({value,status,sourceIds:[...new Set(sources)],uncertainty,method,notes});
const pose=(position:Vec3,yaw=0):Pose=>({positionM:position,quaternionXyzw:[0,Math.sin(yaw*Math.PI/360),0,Math.cos(yaw*Math.PI/360)]});
const old=JSON.parse(await readFile('tests/fixtures/m0-scene.json','utf8')) as Scene;
const scene:Scene={...old,revision:1,updatedAt:new Date().toISOString(),label:'个人房间 · 第一版（估算布局）',assets:[],materials:[],objects:[],lights:[],measurements:[],relationships:[],cameras:[],presets:[],issues:[],workspace:{objectPoses:[],lightOverrides:[]}};
const shellSources=[photoMap['7'],photoMap['20'],photoMap['32'],userSource,geometrySource];
scene.coordinateSystem={handedness:'right',up:'+Y',rotation:'quaternion-xyzw',origin:fact(layout.origin,shellSources,'photo-proposed-origin',{absolute:0.25,unit:'m'},'用户已要求开始第一版；临时坐标基准不代表完成实测标定。'),xDirection:'从窗墙/桌侧灰墙交点，沿窗墙指向床侧墙为 +X',zDirection:'从窗墙向门口为 +Z；与 +Y 向上组成右手系'};
scene.room={id:'room.shell',label:'用户尺寸约束的第一版房间外壳',widthM:fact(layout.room.width,[geometrySource],'user-approximate-width',{absolute:0.08,unit:'m'},'用户报告约 140 in；误差范围是当前保守建模假设，不是用户报告的仪器精度。'),depthM:fact(layout.room.depth,shellSources,'derived-from-bed-frame-and-clearance',{absolute:0.15,unit:'m'},'床架离窗墙约 0.04 m + 外长估计 2.08 m + 用户净距 46 in + 门墙进深差 20 in；不是直接实测总长。'),heightM:fact(layout.room.height,[photoMap['40'],photoMap['59'],userSource],'photo-ratio-fit',{absolute:0.15,unit:'m'}),outlineXZ:fact([[0,0],[layout.room.width,0],[layout.room.width,layout.room.closetFrontZ],[layout.room.recessX,layout.room.closetFrontZ],[layout.room.recessX,layout.room.depth],[0,layout.room.depth]],shellSources,'photo-topology-with-user-depth-step',{absolute:0.15,unit:'m'},'纵向进深差按用户 20 in；突出部分的横向宽度仍从照片估计。'),notes:'房宽采用用户约数；总长由床架估计和净距推算。门框外宽暂按每扇 41 in，层高和窗户仍为照片估计。'};
const colors:Record<string,[string,number,number,number,number]>={
  'wall-gray':['#787b73',0.88,0,0,1.5],'wall-white':['#d9d9d0',0.88,0,0,1.5],carpet:['#bcb7a6',1,0,0,1.5],
  'black-paint':['#191b1c',0.48,0.05,0,1.5],'blind-white':['#ecebe3',0.6,0,0,1.5],'desk-wood':['#b39b89',0.63,0,0,1.5],
  'fabric-white':['#e9e8df',0.97,0,0,1.5],'fabric-gray':['#535550',0.95,0,0,1.5],'black-mesh':['#171a1b',0.95,0,0,1.5],
  'white-metal':['#d9ddd5',0.47,0.08,0,1.5],glass:['#e8f2ed',0.05,0,0.97,1.5],acrylic:['#ecf5f4',0.08,0,0.92,1.49],
  'black-plastic':['#15191a',0.45,0,0,1.5],'speaker-cloth':['#151719',0.99,0,0,1.5],'dark-metal':['#343838',0.33,0.4,0,1.5],
  cardboard:['#c0a78a',0.95,0,0,1.5],'keycap-white':['#d4d4cb',0.58,0,0,1.5],'keycap-purple':['#727490',0.6,0,0,1.5],
  'mouse-olive':['#92907c',0.72,0,0,1.5],rubber:['#0e1112',0.95,0,0,1.5],chrome:['#767e80',0.2,0.8,0,1.5]
};
const {Color}=await import('three');
for(const [id,[color,roughness,metalness,transmission,ior]] of Object.entries(colors)) {
  const rgb=new Color(color).toArray() as Vec3;
  scene.materials.push({id:`material.${id}`,label:id,baseColorLinear:fact(rgb,[photoMap['7'],photoMap['21'],photoMap['25']],'photo-estimated-reflectance',{absolute:0.12,unit:'linear-reflectance'},'未做色卡/白平衡校准；不从照片提取房间阴影作为 base color。'),roughness:fact(roughness,[photoMap['21']],'visual-material-estimate',{absolute:0.15,unit:'1'}),metalness:fact(metalness,[photoMap['21']],'material-class-estimate',{absolute:0.1,unit:'1'}),transmission:fact(transmission,[photoMap['8']],'material-class-estimate',{absolute:0.1,unit:'1'}),ior:fact(ior,[photoMap['8']],'generic-material-prior',{absolute:0.07,unit:'1'},'物理类别先验，非该实物实测。'),textureAssetIds:[],notes:'第一版 PBR 近似，尚未做材质标定。'} as Material);
}
for(const item of layout.objects) {
  const sources:string[]=[...item.photos.map((n:number)=>photoMap[String(n)]),geometrySource,...(item.known||item.screenDiagonalIn?[userSource]:[]),...(item.product?[productSource,userSource]:[])];
  const dimensionsKnown=item.known?.length===3 || ['sony.sscs5m2','roland.fp40','benq.halo2'].includes(item.product);
  const dimNotes=item.id==='black-shelf'?'严格保留用户 W=11.81 in、D=18.9 in、H=65.35 in；照片中的长边沿墙，模型开口朝 +X。':item.product?.startsWith('ikea.')?'候选型号尺寸，不等于实物型号已确认。':item.known?.length?'部分轴为用户标称值，其余轴为照片估算，详见单项 measurements。':'几何细节和尺寸均为照片约束的第一版估计。';
  scene.objects.push({id:`object.${item.id}`,label:item.label,category:item.category,pose:fact(pose(item.position,item.yaw),sources,'photo-layout-estimate',{absolute:item.category==='architecture'?0.20:0.12,unit:'m'},'位置误差为保守估计；旋转另估 ±10°。场景变换不用于声称实物定位已确认。'),dimensionsM:fact(item.size,sources,dimensionsKnown?'user-or-manufacturer-nominal':'mixed-nominal-and-photo-estimate',dimensionsKnown?null:{absolute:item.approximate?0.08:item.product?.startsWith('ikea.')?0.05:0.08,unit:'m'},dimNotes),assetId:null,materialIds:[`material.${item.material}`],modelingStatus:'draft',notes:item.id==='duvet'?'褶皱是照片形态约束的确定性近似，不是摄影测量恢复。':item.id==='chair'?'仅确认 Staples 品牌；不冒称 Hyken 或 Dexley。':dimNotes});
  for(const axis of item.known??[]) {
    const index={width:0,height:1,depth:2}[axis as 'width'|'height'|'depth'];
    scene.measurements.push({id:`measurement.${item.id}.${axis}`,targetId:`object.${item.id}`,property:`dimensions.${axis}`,reading:fact(item.size[index],[userSource],item.approximate?'user-approximate-size':'user-nominal-size',item.approximate?{absolute:0.08,unit:'m'}:null,'英寸精确换算；用户没有提供测量工具或实物公差。'),unit:'m'});
  }
}
scene.measurements.push({id:'measurement.monitor.diagonal',targetId:'object.monitor',property:'active-screen.diagonal',reading:fact(27*0.0254,[userSource],'user-nominal-diagonal',null,'只约束对角线；16:9 来自照片比例估计，外壳及支架尺寸仍估算。'),unit:'m'});
for(const id of ['door-entry','door-closet'])scene.measurements.push({id:`measurement.${id}.casing-width`,targetId:`object.${id}`,property:'casing.outerWidth',reading:fact(41*.0254,[geometrySource],'user-reported-door-casing-width',null,'暂按每扇门含两侧门框总宽解释；门叶宽度扣除的框宽仍为估计。'),unit:'m'});
scene.measurements.push({id:'measurement.bed-door-clearance',targetId:'object.bed-frame',property:'foot-edge-to-nearest-black-door',reading:fact(46*.0254,[geometrySource],'user-reported-clearance',null,'床边缘具体指床架/床垫/被褥仍有歧义；模型暂用床架床尾外缘。'),unit:'m'},{id:'measurement.entry-depth-step',targetId:'room.shell',property:'entry.recessDepth',reading:fact(20*.0254,[geometrySource],'user-reported-depth-step',null,'与房间长向平行。'),unit:'m'});
function light(id:string,label:string,kind:RoomLight['kind'],position:Vec3,target:Vec3,output:number,unit:'lm'|'lx'|'cd/m2',temperature:number,enabled:boolean,cone=2.4,size:Vec3=[0,0,0]) {
  const q=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(...position),new Vector3(...target),new Vector3(0,1,0))).toArray() as [number,number,number,number];
  const sources=[photoMap['20'],photoMap['25'],userSource];
  scene.lights.push({id:`light.${id}`,label,kind,pose:fact({positionM:position,quaternionXyzw:q},sources,'photo-fixture-location',{absolute:0.10,unit:'m'}),enabled:fact(enabled,sources,'draft-render-baseline',null,'可视化默认状态，不声明照片拍摄时的真实开关状态。','observed'),output:fact({value:output,unit},sources,'uncalibrated-render-estimate',{absolute:Math.max(output*0.6,1),unit},'绝对输出尚未校准；不能把此参数当作实测灯光。'),colorTemperatureK:fact(temperature,sources,'uncalibrated-white-light-estimate',{absolute:800,unit:'K'}),distribution:fact({kind:kind==='area'?'lambertian':kind==='environment'?'environment':'cone',coneAngleRad:kind==='spot'?cone:null,iesAssetId:null},sources,'analytic-distribution-approximation',{absolute:0.25,unit:'rad'},'coneAngleRad 为全锥角；没有 IES，灯罩和真实配光未标定。'),sizeM:fact(size,sources,'photo-emitter-size-estimate',{absolute:0.02,unit:'m'}),castsShadow:fact(kind!=='area'&&kind!=='environment',sources,'realtime-backend-setting',null,'渲染后端近似，不是实物事实。','observed'),notes:kind==='area'?'WebGL 面光源无原生阴影；屏幕仅作近似照明，Cycles 参考使用真实发光面。':'实时模式用聚光/点光近似实际发光面，软阴影与间接光未物理校准。'});
}
const lamp=layout.objects.find((o:any)=>o.id==='floor-lamp').position;
light('floor','落地灯','spot',[lamp[0]-.012,1.665,lamp[2]-.04],[lamp[0]-.48,2.1,1.4],1000,'lm',4200,true,2.7,[0.23,0.23,0.01]);
light('halo-front','Halo 2 · 前方工作光','spot',[0.49,1.215,0.96],[0.70,0.75,0.96],220,'lm',4000,true,2.0,[0.47,0.015,0.015]);
light('halo-back','Halo 2 · 后方氛围光','spot',[0.275,1.17,0.96],[0,1.17,0.96],130,'lm',4000,true,2.6,[0.08,0.08,0.01]);
light('monitor','显示器出光','area',[0.435,1.04,0.96],[1.4,1.04,0.96],75,'cd/m2',6500,true,2.4,[0.5977,0.3362,0]);
light('laptop','笔记本屏幕出光','area',[0.311,0.95,1.424],[1.184,1.219,1.831],65,'cd/m2',6500,true,2.4,[0.342,0.186,0]);
light('window','窗帘后的等效自然光','spot',[layout.window.left+layout.window.width/2,1.65,0.12],[layout.room.width/2,0.2,2.2],1100,'lm',6500,false,2.7,[layout.window.width,1.45,0.01]);
light('fan','吊扇中心发光面（功能待确认）','spot',[layout.room.width/2,2.205,1.65],[layout.room.width/2,0,1.65],750,'lm',4000,false,2.7,[0.14,0.14,0.01]);
const states=(enabledIds:string[])=>scene.lights.map(l=>({lightId:l.id,enabled:enabledIds.includes(l.id),multiplier:1,colorTemperatureK:null}));
scene.presets=[{id:'preset.photo-evening',label:'照片近似 · 落地灯与桌灯',kind:'lighting',sourceIds:[photoMap['25'],photoMap['50']],objectPoses:[],lightOverrides:states(['light.floor','light.halo-front','light.halo-back','light.monitor','light.laptop'])},{id:'preset.desk-only',label:'仅桌面灯与屏幕',kind:'lighting',sourceIds:[userSource],objectPoses:[],lightOverrides:states(['light.halo-front','light.halo-back','light.monitor','light.laptop'])},{id:'preset.daylight',label:'自然光试验（未标定）',kind:'lighting',sourceIds:[photoMap['7']],objectPoses:[],lightOverrides:states(['light.window'])},{id:'preset.all-off',label:'全部可控光源关闭',kind:'lighting',sourceIds:[userSource],objectPoses:[],lightOverrides:states([])}];
scene.issues=[
  {id:'issue.room-scale',title:'总进深、层高和门窗位置仍需复核',priority:'P0',status:'open',targetIds:['room.shell'],sourceIds:shellSources,acceptance:'已采用约 140 in 房宽、41 in 门框、46 in 床门净距和 20 in 进深差；需确认床边缘定义与总长、层高。'},
  {id:'issue.ikea-identification',title:'确认宜家柜子和推车的具体型号',priority:'P1',status:'open',targetIds:['object.white-cabinet','object.trolley'],sourceIds:[productSource],acceptance:'白柜候选 BAGGEBO；推车候选 RÅSHULT，也可能为 61 cm 高的 RÅSKOG 小号。'},
  {id:'issue.chair-model',title:'确认 Staples 椅子型号及高度',priority:'P1',status:'open',targetIds:['object.chair'],sourceIds:[userSource],acceptance:'提供标签或商品链接，替换照片曲面近似。'},
  {id:'issue.collectibles',title:'陈列品和墙面图案尚未逐件建模',priority:'P1',status:'open',targetIds:['object.black-shelf','object.white-cabinet','object.felt-board'],sourceIds:[photoMap['21']],acceptance:'第一版不把整柜照片冒充可重光照网格；后续逐件建立可编辑模型/平面印刷资产。'},
  {id:'issue.lighting',title:'实际光度、色温和间接光尚未校准',priority:'P1',status:'open',targetIds:scene.lights.map(l=>l.id),sourceIds:[userSource],acceptance:'固定机位、锁定曝光的全关/逐灯照及灯具设置；先验证直射光，再校准反弹光。'}
];
assertScene(scene,catalog);
await writeFile('modeling/v1-prepared-scene.json',JSON.stringify(scene,null,2)+'\n');
console.log(`Prepared ${scene.objects.length} independent draft objects, ${scene.lights.length} independently addressable lights.`);
