"""Compare colored multi-light Cycles bake against the independent white RGB basis sum."""
import bpy,json,time,math,sys
import numpy as np
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'modeling'))
from lightmap_filter import architecture_charts,filter_architecture
data=json.loads((ROOT/'data/archive/v2/scene.json').read_text(encoding='utf8'))
report=json.loads((ROOT/'artifacts/performance/bake-report.json').read_text(encoding='utf8'))
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'assets/source/lighting-v3/room-lighting-source.blend'))
scene=bpy.context.scene;scene.cycles.samples=512;scene.cycles.use_adaptive_sampling=False;scene.cycles.use_denoising=False
prefs=bpy.context.preferences.addons['cycles'].preferences;prefs.compute_device_type='OPTIX';prefs.get_devices()
for d in prefs.devices:d.use=d.type=='OPTIX'
scene.cycles.device='GPU'
for ob in bpy.data.objects:
    if ob.type=='LIGHT':ob.data.energy=0
for material in bpy.data.materials:
    if material.name.startswith('emit.'):
        material.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value=0
def color(k):
    t=k/100;r=255 if t<=66 else 329.698727446*(t-60)**(-.1332047592)
    g=99.4708025861*math.log(t)-161.1195681661 if t<=66 else 288.1221695283*(t-60)**(-.0755148492)
    b=255 if t>=66 else 0 if t<=19 else 138.5177312231*math.log(t-10)-305.0447927307
    rgb=np.clip(np.array([r,g,b])/255,0,1)
    return np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
weights=[('floor',4200,.7),('halo-front',4000,1.2)]
expected=np.zeros((report['atlasSize'],report['atlasSize'],3),dtype=np.float32)
for key,kelvin,multiplier in weights:
    source=bpy.data.images.load(str(ROOT/f'assets/source/lighting-v3/{key}.exr'),check_existing=False)
    pixels=np.empty(len(source.pixels),dtype=np.float32);source.pixels.foreach_get(pixels);expected+=pixels.reshape(report['atlasSize'],report['atlasSize'],4)[:,:,:3]*color(kelvin)*multiplier
    light=bpy.data.objects['light.'+key];record=next(l for l in data['lights'] if l['id']==light.name)
    light.data.energy=record['output']['value']['value']/300*multiplier;light.data.color=color(kelvin)
target=bpy.data.images.new('Combined colored lighting validation',width=report['atlasSize'],height=report['atlasSize'],float_buffer=True,alpha=True);target.colorspace_settings.name='Non-Color'
bpy.ops.object.select_all(action='DESELECT');objects=[]
for ob in bpy.data.objects:
    if ob.type!='MESH' or not ob.get('entityId'):continue
    ob.select_set(True);objects.append(ob);ob.data.uv_layers.active_index=1
    for mat in ob.data.materials:node=mat.node_tree.nodes.get('Lighting basis bake target');node.image=target;mat.node_tree.nodes.active=node
bpy.context.view_layer.objects.active=objects[0];start=time.time()
bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},use_clear=False,margin=1,uv_layer='Lightmap')
pixels=np.empty(len(target.pixels),dtype=np.float32);target.pixels.foreach_get(pixels);actual=pixels.reshape(report['atlasSize'],report['atlasSize'],4)[:,:,:3]
if report.get('filter'):
    labels=architecture_charts(objects,report['atlasSize']);expected=filter_architecture(expected,labels);actual=filter_architecture(actual,labels)
mask=np.maximum(np.max(expected,axis=2),np.max(actual,axis=2))>.0001
delta=expected[mask]-actual[mask];rmse=float(np.sqrt(np.mean(delta**2)));reference=float(np.sqrt(np.mean(actual[mask]**2)))
result={'method':'Independent white-emitter RGB basis sum versus a new colored simultaneous two-light Cycles diffuse bake. Both are linear, COLOR excluded; fixed UV/geometry/reflectance. Different MIS sampling leaves Monte Carlo error.','basisSamples':report['samples'],'combinedSamples':512,'weights':weights,'pixelsCompared':int(mask.sum()),'rmseLinear':rmse,'relativeRmse':rmse/max(reference,1e-12),'p95AbsoluteError':float(np.percentile(np.abs(delta),95)),'seconds':round(time.time()-start,2),'passed':rmse/max(reference,1e-12)<.1}
(ROOT/'artifacts/performance/linearity-check.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8');print('LINEARITY_CHECK',json.dumps(result),flush=True)
if not result['passed']:raise RuntimeError('Lighting linearity check failed; inspect bake conditions/noise before delivery')
