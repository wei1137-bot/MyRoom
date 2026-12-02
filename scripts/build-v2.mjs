import {spawnSync} from 'node:child_process';
import path from 'node:path';
const root=process.cwd(),blender=process.env.ROOM_BLENDER_BIN??path.join(root,'.cache/tools/blender-5.2.5-windows-x64/blender.exe');
function run(file,args,env=process.env){const result=spawnSync(file,args,{cwd:root,stdio:'inherit',windowsHide:true,env});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);}
run(process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/prepare-v2.ts']);
run(blender,['--background','--python','modeling/build_v2.py']);
run(blender,['--background','--python','modeling/render_checks.py'],{...process.env,ROOM_MODEL_VERSION:'v2'});
run(process.execPath,['modeling/finalize-v2.mjs']);
run(process.execPath,['scripts/sync-assets.mjs']);
run(process.execPath,['node_modules/tsx/dist/cli.mjs','scripts/validate-project.ts']);
