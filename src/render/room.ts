import {
  ACESFilmicToneMapping, AgXToneMapping, Box3, Box3Helper, Color, Euler, Group, HemisphereLight, Mesh,
  MeshPhysicalMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Plane,
  Matrix4, Quaternion, Raycaster, RectAreaLight, Scene as ThreeScene, SpotLight,
  SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import type { Pose, Scene, WorkspaceState } from '../domain/types';
import {createNightLighting,nightTuning} from './night-lighting';
import {fixtureLightPose,kelvinColor,spotCandela} from './lighting';
import {movementKeys,cameraMovementDelta} from './navigation';
import {insideFootprint} from '../domain/geometry';
import {outsideShell,shellAttachments,shellPlanes} from './cutaway';
import {createProfiler} from './profiling';
import {DemandLoop} from './demand-loop';
import {bakeInputSignature,editedLayoutIds,lightWeights,type LightingManifest} from './bake-state';
import {createPrecomputedLighting,verifiedBytes} from './precomputed';
import {qualityPolicy,type QualityMode} from './quality';
import {MeshoptDecoder} from 'meshoptimizer';
import rawLightingManifest from '../../data/render-v5/trial-01.json';
import rawRuntimeManifest from '../../data/runtime/manifest.json';
import receiverPolicy from '../../data/render-v5/receiver-policy-02.json';
import {installBakedReceiverGuard} from './receiver-policy';
import {assertCamera,fitCameraViewport,type CameraState} from '../domain/calibration';
import {collectionPrefix,collectionPose,type CollectionManifest} from '../domain/collections';

export type CameraView='pan'|'entry'|'desk'|'storage'|'overview'|'plan'|'first-person';
export interface RoomView {
  select(id:string|null):void;
  setSelectionGroup?(ids:string[]):void;
  setTransformMode(mode:'translate'|'rotate'|'none'):void;
  setView(view:CameraView):void;
  update(configuration:WorkspaceState):void;
  setQuality(quality:boolean|QualityMode):void;
  setLightingMode(mode:'baked'|'dynamic'):void;
  setUncertainty(visible:boolean):void;
  setCutaway(enabled:boolean):void;
  samplePerformance(label:string):void;
  validateLighting():unknown;
  captureFrame():Promise<Blob>;
  cameraState():CameraState;
  setCameraState(state:CameraState,locked:boolean):void;
  unlockCamera():void;
  calibrationRenderState():{lighting:'dynamic'|'baked';quality:string;toneMapping:string;exposure:number;drawingBuffer:[number,number]};
  dispose():void;
}
export interface ViewCallbacks {
  selected(id:string|null):void;
  transformed(id:string,pose:Pose):void;
  progress(loaded:number,total:number):void;
  stats(text:string):void;
  performance(value:unknown):void;
  status(text:string):void;
}
export async function createRoomView(host:HTMLElement,data:Scene,callbacks:ViewCallbacks,collections?:CollectionManifest):Promise<RoomView> {
  const lightingBaseline=import.meta.env.DEV&&new URLSearchParams(location.search).has('lighting-baseline');
  RectAreaLightUniformsLib.init();
  const renderer=new WebGLRenderer({antialias:true,preserveDrawingBuffer:false});
  renderer.outputColorSpace=SRGBColorSpace;renderer.info.autoReset=false;
  renderer.toneMapping=lightingBaseline?ACESFilmicToneMapping:AgXToneMapping;renderer.toneMappingExposure=lightingBaseline?.18:nightTuning.exposure;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=PCFShadowMap;renderer.shadowMap.autoUpdate=false;
  host.append(renderer.domElement);renderer.domElement.setAttribute('aria-label','个人房间第一版 3D 场景；空间与光度尚未标定');renderer.domElement.tabIndex=0;
  const scene=new ThreeScene();scene.background=new Color('#b8afa0');
  const night=createNightLighting(renderer,data,()=>loop?.invalidate());
  const profiler=createProfiler(renderer,scene,callbacks.performance);
  const camera=new PerspectiveCamera(65,1,.025,50);
  const orbit=new OrbitControls(camera,renderer.domElement);orbit.enableDamping=true;orbit.minDistance=.18;orbit.maxDistance=12;orbit.maxPolarAngle=Math.PI*.98;
  const transform=new TransformControls(camera,renderer.domElement);transform.setSize(.65);scene.add(transform.getHelper());
  const roots=new Map<string,Group>(),lights=new Map<string,SpotLight|RectAreaLight>();
  const allMaterials=new Set<MeshPhysicalMaterial>();
  const atlasBaseline=import.meta.env.DEV&&new URLSearchParams(location.search).has('bake-atlas-baseline');
  const dynamicReceivers=new Set(atlasBaseline?[]:receiverPolicy.dynamicObjectIds);
  const receiverCheck=import.meta.env.DEV?new URLSearchParams(location.search).get('receiver-check'):null;
  const hybridMaterials=new Set<MeshPhysicalMaterial>();
  const manifest=rawLightingManifest as unknown as LightingManifest;
  const compatible=bakeInputSignature(data)===manifest.inputSignature;
  const meshAsset=compatible?manifest.mesh:collections?.baseSignature===rawRuntimeManifest.inputSignature||bakeInputSignature(data)===rawRuntimeManifest.inputSignature?rawRuntimeManifest.mesh:null;
  const collectionIds=new Set(collections?.objects.map(o=>o.id)??[]);
  for(const id of collectionIds)dynamicReceivers.add(id);
  let precomputed:Awaited<ReturnType<typeof createPrecomputedLighting>>|undefined;
  let requestedLighting:'baked'|'dynamic'='dynamic',bakedActive=false,loadingPrecomputed:Promise<void>|undefined;
  let loop:DemandLoop|undefined,probeTimer:ReturnType<typeof setTimeout>|undefined;
  const invalidate=()=>loop?.invalidate();
  const debug=renderer.getContext().getExtension('WEBGL_debug_renderer_info');
  const gpuName=debug?renderer.getContext().getParameter(debug.UNMASKED_RENDERER_WEBGL) as string:'';
  let quality:QualityMode='auto',policy=qualityPolicy(quality,gpuName,navigator.hardwareConcurrency,(navigator as Navigator&{deviceMemory?:number}).deviceMemory??8),resolutionScale=1;
  let calibrationAspect:number|null=null,cameraLocked=false;
  const resizeRenderer=()=>{const rect=host.getBoundingClientRect(),size=fitCameraViewport(rect.width,Math.max(rect.height,1),calibrationAspect);renderer.setPixelRatio(Math.min(devicePixelRatio,policy.pixelRatioCap,Math.sqrt(policy.maxPixels/Math.max(1,size.width*size.height)))*resolutionScale);renderer.setSize(size.width,size.height);camera.aspect=size.width/size.height;camera.updateProjectionMatrix();invalidate();};
  const uncertaintyHelpers=new Group();scene.add(uncertaintyHelpers);uncertaintyHelpers.visible=false;
  const selectionBox=new Box3Helper(new Box3(),0x93d6c3);scene.add(selectionBox);selectionBox.visible=false;
  const groupBoxes=new Map<string,Box3Helper>();let highlightedIds:string[]=[];
  const refreshGroupHighlights=(bounds=false)=>{for(const [id,helper] of groupBoxes){const root=roots.get(id);helper.visible=highlightedIds.includes(id)&&id!==selected&&!!root&&!root.userData.cutAway;if(bounds&&root)helper.box.setFromObject(root);}};
  let selected:string|null=null,view:CameraView='entry',disposed=false,workspace=data.workspace??{objectPoses:[],lightOverrides:[]};
  let updateFromData=false;
  let transformMode:'translate'|'rotate'|'none'='none';
  let autoCutaway=true;
  let shellDirty=true;
  const planes=shellPlanes(data),cutPlanes=new Map<string,Plane>();
  const refreshCutaway=()=>{
    if(shellDirty){for(const [id,plane] of planes){const root=roots.get(id);if(root)cutPlanes.set(id,plane.clone().applyMatrix4(root.matrixWorld));}shellDirty=false;}
    const inside=camera.position.y>=0&&camera.position.y<=(data.room.heightM.value??2.44)&&!!data.room.outlineXZ?.value&&insideFootprint(camera.position.x,camera.position.z,data.room.outlineXZ.value);
    for(const [id,root] of roots){
      const plane=cutPlanes.get(shellAttachments[id]??id);
      const cut=autoCutaway&&!inside&&view!=='first-person'&&!!plane&&outsideShell(camera.position,plane);
      if(root.userData.cutAway===cut)continue;
      root.userData.cutAway=cut;
      // Layer 1 stays in shadow cameras, but is absent from the viewing camera and raycaster.
      root.traverse(child=>{if(child instanceof Mesh)child.layers.set(cut?1:0);});
    }
    if(selected)selectionBox.visible=!roots.get(selected)?.userData.cutAway;
    transform.getHelper().visible=transformMode!=='none'&&!roots.get(selected??'')?.userData.cutAway;
    refreshGroupHighlights();
  };
  const keys=new Set<string>();
  const baselineFill=lightingBaseline?new HemisphereLight(0xbac8d5,0x534b3c,0):null;if(baselineFill)scene.add(baselineFill);
  const setPose=(object:Object3D,pose:Pose)=>{object.position.fromArray(pose.positionM);object.quaternion.fromArray(pose.quaternionXyzw);object.updateMatrixWorld(true);};
  const setView=(next:CameraView)=>{
    if(cameraLocked)return;
    view=next;keys.clear();orbit.enabled=next!=='first-person';renderer.domElement.style.cursor=next==='first-person'?'grab':'auto';
    if(next==='pan'){renderer.domElement.focus({preventScroll:true});invalidate();return;}
    const width=data.room.widthM.value??3.556,depth=data.room.depthM.value??3.7964;
    const frontZ=data.room.outlineXZ?.value?.[2]?.[1]??depth-.5;
    const views={entry:{position:[1.10,1.48,frontZ-.18],target:[width*.54,.96,.35],fov:68},desk:{position:[1.90,1.40,1.30],target:[.31,1.04,.98],fov:63},storage:{position:[1.50,1.50,2.45],target:[.18,.90,1.93],fov:63},overview:{position:[width+2.2,4.2,depth+2.1],target:[width/2,.65,depth/2],fov:45},plan:{position:[width/2,7.5,depth/2],target:[width/2,0,depth/2],fov:33},'first-person':{position:[1.08,1.55,depth-.60],target:[width*.52,1.5,.2],fov:68}};
    const settings=views[next];camera.up.set(0,next==='plan'?0:1,next==='plan'?-1:0);camera.position.fromArray(settings.position);orbit.target.fromArray(settings.target);camera.lookAt(orbit.target);camera.fov=settings.fov;camera.updateProjectionMatrix();orbit.update();
    refreshCutaway();
    if(next==='first-person')transform.detach();
    invalidate();
  };
  const resize=new ResizeObserver(()=>resizeRenderer());resize.observe(host);
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);let loaded=0;
  const registerRoot=(record:Scene['objects'][number],root:Group)=>{
    root.name=record.id;root.userData.entityId=record.id;
    // Photo-backed thin display glass: alpha approximation avoids a blurred refraction pass.
    // Clone only this host's glass; source assets and the other glass objects stay intact.
    if(collections&&record.id==='object.white-cabinet'){const clones=new Map<MeshPhysicalMaterial,MeshPhysicalMaterial>();root.traverse(child=>{if(child instanceof Mesh){const clear=(m:MeshPhysicalMaterial)=>{if(!(m.transmission>.5))return m;if(!clones.has(m)){const copy=m.clone();copy.roughness=.035;copy.transmission=0;copy.opacity=.08;copy.transparent=true;copy.depthWrite=false;copy.userData.thinClearDisplay=true;clones.set(m,copy);}return clones.get(m)!;};child.material=Array.isArray(child.material)?child.material.map(m=>clear(m as MeshPhysicalMaterial)):clear(child.material as MeshPhysicalMaterial);}});}
    // Split shared materials only at the receiver boundary; preserve geometry and textures.
    if(dynamicReceivers.has(record.id)){const clones=new Map<MeshPhysicalMaterial,MeshPhysicalMaterial>();root.traverse(child=>{if(child instanceof Mesh){const clone=(m:MeshPhysicalMaterial)=>{if(!clones.has(m)){const copy=m.clone();clones.set(m,copy);hybridMaterials.add(copy);}return clones.get(m)!;};child.material=Array.isArray(child.material)?child.material.map(m=>clone(m as MeshPhysicalMaterial)):clone(child.material as MeshPhysicalMaterial);}});}
    root.traverse(child=>{child.userData.entityId=record.id;if(child instanceof Mesh){child.castShadow=true;child.receiveShadow=true;for(const value of Array.isArray(child.material)?child.material:[child.material]){const material=value as MeshPhysicalMaterial;if(!allMaterials.has(material)){allMaterials.add(material);material.userData.sourceTransmission=material.transmission??0;material.userData.originalOpacity=material.opacity;material.userData.originalTransparent=material.transparent;const atlasReceiver=()=>bakedActive&&!hybridMaterials.has(material);if(!lightingBaseline){night.install(material,atlasReceiver);installBakedReceiverGuard(material,atlasReceiver);}}if(material.transmission>.3||material.userData.thinClearDisplay)child.castShadow=false;}}});
    setPose(root,record.pose.value!);roots.set(record.id,root);scene.add(root);
    if(record.pose.status==='estimated'){const helper=new Box3Helper(new Box3().setFromObject(root),0xd4a265);helper.userData.entityId=record.id;uncertaintyHelpers.add(helper);}
    callbacks.progress(++loaded,data.objects.length);
  };
  try {
    if(meshAsset){
      const gltf=await loader.parseAsync(await verifiedBytes(meshAsset),'');
      for(const record of data.objects.filter(o=>!collectionIds.has(o.id))){const root=gltf.scene.children.find(node=>node.userData.entityId===record.id);if(!root)throw new Error('缺少物体 '+record.id);registerRoot(record,root as Group);}
    }else{
    // Limit simultaneous image decoding and GLB loading; preserve stable IDs regardless of completion order.
    const queue=data.objects.filter(o=>!collectionIds.has(o.id));
    await Promise.all(Array.from({length:Math.min(5,queue.length)},async()=>{
      while(queue.length){
        const record=queue.shift()!;if(!record.assetId||!record.pose.value)continue;
        const asset=data.assets.find(a=>a.id===record.assetId)!;
        const url='/generated/models/'+asset.path.slice('assets/runtime/'.length)+'?v='+asset.sha256.slice(0,12);
        const response=await fetch(url);if(!response.ok)throw new Error(`${record.id}: HTTP ${response.status}`);
        const bytes=await response.arrayBuffer();
        const actualHash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');
        if(actualHash!==asset.sha256)throw new Error(`${record.id}: 模型内容与场景记录的 SHA-256 不一致，停止载入以避免错误版本。`);
        const gltf=await loader.parseAsync(bytes,'');const root=gltf.scene;
        registerRoot(record,root);
      }
    }));
    }
    if(collections){
      const response=await fetch(collectionPrefix+collections.mesh.path);if(!response.ok)throw Error('周边模型读取失败');const bytes=await response.arrayBuffer();
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(b=>b.toString(16).padStart(2,'0')).join('');if(hash!==collections.mesh.sha256||bytes.byteLength!==collections.mesh.bytes)throw Error('周边模型哈希不匹配');
      const gltf=await loader.parseAsync(bytes,'');for(const record of collections.objects){const root=gltf.scene.children.find(n=>n.userData.entityId===record.id);if(!root)throw Error('周边缺少独立根 '+record.id);registerRoot(record,root as Group);}
    }
  } catch(error) {
    resize.disconnect();orbit.dispose();transform.dispose();night.dispose();renderer.dispose();renderer.domElement.remove();throw error;
  }
  for(const record of data.lights){
    if(!record.pose.value||!record.output.value)continue;
    let light:SpotLight|RectAreaLight;
    if(record.kind==='area') {
      light=new RectAreaLight(0xffffff,0,record.sizeM.value?.[0]??.6,record.sizeM.value?.[1]??.34);
    } else {
      light=new SpotLight(0xffffff,0,0,(record.distribution.value?.coneAngleRad??2.4)/2,lightingBaseline?.65:.9,2);
      light.castShadow=true;light.shadow.mapSize.set(policy.shadowSize,policy.shadowSize);light.shadow.autoUpdate=false;light.shadow.bias=policy.shadowSize<=512?-.0003:-.00018;light.shadow.normalBias=lightingBaseline?.018:.012;light.shadow.radius=lightingBaseline?1:policy.shadowSize<=512?2.5:5;light.shadow.camera.near=.02;light.shadow.camera.far=9;
      light.shadow.camera.layers.enable(1);
      const direction=new Vector3(0,0,-1).applyQuaternion(new Quaternion().fromArray(record.pose.value.quaternionXyzw));
      light.target.position.copy(new Vector3().fromArray(record.pose.value.positionM).add(direction));scene.add(light.target);
    }
    setPose(light,record.pose.value);lights.set(record.id,light);scene.add(light);
  }
  const poseSignatures=new Map<string,string>(),collisionBounds=new Map<string,Box3>();
  const collisionIds=['object.bed-frame','object.desk','object.black-shelf','object.white-cabinet','object.white-cabinet-near'];
  const releaseShadow=(light:SpotLight)=>{light.shadow.map?.dispose();light.shadow.map=null;};
  profiler.setResourceReader(()=>({...(precomputed?.resourceEstimate()??{}),shadowTargetsMiB:+[...lights.values()].reduce((sum,light)=>sum+(light instanceof SpotLight&&light.shadow.map?light.shadow.map.width*light.shadow.map.height*8/1048576:0),0).toFixed(2),...night.resourceEstimate(),renderPipeline:bakedActive?(hybridMaterials.size?'precomputed + selected dynamic receivers':'per-light precomputed'):lightingBaseline?'old dynamic cached shadows':'dynamic soft shadows + source-weighted bounce',quality:policy.tier}));
  const applyMaterialMode=()=>{
    for(const material of allMaterials){
      material.lightMap=bakedActive&&!hybridMaterials.has(material)?precomputed!.texture:null;
      material.lightMapIntensity=material.userData.sourceTransmission>.3||['emit.monitor','emit.laptop'].includes(material.name)?0:1;
      if(material.userData.sourceTransmission>.3){material.opacity=policy.transmission?material.userData.originalOpacity:.23;material.transparent=policy.transmission?material.userData.originalTransparent:true;material.transmission=policy.transmission?material.userData.sourceTransmission:0;}
      material.needsUpdate=true;
    }
    renderer.toneMappingExposure=bakedActive?manifest.exposure:lightingBaseline?.18:nightTuning.exposure;
    renderer.toneMapping=(bakedActive&&manifest.toneMapping!=='AgX')||lightingBaseline?ACESFilmicToneMapping:AgXToneMapping;
    night.setEnabled((!bakedActive||hybridMaterials.size>0)&&!lightingBaseline);
    renderer.shadowMap.enabled=!bakedActive||hybridMaterials.size>0;
    if(bakedActive&&!hybridMaterials.size)for(const light of lights.values())if(light instanceof SpotLight)releaseShadow(light);
  };
  const update=(configuration:WorkspaceState)=>{
    const taskStart=performance.now();
    workspace=configuration;updateFromData=true;let geometryChanged=false;
    for(const record of data.objects){const root=roots.get(record.id),pose=collectionPose(record.id,data,workspace,collections);if(!root||!pose)continue;const signature=JSON.stringify(pose);if(poseSignatures.get(record.id)===signature)continue;poseSignatures.set(record.id,signature);setPose(root,pose);geometryChanged=true;}
    if(geometryChanged){shellDirty=true;for(const helper of uncertaintyHelpers.children)if(helper instanceof Box3Helper){const root=roots.get(helper.userData.entityId);if(root)helper.box.setFromObject(root);}for(const id of collisionIds){const root=roots.get(id);if(root){const bounds=new Box3().setFromObject(root);bounds.min.y=0;bounds.max.y=2;collisionBounds.set(id,bounds.expandByScalar(.09));}}}
    const edits=editedLayoutIds(data,workspace),useBaked=requestedLighting==='baked'&&!!precomputed&&!edits.length;
    if(useBaked!==bakedActive){bakedActive=useBaked;applyMaterialMode();}
    if(bakedActive){precomputed!.setWeights(lightWeights(data,workspace,manifest.lights.map(l=>l.id)).map(v=>receiverCheck==='no-atlas'?[0,0,0]:v));}
    else scene.environment=null;
    for(const record of data.lights){
      const light=lights.get(record.id);if(!light)continue;
      const anchors:Record<string,string>={'light.floor':'object.floor-lamp','light.halo-front':'object.halo2','light.halo-back':'object.halo2','light.monitor':'object.monitor','light.laptop':'object.laptop','light.window':'object.window-blinds','light.fan':'object.fan'};
      const anchorId=anchors[record.id],anchor=roots.get(anchorId),base=data.objects.find(o=>o.id===anchorId)?.pose.value;
      if(geometryChanged&&anchor&&base&&record.pose.value){
        setPose(light,fixtureLightPose(record.pose.value,base,anchor.matrixWorld));
        if(light instanceof SpotLight)light.target.position.copy(light.position).add(new Vector3(0,0,-1).applyQuaternion(light.quaternion));
      }
      const override=workspace.lightOverrides.find(l=>l.lightId===record.id),enabled=override?.enabled??record.enabled.value??false,multiplier=override?.multiplier??1;
      const color=kelvinColor(override?.colorTemperatureK??record.colorTemperatureK.value??4000);light.color.copy(color);
      const output=(record.output.value?.value??0)*multiplier*(enabled?1:0)*(lightingBaseline?1:nightTuning.gains[record.id]??1);
      night.setSource(data.lights.indexOf(record),record,light.position,new Vector3(0,0,-1).applyQuaternion(light.quaternion),color,output);
      light.visible=!bakedActive||hybridMaterials.size>0;
      light.intensity=light instanceof SpotLight?spotCandela(output,(record.distribution.value?.coneAngleRad??2.4)):output;if(bakedActive&&receiverCheck==='no-direct')light.intensity=0;
      if(light instanceof SpotLight){const cast=enabled&&(!bakedActive||hybridMaterials.size>0);if(cast!==light.castShadow||geometryChanged){light.shadow.needsUpdate=true;renderer.shadowMap.needsUpdate=true;}light.castShadow=cast;if(!cast)releaseShadow(light);}
      // Emitter appearance changes with its own switch, rather than increasing global exposure.
      const names:Record<string,string[]>={'light.floor':['emit.floor'],'light.halo-front':['emit.halo-front'],'light.halo-back':['emit.halo-back'],'light.monitor':['emit.monitor'],'light.laptop':['emit.laptop'],'light.fan':['emit.fan']};
      for(const material of allMaterials)if((names[record.id]??[]).includes(material.name)) {material.emissive.copy(color);const display=record.id==='light.monitor'||record.id==='light.laptop';material.emissiveIntensity=enabled?multiplier*(bakedActive?(display?.8:2)/manifest.exposure:(record.id==='light.monitor'?.45:2)):0;}
    }
    night.setEnabled(!bakedActive||hybridMaterials.size>0);
    if(!bakedActive)scene.environment=lightingBaseline?null:night.environment(policy.reflections);
    if(baselineFill)baselineFill.intensity=!bakedActive&&[...lights.values()].some(l=>l.intensity>0)?.22:0;
    if(selected&&geometryChanged)selectionBox.box.setFromObject(roots.get(selected)!);if(geometryChanged)refreshGroupHighlights(true);updateFromData=false;profiler.task(performance.now()-taskStart);
    callbacks.status(bakedActive?'V5 逐灯混合试验 · 按需绘制':requestedLighting==='baked'&&edits.length?'布局已变更 · 动态预览（需重烘焙）':requestedLighting==='baked'&&!compatible?'基准资产已更新 · 动态预览（需重烘焙）':requestedLighting==='baked'&&loadingPrecomputed?'首次载入 V5 逐灯试验…':requestedLighting==='baked'&&!precomputed?'预计算不可用 · 动态预览':lightingBaseline?'旧版照明对照 · 按需绘制':'柔和夜景 · 逐灯反弹近似 · 按需绘制');
    invalidate();
  };
  const select=(id:string|null)=>{
    selected=id;const root=id?roots.get(id):undefined;selectionBox.visible=!!root;
    if(root){selectionBox.box.setFromObject(root);if(view!=='first-person'&&transformMode!=='none')transform.attach(root);else transform.detach();}else transform.detach();
    callbacks.selected(id);
    invalidate();
  };
  transform.addEventListener('dragging-changed',event=>{orbit.enabled=!cameraLocked&&!event.value&&view!=='first-person';invalidate();});
  transform.addEventListener('change',invalidate);
  orbit.addEventListener('change',invalidate);
  transform.addEventListener('objectChange',()=>{
    if(updateFromData||!selected)return;const object=roots.get(selected)!;selectionBox.box.setFromObject(object);
    callbacks.transformed(selected,{positionM:object.position.toArray() as Pose['positionM'],quaternionXyzw:object.quaternion.toArray() as Pose['quaternionXyzw']});
  });
  const raycaster=new Raycaster(),mouse=new Vector2();let pointerStart=[0,0],lookPointer:number|null=null,lookLast=[0,0];
  const lookAngles=new Euler(0,0,0,'YXZ');
  const down=(event:PointerEvent)=>{renderer.domElement.focus({preventScroll:true});pointerStart=[event.clientX,event.clientY];if(view==='first-person'&&event.button===0){renderer.domElement.focus({preventScroll:true});lookPointer=event.pointerId;lookLast=pointerStart;renderer.domElement.setPointerCapture(event.pointerId);}};
  const move=(event:PointerEvent)=>{if(view!=='first-person'||lookPointer!==event.pointerId)return;lookAngles.setFromQuaternion(camera.quaternion,'YXZ');lookAngles.y-=(event.clientX-lookLast[0])*.004;lookAngles.x=Math.max(-1.45,Math.min(1.45,lookAngles.x-(event.clientY-lookLast[1])*.004));camera.quaternion.setFromEuler(lookAngles);lookLast=[event.clientX,event.clientY];invalidate();};
  const stopLook=()=>{lookPointer=null;};
  const up=(event:PointerEvent)=>{
    stopLook();if(view==='first-person')return;
    if(transform.dragging||Math.hypot(event.clientX-pointerStart[0],event.clientY-pointerStart[1])>4||event.button!==0)return;
    const rect=renderer.domElement.getBoundingClientRect();mouse.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(mouse,camera);
    const hits=raycaster.intersectObjects([...roots.values()].filter(r=>r.visible),true);
    if(hits[0])select(hits[0].object.userData.entityId as string);
  };
  const keydown=(event:KeyboardEvent)=>{if(cameraLocked||event.ctrlKey||event.metaKey||event.altKey||document.activeElement!==renderer.domElement)return;if(event.code==='Escape'){keys.clear();renderer.domElement.blur();return;}if(movementKeys.has(event.code)){if(view!=='first-person'&&!keys.has(event.code)){const before=cameraMovementDelta(camera.quaternion,keys,.035);keys.add(event.code);const delta=cameraMovementDelta(camera.quaternion,keys,.035).sub(before);camera.position.add(delta);orbit.target.add(delta);}else keys.add(event.code);event.preventDefault();invalidate();}};
  const keyup=(event:KeyboardEvent)=>{if(keys.delete(event.code))invalidate();};
  const clearKeys=()=>{keys.clear();};
  renderer.domElement.addEventListener('pointerdown',down);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('lostpointercapture',stopLook);renderer.domElement.addEventListener('blur',clearKeys);window.addEventListener('blur',clearKeys);window.addEventListener('keydown',keydown);window.addEventListener('keyup',keyup);
  setView('entry');update(workspace);applyMaterialMode();resizeRenderer();transform.enabled=false;transform.getHelper().visible=false;
  let previous=performance.now(),lastFrame=0,slowFrames=0,orbitInteracting=false;
  let throttleTimer:ReturnType<typeof setTimeout>|undefined;
  orbit.addEventListener('start',()=>{orbitInteracting=true;});orbit.addEventListener('end',()=>{orbitInteracting=false;});
  let benchmarkTimer:ReturnType<typeof setInterval>|undefined;
  const drawFrame=(forced=false)=>{
    if(disposed)return;const now=performance.now(),dt=Math.min((now-previous)/1000,.05);
    if(!forced&&now-lastFrame<policy.targetFrameMs-1){if(!throttleTimer)throttleTimer=setTimeout(()=>{throttleTimer=undefined;invalidate();},policy.targetFrameMs-(now-lastFrame));return;}
    previous=now;
    if(quality==='auto'&&orbitInteracting&&now-lastFrame<250){slowFrames=now-lastFrame>policy.targetFrameMs*1.7?slowFrames+1:Math.max(0,slowFrames-1);if(slowFrames>12&&resolutionScale>.65){resolutionScale=Math.max(.65,resolutionScale*.85);slowFrames=0;resizeRenderer();}}
    lastFrame=now;
    const profileStart=profiler.begin();
    renderer.info.reset();
    if(view==='first-person'&&!cameraLocked&&document.activeElement===renderer.domElement&&keys.size){
      const old=camera.position.clone();camera.position.add(cameraMovementDelta(camera.quaternion,keys,1.1*dt));
      camera.position.x=Math.max(.12,Math.min((data.room.widthM.value??3.05)-.12,camera.position.x));camera.position.z=Math.max(.12,Math.min((data.room.depthM.value??3.55)-.12,camera.position.z));camera.position.y=Math.max(.12,Math.min((data.room.heightM.value??2.44)-.12,camera.position.y));
      if(data.room.outlineXZ?.value&& ![[0,0],[-.12,0],[.12,0],[0,-.12],[0,.12]].every(([x,z])=>insideFootprint(camera.position.x+x,camera.position.z+z,data.room.outlineXZ!.value!)))camera.position.copy(old);
      // Conservative floor-level footprints, explicitly a navigation approximation.
      for(const bounds of collisionBounds.values())if(bounds.containsPoint(camera.position)){camera.position.copy(old);break;}
      orbit.target.add(camera.position.clone().sub(old));
      if(keys.size&&!document.hidden)invalidate();
    } else if(view!=='first-person'&&!cameraLocked){
      if(document.activeElement===renderer.domElement&&keys.size){const delta=cameraMovementDelta(camera.quaternion,keys,1.1*dt);camera.position.add(delta);orbit.target.add(delta);if(!document.hidden)invalidate();}
      orbit.update();
    }
    if(bakedActive&&precomputed){const pendingProbe=precomputed.render(policy.reflections);scene.environment=policy.reflections?precomputed.environment:null;if(pendingProbe&&!probeTimer)probeTimer=setTimeout(()=>{probeTimer=undefined;invalidate();},200);}
    if(!bakedActive&&!lightingBaseline)scene.environment=night.environment(policy.reflections);
    if(hybridMaterials.size){const environment=bakedActive?night.environment(policy.reflections):null;for(const material of hybridMaterials)if(material.envMap!==environment){material.envMap=environment;material.needsUpdate=true;}}
    refreshCutaway();renderer.render(scene,camera);profiler.end(profileStart);
    if(document.hidden)loop?.stop();
    callbacks.stats(`${loop?.pending||throttleTimer||keys.size?'交互 · 按需绘制':'静止 · 已停止重绘'} · ${renderer.info.render.calls} 次绘制 · ${policy.tier} / DPR ${renderer.getPixelRatio().toFixed(2)}`);
  };
  loop=new DemandLoop(()=>drawFrame());loop.flush();
  const visibility=()=>{if(document.hidden){loop?.stop();if(throttleTimer)clearTimeout(throttleTimer);throttleTimer=undefined;clearKeys();}else invalidate();};
  document.addEventListener('visibilitychange',visibility);
  return {
    select,setView,update,
    setSelectionGroup(ids){highlightedIds=ids.filter(id=>roots.has(id));for(const id of highlightedIds)if(!groupBoxes.has(id)){const helper=new Box3Helper(new Box3(),0xa9bd72);groupBoxes.set(id,helper);scene.add(helper);}refreshGroupHighlights(true);invalidate();},
    setTransformMode(mode){transformMode=mode;transform.enabled=mode!=='none';transform.getHelper().visible=mode!=='none';if(mode!=='none'){transform.setMode(mode);if(selected&&roots.has(selected))transform.attach(roots.get(selected)!);}else transform.detach();invalidate();},
    setQuality(value){quality=typeof value==='boolean'?(value?'high':'eco'):value;policy=qualityPolicy(quality,gpuName,navigator.hardwareConcurrency,(navigator as Navigator&{deviceMemory?:number}).deviceMemory??8);resolutionScale=1;resizeRenderer();for(const light of lights.values())if(light instanceof SpotLight){light.shadow.mapSize.set(policy.shadowSize,policy.shadowSize);light.shadow.bias=policy.shadowSize<=512?-.0003:-.00018;light.shadow.radius=lightingBaseline?1:policy.shadowSize<=512?2.5:5;releaseShadow(light);light.shadow.needsUpdate=true;}renderer.shadowMap.needsUpdate=true;applyMaterialMode();if(!bakedActive)scene.environment=night.environment(policy.reflections);invalidate();},
    setLightingMode(mode){
      requestedLighting=mode;
      if(mode==='baked'&&compatible&&!precomputed){
        if(!loadingPrecomputed)loadingPrecomputed=(async()=>{
          try{
            const result=await createPrecomputedLighting(renderer,manifest,invalidate);
            if(disposed||requestedLighting!=='baked'){result.dispose();return;}
            precomputed=result;precomputed.texture.channel=1;
          }catch(error){console.warn('预计算光照暂不可用，已使用动态预览：',error);}
          finally{loadingPrecomputed=undefined;if(!disposed)update(workspace);}
        })();
      }
      update(workspace);
      if(mode==='dynamic'&&precomputed){precomputed.dispose();precomputed=undefined;if(probeTimer)clearTimeout(probeTimer);probeTimer=undefined;}
    },
    setUncertainty(visible){uncertaintyHelpers.visible=visible;invalidate();},
    setCutaway(enabled){autoCutaway=enabled;refreshCutaway();invalidate();},
    validateLighting(){if(!bakedActive||!precomputed)return {passed:false,reason:'当前没有使用有效预计算。'};precomputed.render(policy.reflections,true);return {...precomputed.validate(),receivers:[...roots].filter(([id])=>dynamicReceivers.has(id)).map(([id,root])=>{const materials:unknown[]=[];root.traverse(o=>{if(o instanceof Mesh)for(const m of Array.isArray(o.material)?o.material:[o.material]){const p=m as MeshPhysicalMaterial;materials.push({name:p.name,hybrid:hybridMaterials.has(p),atlas:!!p.lightMap,key:p.customProgramCacheKey(),env:p.envMap?.uuid});}});return{id,materials};})};},
    captureFrame(){drawFrame(true);return new Promise((resolve,reject)=>renderer.domElement.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG capture failed')),'image/png'));},
    cameraState(){return {positionM:camera.position.toArray(),targetM:orbit.target.toArray(),up:camera.up.toArray(),fovDegrees:camera.fov,aspect:camera.aspect,nearM:camera.near,farM:camera.far};},
    setCameraState(state,locked){assertCamera(state);keys.clear();view='pan';cameraLocked=locked;calibrationAspect=state.aspect;orbit.enabled=!locked;transform.detach();camera.position.fromArray(state.positionM);orbit.target.fromArray(state.targetM);camera.up.fromArray(state.up);camera.fov=state.fovDegrees;camera.near=state.nearM;camera.far=state.farM;camera.lookAt(orbit.target);camera.updateMatrixWorld(true);resizeRenderer();},
    unlockCamera(){cameraLocked=false;calibrationAspect=null;orbit.enabled=view!=='first-person';resizeRenderer();},
    calibrationRenderState(){return{lighting:bakedActive?'baked':'dynamic',quality:policy.tier,toneMapping:renderer.toneMapping===AgXToneMapping?'AgX':'ACES',exposure:renderer.toneMappingExposure,drawingBuffer:[renderer.domElement.width,renderer.domElement.height]};},
    samplePerformance(label){
      if(benchmarkTimer)return;profiler.start(label);if(label==='静止')return;
      const saved=structuredClone(workspace),position=camera.position.clone(),rotation=camera.quaternion.clone(),target=orbit.target.clone(),started=performance.now();
      benchmarkTimer=setInterval(()=>{
        const elapsed=performance.now()-started,t=elapsed/4500;
        if(t>=1){clearInterval(benchmarkTimer);benchmarkTimer=undefined;update(saved);camera.position.copy(position);camera.quaternion.copy(rotation);orbit.target.copy(target);invalidate();return;}
        if(label==='转动视角'){const angle=.8+Math.sin(t*Math.PI*2)*.45;camera.position.set(1.778+6*Math.sin(angle),3.8,1.898+6*Math.cos(angle));orbit.target.set(1.778,.8,1.898);camera.lookAt(orbit.target);}
        else if(label==='调灯'){const sample=structuredClone(saved);sample.lightOverrides=sample.lightOverrides.filter(o=>o.lightId!=='light.floor');sample.lightOverrides.push({lightId:'light.floor',enabled:true,multiplier:.7+.3*Math.sin(t*Math.PI*4),colorTemperatureK:Math.round((2700+3800*t)/100)*100});update(sample);}
        else if(label==='移动物体'){const sample=structuredClone(saved),record=data.objects.find(o=>o.id==='object.chair')!,pose=structuredClone(sample.objectPoses.find(o=>o.objectId===record.id)?.pose??record.pose.value!);pose.positionM[0]+=.1*Math.sin(t*Math.PI*2);sample.objectPoses=sample.objectPoses.filter(o=>o.objectId!==record.id);sample.objectPoses.push({objectId:record.id,pose});update(sample);}
        // Explicit test driver: keep active-work samples reproducible when embedded-browser RAF is throttled.
        loop?.stop();drawFrame(true);
      },33);
    },
    dispose(){document.removeEventListener('visibilitychange',visibility);loop?.dispose();if(throttleTimer)clearTimeout(throttleTimer);if(probeTimer)clearTimeout(probeTimer);precomputed?.dispose();night.dispose();for(const light of lights.values())if(light instanceof SpotLight)releaseShadow(light);if(benchmarkTimer)clearInterval(benchmarkTimer);profiler.dispose();for(const helper of groupBoxes.values()){const materials=Array.isArray(helper.material)?helper.material:[helper.material];materials.forEach(m=>m.dispose());}disposed=true;renderer.setAnimationLoop(null);resize.disconnect();orbit.dispose();transform.dispose();renderer.domElement.removeEventListener('pointerdown',down);renderer.domElement.removeEventListener('pointermove',move);renderer.domElement.removeEventListener('pointerup',up);renderer.domElement.removeEventListener('lostpointercapture',stopLook);renderer.domElement.removeEventListener('blur',clearKeys);window.removeEventListener('blur',clearKeys);window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',keyup);scene.traverse(object=>{if(object instanceof Mesh)object.geometry.dispose();});for(const material of allMaterials){for(const value of Object.values(material))if(value&&typeof value==='object'&&'isTexture'in value)(value as {dispose():void}).dispose();material.dispose();}renderer.dispose();renderer.domElement.remove();},
  };
}

