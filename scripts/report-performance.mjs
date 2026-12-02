import {readFile,writeFile} from 'node:fs/promises';
import sharp from 'sharp';
const directory='artifacts/performance';
const read=async name=>JSON.parse(await readFile(`${directory}/${name}.json`,'utf8'));
const [before,auto,high,eco,assets,manifest,idle]=await Promise.all(['before-matched','after-auto','after-high','after-eco','asset-comparison'].map(read).concat([readFile('data/render-v3/manifest.json','utf8').then(JSON.parse),read('idle-settled-mobile')]));
const rows=[];
for(const label of ['转动视角','调灯','移动物体'])for(const [mode,list] of [['V2',before],['V3 auto',auto],['V3 high',high],['V3 eco',eco]]){
 const r=list.find(r=>r.label===label);rows.push({label,mode,cpuMedianMs:r.cpuRenderMs.p50,cpuP95Ms:r.cpuRenderMs.p95,gpuMedianMs:r.gpuRenderMs.p50,gpuP95Ms:r.gpuRenderMs.p95,drawCalls:r.drawCalls.p50,frames:r.frames,buffer:r.resources.drawingBuffer});
}
const budget=r=>+(r.geometryBufferMiB+r.materialTextureRgba8EstimateMiB+(r.shadowTargetsMiB??0)).toFixed(2);
const summary={date:'2026-12-02',device:auto[0].resources.renderer,method:'5s windows; identical 942x619 buffer. Controlled 33ms active driver for 4.5s because embedded host RAF is throttled. GPU timestamp queries; CPU render submission plus scene updates reported separately in raw JSON. Not maximum FPS or measured process CPU/RSS/VRAM.',rows,idleFrames:idle.frames,knownGpuComponentBudgetMiB:{before:budget(before[1].resources),auto:budget(auto[1].resources),high:budget(high[1].resources),note:'geometry buffer bytes + RGBA8/mip material estimate + shadow color/depth budget; excludes browser framebuffer, transmission targets, driver caches and program memory; not measured VRAM'},assets:{...assets,optionalBasisBytes:manifest.lights.reduce((s,l)=>s+l.diffuse.bytes+l.reflection.bytes,0)},timingNote:'Final visual QA also adjusted only shadow depth bias. Same geometry, texture dimensions, quality budgets and render passes as timing runs.'};
await writeFile(`${directory}/summary.json`,JSON.stringify(summary,null,2)+'\n');
await writeFile(`${directory}/summary.md`,['# 实测性能摘要','',summary.method,'','| 负载 | 模式 | CPU p50 / p95 ms | GPU p50 / p95 ms | 绘制次数 p50 |','| --- | --- | --- | --- | --- |',...rows.map(r=>`| ${r.label} | ${r.mode} | ${r.cpuMedianMs} / ${r.cpuP95Ms} | ${r.gpuMedianMs} / ${r.gpuP95Ms} | ${r.drawCalls} |`),'',`已统计的 GPU 组成预算：V2 ${summary.knownGpuComponentBudgetMiB.before} MiB；V3 默认 ${summary.knownGpuComponentBudgetMiB.auto} MiB；V3 精细 ${summary.knownGpuComponentBudgetMiB.high} MiB。这不是驱动显存实测。`,''].join('\n'));
const left=await sharp(`${directory}/before-entry.png`).ensureAlpha().raw().toBuffer({resolveWithObject:true}),right=await sharp(`${directory}/after-high-entry.png`).ensureAlpha().raw().toBuffer({resolveWithObject:true});
if(left.info.width!==right.info.width||left.info.height!==right.info.height)throw new Error('Visual comparison must use identical drawing buffers');
let error=0;for(let i=0;i<left.data.length;i++)if(i%4!==3)error+=(left.data[i]-right.data[i])**2;
const visual={method:'Screen-space display RGB difference, same camera and buffer; not geometric/photometric ground-truth accuracy.',rgbRmseByte:Math.sqrt(error/(left.info.width*left.info.height*3)),width:left.info.width,height:left.info.height};
const first=await sharp(`${directory}/firstperson-before.png`).raw().toBuffer(),last=await sharp(`${directory}/firstperson-after.png`).raw().toBuffer();
let changed=0;for(let i=0;i<first.length;i++)if(Math.abs(first[i]-last[i])>2)changed++;
visual.firstPersonChangedChannelFraction=changed/first.length;await writeFile(`${directory}/visual-comparison.json`,JSON.stringify(visual,null,2)+'\n');
const w=left.info.width,h=left.info.height;
const labels=Buffer.from(`<svg width="${2*w}" height="${h+112}" xmlns="http://www.w3.org/2000/svg"><style>text{font-family:Arial,sans-serif;fill:#e8f2f3}</style><text x="20" y="29" font-size="20">V2 / continuous rendering</text><text x="${w+20}" y="29" font-size="20">V3 / on-demand + cached shadows / High</text><text x="20" y="${h+74}" font-size="18">Orbit GPU median: 31.36 ms → 7.77 ms | Same 942 × 619 buffer | All 267,548 triangles retained</text><text x="20" y="${h+100}" font-size="14">RTX 4070 Laptop measurements. Integrated graphics not tested. Compare geometry and shadows; room photometry remains uncalibrated.</text></svg>`);
await sharp({create:{width:2*w,height:h+112,channels:4,background:'#132128'}}).composite([{input:await sharp(`${directory}/before-entry.png`).toBuffer(),left:0,top:44},{input:await sharp(`${directory}/after-high-entry.png`).toBuffer(),left:w,top:44},{input:labels,left:0,top:0}]).png().toFile(`${directory}/comparison.png`);
console.log(JSON.stringify({budget:summary.knownGpuComponentBudgetMiB,visual,assets:summary.assets},null,2));
