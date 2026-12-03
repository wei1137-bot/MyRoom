import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {Color} from 'three';
import type {Scene,ReferenceCatalog,Fact,Vec3} from '../src/domain/types';
const scene=JSON.parse(await readFile('data/archive/v5/scene.json','utf8')) as Scene;
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
const directory='data/raw/2026-12-03-v6/';
const files=['user-correction.txt','product-spec-notes.txt','aoc-am400g-order.png','footstool-product.png','dexley-un56946-order.png','user-window-correction-02.txt'];
const refs=new Map<string,string>();
for(const name of files){const bytes=await readFile(directory+name),hash=createHash('sha256').update(bytes).digest('hex');refs.set(name,'ref.'+hash);if(!catalog.sources.some(s=>s.sha256===hash)){const png=name.endsWith('.png'),m=png?await sharp(bytes).metadata():null;catalog.sources.push({id:'ref.'+hash,kind:png?'product':'document',path:directory+name,sha256:hash,bytes:bytes.length,mimeType:png?'image/png':'text/plain',widthPx:m?.width??null,heightPx:m?.height??null,orientation:null,thumbnailPath:null,ingestedAt:new Date().toISOString(),capturedAt:null,batchId:'2026-12-03-v6',lightingState:null,reviewStatus:'reviewed',notes:'用户本轮修正/附件及官方规格核对；原始订单截图仅本地保留。'});}}
await writeFile('data/references/index.json',JSON.stringify(catalog,null,2)+'\n');
const sources=[refs.get('user-correction.txt')!,refs.get('product-spec-notes.txt')!,refs.get('user-window-correction-02.txt')!];
const photo=(n:number)=>{const prefix=({11:'2e37456cb1',13:'32a24323eb',41:'9f881e9520'} as Record<number,string>)[n];const source=catalog.sources.find(s=>s.kind==='photo'&&s.path.split('/').pop()!.startsWith(prefix));if(!source)throw Error('Missing registered reference '+n);return source.id;};
const estimate=<T>(value:T,notes:string,unit='m',error=.04,extra:string[]=[]):Fact<T>=>({value,status:'estimated',sourceIds:[...sources,...extra],method:'user-confirmed-type-and-photo-fit-v6',uncertainty:{absolute:error,unit},notes});
const rgb=(hex:string)=>new Color(hex).toArray() as Vec3;
function material(key:string,label:string,color:string,roughness:number,extra:string[]=[]){const id='material.'+key+'.v6';scene.materials.push({id,label,baseColorLinear:estimate(rgb(color),'颜色类别按用户确认；精确线性RGB为中性光下视觉估计，未从照片烘焙阴影。','linear-reflectance',.04,extra),roughness:estimate(roughness,'视觉材质估计。','1',.1,extra),metalness:estimate(0,'涂漆/织物表面近似。','1',.05,extra),transmission:estimate(0,'网布空隙使用alpha裁切，不用整体透射。','1',.03,extra),ior:estimate(1.5,'介质类别先验。','1',.08,extra),textureAssetIds:[],notes:'V6局部材质；不修改共用的旧白色/黑色材质。'});return id;}
const windowPhoto=catalog.sources.find(s=>s.path.endsWith('/f869c7c326986d204ba693bf8c6c1b0f.jpg'))!;
if(!windowPhoto)throw Error('Missing registered latest window photograph');
const felt=material('felt-charcoal','深灰毛毡','#48494c',.99,[photo(11)]),trim=material('window-charcoal','黑色窄窗棱','#292b2d',.62,[windowPhoto.id]),arm=material('am400g-gray','AM400G 灰色臂壳','#55595b',.43,[refs.get('aoc-am400g-order.png')!]),mesh=material('dexley-mesh','Dexley 黑色细织网布','#343637',.96,[refs.get('dexley-un56946-order.png')!]),pad=material('stool-ivory','脚凳米色软垫','#bdb7a9',.96,[refs.get('footstool-product.png')!,photo(13)]);
const object=(id:string)=>scene.objects.find(o=>o.id===id)!;
object('object.monitor').label='27英寸显示器 · AOC AM400G机械臂';object('object.monitor').notes+=' V6用户确认AM400G；删除桌面底座/立柱，保留屏幕和根位姿，添加桌后夹具、双节灰色臂、转轴/VESA及理线。当前折叠角度按照片与用户虚拟摆位估计。';object('object.monitor').materialIds.push(arm);
object('object.chair').label='Staples Dexley UN56946 网布椅';object('object.chair').notes='用户订单确认UN56946；按官方同系列和照片修正开孔网布坐垫/靠背/头枕、后背Y支撑/腰托、扶手与五爪脚。配置高度/曲率/调节档位仍估算，非精确扫描。';object('object.chair').materialIds=[mesh,'material.black-plastic','material.dark-metal'];object('object.chair').dimensionsM=estimate([.71628,1.20,.72644],'官方同系列宽/深作为参考；高度在1.15062–1.29032m调节范围内暂设约1.20m，具体旧版差异和当前档位未知。最终记录实际GLB外包，不整体拉伸强凑标称尺寸。','m',.07,[refs.get('dexley-un56946-order.png')!]);
object('object.felt-board').materialIds=[felt];object('object.felt-board').notes+=' V6用户确认深灰色毛毡，使用局部织物材质，避免共用纯黑网格色。';
// Latest user correction supersedes the earlier trolley interpretation: reuse V5 unchanged.
object('object.window-blinds').materialIds.push(trim);object('object.window-blinds').notes+=' V6最新用户确认：只有原有窄窗棱为黑色，墙体和推车保持白色；不增加窗下板带、横饰线或第二条踢脚线。窗棱/窗框/百叶高度保持V5原位，不再上移；原底部黑踢脚线不改。窗棱约在推车顶上方，准确间隙未实测。来源user-window-correction-02及照片f869c7c326986d204ba693bf8c6c1b0f。';
scene.objects.push({id:'object.footstool',label:'桌下脚凳 · 米色软垫/黑腿',category:'furniture',pose:estimate({positionM:[.26,0,.85],quaternionXyzw:[0,Math.SQRT1_2,0,Math.SQRT1_2]},'用户确认桌下靠墙；按照片13与当前桌/椅摆位放置，绝对位置仍估算。','m',.08,[photo(13)]),dimensionsM:estimate([.38,.35,.30],'截图无完整SKU/标称尺寸，按桌腿、椅子相对尺度估计，非实测。','m',.05,[refs.get('footstool-product.png')!,photo(13)]),assetId:null,materialIds:[pad,'material.black-paint'],modelingStatus:'draft',notes:'依据用户产品图与已有房间照片；四根外撇方腿、横撑和米色圆角软垫。'});
scene.relationships.push({id:'relationship.footstool.under-desk.v6',subjectId:'object.footstool',predicate:'distance-to',objectId:'object.desk',distanceM:{value:null,status:'unknown',sourceIds:[],uncertainty:null,method:'not-measured',notes:'仅确认桌下靠墙，精确距离未知。'},sourceIds:[...sources,photo(13)],notes:'使用独立稳定ID，原钢琴椅及用户现有位姿覆盖保持。'});
scene.revision++;scene.updatedAt=new Date().toISOString();
await writeFile('modeling/v6-prepared-scene.json',JSON.stringify(scene,null,2)+'\n');
await writeFile('modeling/v6-layout.json',JSON.stringify({version:'v6',sourceIds:sources,changedMeshes:['object.monitor','object.chair','object.felt-board','object.window-blinds','object.footstool'],materials:{felt,trim,arm,mesh,pad},armClampSurfaceY:-.01,footstoolSizeM:[.38,.35,.30],notes:'White trolley/walls and existing bottom skirting preserved. Narrow sill recolor only, no extra apron/mouldings or upward displacement. Existing root poses and synchronized overrides are not rebased or overwritten.'},null,2)+'\n');
