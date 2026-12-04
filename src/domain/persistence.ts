import {exportScene} from './state';
import {assertScene} from './validate';
import {normalizeWorkspace} from './local-workspace';
import type {Scene,ReferenceCatalog} from './types';
export const autosaveKey='room-twin.autosave.v1';
export const snapshotKey='room-twin.scene.v1';
export type LayoutStorage=Pick<Storage,'getItem'|'setItem'>;

/** Restore user overrides onto the latest project, never roll back model facts. */
export function restoreLayout(text:string,base:Scene,catalog:ReferenceCatalog){
 // A layout snapshot carries overrides, not a request to reload its old meshes.
 // Validate those overrides against today's scene; historical asset hashes may differ.
 const saved=JSON.parse(text) as Scene;
 if(!saved||saved.schemaVersion!==base.schemaVersion||saved.id!==base.id||saved.units!==base.units||saved.coordinateSystem?.up!==base.coordinateSystem.up||saved.coordinateSystem?.handedness!==base.coordinateSystem.handedness||saved.coordinateSystem?.rotation!==base.coordinateSystem.rotation)throw Error('快照工程或坐标体系不兼容');
 if(!Array.isArray(saved.objects)||!saved.objects.length)throw new Error('空场景快照没有可恢复的房间布局');
 if(!Number.isSafeInteger(saved.revision)||saved.revision<0||typeof saved.updatedAt!=='string'||!Number.isFinite(Date.parse(saved.updatedAt)))throw Error('快照修订或时间无效');
 const next=structuredClone(base);
 const workspace=saved.workspace??{objectPoses:[],lightOverrides:[]};
 next.workspace=normalizeWorkspace(workspace,base,catalog);
 next.revision=Math.max(base.revision,saved.revision);
 next.updatedAt=Date.parse(saved.updatedAt)>Date.parse(base.updatedAt)?saved.updatedAt:base.updatedAt;
 assertScene(next,catalog);
 return {scene:next,savedAt:Date.parse(saved.updatedAt),skipped:workspace.objectPoses.length+workspace.lightOverrides.length-next.workspace.objectPoses.length-next.workspace.lightOverrides.length};
}

export function loadSavedLayout(storage:LayoutStorage,base:Scene,catalog:ReferenceCatalog){
 const candidates:ReturnType<typeof restoreLayout>[]=[],errors:string[]=[];
 for(const key of [autosaveKey,snapshotKey]){
  try{const text=storage.getItem(key);if(text)candidates.push(restoreLayout(text,base,catalog));}
  catch(error){errors.push(String(error));}
 }
 candidates.sort((a,b)=>b.savedAt-a.savedAt);
 return {scene:candidates[0]?.scene??structuredClone(base),restored:!!candidates.length,savedAt:candidates[0]?.savedAt??null,skipped:candidates[0]?.skipped??0,errors};
}

export function saveLayout(storage:LayoutStorage,key:string,scene:Scene,catalog:ReferenceCatalog){
 assertScene(scene,catalog);storage.setItem(key,exportScene(scene));
}
