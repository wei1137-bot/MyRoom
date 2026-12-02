import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import path from 'node:path';
const root=process.cwd();
const blender=process.env.ROOM_BLENDER_BIN??path.join(root,'.cache/tools/blender-5.2.5-windows-x64/blender.exe');
if(!existsSync(blender))throw new Error('Blender portable not found. Set ROOM_BLENDER_BIN to a verified Blender executable. See docs/V1.md.');
function run(file,args){const result=spawnSync(file,args,{cwd:root,stdio:'inherit',windowsHide:true});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);}
run(process.execPath,['modeling/generate-textures.mjs']);
run(process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/prepare-scene.ts']);
run(blender,['--background','--factory-startup','--python','modeling/build_room.py']);
run(blender,['--background','--python','modeling/render_checks.py']);
run(process.execPath,['modeling/finalize-assets.mjs']);
run(process.execPath,['scripts/sync-assets.mjs']);
run(process.execPath,['node_modules/tsx/dist/cli.mjs','scripts/validate-project.ts']);
