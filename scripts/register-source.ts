import { createHash } from 'node:crypto';
import { readFile, writeFile, rename, realpath } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';
import { validateCatalog } from '../src/domain/validate';
import type { Reference, ReferenceCatalog } from '../src/domain/types';

// Images have a dedicated metadata/thumbnail pipeline. Other evidence stays local and read-only.
const [input,kind]=process.argv.slice(2);
if(!input || !['document','product','measurement','video'].includes(kind)) throw new Error('用法: npm.cmd run source:register -- data/raw/<batch>/<file> measurement|document|product|video');
const root=await realpath(process.cwd()),full=await realpath(resolve(root,input)),rel=relative(root,full);
if(rel.startsWith('..')||isAbsolute(rel)||!rel.startsWith(`data${sep}raw${sep}`)) throw new Error('来源必须位于项目 data/raw/ 内，不可引用外部文件或符号链接目标');
const filePath=rel.split(sep).join('/'),bytes=await readFile(full),sha256=createHash('sha256').update(bytes).digest('hex');
const catalog=JSON.parse(await readFile('data/references/index.json','utf8')) as ReferenceCatalog;
const shapeErrors=validateCatalog(catalog);if(shapeErrors.length) throw new Error(shapeErrors.join('\n'));
const oldPath=catalog.sources.find(s=>s.path===filePath);
if(oldPath && oldPath.sha256!==sha256) throw new Error('已登记的原始文件发生变化，请恢复旧文件，并以新文件保存修订版');
const existing=catalog.sources.find(s=>s.sha256===sha256);
if(existing) { console.log(`已登记，保留原有记录: ${existing.id}`); }
else {
  const source:Reference={id:`ref.${sha256}`,kind:kind as Reference['kind'],path:filePath,sha256,bytes:bytes.length,mimeType:'application/octet-stream',widthPx:null,heightPx:null,orientation:null,thumbnailPath:null,ingestedAt:new Date().toISOString(),capturedAt:null,batchId:null,lightingState:null,reviewStatus:'unreviewed',notes:'已保存的原始证据；内容、采集时间和来源说明待核实。'};
  catalog.sources.push(source);
  const errors=validateCatalog(catalog);if(errors.length)throw new Error(errors.join('\n'));
  await writeFile('data/references/index.json.tmp',JSON.stringify(catalog,null,2)+'\n');
  await rename('data/references/index.json.tmp','data/references/index.json');
  console.log(`已登记: ${source.id}`);
}
