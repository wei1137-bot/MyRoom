import type {Scene,WorkspaceState} from './types';
import {bakeInputSignature} from '../render/bake-state';

export interface CameraState {
 positionM:[number,number,number];targetM:[number,number,number];up:[number,number,number];
 fovDegrees:number;aspect:number;nearM:number;farM:number;
}
export interface CalibrationShot {
 version:1;label:string;savedAt:string;sceneSignature:string;camera:CameraState;workspace:WorkspaceState;
 render:{lighting:'dynamic'|'baked';quality:string;toneMapping:string;exposure:number;drawingBuffer:[number,number];contactMode?:'off'|'settled'|'always';assetMaterialMode?:'original'|'library';windowVisibility?:boolean;roomReflection?:boolean;stillSharp?:boolean;daylightMode?:'legacy'|'diffuse'};
 reference:{sourceId:string|null;filename:string|null;sha256:string|null;widthPx:number|null;heightPx:number|null;videoTimeSeconds?:number};
 acquisition:{device:string|null;iso:number|null;shutterSeconds:number|null;whiteBalanceK:number|null;cameraHeightM:number|null};
 alignment:'virtual-unmatched'|'estimated-visual-match';
}
export const calibrationStorageKey='room-twin.calibration.v1';
export function assertCamera(value:unknown):asserts value is CameraState {
 const c=value as CameraState;
 const vector=(v:unknown)=>Array.isArray(v)&&v.length===3&&v.every(n=>typeof n==='number'&&Number.isFinite(n));
 if(!c||!vector(c.positionM)||!vector(c.targetM)||!vector(c.up)||!Number.isFinite(c.fovDegrees)||c.fovDegrees<10||c.fovDegrees>120||!Number.isFinite(c.aspect)||c.aspect<.1||c.aspect>10||!Number.isFinite(c.nearM)||c.nearM<=0||!Number.isFinite(c.farM)||c.farM<=c.nearM)throw Error('机位参数无效');
 if(Math.hypot(...c.up)<.5||Math.hypot(...c.positionM.map((v,i)=>v-c.targetM[i]))<1e-4)throw Error('机位方向或朝上方向无效');
}
export function readCalibration(text:string,scene:Scene):CalibrationShot {
 if(text.length>2*1024*1024)throw Error('校准记录超过2MB');
 const shot=JSON.parse(text) as CalibrationShot;
 if(shot?.version!==1||typeof shot.label!=='string'||!shot.workspace||!['dynamic','baked'].includes(shot.render?.lighting)||!Number.isFinite(shot.render.exposure)||shot.render.exposure<=0)throw Error('校准记录格式无效');
 assertCamera(shot.camera);
 if(!shot.reference||!shot.acquisition||!['virtual-unmatched','estimated-visual-match'].includes(shot.alignment)||!['auto','eco','balanced','high'].includes(shot.render.quality)||!['AgX','ACES'].includes(shot.render.toneMapping))throw Error('校准记录缺少参考或显示设置');
 if(shot.reference.videoTimeSeconds!==undefined&&(!Number.isFinite(shot.reference.videoTimeSeconds)||shot.reference.videoTimeSeconds<0))throw Error('视频画面时间无效');
 if(shot.render.assetMaterialMode!==undefined&&!['original','library'].includes(shot.render.assetMaterialMode))throw Error('表面材质设置无效');
 for(const key of ['roomReflection','stillSharp'] as const)if(shot.render[key]!==undefined&&typeof shot.render[key]!=='boolean')throw Error('静止画质设置无效');
 if(shot.render.windowVisibility!==undefined&&typeof shot.render.windowVisibility!=='boolean')throw Error('窗光遮挡设置无效');
 if(shot.render.daylightMode!==undefined&&!['legacy','diffuse'].includes(shot.render.daylightMode))throw Error('窗外环境设置无效');
 if(shot.render.contactMode!==undefined&&!['off','settled','always'].includes(shot.render.contactMode))throw Error('接触层次设置无效');
 if(shot.reference.sha256!==null&&!/^[0-9a-f]{64}$/.test(shot.reference.sha256))throw Error('参考照片指纹无效');
 for(const key of ['widthPx','heightPx'] as const)if(shot.reference[key]!==null&&(!Number.isInteger(shot.reference[key])||shot.reference[key]!<=0))throw Error('参考照片尺寸无效');
 for(const key of ['iso','shutterSeconds','whiteBalanceK','cameraHeightM'] as const)if(shot.acquisition[key]!==null&&(!Number.isFinite(shot.acquisition[key])||shot.acquisition[key]!<=0))throw Error('实拍参数无效');
 if(shot.sceneSignature!==bakeInputSignature(scene))throw Error('记录对应另一版模型或灯具基准；请重新建立对照机位，当前场景未改变。');
 return shot;
}
export function fitCameraViewport(width:number,height:number,aspect:number|null){
 if(aspect===null)return{width,height};
 const w=Math.min(width,height*aspect);return{width:w,height:w/aspect};
}
