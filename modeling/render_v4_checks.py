"""Explicit offline QA for the corrected source; never overwrite V2 or V3 assets."""
import bpy,json,time,math
from mathutils import Vector
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'assets/source/v4/room-v4.blend'))
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=48;scene.cycles.use_denoising=True;scene.view_settings.exposure=4.2
try:
 prefs=bpy.context.preferences.addons['cycles'].preferences;prefs.compute_device_type='OPTIX';prefs.get_devices()
 for d in prefs.devices:d.use=d.type=='OPTIX'
 scene.cycles.device='GPU' if any(d.use for d in prefs.devices) else 'CPU'
except Exception:scene.cycles.device='CPU'
scene.render.resolution_x=1200;scene.render.resolution_y=900;scene.render.resolution_percentage=100;scene.render.image_settings.file_format='PNG'
out=ROOT/'artifacts/v4';out.mkdir(parents=True,exist_ok=True);report=[]
hidden=['object.ceiling','object.wall-east','object.wall-entry','object.wall-closet','object.wall-recess-return','object.door-entry','object.door-closet']
for camera in ['entry','overview','desk']:
 scene.camera=bpy.data.objects['camera.'+camera]
 # Match the browser's desktop preset when inspecting the brown exterior back.
 if camera=='desk':
  position=(1.90,1.40,1.30);target=(.31,1.04,.98)
  scene.camera.location=(position[0],-position[2],position[1]);aim=Vector((target[0],-target[2],target[1]));scene.camera.rotation_euler=(aim-scene.camera.location).to_track_quat('-Z','Y').to_euler();scene.camera.data.sensor_fit='VERTICAL';scene.camera.data.sensor_height=24;scene.camera.data.lens=24/(2*math.tan(math.radians(63)/2))
 for identifier in hidden:
  for child in bpy.data.objects[identifier].children_recursive:child.visible_camera=camera!='overview'
 scene.render.filepath=str(out/(camera+'-cycles.png'));started=time.time();bpy.ops.render.render(write_still=True);report.append({'camera':camera,'positionBlender':list(scene.camera.location),'rotationBlenderEuler':list(scene.camera.rotation_euler),'seconds':round(time.time()-started,2),'samples':48,'uncalibrated':True})
(out/'cycles-report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
