"""Regenerate filtered lighting derivatives from untouched linear EXRs."""
import bpy,numpy as np,json,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent;sys.path.insert(0,str(ROOT/'modeling'))
from lightmap_filter import architecture_charts,filter_architecture
from lightmap_encoding import encode
report=json.loads((ROOT/'artifacts/performance/bake-report.json').read_text());size=report['atlasSize']
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'assets/source/lighting-v3/room-lighting-source.blend'))
labels=architecture_charts([o for o in bpy.data.objects if o.type=='MESH'],size)
for light in report['lights']:
 key=light['id'].split('.')[1];im=bpy.data.images.load(str(ROOT/f'assets/source/lighting-v3/{key}.exr'),check_existing=False)
 a=np.empty(size*size*4,dtype=np.float32);im.pixels.foreach_get(a);a=a.reshape(size,size,4);original=a[:,:,:3].copy();a[:,:,:3]=filter_architecture(original,labels)
 im.pixels.foreach_set(a.ravel());im.filepath_raw=str(ROOT/f'assets/source/lighting-v3/{key}-filtered.exr');im.file_format='OPEN_EXR';im.save()
 light['diffuse'].update(encode(im,ROOT/light['diffuse']['path']));light['filterRelativeRmse']=float(np.sqrt(np.mean((a[:,:,:3]-original)**2))/max(np.sqrt(np.mean(original**2)),1e-12))
 print('FILTERED',key,light['filterRelativeRmse'],flush=True)
report['filter']={'method':'fixed linear Gaussian sigma1.4 texels radius4, normalized independently inside each UV chart >=100 texels; geometry and primary material maps untouched; all raw EXRs retained','coveredTexels':int(np.sum(labels>0))}
(ROOT/'artifacts/performance/bake-report.json').write_text(json.dumps(report,indent=2)+'\n')
