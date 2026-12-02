"""Local V5 patch: outward blinds, laptop geometry, desktop supports and lowered piano stand."""
import bpy,json,math
from pathlib import Path
from mathutils import Quaternion,Vector,Matrix
ROOT=Path(__file__).resolve().parent.parent
DATA=json.loads((ROOT/'modeling/v5-prepared-scene.json').read_text(encoding='utf8'))
SRC=ROOT/'assets/source/v5';RUN=ROOT/'assets/runtime/v5'
SRC.mkdir(parents=True,exist_ok=True);RUN.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'assets/source/v4/room-v4.blend'))
def convert(v):return(v[0],-v[2],v[1])
def place(ob,pose):
 ob.location=convert(pose['positionM']);q=pose['quaternionXyzw'];ob.rotation_mode='QUATERNION';basis=Quaternion((math.sqrt(.5),math.sqrt(.5),0,0));ob.rotation_quaternion=basis@Quaternion((q[3],q[0],q[1],q[2]))@basis.conjugated()
LAYOUT=json.loads((ROOT/'modeling/v5-layout.json').read_text(encoding='utf8'))
for record in DATA['objects']:place(bpy.data.objects[record['id']],record['pose']['value'])
blind_parts=[]
for ob in bpy.data.objects['object.window-blinds'].children_recursive:
 if ob.name.startswith(('White headrail','Blind slat','Ladder tape','Blind pull cord')):
  ob.location.y+=.20;blind_parts.append(ob.name)
assert len([n for n in blind_parts if n.startswith('Blind slat')])==32
# Scale only editable unconfirmed support geometry; piano and Sony cabinets retain nominal dimensions.
for identifier,factors in [('object.speaker-stand-south',(1,1,.20/.13)),('object.speaker-stand-north',(1,1,.20/.13)),('object.piano-stand',(1,1,LAYOUT['pianoBaseM']/.69)),('object.computer-keyboard',(.36/.34,.13/.125,1))]:
 root=bpy.data.objects[identifier];scale=Matrix.Diagonal((*factors,1))
 for ob in list(root.children):
  if ob.type=='MESH':
   ob.data=ob.data.copy();ob.data.transform(ob.matrix_local.inverted()@scale@ob.matrix_local)
root=bpy.data.objects['object.laptop'];sw=LAYOUT['laptopScreen']['widthM'];sh=LAYOUT['laptopScreen']['heightM']/math.sqrt(1+.28**2);zb=-.104
for ob in root.children_recursive:
 if ob.name.startswith('Laptop lower chassis'):
  ob.dimensions=(.354,.251,.023);ob.location.z=.0115
 elif ob.name.startswith('Laptop key'):ob.location.z+=.005
 elif ob.name.startswith('Touchpad'):ob.location.z+=.005
 elif ob.name.startswith('Laptop active display'):
  points=[(-sw/2,.036,zb+.002),(sw/2,.036,zb+.002),(sw/2,.036+sh,zb-sh*.28+.002),(-sw/2,.036+sh,zb-sh*.28+.002)]
  for vertex,point in zip(ob.data.vertices,points):vertex.co=convert(point)
 elif ob.name.startswith('Laptop screen housing'):
  w=.354;top=.036+sh+.008
  points=[(-w/2,.025,zb),(w/2,.025,zb),(w/2,top,zb-(top-.036)*.28),(-w/2,top,zb-(top-.036)*.28)]
  for vertex,point in zip(ob.data.vertices,points):vertex.co=convert(point)
bpy.context.view_layer.update()
manifest={'version':'v5','baseScene':'assets/source/v4/room-v4.blend','blindMovedParts':blind_parts,'objects':[]}
for identifier in LAYOUT['changedMeshes']:
 root=bpy.data.objects[identifier];collection=root.users_collection[0];saved=root.matrix_world.copy();root.matrix_world=Matrix.Identity(4);bpy.context.view_layer.update()
 key=identifier.removeprefix('object.');source=SRC/(key+'.blend');bpy.data.libraries.write(str(source),{collection},fake_user=True,compress=True)
 bpy.ops.object.select_all(action='DESELECT');temporary=[];depsgraph=bpy.context.evaluated_depsgraph_get()
 for original in list(root.children_recursive):
  if original.type not in {'MESH','CURVE','FONT'}:continue
  mesh=bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph),depsgraph=depsgraph);ob=bpy.data.objects.new('runtime.'+original.name,mesh);bpy.context.scene.collection.objects.link(ob);ob.matrix_world=original.matrix_local.copy();ob.select_set(True);temporary.append(ob)
 bpy.context.view_layer.objects.active=temporary[0];bpy.ops.object.join();runtime=bpy.context.object;runtime.name=identifier+'.mesh';runtime['entityId']=identifier;bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
 path=RUN/(key+'.glb');bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
 manifest['objects'].append({'id':identifier,'source':source.relative_to(ROOT).as_posix(),'runtime':path.relative_to(ROOT).as_posix()});bpy.data.objects.remove(runtime,do_unlink=True);root.matrix_world=saved
for record in DATA['lights']:
 ob=bpy.data.objects.get(record['id']);pose=record['pose']['value']
 if not ob or not pose:continue
 ob.location=convert(pose['positionM']);q=pose['quaternionXyzw'];direction=Quaternion((q[3],q[0],q[1],q[2]))@Vector((0,0,-1));ob.rotation_mode='QUATERNION';ob.rotation_quaternion=Vector(convert(direction)).to_track_quat('-Z','Y')
for ob in bpy.data.objects:
 ob.hide_render=False
 if hasattr(ob,'visible_camera'):ob.visible_camera=True
bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(SRC/'room-v5.blend'))
(ROOT/'modeling/v5-build-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf8')
print('V5_PATCH_COMPLETE',json.dumps(manifest),flush=True)
