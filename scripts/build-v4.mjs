import {spawnSync} from 'node:child_process';
import path from 'node:path';
const blender=process.env.ROOM_BLENDER_BIN??path.resolve('.cache/tools/blender-5.2.5-windows-x64/blender.exe');
function run(file,args){const r=spawnSync(file,args,{stdio:'inherit',windowsHide:true});if(r.error)throw r.error;if(r.status!==0)process.exit(r.status??1);}
run(process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/prepare-v4.ts']);
run(blender,['--background','--python-exit-code','1','--python','modeling/build_v4.py']);
run(process.execPath,['modeling/finalize-v4.mjs']);
run(process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/pack-runtime.ts']);
if(!process.argv.includes('--skip-renders'))run(blender,['--background','--python-exit-code','1','--python','modeling/render_v4_checks.py']);
run(process.execPath,['scripts/sync-assets.mjs']);
