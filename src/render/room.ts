import {
  ACESFilmicToneMapping, AgXToneMapping, Box3, Box3Helper, Color, Group, HemisphereLight, Mesh, MOUSE,
  MeshPhysicalMaterial, Object3D, PCFShadowMap, PerspectiveCamera,
  Matrix4, Quaternion, Raycaster, RectAreaLight, Scene as ThreeScene, SpotLight,
  SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import type { Pose, Scene, WorkspaceState } from '../domain/types';
import {createNightLighting,nightTuning} from './night-lighting';
import {createContactOcclusion,type ContactMode} from './contact-occlusion';
import {createDaylight,type DaylightMode} from './daylight';
import {createRoomReflection} from './room-reflection';
import {createWindowVisibility} from './window-visibility';
import {createAssetMaterials,type AssetMaterialMode} from './asset-materials';
import {fixtureLightPose,kelvinColor,spotCandela} from './lighting';
import {movementKeys,FlightMotion,PresentationGate,flyLook,wheelFlySpeed,readNavigation,navigationStorageKey,type NavigationMode,type NavigationState} from './navigation';
import {insideFootprint} from '../domain/geometry';
import {attachedShell,shellPlanes,measureShell,FiniteCutaway,type ShellSurface} from './cutaway';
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
  setNavigationMode(mode:NavigationMode):void;
  setFlySpeed(speedMps:number):void;
  focusSelected():void;
  requestPointerLook():Promise<void>;
  update(configuration:WorkspaceState):void;
  setQuality(quality:boolean|QualityMode):void;
  setContactMode(mode:ContactMode):void;
  setDaylightMode(mode:DaylightMode):void;
  setAssetMaterialMode(mode:AssetMaterialMode):void;
  setWindowVisibility(enabled:boolean):void;
  setRoomReflection(enabled:boolean):void;
  setStillSharp(enabled:boolean):void;
  setLightingMode(mode:'baked'|'dynamic'):void;
  setUncertainty(visible:boolean):void;
  setCutaway(enabled:boolean):void;
  samplePerformance(label:string):void;
  validateLighting():unknown;
  captureFrame():Promise<Blob>;
  cameraState():CameraState;
  setCameraState(state:CameraState,locked:boolean):void;
  unlockCamera():void;
  calibrationRenderState():{lighting:'dynamic'|'baked';quality:string;toneMapping:string;exposure:number;drawingBuffer:[number,number];contactMode:ContactMode;daylightMode:DaylightMode;assetMaterialMode:AssetMaterialMode;windowVisibility:boolean;roomReflection:boolean;stillSharp:boolean};
  dispose():void;
}
export interface ViewCallbacks {
  selected(id:string|null):void;
  transformed(id:string,pose:Pose):void;
  progress(loaded:number,total:number):void;
  stats(text:string):void;
  performance(value:unknown):void;
  status(text:string):void;
  navigation?(state:NavigationState):void;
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
  const windowVisibility=createWindowVisibility(renderer,scene);let visibilityRevision=0,windowVisibilityAllowed=true;
  const daylight=createDaylight(scene);let daylightMode:DaylightMode='diffuse';
  const assetMaterials=await createAssetMaterials();
  const profiler=createProfiler(renderer,scene,callbacks.performance);
  const camera=new PerspectiveCamera(65,1,.025,50);
  const contact=createContactOcclusion(renderer,scene,camera);
  let contactMode:ContactMode='settled',contactRevision=0;
  const orbit=new OrbitControls(camera,renderer.domElement);orbit.enableDamping=false;orbit.minDistance=.03;orbit.maxDistance=12;
  // Orbit left mouse belongs to selection / TransformControls; fly also uses left drag for look.
  orbit.mouseButtons={LEFT:null,MIDDLE:MOUSE.PAN,RIGHT:MOUSE.ROTATE};orbit.enabled=false;
  const transform=new TransformControls(camera,renderer.domElement);transform.setSize(.65);scene.add(transform.getHelper());
  const roots=new Map<string,Group>(),lights=new Map<string,SpotLight|RectAreaLight>();
  const allMaterials=new Set<MeshPhysicalMaterial>();
  const atlasBaseline=import.meta.env.DEV&&new URLSearchParams(location.search).has('bake-atlas-baseline');
  const dynamicReceivers=new Set(atlasBaseline?[]:receiverPolicy.dynamicObjectIds);
  const receiverCheck=import.meta.env.DEV?new URLSearchParams(location.search).get('receiver-check'):null;
  const hybridMaterials=new Set<MeshPhysicalMaterial>();
  const manifest=rawLightingManifest as unknown as LightingManifest;
  const compatible=bakeInputSignature(data)===manifest.inputSignature&&!(collections?.hostMeshes?.length);
  const meshAsset=compatible?manifest.mesh:collections?.baseSignature===rawRuntimeManifest.inputSignature||bakeInputSignature(data)===rawRuntimeManifest.inputSignature?rawRuntimeManifest.mesh:null;
  const collectionIds=new Set(collections?.objects.map(o=>o.id)??[]);
  const replacedHosts=new Set(collections?.hostMeshes?.map(r=>r.hostId)??[]);
  const collectionHosts=new Map(collections?.attachments.map(a=>[a.objectId,a.hostId]));
  for(const id of collectionIds)dynamicReceivers.add(id);
  let precomputed:Awaited<ReturnType<typeof createPrecomputedLighting>>|undefined;
  let requestedLighting:'baked'|'dynamic'='dynamic',bakedActive=false,loadingPrecomputed:Promise<void>|undefined;
  let loop:DemandLoop|undefined,probeTimer:ReturnType<typeof setTimeout>|undefined;
  const invalidate=()=>loop?.invalidate();
  const reflection=createRoomReflection(renderer,scene,[data.room.widthM.value!,data.room.heightM.value!,data.room.depthM.value!],invalidate);let reflectionAllowed=false,reflectionSignature='',stillSharp=false;
  const debug=renderer.getContext().getExtension('WEBGL_debug_renderer_info');
  const gpuName=debug?renderer.getContext().getParameter(debug.UNMASKED_RENDERER_WEBGL) as string:'';
  let quality:QualityMode='auto',policy=qualityPolicy(quality,gpuName,navigator.hardwareConcurrency,(navigator as Navigator&{deviceMemory?:number}).deviceMemory??8),resolutionScale=1;
  let calibrationAspect:number|null=null,cameraLocked=false;
  let navigationMode:NavigationMode='fly',lookDistance=1,calibrationReturn:{mode:NavigationMode;view:CameraView}|undefined;
  let lookPointer:number|null=null,lookLast=[0,0],pointerStart=[0,0],transformGesture=false,lookDragged=false;
  let lastInteraction=0,idleResolutionTimer:ReturnType<typeof setTimeout>|undefined,saveCameraTimer:ReturnType<typeof setTimeout>|undefined;
  const pointerLocked=()=>document.pointerLockElement===renderer.domElement;
  const motion=new FlightMotion(),keys=motion.keys;
  const emitNavigation=()=>callbacks.navigation?.({mode:navigationMode,speedMps:motion.speedMps,locked:cameraLocked,pointerLocked:pointerLocked(),selected:!!selected});
  const syncFlyTarget=()=>orbit.target.copy(camera.position).addScaledVector(camera.getWorldDirection(new Vector3()),lookDistance);
  const cameraState=():CameraState=>({positionM:camera.position.toArray(),targetM:orbit.target.toArray(),up:camera.up.toArray(),fovDegrees:camera.fov,aspect:camera.aspect,nearM:camera.near,farM:camera.far});
  const saveCamera=()=>{if(disposed||cameraLocked||calibrationAspect!==null)return;try{localStorage.setItem(navigationStorageKey(data.id),JSON.stringify({version:1,projectId:data.id,mode:navigationMode,speedMps:motion.speedMps,camera:cameraState()}));}catch{/* Camera preference must never block room editing or workspace sync. */}};
  const queueCameraSave=()=>{if(saveCameraTimer)clearTimeout(saveCameraTimer);saveCameraTimer=setTimeout(()=>{saveCameraTimer=undefined;saveCamera();},300);};
  const stopLook=()=>{const id=lookPointer;lookPointer=null;if(id!==null&&renderer.domElement.hasPointerCapture(id))renderer.domElement.releasePointerCapture(id);};
  const clearInputs=()=>{motion.clear();stopLook();};
  const exitPointerLook=()=>{if(pointerLocked())document.exitPointerLock();};
  const enableControls=()=>{orbit.enabled=!cameraLocked&&!transform.dragging&&navigationMode==='orbit';transform.enabled=!cameraLocked&&!pointerLocked()&&transformMode!=='none';renderer.domElement.style.cursor=navigationMode==='fly'?'default':'grab';emitNavigation();};
  const settleResolution=()=>{idleResolutionTimer=undefined;if(disposed)return;if(keys.size||lookPointer!==null||transform.dragging||orbitInteracting){idleResolutionTimer=setTimeout(settleResolution,200);return;}const settledScale=stillSharp?1.2:1;if(resolutionScale!==settledScale){resolutionScale=settledScale;resizeRenderer();}else if(contactMode==='settled')invalidate();};
  const markInteraction=()=>{if(resolutionScale>1){resolutionScale=1;resizeRenderer();}lastInteraction=performance.now();if(idleResolutionTimer)clearTimeout(idleResolutionTimer);idleResolutionTimer=setTimeout(settleResolution,220);queueCameraSave();invalidate();};
  const setNavigationMode=(mode:NavigationMode)=>{if(cameraLocked||transform.dragging)return;clearInputs();exitPointerLook();lookDistance=Math.max(.03,camera.position.distanceTo(orbit.target));navigationMode=mode;view='pan';camera.up.set(0,1,0);enableControls();markInteraction();};
  const setFlySpeed=(speed:number)=>{motion.setSpeed(speed,performance.now(),camera.quaternion);emitNavigation();queueCameraSave();};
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
  const planes=shellPlanes(data),cutaway=new FiniteCutaway(data),shellSurfaces=new Map<string,ShellSurface>();
  const refreshCutaway=()=>{
    if(shellDirty){for(const [id,plane] of planes){const root=roots.get(id);if(!root)continue;const surface=shellSurfaces.get(id)??measureShell(root,plane.normal);if(surface){shellSurfaces.set(id,surface);cutaway.setShell(id,surface,root.matrixWorld);}}shellDirty=false;}
    const hidden=cutaway.evaluate(camera,autoCutaway&&view!=='first-person');
    for(const [id,root] of roots){
      const cut=hidden.has(attachedShell(id,collectionHosts));
      if(root.userData.cutAway===cut)continue;
      root.userData.cutAway=cut;contactRevision++;
      // Layer 1 stays in shadow cameras, but is absent from the viewing camera and raycaster.
      root.traverse(child=>{if(child instanceof Mesh)child.layers.set(cut?1:0);});
    }
    if(selected)selectionBox.visible=!roots.get(selected)?.userData.cutAway;
    transform.getHelper().visible=transformMode!=='none'&&!roots.get(selected??'')?.userData.cutAway;
    refreshGroupHighlights();
  };
  const baselineFill=lightingBaseline?new HemisphereLight(0xbac8d5,0x534b3c,0):null;if(baselineFill)scene.add(baselineFill);
  const setPose=(object:Object3D,pose:Pose)=>{object.position.fromArray(pose.positionM);object.quaternion.fromArray(pose.quaternionXyzw);object.updateMatrixWorld(true);};
  const setView=(next:CameraView)=>{
    if(cameraLocked)return;
    clearInputs();exitPointerLook();view=next;navigationMode=next==='overview'||next==='plan'?'orbit':'fly';
    if(next==='pan'||next==='first-person'){lookDistance=Math.max(.03,camera.position.distanceTo(orbit.target));enableControls();renderer.domElement.focus({preventScroll:true});markInteraction();return;}
    const width=data.room.widthM.value??3.556,depth=data.room.depthM.value??3.7964;
    const frontZ=data.room.outlineXZ?.value?.[2]?.[1]??depth-.5;
    const views={entry:{position:[1.10,1.48,frontZ-.18],target:[width*.54,.96,.35],fov:68},desk:{position:[1.90,1.40,1.30],target:[.31,1.04,.98],fov:63},storage:{position:[1.50,1.50,2.45],target:[.18,.90,1.93],fov:63},overview:{position:[width+2.2,4.2,depth+2.1],target:[width/2,.65,depth/2],fov:45},plan:{position:[width/2,7.5,depth/2],target:[width/2,0,depth/2],fov:33}};
    const settings=views[next];camera.up.set(0,next==='plan'?0:1,next==='plan'?-1:0);camera.position.fromArray(settings.position);orbit.target.fromArray(settings.target);camera.lookAt(orbit.target);camera.up.set(0,1,0);lookDistance=camera.position.distanceTo(orbit.target);camera.fov=settings.fov;camera.updateProjectionMatrix();enableControls();
    refreshCutaway();
    markInteraction();
  };
  const resize=new ResizeObserver(()=>resizeRenderer());resize.observe(host);
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);let loaded=0;
  const registerRoot=(record:Scene['objects'][number],root:Group)=>{
    root.name=record.id;root.userData.entityId=record.id;
    // Photo-backed thin display glass: alpha approximation avoids a blurred refraction pass.
    // Clone only this host's glass; source assets and the other glass objects stay intact.
    if(collections&&record.id==='object.white-cabinet'){const clones=new Map<MeshPhysicalMaterial,MeshPhysicalMaterial>();root.traverse(child=>{if(child instanceof Mesh){const clear=(m:MeshPhysicalMaterial)=>{if(!(m.transmission>.5))return m;if(!clones.has(m)){const copy=m.clone();copy.roughness=.035;copy.transmission=0;copy.opacity=.08;copy.transparent=true;copy.depthWrite=false;copy.userData.thinClearDisplay=true;clones.set(m,copy);}return clones.get(m)!;};child.material=Array.isArray(child.material)?child.material.map(m=>clear(m as MeshPhysicalMaterial)):clear(child.material as MeshPhysicalMaterial);}});}
    if(record.id==='object.window-blinds'&&!lightingBaseline){const copies=new Map<MeshPhysicalMaterial,MeshPhysicalMaterial>();root.traverse(child=>{if(child instanceof Mesh){const clone=(m:MeshPhysicalMaterial)=>{if(m.name!=='material.blind-white')return m;if(!copies.has(m))copies.set(m,m.clone());return copies.get(m)!;};child.material=Array.isArray(child.material)?child.material.map(m=>clone(m as MeshPhysicalMaterial)):clone(child.material as MeshPhysicalMaterial);}});}
    // Split shared materials only at the receiver boundary; preserve geometry and textures.
    if(dynamicReceivers.has(record.id)){const clones=new Map<MeshPhysicalMaterial,MeshPhysicalMaterial>();root.traverse(child=>{if(child instanceof Mesh){const clone=(m:MeshPhysicalMaterial)=>{if(!clones.has(m)){const copy=m.clone();clones.set(m,copy);hybridMaterials.add(copy);}return clones.get(m)!;};child.material=Array.isArray(child.material)?child.material.map(m=>clone(m as MeshPhysicalMaterial)):clone(child.material as MeshPhysicalMaterial);}});}
    root.traverse(child=>{if(child instanceof Mesh)assetMaterials.apply(child,record.id,(source,copy)=>{if(hybridMaterials.has(source))hybridMaterials.add(copy);});});
    root.traverse(child=>{child.userData.entityId=record.id;if(child instanceof Mesh){child.castShadow=true;child.receiveShadow=true;for(const value of Array.isArray(child.material)?child.material:[child.material]){const material=value as MeshPhysicalMaterial;if(!allMaterials.has(material)){allMaterials.add(material);material.userData.sourceTransmission=material.transmission??0;material.userData.originalOpacity=material.opacity;material.userData.originalTransparent=material.transparent;const atlasReceiver=()=>bakedActive&&!hybridMaterials.has(material);if(!lightingBaseline){night.install(material,atlasReceiver);installBakedReceiverGuard(material,atlasReceiver);contact.install(material,atlasReceiver);windowVisibility.install(material,atlasReceiver);if(record.id==='object.window-blinds'&&material.name==='material.blind-white')daylight.installSlatTransmission(material,atlasReceiver);}}if(material.transmission>.3||material.userData.thinClearDisplay)child.castShadow=false;}}});
    root.traverse(child=>{if(child instanceof Mesh){contact.register(child);windowVisibility.register(child);}});
    if(['object.white-cabinet','object.white-cabinet-near','object.black-shelf','object.piano','object.monitor','object.laptop','object.clear-shelf'].includes(record.id))root.traverse(o=>{if(o instanceof Mesh)for(const m of Array.isArray(o.material)?o.material:[o.material]){const p=m as MeshPhysicalMaterial;if(p.roughness<.35||p.transmission>.3||p.userData.thinClearDisplay||(record.id==='object.piano'&&p.roughness<.65)||p.name==='emit.monitor'||p.name==='emit.laptop')reflection.register(p);}});
    setPose(root,record.pose.value!);roots.set(record.id,root);scene.add(root);
    if(record.pose.status==='estimated'){const helper=new Box3Helper(new Box3().setFromObject(root),0xd4a265);helper.userData.entityId=record.id;uncertaintyHelpers.add(helper);}
    callbacks.progress(++loaded,data.objects.length);
  };
  try {
    if(meshAsset){
      const gltf=await loader.parseAsync(await verifiedBytes(meshAsset),'');
      for(const record of data.objects.filter(o=>!collectionIds.has(o.id)&&!replacedHosts.has(o.id))){const root=gltf.scene.children.find(node=>node.userData.entityId===record.id);if(!root)throw new Error('缺少物体 '+record.id);registerRoot(record,root as Group);}
    }else{
    // Limit simultaneous image decoding and GLB loading; preserve stable IDs regardless of completion order.
    const queue=data.objects.filter(o=>!collectionIds.has(o.id)&&!replacedHosts.has(o.id));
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
      const gltf=await loader.parseAsync(bytes,'');for(const record of [...data.objects.filter(o=>replacedHosts.has(o.id)),...collections.objects]){const root=gltf.scene.children.find(n=>n.userData.entityId===record.id);if(!root)throw Error('周边缺少独立根 '+record.id);registerRoot(record,root as Group);}
    }
  } catch(error) {
    resize.disconnect();orbit.dispose();transform.dispose();contact.dispose();daylight.dispose();assetMaterials.dispose();windowVisibility.dispose();reflection.dispose();night.dispose();renderer.dispose();renderer.domElement.remove();throw error;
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
  profiler.setResourceReader(()=>({...(precomputed?.resourceEstimate()??{}),shadowTargetsMiB:+[...lights.values()].reduce((sum,light)=>sum+(light instanceof SpotLight&&light.shadow.map?light.shadow.map.width*light.shadow.map.height*8/1048576:0),0).toFixed(2),...night.resourceEstimate(),...contact.resources(),...daylight.resources(),...assetMaterials.resources(),...windowVisibility.resources(),...reflection.resources(),stillSharp,renderPipeline:bakedActive?(hybridMaterials.size?'precomputed + selected dynamic receivers':'per-light precomputed'):lightingBaseline?'old dynamic cached shadows':'dynamic soft shadows + source-weighted bounce',quality:policy.tier}));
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
    workspace=configuration;const probeSignature=JSON.stringify(configuration);if(probeSignature!==reflectionSignature){reflectionSignature=probeSignature;reflection.changed();}updateFromData=true;let geometryChanged=false;
    for(const record of data.objects){const root=roots.get(record.id),pose=collectionPose(record.id,data,workspace,collections);if(!root||!pose)continue;const signature=JSON.stringify(pose);if(poseSignatures.get(record.id)===signature)continue;poseSignatures.set(record.id,signature);setPose(root,pose);geometryChanged=true;}
    if(geometryChanged){visibilityRevision++;contactRevision++;shellDirty=true;for(const helper of uncertaintyHelpers.children)if(helper instanceof Box3Helper){const root=roots.get(helper.userData.entityId);if(root)helper.box.setFromObject(root);}for(const id of collisionIds){const root=roots.get(id);if(root){const bounds=new Box3().setFromObject(root);bounds.min.y=0;bounds.max.y=2;collisionBounds.set(id,bounds.expandByScalar(.09));}}}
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
      let bounceOutput=output;
      const effectiveWindow=record.id==='light.window'&&!lightingBaseline&&!bakedActive&&daylightMode!=='legacy';
      if(record.id==='light.window'&&!lightingBaseline&&anchor){const transmittedFlux=daylight.configure(anchor.matrixWorld,enabled&&!bakedActive&&daylightMode!=='legacy',color,(record.output.value?.value??0)*multiplier,daylightMode);windowVisibility.configure(anchor.matrixWorld,daylight.resources().daylightActive);if(effectiveWindow)bounceOutput=transmittedFlux;}
      night.setSource(data.lights.indexOf(record),record,light.position,new Vector3(0,0,-1).applyQuaternion(light.quaternion),color,bounceOutput,effectiveWindow);
      light.visible=!bakedActive||hybridMaterials.size>0;
      light.intensity=light instanceof SpotLight?spotCandela(output,(record.distribution.value?.coneAngleRad??2.4)):output;if(effectiveWindow||(bakedActive&&receiverCheck==='no-direct'))light.intensity=0;
      if(light instanceof SpotLight){const cast=enabled&&!effectiveWindow&&(!bakedActive||hybridMaterials.size>0);if(cast!==light.castShadow||geometryChanged){light.shadow.needsUpdate=true;renderer.shadowMap.needsUpdate=true;}light.castShadow=cast;if(!cast)releaseShadow(light);}
      // Emitter appearance changes with its own switch, rather than increasing global exposure.
      const names:Record<string,string[]>={'light.floor':['emit.floor'],'light.halo-front':['emit.halo-front'],'light.halo-back':['emit.halo-back'],'light.monitor':['emit.monitor'],'light.laptop':['emit.laptop'],'light.fan':['emit.fan']};
      for(const material of allMaterials)if((names[record.id]??[]).includes(material.name)) {material.emissive.copy(color);const display=record.id==='light.monitor'||record.id==='light.laptop';material.emissiveIntensity=enabled?multiplier*(bakedActive?(display?.8:2)/manifest.exposure:(record.id==='light.monitor'?.45:2)):0;}
    }
    night.setEnabled(!bakedActive||hybridMaterials.size>0);
    if(!bakedActive)scene.environment=lightingBaseline?null:night.environment(policy.reflections);
    if(baselineFill)baselineFill.intensity=!bakedActive&&[...lights.values()].some(l=>l.intensity>0)?.22:0;
    if(selected&&geometryChanged)selectionBox.box.setFromObject(roots.get(selected)!);if(geometryChanged)refreshGroupHighlights(true);updateFromData=false;profiler.task(performance.now()-taskStart);
    callbacks.status(bakedActive?'V5 逐灯混合试验 · 按需绘制':requestedLighting==='baked'&&edits.length?'布局已变更 · 动态预览（需重烘焙）':requestedLighting==='baked'&&!compatible?'基准资产已更新 · 动态预览（需重烘焙）':requestedLighting==='baked'&&loadingPrecomputed?'首次载入 V5 逐灯试验…':requestedLighting==='baked'&&!precomputed?'预计算不可用 · 动态预览':lightingBaseline?'旧版照明对照 · 按需绘制':daylight.resources().daylightActive?'漫射日光 · 窗口与逐源反弹近似 · 按需绘制':'室内灯光 · 逐灯反弹近似 · 按需绘制');
    invalidate();
  };
  const select=(id:string|null)=>{
    selected=id;const root=id?roots.get(id):undefined;selectionBox.visible=!!root;
    if(root){selectionBox.box.setFromObject(root);if(!cameraLocked&&!pointerLocked()&&transformMode!=='none')transform.attach(root);else transform.detach();}else transform.detach();
    callbacks.selected(id);
    emitNavigation();invalidate();
  };
  transform.addEventListener('dragging-changed',event=>{if(event.value){transformGesture=true;clearInputs();exitPointerLook();}enableControls();markInteraction();});
  transform.addEventListener('change',invalidate);
  orbit.addEventListener('change',()=>{lookDistance=Math.max(.03,camera.position.distanceTo(orbit.target));markInteraction();});
  transform.addEventListener('objectChange',()=>{
    if(updateFromData||!selected)return;const object=roots.get(selected)!;selectionBox.box.setFromObject(object);
    callbacks.transformed(selected,{positionM:object.position.toArray() as Pose['positionM'],quaternionXyzw:object.quaternion.toArray() as Pose['quaternionXyzw']});
  });
  const focusSelected=()=>{
    if(cameraLocked||transform.dragging||!selected)return;const root=roots.get(selected);if(!root)return;
    clearInputs();exitPointerLook();navigationMode='orbit';view='pan';camera.up.set(0,1,0);
    orbit.target.copy(new Box3().setFromObject(root).getCenter(new Vector3()));
    // Explicit focus changes aim, never teleports the eye or edits the selected object.
    if(camera.position.distanceTo(orbit.target)<.03)orbit.target.copy(camera.position).addScaledVector(camera.getWorldDirection(new Vector3()),.03);
    lookDistance=camera.position.distanceTo(orbit.target);camera.lookAt(orbit.target);enableControls();markInteraction();
  };
  const requestPointerLook=async()=>{
    if(cameraLocked||transform.dragging)return;setNavigationMode('fly');renderer.domElement.focus({preventScroll:true});
    if(!renderer.domElement.requestPointerLock)throw Error('当前浏览器不支持鼠标锁定，请使用左键拖动。');
    await renderer.domElement.requestPointerLock();
  };
  const raycaster=new Raycaster(),mouse=new Vector2();
  const beginPointer=(event:PointerEvent)=>{renderer.domElement.focus({preventScroll:true});pointerStart=[event.clientX,event.clientY];transformGesture=false;lookDragged=false;};
  // Run after TransformControls has claimed any gizmo drag.
  const down=(event:PointerEvent)=>{
    if(!cameraLocked&&!transform.dragging&&navigationMode==='fly'&&event.button===0&&!pointerLocked()){
      lookPointer=event.pointerId;lookLast=pointerStart;renderer.domElement.setPointerCapture(event.pointerId);event.preventDefault();markInteraction();
    }
  };
  const move=(event:PointerEvent)=>{if(cameraLocked||transform.dragging||navigationMode!=='fly'||pointerLocked()||lookPointer!==event.pointerId)return;
    if(!lookDragged&&Math.hypot(event.clientX-pointerStart[0],event.clientY-pointerStart[1])<=4)return;lookDragged=true;
    applyMotion(performance.now());flyLook(camera.quaternion,event.clientX-lookLast[0],event.clientY-lookLast[1]);syncFlyTarget();lookLast=[event.clientX,event.clientY];markInteraction();
  };
  const lockedMove=(event:MouseEvent)=>{if(!pointerLocked()||cameraLocked||navigationMode!=='fly')return;applyMotion(performance.now());flyLook(camera.quaternion,event.movementX,event.movementY);syncFlyTarget();markInteraction();};
  const up=(event:PointerEvent)=>{
    stopLook();if(cameraLocked||transformGesture||lookDragged||transform.dragging||(!pointerLocked()&&Math.hypot(event.clientX-pointerStart[0],event.clientY-pointerStart[1])>4)||event.button!==0)return;
    const rect=renderer.domElement.getBoundingClientRect();if(pointerLocked())mouse.set(0,0);else mouse.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(mouse,camera);
    const hits=raycaster.intersectObjects([...roots.values()].filter(r=>r.visible),true);select(hits[0]?.object.userData.entityId as string??null);
  };
  const wheel=(event:WheelEvent)=>{if(cameraLocked||transform.dragging||navigationMode!=='fly')return;event.preventDefault();
    const pixels=event.deltaY*(event.deltaMode===1?16:event.deltaMode===2?renderer.domElement.clientHeight:1);setFlySpeed(wheelFlySpeed(motion.speedMps,pixels));markInteraction();
  };
  const keydown=(event:KeyboardEvent)=>{
    if(document.activeElement!==renderer.domElement&&!pointerLocked())return;
    if(event.code==='Escape'){clearInputs();exitPointerLook();renderer.domElement.blur();return;}
    if(cameraLocked||transform.dragging||event.ctrlKey||event.metaKey||event.altKey)return;
    if(event.code==='KeyF'){focusSelected();event.preventDefault();return;}
    if(movementKeys.has(event.code)){motion.setKey(event.code,true,performance.now(),camera.quaternion);event.preventDefault();markInteraction();}
  };
  const keyup=(event:KeyboardEvent)=>{if(keys.has(event.code)){motion.setKey(event.code,false,performance.now(),camera.quaternion);markInteraction();}};
  const blur=()=>{clearInputs();exitPointerLook();};
  const lockChange=()=>{clearInputs();enableControls();if(pointerLocked())renderer.domElement.focus({preventScroll:true});invalidate();};
  const contextMenu=(event:Event)=>event.preventDefault();
  renderer.domElement.addEventListener('pointerdown',beginPointer,true);renderer.domElement.addEventListener('pointerdown',down);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('pointercancel',stopLook);renderer.domElement.addEventListener('lostpointercapture',stopLook);renderer.domElement.addEventListener('blur',blur);renderer.domElement.addEventListener('wheel',wheel,{passive:false});renderer.domElement.addEventListener('contextmenu',contextMenu);
  document.addEventListener('mousemove',lockedMove);document.addEventListener('pointerlockchange',lockChange);window.addEventListener('blur',blur);window.addEventListener('keydown',keydown);window.addEventListener('keyup',keyup);
  let lastFrame=0,slowFrames=0,orbitInteracting=false,lastResolutionChange=0,renderedFrames=0;
  const presentation=new PresentationGate();
  orbit.addEventListener('start',()=>{orbitInteracting=true;markInteraction();});orbit.addEventListener('end',()=>{orbitInteracting=false;markInteraction();});
  const applyMotion=(now:number)=>{
    const delta=motion.takeDelta(now,camera.quaternion);if(cameraLocked||transform.dragging||delta.lengthSq()===0)return;
    const old=camera.position.clone();
    if(view==='first-person'&&camera.position.y>=.12&&camera.position.y<=(data.room.heightM.value??2.44)-.12&&insideFootprint(camera.position.x,camera.position.z,data.room.outlineXZ?.value??[[0,0],[data.room.widthM.value??3.556,0],[data.room.widthM.value??3.556,data.room.depthM.value??3.7964],[0,data.room.depthM.value??3.7964]])){
      // Substeps avoid tunnelling at low FPS; elapsed travel is never discarded at 50ms.
      const steps=Math.max(1,Math.ceil(delta.length()/.03)),step=delta.clone().divideScalar(steps);
      for(let i=0;i<steps;i++){
        const before=camera.position.clone();camera.position.add(step);
        camera.position.x=Math.max(.12,Math.min((data.room.widthM.value??3.05)-.12,camera.position.x));camera.position.z=Math.max(.12,Math.min((data.room.depthM.value??3.55)-.12,camera.position.z));camera.position.y=Math.max(.12,Math.min((data.room.heightM.value??2.44)-.12,camera.position.y));
        if(data.room.outlineXZ?.value&&![[0,0],[-.12,0],[.12,0],[0,-.12],[0,.12]].every(([x,z])=>insideFootprint(camera.position.x+x,camera.position.z+z,data.room.outlineXZ!.value!)))camera.position.copy(before);
        for(const bounds of collisionBounds.values())if(bounds.containsPoint(camera.position)){camera.position.copy(before);break;}
      }
    }else camera.position.add(delta);
    if(navigationMode==='fly')syncFlyTarget();else orbit.target.add(camera.position.clone().sub(old));
  };
  setView('entry');
  try{const saved=readNavigation(localStorage.getItem(navigationStorageKey(data.id)),data.id);if(saved){camera.position.fromArray(saved.camera.positionM);orbit.target.fromArray(saved.camera.targetM);camera.up.fromArray(saved.camera.up);camera.lookAt(orbit.target);camera.fov=saved.camera.fovDegrees;camera.near=saved.camera.nearM;camera.far=saved.camera.farM;motion.speedMps=saved.speedMps;lookDistance=camera.position.distanceTo(orbit.target);navigationMode=saved.mode;view='pan';enableControls();}}catch{/* Local preference is optional. */}
  update(workspace);applyMaterialMode();resizeRenderer();transform.enabled=false;transform.getHelper().visible=false;
  let benchmarkTimer:ReturnType<typeof setInterval>|undefined;
  const drawFrame=(forced=false,timestamp?:number)=>{
    if(disposed)return;const now=performance.now();
    if(!forced&&!presentation.accept(timestamp,policy.targetFrameMs)){invalidate();return;}
    const active=keys.size>0||lookPointer!==null||transform.dragging||orbitInteracting||now-lastInteraction<150;
    if(!forced&&active&&lastFrame&&now-lastFrame<250){
      slowFrames=now-lastFrame>23?slowFrames+1:Math.max(0,slowFrames-1);
      if(slowFrames>10&&resolutionScale>.55&&now-lastResolutionChange>600){resolutionScale=Math.max(.55,resolutionScale*.85);slowFrames=0;lastResolutionChange=now;resizeRenderer();}
    }else slowFrames=0;
    lastFrame=now;
    const profileStart=profiler.begin();renderer.info.reset();applyMotion(now);
    if(keys.size&&!document.hidden){markInteraction();}
    if(bakedActive&&precomputed){const pendingProbe=precomputed.render(policy.reflections);scene.environment=policy.reflections?precomputed.environment:null;if(pendingProbe&&!probeTimer)probeTimer=setTimeout(()=>{probeTimer=undefined;invalidate();},200);}
    if(!bakedActive&&!lightingBaseline)scene.environment=night.environment(policy.reflections);
    if(bakedActive&&hybridMaterials.size){const environment=bakedActive?night.environment(policy.reflections):null;for(const material of hybridMaterials)if(material.envMap!==environment){material.envMap=environment;material.needsUpdate=true;}}
    windowVisibility.render(visibilityRevision);refreshCutaway();contact.suspend();reflection.render(active,!bakedActive);contact.render(!lightingBaseline&&!bakedActive&&contactMode!=='off'&&(forced||contactMode==='always'||!active),String(contactRevision));renderer.render(scene,camera);renderedFrames++;profiler.end(profileStart);
    if(document.hidden)loop?.stop();
    callbacks.stats(`${loop?.pending||keys.size?'交互 · 按需绘制':'静止 · 已停止重绘'} · ${renderer.info.render.calls} 次绘制 · ${policy.tier} / DPR ${renderer.getPixelRatio().toFixed(2)}`);
  };
  loop=new DemandLoop(timestamp=>drawFrame(false,timestamp));loop.flush();
  const visibility=()=>{if(document.hidden){loop?.stop();blur();}else invalidate();};
  document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',saveCamera);
  // Read-only diagnostics for isolated DEV browser verification; absent from production.
  if(import.meta.env.DEV&&new URLSearchParams(location.search).has('navigation-qa'))Object.assign(renderer.domElement,{navigationSnapshot:()=>{
    const rect=renderer.domElement.getBoundingClientRect(),project=(v:Vector3)=>{v.project(camera);return[rect.left+(v.x+1)*rect.width/2,rect.top+(1-v.y)*rect.height/2];};
    const gizmos:unknown[]=[];transform.getHelper().traverse(o=>{if(o instanceof Mesh&&o.name==='X')gizmos.push({parent:o.parent?.name,visible:(()=>{let p:Object3D|null=o;while(p){if(!p.visible)return false;p=p.parent;}return true;})(),screen:project(new Box3().setFromObject(o).getCenter(new Vector3()))});});
    const layerMismatchIds:string[]=[];for(const[id,root]of roots){let mismatch=false;root.traverse(o=>{if(o instanceof Mesh&&o.layers.mask!==(root.userData.cutAway?2:1))mismatch=true;});if(mismatch)layerMismatchIds.push(id);}
    return{camera:cameraState(),quaternion:camera.quaternion.toArray(),mode:navigationMode,view,locked:cameraLocked,pointerLocked:pointerLocked(),speedMps:motion.speedMps,renderedFrames,pending:loop?.pending,resolutionScale,selected,rootCount:roots.size,cutAwayIds:[...roots].filter(([,root])=>root.userData.cutAway).map(([id])=>id),cutaway:cutaway.diagnostics(),layerMismatchIds,shadowLayerEnabled:[...lights.values()].every(light=>!(light instanceof SpotLight)||light.shadow.camera.layers.isEnabled(1)),hostMeshIds:[...roots].filter(([,root])=>root.userData.hostReplacement).map(([id])=>id),selectedPose:selected&&roots.has(selected)?{positionM:roots.get(selected)!.position.toArray(),quaternionXyzw:roots.get(selected)!.quaternion.toArray()}:null,transform:{mode:transformMode,dragging:transform.dragging,axis:transform.axis,gizmos},resources:profiler.resources()};
  }});
  return {
    select,setView,update,setNavigationMode,setFlySpeed,focusSelected,requestPointerLook,
    setSelectionGroup(ids){highlightedIds=ids.filter(id=>roots.has(id));for(const id of highlightedIds)if(!groupBoxes.has(id)){const helper=new Box3Helper(new Box3(),0xa9bd72);groupBoxes.set(id,helper);scene.add(helper);}refreshGroupHighlights(true);invalidate();},
    setTransformMode(mode){if(cameraLocked)return;clearInputs();exitPointerLook();transformMode=mode;transform.enabled=mode!=='none';transform.getHelper().visible=mode!=='none';if(mode!=='none'){transform.setMode(mode);if(selected&&roots.has(selected))transform.attach(roots.get(selected)!);}else transform.detach();invalidate();},
    setQuality(value){quality=typeof value==='boolean'?(value?'high':'eco'):value;policy=qualityPolicy(quality,gpuName,navigator.hardwareConcurrency,(navigator as Navigator&{deviceMemory?:number}).deviceMemory??8);resolutionScale=1;resizeRenderer();for(const light of lights.values())if(light instanceof SpotLight){light.shadow.mapSize.set(policy.shadowSize,policy.shadowSize);light.shadow.bias=policy.shadowSize<=512?-.0003:-.00018;light.shadow.radius=lightingBaseline?1:policy.shadowSize<=512?2.5:5;releaseShadow(light);light.shadow.needsUpdate=true;}renderer.shadowMap.needsUpdate=true;applyMaterialMode();if(!bakedActive)scene.environment=night.environment(policy.reflections);update(workspace);invalidate();},
    setContactMode(mode){contactMode=mode;if(mode==='off')contact.release();invalidate();},
    setDaylightMode(mode){daylightMode=mode;update(workspace);},
    setRoomReflection(enabled){reflectionAllowed=enabled;reflection.setAllowed(enabled);invalidate();},
    setStillSharp(enabled){stillSharp=enabled;markInteraction();},
    setWindowVisibility(enabled){windowVisibilityAllowed=enabled;windowVisibility.setAllowed(enabled);update(workspace);},
    setAssetMaterialMode(mode){assetMaterials.setMode(mode);invalidate();},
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
    captureFrame(){const scale=stillSharp?1.2:1;if(resolutionScale!==scale){resolutionScale=scale;resizeRenderer();}drawFrame(true);return new Promise((resolve,reject)=>renderer.domElement.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG capture failed')),'image/png'));},
    cameraState,
    setCameraState(state,locked){
      assertCamera(state);clearInputs();exitPointerLook();
      if(!calibrationReturn)calibrationReturn={mode:navigationMode,view};
      cameraLocked=locked;calibrationAspect=state.aspect;transform.detach();
      camera.position.fromArray(state.positionM);orbit.target.fromArray(state.targetM);camera.up.fromArray(state.up);camera.fov=state.fovDegrees;camera.near=state.nearM;camera.far=state.farM;camera.lookAt(orbit.target);lookDistance=camera.position.distanceTo(orbit.target);camera.updateMatrixWorld(true);enableControls();resizeRenderer();
    },
    unlockCamera(){cameraLocked=false;calibrationAspect=null;if(calibrationReturn){navigationMode=calibrationReturn.mode;view=calibrationReturn.view;calibrationReturn=undefined;}enableControls();if(selected&&transformMode!=='none')transform.attach(roots.get(selected)!);resizeRenderer();queueCameraSave();},
    calibrationRenderState(){return{lighting:bakedActive?'baked':'dynamic',quality:policy.tier,toneMapping:renderer.toneMapping===AgXToneMapping?'AgX':'ACES',exposure:renderer.toneMappingExposure,drawingBuffer:[renderer.domElement.width,renderer.domElement.height],contactMode,daylightMode,assetMaterialMode:assetMaterials.resources().assetMaterialMode,windowVisibility:windowVisibilityAllowed,roomReflection:reflectionAllowed,stillSharp};},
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
    dispose(){saveCamera();exitPointerLook();clearInputs();if(saveCameraTimer)clearTimeout(saveCameraTimer);if(idleResolutionTimer)clearTimeout(idleResolutionTimer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',saveCamera);loop?.dispose();if(probeTimer)clearTimeout(probeTimer);precomputed?.dispose();contact.dispose();daylight.dispose();assetMaterials.dispose();windowVisibility.dispose();reflection.dispose();night.dispose();for(const light of lights.values())if(light instanceof SpotLight)releaseShadow(light);if(benchmarkTimer)clearInterval(benchmarkTimer);profiler.dispose();for(const helper of groupBoxes.values()){const materials=Array.isArray(helper.material)?helper.material:[helper.material];materials.forEach(m=>m.dispose());}disposed=true;renderer.setAnimationLoop(null);resize.disconnect();orbit.dispose();transform.dispose();renderer.domElement.removeEventListener('pointerdown',beginPointer,true);renderer.domElement.removeEventListener('pointerdown',down);renderer.domElement.removeEventListener('pointermove',move);renderer.domElement.removeEventListener('pointerup',up);renderer.domElement.removeEventListener('lostpointercapture',stopLook);renderer.domElement.removeEventListener('pointercancel',stopLook);renderer.domElement.removeEventListener('blur',blur);renderer.domElement.removeEventListener('wheel',wheel);renderer.domElement.removeEventListener('contextmenu',contextMenu);document.removeEventListener('mousemove',lockedMove);document.removeEventListener('pointerlockchange',lockChange);window.removeEventListener('blur',blur);window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',keyup);scene.traverse(object=>{if(object instanceof Mesh)object.geometry.dispose();});for(const material of allMaterials){for(const value of Object.values(material))if(value&&typeof value==='object'&&'isTexture'in value)(value as {dispose():void}).dispose();material.dispose();}renderer.dispose();renderer.domElement.remove();},
  };
}

