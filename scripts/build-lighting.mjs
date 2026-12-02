import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {readFileSync} from 'node:fs';
const blender=process.env.ROOM_BLENDER_BIN??path.resolve('.cache/tools/blender-5.2.5-windows-x64/blender.exe');
function run(file,args){const result=spawnSync(file,args,{stdio:'inherit',windowsHide:true});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);}
function python(script){run(blender,['--background','--python-exit-code','1','--python',script]);}
if(process.argv.includes('--verify-only'))python('modeling/verify_bake.py');
else{
  const current=JSON.parse(readFileSync('data/runtime/manifest.json','utf8')),bake=JSON.parse(readFileSync('data/render-v3/manifest.json','utf8'));
  if(current.inputSignature!==bake.inputSignature)throw new Error('Current layout differs from the archived V2 baking job. Create a versioned bake job bound to the V4 source first; refusing to overwrite V3 lightmaps or attach a new fingerprint to old geometry.');
  python('modeling/bake_lighting.py');
  python('modeling/filter_bakes.py');
  python('modeling/verify_bake.py');
  run(process.execPath,['node_modules/tsx/dist/cli.mjs','modeling/finalize-lighting.ts']);
  run(process.execPath,['scripts/sync-assets.mjs']);
  run(process.execPath,['node_modules/tsx/dist/cli.mjs','scripts/validate-render.ts']);
}
