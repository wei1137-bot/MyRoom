import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import sharp from 'sharp';
import { indexReferences } from '../scripts/index-references.mjs';

test('reference ingestion preserves annotations, detects duplicates and refuses changed originals',async t=>{
  const base=resolve('.cache/tests');await mkdir(base,{recursive:true});const root=await mkdtemp(join(base,'intake-'));
  t.after(async()=>{const rel=relative(base,root);if(rel.startsWith('..')||isAbsolute(rel)||!rel)throw new Error('Unsafe cleanup path');await rm(root,{recursive:true,force:true});});
  await mkdir(join(root,'图片'),{recursive:true});
  const bytes=await sharp({create:{width:32,height:24,channels:3,background:'#c0c0c0'}}).jpeg().toBuffer();
  const imagePath=join(root,'图片','test.jpg');await writeFile(imagePath,bytes);await writeFile(join(root,'图片','duplicate.jpg'),bytes);
  const first=await indexReferences(root);assert.equal(first.sources.length,1);assert.equal(first.sources[0].capturedAt,null);
  const indexPath=join(root,'data/references/index.json');first.sources[0].notes='human annotation';first.sources[0].reviewStatus='reviewed';await writeFile(indexPath,JSON.stringify(first));
  const again=await indexReferences(root);assert.equal(again.sources[0].notes,'human annotation');assert.equal(again.sources[0].reviewStatus,'reviewed');assert.equal(again.sources[0].id,first.sources[0].id);assert.equal(again.sources[0].ingestedAt,first.sources[0].ingestedAt);
  assert.deepEqual(await readFile(imagePath),bytes);
  const before=await readFile(indexPath,'utf8');
  await writeFile(join(root,again.sources[0].path),await sharp({create:{width:32,height:24,channels:3,background:'#000000'}}).jpeg().toBuffer());
  await assert.rejects(indexReferences(root),/原始文件发生变化/);assert.equal(await readFile(indexPath,'utf8'),before);
});
