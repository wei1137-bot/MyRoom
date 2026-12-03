import {spawn,execFile} from 'node:child_process';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
const cfg=JSON.parse(readFileSync('modeling/lighting-v5-trial.json','utf8'));
const stage=process.argv.find(a=>['--prepare','--pilot','--trial','--refine','--verify'].includes(a))??'--plan';
const reportDir=cfg.reportDirectory;mkdirSync(reportDir,{recursive:true});
const plan={jobId:cfg.jobId,stage,atlasSize:cfg.atlasSize,samples:cfg.samples,bounces:cfg.bounces,maxWallSeconds:cfg.maxSeconds,cpuThreads:cfg.maxCpuThreads,baseTextureBudgetMiB:7*(cfg.atlasSize**2+cfg.probeSize[0]*cfg.probeSize[1])*4/1048576,compositeTargetBudgetMiB:(cfg.atlasSize**2+cfg.probeSize[0]*cfg.probeSize[1])*8/1048576,execution:'explicit sequential process, no watcher, timeout kill; prepare then one-light pilot before remaining emitters'};
console.log(JSON.stringify(plan,null,2));writeFileSync(path.join(reportDir,'plan.json'),JSON.stringify(plan,null,2)+'\n');
if(stage==='--plan')process.exit(0);
if(stage==='--trial'){
 const pilot=JSON.parse(readFileSync(path.join(reportDir,'bake-report.json'),'utf8')),floor=pilot.lights.find(l=>l.id==='light.floor');
 if(!floor)throw Error('Run one-light --pilot and assess its report before the seven-light trial.');
 const estimate=floor.seconds*7;
 console.log('Pilot-scaled seven-light wall estimate (not a quality benchmark):',estimate.toFixed(1),'seconds');
 if(estimate>cfg.maxSeconds)throw Error('Pilot exceeds the bounded trial budget; lower trial settings or schedule an explicit longer job.');
}
const blender=process.env.ROOM_BLENDER_BIN??path.resolve('.cache/tools/blender-5.2.5-windows-x64/blender.exe');
mkdirSync('.cache/optix-v5',{recursive:true});
const env={...process.env,OPTIX_CACHE_PATH:path.resolve('.cache/optix-v5'),ROOM_V5_STAGE:stage==='--prepare'?'prepare':'bake',ROOM_V5_LIGHTS:stage==='--pilot'?'light.floor':'light.halo-front,light.halo-back,light.monitor,light.laptop,light.window,light.fan'};
const script=stage==='--refine'?'modeling/refine_lighting_v5.py':stage==='--verify'?'modeling/check_lighting_v5.py':'modeling/bake_lighting_v5.py';
const child=spawn(blender,['--background','--threads',String(cfg.maxCpuThreads),'--python-exit-code','1','--python',script],{env,windowsHide:true,stdio:'inherit'});
const started=Date.now(),samples=[];let measuring=false;
const measure=()=>{if(measuring||!child.pid)return;measuring=true;const row={elapsedMs:Date.now()-started};
 execFile('powershell.exe',['-NoProfile','-Command',`Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue | Select-Object WorkingSet64,PeakWorkingSet64 | ConvertTo-Json -Compress`],{windowsHide:true},(error,text)=>{try{row.process=JSON.parse(text);}catch{};
 execFile('nvidia-smi',['--query-gpu=memory.used,utilization.gpu,power.draw','--format=csv,noheader,nounits'],{windowsHide:true},(error,text)=>{if(!error)row.nvidiaDeviceTotals=text.trim();samples.push(row);measuring=false;});});};
measure();const sampling=setInterval(measure,3000);
const timeout=setTimeout(()=>{console.error('V5 trial wall budget reached; terminating this bake process.');child.kill();},cfg.maxSeconds*1000);
child.on('error',e=>{clearTimeout(timeout);clearInterval(sampling);throw e;});child.on('exit',code=>{clearTimeout(timeout);clearInterval(sampling);writeFileSync(path.join(reportDir,'resources-'+stage.slice(2)+'.json'),JSON.stringify({stage,elapsedWallMs:Date.now()-started,exitCode:code,samples,note:'WorkingSet/PeakWorkingSet are this Blender process RSS. NVIDIA numbers are whole-device totals, not per-process VRAM or isolated bake power; sampled peaks can be missed.'},null,2)+'\n');process.exitCode=code??1;});
