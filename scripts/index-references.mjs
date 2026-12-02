import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const hash = buffer => createHash('sha256').update(buffer).digest('hex');
const forward = p => p.split(path.sep).join('/');
async function filesIn(directory) {
  let entries;
  try { entries = await readdir(directory, {withFileTypes:true}); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const result = [];
  for (const entry of entries.sort((a,b)=>a.name.localeCompare(b.name,'en'))) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await filesIn(file));
    else if (entry.isFile() && /\.(jpe?g|png|webp|tiff?)$/i.test(entry.name)) result.push(file);
  }
  return result;
}

/** Originals are only read. Re-running retains human annotations and checks previous checksums. */
export async function indexReferences(root = process.cwd()) {
  const indexPath = path.join(root, 'data/references/index.json');
  let previous = {schemaVersion:'1.0.0',sources:[]};
  try { previous = JSON.parse(await readFile(indexPath, 'utf8')); }
  catch(error) { if(error.code !== 'ENOENT') throw error; }
  const rawFiles = (await Promise.all(['图片','data/raw'].map(p=>filesIn(path.join(root,p))))).flat();
  const priorByPath = new Map(previous.sources.map(s=>[s.path,s]));
  const priorByHash = new Map(previous.sources.map(s=>[s.sha256,s]));
  const unique = new Map();
  const duplicates = [];
  for (const file of rawFiles) {
    const relative = forward(path.relative(root,file));
    const bytes = await readFile(file), sha256 = hash(bytes);
    const prior = priorByPath.get(relative);
    if (prior && prior.sha256 !== sha256) throw new Error(`原始文件发生变化，索引未更新: ${relative}。请恢复原图并以新文件记录新版本。`);
    if (unique.has(sha256)) { duplicates.push({path:relative,duplicateOf:unique.get(sha256).source.path}); continue; }
    const metadata = await sharp(bytes).metadata();
    const priorContent = priorByHash.get(sha256);
    const source = priorContent ? {...priorContent, path:relative} : {
      id:`ref.${sha256}`,kind:'photo',path:relative,sha256,bytes:bytes.length,
      mimeType:`image/${metadata.format === 'jpg' ? 'jpeg' : metadata.format}`,
      widthPx:metadata.width ?? null,heightPx:metadata.height ?? null,orientation:metadata.orientation ?? null,
      thumbnailPath:`generated/references/${sha256}.webp`,ingestedAt:new Date().toISOString(),
      capturedAt:null,batchId:null,lightingState:null,reviewStatus:'unreviewed',
      notes:'自动登记文件元数据；拍摄时间、布局及灯光状态尚未核实。文件时间不作为拍摄时间。',
    };
    unique.set(sha256, {source, bytes, hasExif:!!metadata.exif});
  }
  for (const old of previous.sources.filter(s=>s.kind==='photo')) {
    if (!unique.has(old.sha256)) throw new Error(`已登记原图缺失，索引未更新: ${old.path}`);
  }
  const plans = [...unique.values()];
  const generated = path.join(root,'public/generated/references');
  await mkdir(generated,{recursive:true});
  for (const plan of plans) {
    plan.source.thumbnailPath = `generated/references/${plan.source.sha256}.webp`;
    await sharp(plan.bytes).rotate().resize(640,480,{fit:'inside',withoutEnlargement:true}).webp({quality:80}).toFile(path.join(root,'public',plan.source.thumbnailPath));
  }
  // Contact sheet is a disposable visual index, never a material texture.
  const cellW=300, cellH=220, columns=5;
  if (plans.length) {
    const overlays=[];
    for(let i=0;i<plans.length;i++) {
      const thumb=await sharp(plans[i].bytes).rotate().resize(288,184,{fit:'contain',background:'#e5e9ec'}).png().toBuffer();
      const left=(i%columns)*cellW+6, top=Math.floor(i/columns)*cellH+6;
      const label=Buffer.from(`<svg width="288" height="26"><rect width="288" height="26" fill="#ffffff"/><text x="6" y="18" font-size="14" font-family="Arial">${String(i+1).padStart(2,'0')} | ${plans[i].source.sha256.slice(0,12)} | ${plans[i].source.widthPx}x${plans[i].source.heightPx}</text></svg>`);
      overlays.push({input:thumb,left,top},{input:label,left,top:top+186});
    }
    await sharp({create:{width:columns*cellW,height:Math.ceil(plans.length/columns)*cellH,channels:3,background:'#d4dce1'}}).composite(overlays).jpeg({quality:88}).toFile(path.join(generated,'contact-sheet.jpg'));
  }
  const catalog={schemaVersion:'1.0.0',sources:[...previous.sources.filter(s=>s.kind!=='photo'),...plans.map(p=>p.source)]};
  await mkdir(path.dirname(indexPath),{recursive:true});
  await writeFile(`${indexPath}.tmp`,JSON.stringify(catalog,null,2)+'\n');
  await rename(`${indexPath}.tmp`,indexPath);
  const report={photos:plans.length,duplicates,withExif:plans.filter(p=>p.hasExif).length,underTwoMegapixels:plans.filter(p=>(p.source.widthPx??0)*(p.source.heightPx??0)<2e6).length,totalBytes:plans.reduce((sum,p)=>sum+p.source.bytes,0)};
  await writeFile(path.join(generated,'intake-report.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
  return catalog;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await indexReferences();
