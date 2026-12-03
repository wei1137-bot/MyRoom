import{spawnSync}from'node:child_process';import path from'node:path';
const run=(command,args)=>{const r=spawnSync(command,args,{windowsHide:true,stdio:'inherit'});if(r.error)throw r.error;if(r.status!==0)process.exit(r.status??1);};
const ts=(file,...args)=>run(process.execPath,['node_modules/tsx/dist/cli.mjs',file,...args]);
ts('modeling/details03.ts','prepare');run(process.env.ROOM_BLENDER_BIN??path.resolve('.cache/tools/blender-5.2.5-windows-x64/blender.exe'),['--background','--threads','4','--python-exit-code','1','--python','modeling/build_details03.py']);ts('modeling/details03.ts');ts('modeling/pack-runtime-v6.ts');run(process.execPath,['scripts/sync-assets.mjs']);
