import Ajv from 'ajv';
import sceneSchema from '../../schemas/scene.schema.json' with {type:'json'};
import referencesSchema from '../../schemas/references.schema.json' with {type:'json'};
import type { Fact, Pose, ReferenceCatalog, Scene } from './types';

const ajv = new Ajv({ allErrors: true, strict: true });
const validateShape = ajv.compile<Scene>(sceneSchema);
const validateReferencesShape = ajv.compile<ReferenceCatalog>(referencesSchema);
const localPath = (path: string) => path.length > 0 && !/^[a-z]+:|^[/\\]|[?#%\u0000-\u001f]/i.test(path) && !path.split(/[/\\]/).some(p => p === '..' || p === '.');
const timestamp = (value: string) => /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const shapeErrors = (errors: typeof validateShape.errors) => errors?.map(e => `${e.instancePath || '/'} ${e.message}`) ?? [];

export function validateCatalog(input: unknown): string[] {
  if (!validateReferencesShape(input)) return shapeErrors(validateReferencesShape.errors);
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const source of input.sources) {
    if (seen.has(source.id)) errors.push(`重复来源 ID: ${source.id}`);
    seen.add(source.id);
    if (!localPath(source.path)) errors.push(`${source.id}: 原始来源必须为项目相对路径`);
    if (source.thumbnailPath !== null && (!localPath(source.thumbnailPath) || !source.thumbnailPath.startsWith('generated/'))) errors.push(`${source.id}: 缩略图路径无效`);
    if (!timestamp(source.ingestedAt) || (source.capturedAt !== null && !timestamp(source.capturedAt))) errors.push(`${source.id}: 时间必须包含时区`);
  }
  return errors;
}

