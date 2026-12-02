"""Render the actual assembled source scene, not a separate showcase room."""
import bpy,sys,json,math,time,hashlib,os
from mathutils import Vector
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
version=os.environ.get('ROOM_MODEL_VERSION','v1')
if version not in ['v1','v2']:raise ValueError('Unknown model version')
source=ROOT/f'assets/source/{version}/room-{version}.blend'
bpy.ops.wm.open_mainfile(filepath=str(source))
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=48;scene.cycles.use_denoising=True
scene.view_settings.exposure=4.2
layout=json.loads((ROOT/'modeling/v1-layout.json').read_text(encoding='utf8'))
entry=bpy.data.objects['camera.entry'];entry.location=(1.10,-(layout['room']['closetFrontZ']-.18),1.48)
entry.rotation_euler=(Vector((layout['room']['width']*.54,-.30,.95))-entry.location).to_track_quat('-Z','Y').to_euler()
report={'blenderVersion':bpy.app.version_string,'renderer':'Cycles','samples':48,'exposureEV':4.2,'baseline':version+' baseline; uncalibrated emitter output; reference-photo exposure unknown','devices':[],'renders':[]}
try:
    prefs=bpy.context.preferences.addons['cycles'].preferences;prefs.compute_device_type='OPTIX';prefs.get_devices()
    for device in prefs.devices:
        device.use=device.type=='OPTIX';report['devices'].append({'name':device.name,'type':device.type,'enabled':bool(device.use)})
    if any(d['enabled'] for d in report['devices']):scene.cycles.device='GPU'
except Exception as error:report['deviceError']=str(error)
out=ROOT/f'artifacts/{version}';out.mkdir(parents=True,exist_ok=True)
scene.render.image_settings.file_format='PNG';scene.render.resolution_x=1440;scene.render.resolution_y=1080;scene.render.resolution_percentage=100
bpy.ops.wm.save_as_mainfile(filepath=str(source))
report['sourceBlendSha256']=hashlib.sha256(source.read_bytes()).hexdigest()
for name in ['entry','overview','desk']:
    scene.camera=bpy.data.objects['camera.'+name]
    for obj in bpy.data.objects:
        if obj.name in ['object.ceiling','object.wall-east','object.wall-entry','object.wall-closet','object.wall-recess-return','object.door-entry','object.door-closet']:
            for child in obj.children_recursive:
                if version=='v1':child.hide_render=name=='overview'
                else:child.visible_camera=name!='overview'
    scene.render.filepath=str(out/(name+'-cycles.png'));start=time.time();bpy.ops.render.render(write_still=True)
    report['renders'].append({'camera':name,'seconds':round(time.time()-start,2),'width':1440,'height':1080,'file':str(Path(scene.render.filepath).relative_to(ROOT))})
(out/'cycles-report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print('CYCLES_REPORT',json.dumps(report),flush=True)
