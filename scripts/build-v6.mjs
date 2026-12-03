import{spawnSync}from'node:child_process';import path from'node:path';
const run=(command,args)=>{const result=spawnSync(command,args,{windowsHide:true,stdio:'inherit'});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);};
run(process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/prepare-v6.ts']);
run(process.env.ROOM_BLENDER_BIN??path.resolve('.cache/tools/blender-5.2.5-windows-x64/blender.exe'),['--background','--threads','4','--python-exit-code','1','--python','modeling/build_v6.py']);
run(process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/finalize-v6.ts']);
run(process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/pack-runtime-v6.ts']);
run(process.execPath,['scripts/sync-assets.mjs']);
