"""Small CPU-only checks for fixed UV processing; no render or bake."""
import json,sys
from pathlib import Path
import numpy as np
ROOT=Path(__file__).resolve().parent.parent;sys.path.insert(0,str(ROOT/'modeling'))
from lighting_v5_uv import refine
cfg=json.loads((ROOT/'modeling/lighting-v5-trial.json').read_text(encoding='utf8'))
guides=np.load(ROOT/cfg['sourceDirectory']/'uv-guides.npz')
labels,owners,donor=[guides[k] for k in ['labels','owners','donor']]
mask=owners>0
assert np.all(labels.ravel()[donor[mask]]==owners[mask]),'Padding donor crosses its owner chart'
# Deliberately dissimilar synthetic charts: this fixture is not room evidence.
g={'labels':np.array([[0,1,1,0,2,2,0],[0,1,1,0,2,2,0]],dtype=np.int32)}
g['owners']=g['labels'].copy();g['donor']=np.arange(14).reshape(2,7)
rng=np.random.default_rng(734);a=rng.random((2,7,3),dtype=np.float32);b=rng.random((2,7,3),dtype=np.float32)
linear=refine(.3*a+1.7*b,cfg,g);separate=.3*refine(a,cfg,g)+1.7*refine(b,cfg,g)
error=float(np.max(np.abs(linear-separate)));assert error<1e-5
constant=np.where(g['labels'][:,:,None]==1,np.array([1,0,0]),np.array([0,10,0])).astype(np.float32)
filtered=refine(constant,cfg,g)
assert np.allclose(filtered[g['labels']>0],constant[g['labels']>0]),'Cross-chart light leakage'
assert np.max(np.abs(refine(np.zeros_like(a),cfg,g)))==0,'All-off must remain black'
report={'fixedFilterSuperpositionMaxAbsoluteError':error,'donorsMatchOwners':True,'crossChartConstantPreserved':True,'allOffZero':True,'scope':'UV postprocess only; no claim of visual or physical calibration acceptance'}
(ROOT/cfg['reportDirectory']/'filter-check.json').write_text(json.dumps(report,indent=2)+'\n')
print('V5_FILTER_CHECK',json.dumps(report),flush=True)
