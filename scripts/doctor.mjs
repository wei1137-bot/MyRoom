import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';

const probe = (file,args=[]) => {
  try { const buffer=execFileSync(file,args,{timeout:10000,windowsHide:true,stdio:['ignore','pipe','pipe']}); return {status:'available',output:buffer.toString(file==='wsl'?'utf16le':'utf8').trim()}; }
  catch(error) { return {status:'unavailable-or-blocked',reason:error.code ?? `exit ${error.status}`,detail:error.stderr?.toString(file==='wsl'?'utf16le':'utf8').trim() || error.stdout?.toString(file==='wsl'?'utf16le':'utf8').trim() || ''}; }
};
const located = async p => {try {await stat(p);return p;}catch{return null;}};
const projectBlender=await located(path.resolve('.cache/tools/blender-5.2.5-windows-x64/blender.exe'));
const report={
  checkedAt:new Date().toISOString(),
  system:{platform:os.platform(),release:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model,logicalCpus:os.cpus().length,memoryGiB:Number((os.totalmem()/2**30).toFixed(2))},
  node:process.version,
  tools:{git:probe('git',['--version']),python:probe('python',['--version']),blender:probe(projectBlender??'blender',['--version']),colmap:probe('colmap',['-h']),ffmpeg:probe('ffmpeg',['-version']),cudaCompiler:probe('nvcc',['--version']),conda:probe('conda',['--version']),wsl:probe('wsl',['--status'])},
  gpu:probe('nvidia-smi',['--query-gpu=name,memory.total,driver_version,compute_cap','--format=csv']),
  edge:await located('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'),
  limits:['命令不可用不等同于系统未安装；可能不在 PATH 或被沙箱阻止。','nvidia-smi 的 CUDA 能力/驱动支持不等同于已安装 CUDA Toolkit。','WebGL/WebGPU 可用性必须由实际浏览器适配器检测确认。','本报告不是渲染性能基准；尚无房间模型可测试。'],
};
await mkdir('artifacts',{recursive:true});
await writeFile(path.join('artifacts','environment.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify(report,null,2));
