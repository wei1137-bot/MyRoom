import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {Document,NodeIO,PropertyType} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {mergeDocuments,unpartition,dedup,meshopt,textureCompress,getBounds} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';
import sharp from 'sharp';
import type {Scene,Fact,Vec3,Asset,ReferenceCatalog,Pose} from '../src/domain/types';
import {mergeCollections,collectionPose,type CollectionManifest} from '../src/domain/collections';
import {bakeInputSignature} from '../src/render/bake-state';
const batch=process.argv[2]??'collections05';if(!/^collections\d+$/.test(batch))throw Error('无效的周边批次');
const dir='assets/local/'+batch,dataDir='data/local/'+batch,base=JSON.parse(await readFile('data/scene.json','utf8')) as Scene,catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
const cfg=JSON.parse(await readFile(dataDir+'/prepared.json','utf8'));
await MeshoptEncoder.ready;await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const doc=new Document(),assembled=doc.createScene('Local collections 05');doc.getRoot().setDefaultScene(assembled);
const sha=async(p:string)=>createHash('sha256').update(await readFile(p)).digest('hex');
const pack:CollectionManifest={version:1,baseSignature:bakeInputSignature(base),objects:[],materials:[],assets:[],attachments:[],measurements:[],mesh:{path:'runtime/'+batch+'.glb',bytes:0,sha256:''}};
const rights='Local personal visualization only; artwork copyright remains with its creators; public redistribution not cleared.';
const register=async(id:string,label:string,kind:Asset['kind'],p:string,sources:string[],derivedFrom:string[]=[])=>{pack.assets.push({id,label,kind,path:p.replaceAll('\\','/'),sha256:await sha(p),sourceIds:sources,derivedFrom,license:rights,notes:'本机私有派生；不复制到public/generated或公开Git跟踪目录。'});return id;};
const sourceIds=[...new Set<string>(cfg.items.flatMap((e:{sourceId:string;sourceIds?:string[]})=>e.sourceIds??[e.sourceId]))];
const sourceAsset=await register('asset.'+batch+'.source','周边可编辑源','editable-model',dir+'/source/'+batch+'.blend',sourceIds);
pack.assets.push(...(cfg.reusedSourceAssets??[]));
const fact=<T>(value:T,sources:string[],method:string,uncertainty:Fact<T>['uncertainty']={absolute:.15,unit:'1'}):Fact<T>=>({value,status:'estimated',sourceIds:sources,method,uncertainty,notes:'照片比例估计，非实测；未知背面/商品型号不推断。'});
for(const e of cfg.items){
 const key=e.id.replace('object.collection.',''),p=e.reuseModelPath??path.join(dir,'models',key+'.glb'),source=await io.read(p),sourceScene=source.getRoot().getDefaultScene()!,bounds=getBounds(sourceScene),dimensions=bounds.max.map((v,i)=>v-bounds.min[i]) as Vec3;
 // Blender cylinders include tiny negative UV roundoff; uniform new hardware needs no UV buffers.
 if(!e.reuseModelPath)for(const m of source.getRoot().listMeshes())for(const p of m.listPrimitives()){const mat=p.getMaterial();if(mat&&![mat.getBaseColorTexture(),mat.getNormalTexture(),mat.getMetallicRoughnessTexture(),mat.getOcclusionTexture(),mat.getEmissiveTexture()].some(Boolean))p.setAttribute('TEXCOORD_0',null);}
 for(const m of source.getRoot().listMaterials())if(m.getBaseColorTexture()&&!m.getName().endsWith('.base-print'))m.setAlphaMode('MASK').setAlphaCutoff(.5);
 const sources:string[]=e.sourceIds??[e.sourceId];
 if(e.baseMeshVersionId&&e.baseMeshPath)await register(e.baseMeshVersionId,e.label+'前版网格','mesh',e.baseMeshPath,sources,e.baseMeshDerivedFrom??[]);
 const textureId=e.texturePath?await register('asset.collection.'+key+'.texture',e.label+'图案','texture',e.texturePath,[e.sourceId]):null;
 const baseTextureId=e.baseTexturePath?await register('asset.collection.'+key+'.base-texture',e.label+'底座印刷','texture',e.baseTexturePath,[e.sourceId]):null;
 const normalTextureId=e.normalTexturePath?await register('asset.collection.'+key+'.normal-texture',e.label+'程序化织物微法线','texture',e.normalTexturePath,sources):null;
 const albedoTextureId=e.albedoTexturePath?await register('asset.collection.'+key+'.albedo-texture',e.label+'程序化纤维颜色','texture',e.albedoTexturePath,sources):null;
 const meshId=await register('asset.collection.'+key+'.mesh',e.label+'独立模型','mesh',p,sources,[e.reuseSourceId??sourceAsset,...textureId?[textureId]:[],...e.baseMeshAssetId?[e.baseMeshAssetId]:[]]);
 const materialId='material.collection.'+key;
 pack.materials.push({id:materialId,label:e.materialLabel??e.label+'印刷材质',baseColorLinear:fact<Vec3>(e.baseColorLinear??[1,1,1],sources,e.materialMethod??'透视校正实拍图案；未把房间整体照片投影到几何'),roughness:fact(e.roughness??(e.kind==='print'||e.kind==='patch'?.46:.3),sources,'按纸张/亚克力/徽章表面估计'),metalness:fact(0,sources,'印刷面为非金属'),transmission:fact(0,sources,'印刷面不透光；透明边缘使用廉价alpha独立子材质'),ior:fact(1.49,sources,'亚克力/涂层典型值估计'),textureAssetIds:[...textureId?[textureId]:[],...baseTextureId?[baseTextureId]:[]],notes:e.notes});
 const attachment={objectId:e.id,hostId:e.hostId,localPose:e.localPose as Pose};if(!e.replaceHostId)pack.attachments.push(attachment);
 if(normalTextureId)pack.materials.at(-1)!.textureAssetIds.push(normalTextureId);
 if(albedoTextureId)pack.materials.at(-1)!.textureAssetIds.push(albedoTextureId);
 for(const [i,p] of (e.additionalTexturePaths??[]).entries())pack.materials.at(-1)!.textureAssetIds.push(await register('asset.collection.'+key+'.detail-texture-'+i,e.label+'局部表面纹理','texture',p,sources));
 const record:Scene['objects'][number]={id:e.id,label:e.label,category:e.category??'collectible',pose:fact({positionM:[0,0,0],quaternionXyzw:[0,0,0,1]} as Pose,sources,e.poseMethod??'照片所属层位/相对家具位姿；运行时跟随家具用户摆位',{absolute:e.poseUncertaintyM,unit:'m'}),dimensionsM:fact(dimensions,sources,e.dimensionMethod??'按已知层架/板尺寸与图像比例估计，包含厚度及底座',{absolute:e.dimensionUncertaintyM,unit:'m'}),assetId:meshId,materialIds:[materialId],modelingStatus:'review',notes:e.notes+' '+(e.tier??'')};
 if(e.dimensionStatus==='confirmed')record.dimensionsM={value:e.sizeM,status:'confirmed',sourceIds:sources,uncertainty:null,method:'user-provided-product-dimensions-inches-times-0.0254',notes:'用户截图标称长×高×深对应Y-up宽/高/深；非实物公差测量。'};
 if(e.badgeDiameterM){pack.measurements!.push({id:'measurement.'+key+'.diameter',targetId:e.id,property:'printed-disc-diameter',reading:{value:e.badgeDiameterM,status:'confirmed',sourceIds:[e.specSourceId],uncertainty:null,method:'user-reported-10cm-diameter',notes:'仅确认圆形徽章直径；倾斜后整体外包和支撑尺寸仍估计。'},unit:'m'},{id:'measurement.'+key+'.backward-tilt',targetId:e.id,property:'disc-backward-tilt-from-vertical-towards-wall',reading:{value:Math.abs(e.leanRad),status:'estimated',sourceIds:[e.specSourceId],uncertainty:{absolute:Math.PI/60,unit:'rad'},method:'user-approximately-18-degrees',notes:'用户约18度，误差暂估±3度。'},unit:'rad'});}
 if(e.referenceTiltDegrees)pack.measurements!.push({id:'measurement.'+key+'.backward-tilt',targetId:e.id,property:'backward-tilt-from-vertical-towards-wall',reading:{value:Math.abs(e.leanRad),status:'estimated',sourceIds:[e.specSourceId],uncertainty:{absolute:Math.PI/60,unit:'rad'},method:'user-approximately-'+e.referenceTiltDegrees+'-degrees',notes:'用户约数；角度公差暂估±3度，非测角仪实测。'},unit:'rad'});
 if(e.replaceHostId){(pack.hostMeshes??=[]).push({hostId:e.replaceHostId,assetId:meshId});}
 else{pack.objects.push(record);record.pose.value=collectionPose(e.id,{...base,objects:[...base.objects,...pack.objects]},{objectPoses:[],lightOverrides:[]},pack);}
 const map=mergeDocuments(doc,source),imported=map.get(sourceScene)! as typeof assembled;
 const root=doc.createNode(e.replaceHostId??e.id).setExtras({entityId:e.replaceHostId??e.id,sourceId:e.sourceId,localCollection:true,hostReplacement:!!e.replaceHostId});assembled.addChild(root);for(const child of [...imported.listChildren()])root.addChild(child);imported.dispose();
}
await doc.transform(unpartition());
const triangles=doc.getRoot().listMeshes().reduce((s,m)=>s+m.listPrimitives().reduce((n,p)=>n+(p.getIndices()?.getCount()??p.getAttribute('POSITION')!.getCount())/3,0),0);
const before=new Map(assembled.listChildren().map(n=>[n.getName(),getBounds(n)]));
await doc.transform(dedup({propertyTypes:[PropertyType.ACCESSOR,PropertyType.TEXTURE]}),textureCompress({encoder:sharp,targetFormat:'webp',quality:93}),meshopt({encoder:MeshoptEncoder,level:'medium',quantizePosition:16,quantizeNormal:12,quantizeTexcoord:16}));
await mkdir(dir+'/runtime',{recursive:true});await io.write(dir+'/'+pack.mesh.path,doc);const decoded=await io.read(dir+'/'+pack.mesh.path);let maxBoundsErrorM=0;
for(const n of decoded.getRoot().getDefaultScene()!.listChildren()){const a=before.get(n.getName())!,b=getBounds(n);for(const k of ['min','max'] as const)for(let i=0;i<3;i++)maxBoundsErrorM=Math.max(maxBoundsErrorM,Math.abs(a[k][i]-b[k][i]));}
if(maxBoundsErrorM>.0005)throw Error('周边压缩超过0.5mm误差');
pack.mesh.bytes=(await stat(dir+'/'+pack.mesh.path)).size;pack.mesh.sha256=await sha(dir+'/'+pack.mesh.path);mergeCollections(base,pack,catalog);
// Write the manifest last, so the app never observes a half-built batch.
await writeFile(dataDir+'/manifest.json',JSON.stringify(pack,null,2)+'\n');
const extraPaths=[...new Set<string>(cfg.items.flatMap((e:{normalTexturePath?:string;albedoTexturePath?:string;additionalTexturePaths?:string[]})=>[e.normalTexturePath,e.albedoTexturePath,...e.additionalTexturePaths??[]].filter((p):p is string=>!!p)))];
const extraPixels=(await Promise.all(extraPaths.map(async p=>{const m=await sharp(p).metadata();return(m.width??0)*(m.height??0);}))).reduce((a,b)=>a+b,0);
const texturePixels=cfg.items.reduce((n:number,e:{textureSize:number[];baseTexturePath:string|null})=>n+e.textureSize[0]*e.textureSize[1]+(e.baseTexturePath?256*192:0),extraPixels);
await writeFile(dataDir+'/build-report.json',JSON.stringify({objects:pack.objects.length,triangles,bytes:pack.mesh.bytes,maxBoundsErrorM,texturePixels,rgba8MipBudgetBytes:Math.ceil(texturePixels*4*4/3),sourcePhotos:sourceIds,license:rights,bakeRun:false},null,2)+'\n');
if(!process.argv.includes('--no-activate'))await writeFile('data/local/collections-active.json',JSON.stringify({version:1,batch},null,2)+'\n');
console.log('Local collections pack ready',pack.objects.length,'objects',triangles,'triangles',pack.mesh.bytes,'bytes',maxBoundsErrorM,'m compression error');