export function validateScene(input: unknown, catalog: ReferenceCatalog): string[] {
  const catalogErrors = validateCatalog(catalog);
  if (catalogErrors.length) return catalogErrors;
  if (!validateShape(input)) return shapeErrors(validateShape.errors);
  const scene = input;
  const errors: string[] = [];
  const sourceIds = new Set(catalog.sources.map(s => s.id));
  const knownIds = new Set<string>();
  const records = [scene, scene.room, ...scene.assets, ...scene.materials, ...scene.objects, ...scene.lights, ...scene.measurements, ...scene.relationships, ...scene.cameras, ...scene.presets, ...scene.issues];
  for (const record of records) {
    if (knownIds.has(record.id)) errors.push(`重复 ID: ${record.id}`);
    knownIds.add(record.id);
  }
  const checkRef = (id: string, set: Set<string>, path: string) => { if (!set.has(id)) errors.push(`${path}: 悬空引用 ${id}`); };
  const checkPose = (pose: Pose, path: string) => {
    if (Math.abs(Math.hypot(...pose.quaternionXyzw) - 1) > 0.0001) errors.push(`${path}: 四元数必须归一化`);
    if (scene.coordinateSystem.origin.value === null) errors.push(`${path}: 先确认坐标原点，再放置物体或相机`);
  };
  const walk = (value: unknown, path: string) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach((v,i) => walk(v, `${path}/${i}`)); return; }
    const data = value as Record<string, unknown>;
    if ('status' in data && 'value' in data && 'method' in data) {
      const fact = data as unknown as Fact<unknown>;
      if ((fact.status === 'unknown') !== (fact.value === null)) errors.push(`${path}: unknown 必须对应 null，已知值必须标注证据状态`);
      if (fact.value !== null && (!fact.sourceIds.length || !fact.method.trim())) errors.push(`${path}: 已知值需要来源及获取方法`);
      if (['measured', 'estimated'].includes(fact.status) && !fact.uncertainty) errors.push(`${path}: 实测或估算需填写绝对误差与单位`);
      if (fact.uncertainty && !fact.uncertainty.unit.trim()) errors.push(`${path}: 误差单位不能为空`);
    }
    if (Array.isArray(data.sourceIds)) for (const id of data.sourceIds) checkRef(id as string, sourceIds, `${path}/sourceIds`);
    if ('positionM' in data && 'quaternionXyzw' in data) checkPose(data as unknown as Pose, path);
    for (const [key, child] of Object.entries(data)) walk(child, `${path}/${key}`);
  };
  walk(scene, 'scene');
  if (!timestamp(scene.updatedAt)) errors.push('updatedAt 必须是带时区的 ISO 8601 时间');
  for (const key of ['widthM', 'depthM', 'heightM'] as const) if (scene.room[key].value !== null && scene.room[key].value! <= 0) errors.push(`room/${key}: 尺寸必须大于零`);
  if(scene.room.outlineXZ?.value){
    const outline=scene.room.outlineXZ.value;let twiceArea=0;
    for(let i=0;i<outline.length;i++){const next=outline[(i+1)%outline.length];twiceArea+=outline[i][0]*next[1]-next[0]*outline[i][1];}
    if(Math.abs(twiceArea)<1e-6)errors.push('room/outlineXZ: 轮廓面积必须非零');
  }
  const assets = new Set(scene.assets.map(a => a.id));
  const materials = new Set(scene.materials.map(m => m.id));
  const objects = new Set(scene.objects.map(o => o.id));
  const lights = new Set(scene.lights.map(l => l.id));
  const entities = new Set([scene.room.id, ...objects, ...lights]);
  const assetKind = (id: string, kind: string, path: string) => { checkRef(id, assets, path); const asset = scene.assets.find(a => a.id === id); if (asset && asset.kind !== kind) errors.push(`${path}: 需要 ${kind} 资产`); };
  for (const asset of scene.assets) {
    if (!localPath(asset.path) || !asset.path.startsWith('assets/')) errors.push(`${asset.id}: 资产必须在 assets/ 下使用相对路径`);
    for (const id of asset.derivedFrom) checkRef(id, assets, asset.id);
    if (asset.derivedFrom.includes(asset.id)) errors.push(`${asset.id}: 资产不能派生自自身`);
  }
  const visiting = new Set<string>(), visited = new Set<string>();
  const checkCycle = (id: string) => {
    if (visiting.has(id)) { errors.push(`资产派生关系存在循环: ${id}`); return; }
    if (visited.has(id)) return;
    visiting.add(id);
    for (const parent of scene.assets.find(a => a.id === id)?.derivedFrom ?? []) checkCycle(parent);
    visiting.delete(id); visited.add(id);
  };
  for (const id of assets) checkCycle(id);
  for (const object of scene.objects) {
    if (object.assetId) assetKind(object.assetId, 'mesh', object.id);
    object.materialIds.forEach(id => checkRef(id, materials, object.id));
    if (object.dimensionsM.value?.some(v => v <= 0)) errors.push(`${object.id}: 三轴外包尺寸必须大于零`);
    if (object.modelingStatus === 'accepted' && (!object.assetId || !object.pose.value || !object.dimensionsM.value || object.pose.status !== 'confirmed' || object.dimensionsM.status !== 'confirmed')) errors.push(`${object.id}: 验收物体需要模型和已确认位姿、尺寸`);
  }
  for (const material of scene.materials) {
    for (const key of ['roughness', 'metalness', 'transmission'] as const) { const v = material[key].value; if (v !== null && (v < 0 || v > 1)) errors.push(`${material.id}/${key}: 必须在 0–1 内`); }
    if (material.baseColorLinear.value?.some(v => v < 0 || v > 1)) errors.push(`${material.id}: 反射率必须在 0–1 内`);
    if (material.ior.value !== null && material.ior.value < 1) errors.push(`${material.id}: IOR 必须至少为 1`);
    material.textureAssetIds.forEach(id => assetKind(id, 'texture', material.id));
  }
  for (const light of scene.lights) {
    const k = light.colorTemperatureK.value;
    if (k !== null && (k < 1000 || k > 25000)) errors.push(`${light.id}: 色温超出项目约定范围 1000–25000 K`);
    if (light.distribution.value?.iesAssetId) assetKind(light.distribution.value.iesAssetId, 'ies', light.id);
    if (light.distribution.value?.kind === 'ies' && !light.distribution.value.iesAssetId) errors.push(`${light.id}: IES 分布缺少资产`);
    if (light.sizeM.value?.some(v => v < 0)) errors.push(`${light.id}: 发光尺寸不可为负`);
    if (['area','screen'].includes(light.kind) && light.sizeM.value && light.sizeM.value.slice(0,2).some(v => v <= 0)) errors.push(`${light.id}: 面光源需正的宽高`);
    const allowed = light.kind === 'directional' || light.kind === 'environment' ? ['lx'] : light.kind === 'area' || light.kind === 'screen' ? ['lm','cd/m2'] : ['lm','cd'];
    if (light.output.value && !allowed.includes(light.output.value.unit)) errors.push(`${light.id}: 输出单位不适用于该光源类型`);
  }
  for (const m of scene.measurements) checkRef(m.targetId, entities, m.id);
  for (const relation of scene.relationships) { checkRef(relation.subjectId, entities, relation.id); checkRef(relation.objectId, entities, relation.id); if (relation.distanceM.value !== null && relation.distanceM.value < 0) errors.push(`${relation.id}: 距离不能为负`); }
  for (const issue of scene.issues) issue.targetIds.forEach(id => checkRef(id, knownIds, issue.id));
  for (const camera of scene.cameras) {
    checkRef(camera.referenceSourceId, sourceIds, camera.id);
    if (camera.lightingPresetId) checkRef(camera.lightingPresetId, new Set(scene.presets.filter(p => p.kind === 'lighting').map(p => p.id)), camera.id);
    if (camera.verticalFovRad.value !== null && (camera.verticalFovRad.value <= 0 || camera.verticalFovRad.value >= Math.PI)) errors.push(`${camera.id}: 视场角必须在 0–π 之间`);
  }
  for (const preset of scene.presets) {
    const targets = [...preset.objectPoses.map(p=>p.objectId), ...preset.lightOverrides.map(p=>p.lightId)];
    if (new Set(targets).size !== targets.length) errors.push(`${preset.id}: 预设目标重复`);
    preset.objectPoses.forEach(p => checkRef(p.objectId, objects, preset.id));
    preset.lightOverrides.forEach(p => checkRef(p.lightId, lights, preset.id));
  }
  if (scene.workspace) {
    const targets=[...scene.workspace.objectPoses.map(p=>p.objectId),...scene.workspace.lightOverrides.map(p=>p.lightId)];
    if(new Set(targets).size!==targets.length)errors.push('workspace: 重复的场景覆盖目标');
    scene.workspace.objectPoses.forEach(p=>checkRef(p.objectId,objects,'workspace'));
    scene.workspace.lightOverrides.forEach(p=>checkRef(p.lightId,lights,'workspace'));
    const groupIds=new Set<string>(),members=new Set<string>();
    for(const group of scene.workspace.objectGroups??[]){
      if(groupIds.has(group.id))errors.push('workspace: 重复的组合 ID');groupIds.add(group.id);
      for(const id of group.objectIds){checkRef(id,objects,group.id);if(members.has(id))errors.push('workspace: 物体不能属于多个组合');members.add(id);}
    }
  }
  return errors;
}

export function assertScene(input: unknown, catalog: ReferenceCatalog): asserts input is Scene {
  const errors = validateScene(input, catalog);
  if (errors.length) throw new Error(errors.join('\n'));
}
