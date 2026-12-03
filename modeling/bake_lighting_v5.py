"""Bounded V5 trial. Explicit commands only; old V2 bake assets are read-only."""
import bpy,json,os,time,sys,math,hashlib
import numpy as np
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parent.parent;sys.path.insert(0,str(ROOT/'modeling'))
from lighting_v5_uv import prepare,refine
from lightmap_encoding import encode
cfg=json.loads((ROOT/'modeling/lighting-v5-trial.json').read_text(encoding='utf8'));data=json.loads((ROOT/'data/scene.json').read_text(encoding='utf8'))
mode=os.environ.get('ROOM_V5_STAGE','prepare');out=ROOT/cfg['outputDirectory'];src=ROOT/cfg['sourceDirectory'];art=ROOT/cfg['reportDirectory']
if mode=='prepare':prepare(data,cfg);raise SystemExit(0)
bpy.ops.wm.open_mainfile(filepath=str(src/'uv-source.blend'));scene=bpy.context.scene
scene.render.engine='CYCLES';scene.render.threads_mode='FIXED';scene.render.threads=cfg['maxCpuThreads'];scene.cycles.samples=cfg['samples'];scene.cycles.max_bounces=cfg['bounces'];scene.cycles.use_denoising=False;scene.cycles.use_adaptive_sampling=False
scene.render.bake.margin=0;scene.render.bake.use_clear=False;scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=0
prefs=bpy.context.preferences.addons['cycles'].preferences
try:prefs.compute_device_type='OPTIX';prefs.get_devices()
except Exception:pass
for device in prefs.devices:device.use=device.type=='OPTIX'
gpu=any(d.use for d in prefs.devices)
if not gpu and os.environ.get('ROOM_V5_ALLOW_CPU')!='1':raise RuntimeError('GPU unavailable; refusing an unbounded CPU bake. Pass explicit ROOM_V5_ALLOW_CPU=1 for capped CPU trial.')
scene.cycles.device='GPU' if gpu else 'CPU'
objects=sorted([o for o in bpy.data.objects if o.type=='MESH' and o.get('entityId')],key=lambda o:o['entityId'])
materials={m for o in objects for m in o.data.materials if m}
guides=np.load(src/'uv-guides.npz');size=cfg['atlasSize']
def set_source(identifier):
    for ob in bpy.data.objects:
        if ob.type=='LIGHT':ob.data.energy=0;ob.data.color=(1,1,1)
    for mat in materials:
        bs=mat.node_tree.nodes.get('Principled BSDF')
        if bs:bs.inputs['Emission Strength'].default_value=0
    record=next(l for l in data['lights'] if l['id']==identifier);output=record['output']['value']['value']*cfg['sourceGains'][identifier]/cfg['transportScale']
    if identifier in ['light.monitor','light.laptop']:
        bs=bpy.data.materials['emit.'+identifier.split('.')[1]].node_tree.nodes['Principled BSDF'];bs.inputs['Emission Strength'].default_value=output
        return
    lamp=bpy.data.objects[identifier]
    # Finite area proxies from the registered emitter sizes. Shape remains estimated.
    lamp.data.type='AREA';lamp.data.shape='RECTANGLE';lamp.data.size=max(.01,record['sizeM']['value'][0]);lamp.data.size_y=max(.01,record['sizeM']['value'][1]);lamp.data.energy=output
    if identifier in ['light.floor','light.halo-back','light.fan']:lamp.data.shape='DISK';lamp.data.size=max(record['sizeM']['value'][:2])
    lamp.data.use_shadow=True
def pixels(image):
    a=np.empty(len(image.pixels),dtype=np.float32);image.pixels.foreach_get(a);return a.reshape(image.size[1],image.size[0],4)
