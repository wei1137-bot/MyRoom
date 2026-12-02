import {importScene,exportScene} from './state';
import {assertScene} from './validate';
import type {Scene,ReferenceCatalog} from './types';
export const autosaveKey='room-twin.autosave.v1';
export const snapshotKey='room-twin.scene.v1';
export type LayoutStorage=Pick<Storage,'getItem'|'setItem'>;

/** Restore user overrides onto the latest project, never roll back model facts. */
export function restoreLayout(text:string,base:Scene,catalog:ReferenceCatalog){
 const saved=importScene(text,catalog,base.assets);
 if(!saved.objects.length)throw new Error('空场景快照没有可恢复的房间布局');
 const next=structuredClone(base),ids=new Set(base.objects.map(o=>o.id)),lights=new Set(base.lights.map(l=>l.id));
 const workspace=saved.workspace??{objectPoses:[],lightOverrides:[]};
 next.workspace={objectPoses:workspace.objectPoses.filter(o=>ids.has(o.objectId)),lightOverrides:workspace.lightOverrides.filter(l=>lights.has(l.lightId))};
 if(workspace.objectGroups)next.workspace.objectGroups=workspace.objectGroups.map(g=>({...g,objectIds:g.objectIds.filter(id=>ids.has(id))})).filter(g=>g.objectIds.length>=2);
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
 return {scene:candidates[0]?.scene??structuredClone(base),restored:!!candidates.length,skipped:candidates[0]?.skipped??0,errors};
}

export function saveLayout(storage:LayoutStorage,key:string,scene:Scene,catalog:ReferenceCatalog){
 assertScene(scene,catalog);storage.setItem(key,exportScene(scene));
}
