import { assertScene } from './validate';
import type { ReferenceCatalog, RoomObject, Scene } from './types';

export function exportScene(scene: Scene): string {
  return JSON.stringify(scene, null, 2) + '\n';
}

export function importScene(text: string, catalog: ReferenceCatalog, availableAssets?: Scene['assets']): Scene {
  const candidate: unknown = JSON.parse(text);
  assertScene(candidate, catalog);
  if(availableAssets)for(const asset of candidate.assets.filter(a=>a.kind==='mesh')){
    const available=availableAssets.find(a=>a.id===asset.id);
    if(!available||available.sha256!==asset.sha256||available.path!==asset.path)throw new Error(`快照引用不同或缺失的模型版本：${asset.id}。请先恢复对应资产；当前方案未替换。`);
  }
  return structuredClone(candidate);
}

/** Replace one entity by stable ID; never mutate the input or silently add a new object. */
export function replaceObject(scene: Scene, replacement: RoomObject, catalog: ReferenceCatalog): Scene {
  if (!scene.objects.some(o => o.id === replacement.id)) throw new Error(`未知物体: ${replacement.id}`);
  const next = structuredClone(scene);
  next.objects = next.objects.map(o => o.id === replacement.id ? structuredClone(replacement) : o);
  next.revision++;
  next.updatedAt = new Date().toISOString();
  assertScene(next, catalog);
  return next;
}
