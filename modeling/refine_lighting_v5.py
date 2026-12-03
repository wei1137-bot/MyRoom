"""Reprocess saved linear bases without tracing rays or changing UVs."""
import bpy,json,sys,time
import numpy as np
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'modeling'))
from lighting_v5_uv import refine
from lightmap_encoding import encode
cfg=json.loads((ROOT/'modeling/lighting-v5-trial.json').read_text())
src=ROOT/cfg['sourceDirectory'];out=ROOT/cfg['outputDirectory'];art=ROOT/cfg['reportDirectory']
report=json.loads((art/'bake-report.json').read_text());guides=np.load(src/'uv-guides.npz');started=time.time()
for entry in report['lights']:
    key=entry['id'].split('.')[1];image=bpy.data.images.load(str(src/(key+'.exr')),check_existing=False)
    values=np.empty(len(image.pixels),dtype=np.float32);image.pixels.foreach_get(values)
    rgba=values.reshape(image.size[1],image.size[0],4);raw=rgba[:,:,:3].copy()
    rgba[:,:,:3]=refine(raw,cfg,guides);image.pixels.foreach_set(rgba.ravel())
    image.filepath_raw=str(src/(key+'-filtered.exr'));image.file_format='OPEN_EXR';image.save()
    entry['diffuse'].update(encode(image,out/(key+'.png')))
    mask=guides['labels']>0
    entry['filterRelativeRmseInterior']=float(np.sqrt(np.mean((rgba[:,:,:3][mask]-raw[mask])**2))/max(np.sqrt(np.mean(raw[mask]**2)),1e-12))
    bpy.data.images.remove(image)
report['refinement']={'seconds':round(time.time()-started,3),'sigma':cfg['filterSigmaPixels'],'radius':cfg['filterRadiusPixels'],'raysTraced':0}
(art/'bake-report.json').write_text(json.dumps(report,indent=2)+'\n')
print('V5_REFINED',json.dumps(report['refinement']),flush=True)
