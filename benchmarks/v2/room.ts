import {
  ACESFilmicToneMapping, Box3, Box3Helper, Color, Euler, Group, HemisphereLight, Mesh,
  MeshPhysicalMaterial, Object3D, PCFShadowMap, PerspectiveCamera, Plane,
  Matrix4, Quaternion, Raycaster, RectAreaLight, Scene as ThreeScene, SpotLight,
  SRGBColorSpace, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import type { Pose, Scene, WorkspaceState } from '../../src/domain/types';
import {fixtureLightPose,kelvinColor,spotCandela} from '../../src/render/lighting';
import {insideFootprint} from '../../src/domain/geometry';
import {outsideShell,shellAttachments,shellPlanes} from '../../src/render/cutaway';
import {createProfiler} from '../../src/render/profiling';

export type CameraView='entry'|'desk'|'storage'|'overview'|'plan'|'first-person';
export interface RoomView {
  select(id:string|null):void;
  setTransformMode(mode:'translate'|'rotate'|'none'):void;
  setView(view:CameraView):void;
  update(configuration:WorkspaceState):void;
  setQuality(high:boolean):void;
  setUncertainty(visible:boolean):void;
  setCutaway(enabled:boolean):void;
  samplePerformance(label:string):void;
  captureFrame():Promise<Blob>;
  dispose():void;
}
export interface ViewCallbacks {
  selected(id:string|null):void;
  transformed(id:string,pose:Pose):void;
  progress(loaded:number,total:number):void;
  stats(text:string):void;
  performance(value:unknown):void;
}
export async function createRoomView(host:HTMLElement,data:Scene,callbacks:ViewCallbacks):Promise<RoomView> {
  RectAreaLightUniformsLib.init();
  const renderer=new WebGLRenderer({antialias:true,preserveDrawingBuffer:false});
  // Test-only matched-resolution run; leave original defaults when absent.
  const benchmarkDpr=Number(new URLSearchParams(location.search).get('benchmark-dpr'));
  renderer.setPixelRatio(benchmarkDpr>0?Math.min(benchmarkDpr,1.5):Math.min(devicePixelRatio,1.5));renderer.outputColorSpace=SRGBColorSpace;
  renderer.toneMapping=ACESFilmicToneMapping;renderer.toneMappingExposure=.18;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=PCFShadowMap;
  host.append(renderer.domElement);renderer.domElement.setAttribute('aria-label','个人房间第一版 3D 场景；空间与光度尚未标定');renderer.domElement.tabIndex=0;
  const scene=new ThreeScene();scene.background=new Color('#171d21');
  const profiler=createProfiler(renderer,scene,callbacks.performance);
  const camera=new PerspectiveCamera(65,1,.025,50);
  const orbit=new OrbitControls(camera,renderer.domElement);orbit.enableDamping=true;orbit.minDistance=.18;orbit.maxDistance=12;orbit.maxPolarAngle=Math.PI*.98;
  const transform=new TransformControls(camera,renderer.domElement);transform.setSize(.65);scene.add(transform.getHelper());
  const roots=new Map<string,Group>(),lights=new Map<string,SpotLight|RectAreaLight>();
  const allMaterials=new Set<MeshPhysicalMaterial>();
  const uncertaintyHelpers=new Group();scene.add(uncertaintyHelpers);uncertaintyHelpers.visible=false;
  const selectionBox=new Box3Helper(new Box3(),0x93d6c3);scene.add(selectionBox);selectionBox.visible=false;
  let selected:string|null=null,view:CameraView='entry',disposed=false,workspace=data.workspace??{objectPoses:[],lightOverrides:[]},highQuality=true;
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
  };
  const keys=new Set<string>();
  const strayLight=new HemisphereLight(0xbac8d5,0x534b3c,.08);scene.add(strayLight);
  const setPose=(object:Object3D,pose:Pose)=>{object.position.fromArray(pose.positionM);object.quaternion.fromArray(pose.quaternionXyzw);object.updateMatrixWorld(true);};
  const setView=(next:CameraView)=>{
    view=next;keys.clear();orbit.enabled=next!=='first-person';renderer.domElement.style.cursor=next==='first-person'?'grab':'auto';
    const width=data.room.widthM.value??3.556,depth=data.room.depthM.value??3.7964;
    const frontZ=data.room.outlineXZ?.value?.[2]?.[1]??depth-.5;
    const views={entry:{position:[1.10,1.48,frontZ-.18],target:[width*.54,.96,.35],fov:68},desk:{position:[1.90,1.40,1.30],target:[.31,1.04,.98],fov:63},storage:{position:[1.50,1.50,2.45],target:[.18,.90,1.93],fov:63},overview:{position:[width+2.2,4.2,depth+2.1],target:[width/2,.65,depth/2],fov:45},plan:{position:[width/2,7.5,depth/2],target:[width/2,0,depth/2],fov:33},'first-person':{position:[1.08,1.55,depth-.60],target:[width*.52,1.5,.2],fov:68}};
    const settings=views[next];camera.up.set(0,next==='plan'?0:1,next==='plan'?-1:0);camera.position.fromArray(settings.position);orbit.target.fromArray(settings.target);camera.lookAt(orbit.target);camera.fov=settings.fov;camera.updateProjectionMatrix();orbit.update();
    refreshCutaway();
    if(next==='first-person')transform.detach();
  };
  const resize=new ResizeObserver(()=>{const rect=host.getBoundingClientRect();renderer.setSize(rect.width,Math.max(rect.height,1));camera.aspect=rect.width/Math.max(rect.height,1);camera.updateProjectionMatrix();});resize.observe(host);
  const loader=new GLTFLoader();let loaded=0;
  try {
    // Limit simultaneous image decoding and GLB loading; preserve stable IDs regardless of completion order.
    const queue=[...data.objects];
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
        root.name=record.id;root.userData.entityId=record.id;
        root.traverse(child=>{child.userData.entityId=record.id;if(child instanceof Mesh){child.castShadow=true;child.receiveShadow=true;for(const material of Array.isArray(child.material)?child.material:[child.material]){allMaterials.add(material as MeshPhysicalMaterial);material.userData.sourceTransmission=(material as MeshPhysicalMaterial).transmission??0;if((material as MeshPhysicalMaterial).transmission>.3)child.castShadow=false;}}});
        setPose(root,record.pose.value);roots.set(record.id,root);scene.add(root);
        if(record.pose.status==='estimated'){const helper=new Box3Helper(new Box3().setFromObject(root),0xd4a265);helper.userData.entityId=record.id;uncertaintyHelpers.add(helper);}
        callbacks.progress(++loaded,data.objects.length);
      }
    }));
  } catch(error) {
    resize.disconnect();orbit.dispose();transform.dispose();renderer.dispose();renderer.domElement.remove();throw error;
  }
  for(const record of data.lights){
    if(!record.pose.value||!record.output.value)continue;
    let light:SpotLight|RectAreaLight;
    if(record.kind==='area') {
      light=new RectAreaLight(0xffffff,0,record.sizeM.value?.[0]??.6,record.sizeM.value?.[1]??.34);
    } else {
      light=new SpotLight(0xffffff,0,0,(record.distribution.value?.coneAngleRad??2.4)/2,.65,2);
      light.castShadow=true;light.shadow.mapSize.set(2048,2048);light.shadow.bias=-.00012;light.shadow.normalBias=.018;light.shadow.camera.near=.02;light.shadow.camera.far=9;
      light.shadow.camera.layers.enable(1);
      const direction=new Vector3(0,0,-1).applyQuaternion(new Quaternion().fromArray(record.pose.value.quaternionXyzw));
      light.target.position.copy(new Vector3().fromArray(record.pose.value.positionM).add(direction));scene.add(light.target);
    }
    setPose(light,record.pose.value);lights.set(record.id,light);scene.add(light);
  }
  profiler.setResourceReader(()=>({shadowTargetsMiB:[...lights.values()].reduce((sum,light)=>sum+(light instanceof SpotLight&&light.shadow.map?light.shadow.map.width*light.shadow.map.height*8/1048576:0),0),renderPipeline:'V2 baseline, continuous RAF'}));
  const update=(configuration:WorkspaceState)=>{
    const taskStart=performance.now();
    workspace=configuration;updateFromData=true;shellDirty=true;
    for(const record of data.objects){const root=roots.get(record.id),pose=workspace.objectPoses.find(p=>p.objectId===record.id)?.pose??record.pose.value;if(root&&pose)setPose(root,pose);}
    for(const helper of uncertaintyHelpers.children)if(helper instanceof Box3Helper){const root=roots.get(helper.userData.entityId);if(root)helper.box.setFromObject(root);}
    for(const record of data.lights){
      const light=lights.get(record.id);if(!light)continue;
      const anchors:Record<string,string>={'light.floor':'object.floor-lamp','light.halo-front':'object.halo2','light.halo-back':'object.halo2','light.monitor':'object.monitor','light.laptop':'object.laptop','light.window':'object.window-blinds','light.fan':'object.fan'};
      const anchorId=anchors[record.id],anchor=roots.get(anchorId),base=data.objects.find(o=>o.id===anchorId)?.pose.value;
      if(anchor&&base&&record.pose.value){
        setPose(light,fixtureLightPose(record.pose.value,base,anchor.matrixWorld));
        if(light instanceof SpotLight)light.target.position.copy(light.position).add(new Vector3(0,0,-1).applyQuaternion(light.quaternion));
      }
      const override=workspace.lightOverrides.find(l=>l.lightId===record.id),enabled=override?.enabled??record.enabled.value??false,multiplier=override?.multiplier??1;
      const color=kelvinColor(override?.colorTemperatureK??record.colorTemperatureK.value??4000);light.color.copy(color);
      const output=(record.output.value?.value??0)*multiplier*(enabled?1:0);
      light.intensity=light instanceof SpotLight?spotCandela(output,(record.distribution.value?.coneAngleRad??2.4)):output;
      // Emitter appearance changes with its own switch, rather than increasing global exposure.
      const names:Record<string,string[]>={'light.floor':['emit.floor'],'light.halo-front':['emit.halo-front'],'light.halo-back':['emit.halo-back'],'light.monitor':['emit.monitor'],'light.laptop':['emit.laptop'],'light.fan':['emit.fan']};
      for(const material of allMaterials)if((names[record.id]??[]).includes(material.name)) {material.emissive.copy(color);material.emissiveIntensity=enabled?multiplier*(record.id==='light.monitor'?.45:2):0;}
    }
    // Deliberate, disclosed diffuse approximation: each emitter contributes independently.
    // It is disabled when all emitters are off; Cycles provides the actual multi-bounce check.
    const total=[...lights.values()].reduce((sum,light)=>sum+light.intensity,0);strayLight.intensity=total>0?.22:0;
    selectionBox.box.setFromObject(roots.get(selected??'')??new Group());updateFromData=false;profiler.task(performance.now()-taskStart);
  };
  const select=(id:string|null)=>{
    selected=id;const root=id?roots.get(id):undefined;selectionBox.visible=!!root;
    if(root){selectionBox.box.setFromObject(root);if(view!=='first-person'&&transformMode!=='none')transform.attach(root);else transform.detach();}else transform.detach();
    callbacks.selected(id);
  };
  transform.addEventListener('dragging-changed',event=>{orbit.enabled=!event.value&&view!=='first-person';});
  transform.addEventListener('objectChange',()=>{
    if(updateFromData||!selected)return;const object=roots.get(selected)!;selectionBox.box.setFromObject(object);
    callbacks.transformed(selected,{positionM:object.position.toArray() as Pose['positionM'],quaternionXyzw:object.quaternion.toArray() as Pose['quaternionXyzw']});
  });
  const raycaster=new Raycaster(),mouse=new Vector2();let pointerStart=[0,0],lookPointer:number|null=null,lookLast=[0,0];
  const lookAngles=new Euler(0,0,0,'YXZ');
  const down=(event:PointerEvent)=>{pointerStart=[event.clientX,event.clientY];if(view==='first-person'&&event.button===0){renderer.domElement.focus({preventScroll:true});lookPointer=event.pointerId;lookLast=pointerStart;renderer.domElement.setPointerCapture(event.pointerId);}};
  const move=(event:PointerEvent)=>{if(view!=='first-person'||lookPointer!==event.pointerId)return;lookAngles.setFromQuaternion(camera.quaternion,'YXZ');lookAngles.y-=(event.clientX-lookLast[0])*.004;lookAngles.x=Math.max(-1.45,Math.min(1.45,lookAngles.x-(event.clientY-lookLast[1])*.004));camera.quaternion.setFromEuler(lookAngles);lookLast=[event.clientX,event.clientY];};
  const stopLook=()=>{lookPointer=null;};
  const up=(event:PointerEvent)=>{
    stopLook();if(view==='first-person')return;
    if(transform.dragging||Math.hypot(event.clientX-pointerStart[0],event.clientY-pointerStart[1])>4||event.button!==0)return;
    const rect=renderer.domElement.getBoundingClientRect();mouse.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);raycaster.setFromCamera(mouse,camera);
    const hits=raycaster.intersectObjects([...roots.values()].filter(r=>r.visible),true);
    if(hits[0])select(hits[0].object.userData.entityId as string);
  };
  const keydown=(event:KeyboardEvent)=>{if(view!=='first-person'||document.activeElement!==renderer.domElement)return;if(event.code==='Escape'){keys.clear();renderer.domElement.blur();return;}if(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown'].includes(event.code)){keys.add(event.code);event.preventDefault();}};
  const keyup=(event:KeyboardEvent)=>keys.delete(event.code);
  const clearKeys=()=>keys.clear();
  renderer.domElement.addEventListener('pointerdown',down);renderer.domElement.addEventListener('pointermove',move);renderer.domElement.addEventListener('pointerup',up);renderer.domElement.addEventListener('lostpointercapture',stopLook);renderer.domElement.addEventListener('blur',clearKeys);window.addEventListener('blur',clearKeys);window.addEventListener('keydown',keydown);window.addEventListener('keyup',keyup);
  setView('entry');update(workspace);transform.enabled=false;transform.getHelper().visible=false;
  let previous=performance.now(),counterStart=previous,frames=0;
  let benchmarkTimer:ReturnType<typeof setInterval>|undefined;
  const drawFrame=()=>{
    if(disposed)return;const now=performance.now(),dt=Math.min((now-previous)/1000,.05);previous=now;
    const profileStart=profiler.begin();
    if(view==='first-person'&&document.activeElement===renderer.domElement){
      const old=camera.position.clone();const speed=1.1*dt;
      const right=new Vector3().setFromMatrixColumn(camera.matrix,0),forward=new Vector3().crossVectors(camera.up,right);
      const forwardStep=(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0),rightStep=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0);
      const step=speed/Math.max(1,Math.hypot(forwardStep,rightStep));camera.position.addScaledVector(forward,forwardStep*step).addScaledVector(right,rightStep*step);
      camera.position.x=Math.max(.12,Math.min((data.room.widthM.value??3.05)-.12,camera.position.x));camera.position.z=Math.max(.12,Math.min((data.room.depthM.value??3.55)-.12,camera.position.z));camera.position.y=1.55;
      if(data.room.outlineXZ?.value&& ![[0,0],[-.12,0],[.12,0],[0,-.12],[0,.12]].every(([x,z])=>insideFootprint(camera.position.x+x,camera.position.z+z,data.room.outlineXZ!.value!)))camera.position.copy(old);
      // Conservative floor-level footprints, explicitly a navigation approximation.
      for(const record of data.objects.filter(o=>['object.bed-frame','object.desk','object.black-shelf','object.white-cabinet','object.white-cabinet-near'].includes(o.id))){const object=roots.get(record.id);if(!object)continue;const bounds=new Box3().setFromObject(object);bounds.min.y=0;bounds.max.y=2;if(bounds.expandByScalar(.09).containsPoint(camera.position)){camera.position.copy(old);break;}}
    } else if(view!=='first-person')orbit.update();
    if(selected&&roots.has(selected))selectionBox.box.setFromObject(roots.get(selected)!);
    refreshCutaway();renderer.render(scene,camera);profiler.end(profileStart);frames++;
    if(now-counterStart>1000){callbacks.stats(`${Math.round(frames*1000/(now-counterStart))} FPS · ${renderer.info.render.triangles.toLocaleString()} 三角形 · ${renderer.info.render.calls} 次绘制 · ${highQuality?'精细':'快速'}实时`);frames=0;counterStart=now;}
  };
  renderer.setAnimationLoop(drawFrame);
  return {
    select,setView,update,
    setTransformMode(mode){transformMode=mode;transform.enabled=mode!=='none';transform.getHelper().visible=mode!=='none';if(mode!=='none'){transform.setMode(mode);if(selected&&roots.has(selected))transform.attach(roots.get(selected)!);}else transform.detach();},
    setQuality(high){highQuality=high;renderer.setPixelRatio(Math.min(devicePixelRatio,high?1.5:1));const rect=host.getBoundingClientRect();renderer.setSize(rect.width,rect.height);for(const light of lights.values())if(light instanceof SpotLight){light.shadow.mapSize.set(high?2048:512,high?2048:512);light.shadow.map?.dispose();light.shadow.map=null;}for(const material of allMaterials)if(material.userData.sourceTransmission>.3){material.opacity=high?1:.27;material.transparent=!high;material.transmission=high?material.userData.sourceTransmission:0;material.needsUpdate=true;}},
    captureFrame(){renderer.render(scene,camera);return new Promise((resolve,reject)=>renderer.domElement.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG capture failed')),'image/png'));},
    setUncertainty(visible){uncertaintyHelpers.visible=visible;},
    setCutaway(enabled){autoCutaway=enabled;refreshCutaway();},
    samplePerformance(label){
      if(benchmarkTimer)return;profiler.start(label);if(label==='静止')return;
      const saved=structuredClone(workspace),position=camera.position.clone(),rotation=camera.quaternion.clone(),target=orbit.target.clone(),started=performance.now();
      benchmarkTimer=setInterval(()=>{
        const elapsed=performance.now()-started,t=elapsed/4500;
        if(t>=1){clearInterval(benchmarkTimer);benchmarkTimer=undefined;update(saved);camera.position.copy(position);camera.quaternion.copy(rotation);orbit.target.copy(target);return;}
        if(label==='转动视角'){const angle=.8+Math.sin(t*Math.PI*2)*.45;camera.position.set(1.778+6*Math.sin(angle),3.8,1.898+6*Math.cos(angle));orbit.target.set(1.778,.8,1.898);camera.lookAt(orbit.target);}
        else if(label==='调灯'){const sample=structuredClone(saved);sample.lightOverrides=sample.lightOverrides.filter(o=>o.lightId!=='light.floor');sample.lightOverrides.push({lightId:'light.floor',enabled:true,multiplier:.7+.3*Math.sin(t*Math.PI*4),colorTemperatureK:Math.round((2700+3800*t)/100)*100});update(sample);}
        else if(label==='移动物体'){const sample=structuredClone(saved),record=data.objects.find(o=>o.id==='object.chair')!,pose=structuredClone(sample.objectPoses.find(o=>o.objectId===record.id)?.pose??record.pose.value!);pose.positionM[0]+=.1*Math.sin(t*Math.PI*2);sample.objectPoses=sample.objectPoses.filter(o=>o.objectId!==record.id);sample.objectPoses.push({objectId:record.id,pose});update(sample);}
        // Explicit test driver: keep active-work samples reproducible when embedded-browser RAF is throttled.
        drawFrame();
      },33);
    },
    dispose(){if(benchmarkTimer)clearInterval(benchmarkTimer);profiler.dispose();disposed=true;renderer.setAnimationLoop(null);resize.disconnect();orbit.dispose();transform.dispose();renderer.domElement.removeEventListener('pointerdown',down);renderer.domElement.removeEventListener('pointermove',move);renderer.domElement.removeEventListener('pointerup',up);renderer.domElement.removeEventListener('lostpointercapture',stopLook);renderer.domElement.removeEventListener('blur',clearKeys);window.removeEventListener('blur',clearKeys);window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',keyup);scene.traverse(object=>{if(object instanceof Mesh)object.geometry.dispose();});for(const material of allMaterials){for(const value of Object.values(material))if(value&&typeof value==='object'&&'isTexture'in value)(value as {dispose():void}).dispose();material.dispose();}renderer.dispose();renderer.domElement.remove();},
  };
}