report_path=art/'bake-report.json'
parameters={k:cfg[k] for k in ['jobId','samples','atlasSize','bounces','probeSize','probeSamples','sourceGains','transportScale']}
parameters['uvSourceSha256']=hashlib.sha256((src/'uv-source.blend').read_bytes()).hexdigest()
report=json.loads(report_path.read_text()) if report_path.exists() else {'jobId':cfg['jobId'],'samples':cfg['samples'],'atlasSize':size,'bounces':cfg['bounces'],'probeSize':cfg['probeSize'],'sourceScene':cfg['sourceScene'],'sourceSceneSha256':hashlib.sha256((ROOT/cfg['sourceScene']).read_bytes()).hexdigest(),'device':scene.cycles.device,'lights':[],'photometry':cfg['photometry'],'transportScale':cfg['transportScale'],'status':'partial','bakeParameters':parameters}
if report.get('bakeParameters')!=parameters:raise RuntimeError('Bake parameters or prepared UV source changed. Create a new versioned job; never mix different bases in this report.')
selected=os.environ.get('ROOM_V5_LIGHTS','light.floor').split(',');start_job=time.time()
for identifier in selected:
    if time.time()-start_job>cfg['maxSeconds']:raise RuntimeError('Trial time budget reached')
    set_source(identifier);key=identifier.split('.')[1];started=time.time()
    image=bpy.data.images.new('v5.'+key,width=size,height=size,alpha=True,float_buffer=True);image.colorspace_settings.name='Non-Color'
    for mat in materials:node=mat.node_tree.nodes['V5 lighting target'];node.image=image;mat.node_tree.nodes.active=node
    bpy.ops.object.select_all(action='DESELECT')
    for ob in objects:ob.select_set(True);ob.data.uv_layers.active_index=1
    bpy.context.view_layer.objects.active=objects[0];scene.cycles.samples=cfg['samples']
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},use_clear=False,margin=0,uv_layer='Lightmap')
    a=pixels(image);a[:,:,:3]*=cfg['transportScale'];image.pixels.foreach_set(a.ravel());image.filepath_raw=str(src/(key+'.exr'));image.file_format='OPEN_EXR';image.save()
    raw=a[:,:,:3].copy();a[:,:,:3]=refine(raw,cfg,guides);image.pixels.foreach_set(a.ravel());image.filepath_raw=str(src/(key+'-filtered.exr'));image.save()
    diffuse=encode(image,out/(key+'.png'));bpy.data.images.remove(image)
    camera=bpy.data.objects.get('camera.v5-probe')
    if not camera:
        cd=bpy.data.cameras.new('camera.v5-probe');cd.type='PANO';cd.panorama_type='EQUIRECTANGULAR';camera=bpy.data.objects.new('camera.v5-probe',cd);scene.collection.objects.link(camera)
    camera.location=(1.6,-1.6,1.3);camera.rotation_euler=(Vector((1.6,-.6,1.3))-camera.location).to_track_quat('-Z','Y').to_euler();scene.camera=camera
    scene.cycles.samples=cfg['probeSamples'];scene.render.resolution_x,scene.render.resolution_y=cfg['probeSize'];scene.render.resolution_percentage=100;scene.render.image_settings.file_format='OPEN_EXR';scene.render.image_settings.color_depth='32';scene.render.filepath=str(src/(key+'-probe.exr'));bpy.ops.render.render(write_still=True)
    probe=bpy.data.images.load(scene.render.filepath,check_existing=False);p=pixels(probe);p[:,:,:3]*=cfg['transportScale'];probe.pixels.foreach_set(p.ravel());probe.filepath_raw=scene.render.filepath;probe.file_format='OPEN_EXR';probe.save();reflection=encode(probe,out/(key+'-probe.png'));bpy.data.images.remove(probe)
    mask=guides['labels']>0
    entry={'id':identifier,'diffuse':{'path':(out/(key+'.png')).relative_to(ROOT).as_posix(),**diffuse},'reflection':{'path':(out/(key+'-probe.png')).relative_to(ROOT).as_posix(),**reflection},'seconds':round(time.time()-started,3),'filterRelativeRmseInterior':float(np.sqrt(np.mean((a[:,:,:3][mask]-raw[mask])**2))/max(np.sqrt(np.mean(raw[mask]**2)),1e-12))}
    report['lights']=[l for l in report['lights'] if l['id']!=identifier]+[entry];report['status']='complete' if len(report['lights'])==len(data['lights']) else 'partial';report_path.write_text(json.dumps(report,indent=2)+'\n',encoding='utf8');print('V5_LIGHT_DONE',json.dumps(entry),flush=True)
print('V5_STAGE_DONE',mode,round(time.time()-start_job,2),flush=True)
