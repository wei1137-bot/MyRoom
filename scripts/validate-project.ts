import { createHash } from 'node:crypto';
import Ajv from 'ajv';
import observationsSchema from '../schemas/observations.schema.json';
import { readFile, access } from 'node:fs/promises';
import { resolve, relative, isAbsolute } from 'node:path';
import { assertScene, validateCatalog } from '../src/domain/validate';
import type { ReferenceCatalog } from '../src/domain/types';

const root=process.cwd();
const allowMissingPrivate=process.argv.includes('--allow-missing-private-references');
let missingPrivate=0;
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
const catalogErrors=validateCatalog(catalog);
if(catalogErrors.length) throw new Error(catalogErrors.join('\n'));
const scene:unknown=JSON.parse(await readFile('data/scene.json','utf8'));
assertScene(scene,catalog);
const observations=JSON.parse(await readFile('data/references/observations.json','utf8')) as {reviewedAt:string;observations:{id:string;sourceIds:string[]}[]};
const validateObservations=new Ajv({allErrors:true,strict:true}).compile(observationsSchema);
if(!validateObservations(observations)) throw new Error(JSON.stringify(validateObservations.errors));
const observationIds=new Set<string>(), sourceIds=new Set(catalog.sources.map(s=>s.id));
if(!Number.isFinite(Date.parse(observations.reviewedAt)))throw new Error('观察记录时间无效');
for(const observation of observations.observations) {
  if(observationIds.has(observation.id))throw new Error(`观察 ID 重复: ${observation.id}`);
  observationIds.add(observation.id);
  for(const sourceId of observation.sourceIds)if(!sourceIds.has(sourceId))throw new Error(`观察引用缺失来源: ${sourceId}`);
}
function inside(path:string) {
  const full=resolve(root,path), rel=relative(root,full);
  if(rel.startsWith('..') || isAbsolute(rel)) throw new Error(`路径越出项目: ${path}`);
  return full;
}
for(const record of [...catalog.sources,...scene.assets]) {
  let bytes:Buffer;
  try{bytes=await readFile(inside(record.path));}
  catch(error){
    const privateReference='bytes'in record&&(record.path.startsWith('图片/')||record.path.startsWith('data/raw/'));
    if(allowMissingPrivate&&privateReference&&(error as NodeJS.ErrnoException).code==='ENOENT'){missingPrivate++;continue;}
    throw error;
  }
  const checksum=createHash('sha256').update(bytes).digest('hex');
  if(checksum!==record.sha256) throw new Error(`原始数据/资产校验失败: ${record.path}`);
  if('bytes' in record && bytes.length!==record.bytes) throw new Error(`文件大小不匹配: ${record.path}`);
  if('thumbnailPath' in record && record.thumbnailPath){
    try{await access(inside(`public/${record.thumbnailPath}`));}
    catch(error){if(!allowMissingPrivate||(error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
  }
}
console.log(`数据通过结构、证据、引用、坐标与文件哈希校验：${catalog.sources.length} 个来源，${scene.objects.length} 个物体，${scene.lights.length} 个光源。`);
if(missingPrivate)console.log(`公开工程模式：${missingPrivate} 份本地原始资料未包含；仅跳过不存在的私有来源，已有资料和全部模型资产仍校验哈希。完整证据验收请在原始资料齐全的本地运行 npm run check。`);
