"""Localized V6 correction from the immutable V5 editable source. No bake."""
import bpy,json,math,ast,hashlib,sys
import numpy as np
from pathlib import Path
from mathutils import Vector,Quaternion,Matrix
ROOT=Path(__file__).resolve().parent.parent
DATA=json.loads((ROOT/'modeling/v6-prepared-scene.json').read_text(encoding='utf8'));CFG=json.loads((ROOT/'modeling/v6-layout.json').read_text(encoding='utf8'))
SRC=ROOT/'assets/source/v6';RUN=ROOT/'assets/runtime/v6'
for d in [SRC,RUN]:d.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'assets/source/v5/room-v5.blend'))
# Reuse the existing metric/Y-up primitive constructors, without executing its old full build.
helpers={'convert','attach','mat','assign','box','rod','sphere','surface','curve'}
tree=ast.parse((ROOT/'modeling/build_room.py').read_text(encoding='utf8'))
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in helpers],type_ignores=[]),'existing-metric-primitives','exec'))
original_curve=curve
def curve(*args,**kwargs):
 ob=original_curve(*args,**kwargs);ob.data.resolution_u=4;ob.data.bevel_resolution=1;return ob
materials={m.name.removeprefix('material.'):m for m in bpy.data.materials};collection=None;active_root=None
def new_material(key):
 record=next(m for m in DATA['materials'] if m['id']==key);m=bpy.data.materials.new(key);m.use_nodes=True;bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*record['baseColorLinear']['value'],1);bs.inputs['Roughness'].default_value=record['roughness']['value'];materials[key]=m;return m
for key in CFG['materials'].values():new_material(key)
def activate(identifier):
 global active_root,collection
 active_root=bpy.data.objects[identifier];collection=active_root.users_collection[0]
def clear_children():
 for ob in list(active_root.children_recursive):bpy.data.objects.remove(ob,do_unlink=True)
def beam(name,a,b,width=.03,depth=.03,material='black-plastic'):
 av,bv=Vector(convert(a)),Vector(convert(b));delta=bv-av;center=tuple((Vector(a)+Vector(b))/2);ob=box(name,(width,delta.length,depth),center,material,.003);ob.rotation_mode='QUATERNION';ob.rotation_quaternion=delta.to_track_quat('Z','Y');return ob
def recolor(root,old,new):
 for ob in root.children_recursive:
  if ob.type in {'MESH','CURVE','FONT'}:
   for slot in ob.material_slots:
    if slot.material and slot.material.name in old:slot.material=materials[new]

# Keep display housing, active screen, label and stable root. Remove only the false pedestal.
activate('object.monitor')
for ob in list(active_root.children_recursive):
 if ob.name.startswith(('Monitor stand base','Monitor stand neck')):bpy.data.objects.remove(ob,do_unlink=True)
arm=CFG['materials']['arm'];cy=CFG['armClampSurfaceY'];clamp=(-.19,cy,-.165)
box('AM400G clamp top plate',(.075,.014,.070),(clamp[0],cy+.007,clamp[2]),'black-plastic',.005)
box('AM400G rear clamp jaw',(.062,.080,.012),(clamp[0],cy-.028,clamp[2]-.038),'black-paint',.004)
box('AM400G lower clamp pad',(.060,.012,.050),(clamp[0],cy-.034,clamp[2]-.012),'black-plastic',.004)
rod('AM400G threaded screw',(clamp[0],cy-.083,clamp[2]-.012),(clamp[0],cy-.040,clamp[2]-.012),.005,'dark-metal',16)
rod('AM400G clamp handle',(clamp[0]-.025,cy-.078,clamp[2]-.012),(clamp[0]+.025,cy-.078,clamp[2]-.012),.006,'black-plastic',16)
base=(-.19,.045,-.165);elbow=(-.145,.200,-.130);wrist=(0,.2775,-.046)
beam('AM400G lower articulated shell',base,elbow,.044,.038,arm);beam('AM400G upper spring housing',elbow,wrist,.055,.043,arm)
beam('AM400G spring lower channel',(-.174,.069,-.157),(-.132,.184,-.139),.018,.018,'black-plastic')
for i,p in enumerate([base,elbow,wrist]):rod('AM400G pivot '+str(i),(p[0]-.028,p[1],p[2]),(p[0]+.028,p[1],p[2]),.024,'black-plastic',24)
box('AM400G VESA plate',(.118,.118,.008),(0,.2775,-.039),'black-paint',.007)
for x in [-.05,.05]:
 for y in [.2275,.3275]:rod('VESA bolt',(x,y,-.044),(x,y,-.033),.004,'dark-metal',12)
curve('AM400G cable loop',[(-.19,.015,-.188),(-.17,.16,-.157),(-.08,.222,-.101),(0,.270,-.047)],.003,'rubber')

# Fine woven alpha material retains real openings without tens of thousands of coarse square beams.
meshmat=materials[CFG['materials']['mesh']];bs=meshmat.node_tree.nodes.get('Principled BSDF')
pixels=[]
for y in range(128):
 for x in range(128):
  thread=(x%32<10 or y%32<10);shade=(52+3*math.sin((x+y)*.8))/255;pixels.extend([shade,shade*1.02,shade*1.035,1 if thread else 0])
sys.path.insert(0,str(ROOT/'modeling'))
from lightmap_encoding import png
png(SRC/'dexley-weave.png',np.round(np.array(pixels).reshape(128,128,4)*255).astype(np.uint8))
image=bpy.data.images.load(str(SRC/'dexley-weave.png'),check_existing=False);image.colorspace_settings.name='sRGB';image.pack()
tex=meshmat.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image;meshmat.node_tree.links.new(tex.outputs['Color'],bs.inputs['Base Color']);meshmat.node_tree.links.new(tex.outputs['Alpha'],bs.inputs['Alpha']);meshmat.surface_render_method='DITHERED';meshmat.use_backface_culling=False
activate('object.chair');clear_children();mesh=CFG['materials']['mesh']
rod('Dexley gas lift',(0,.095,0),(0,.445,0),.026,'dark-metal',24);rod('Dexley lift shroud',(0,.12,0),(0,.28,0),.037,'black-plastic',24)
for i in range(5):
 a=i*math.tau/5;tip=(math.sin(a)*.34,.065,math.cos(a)*.34);beam('Dexley tapered spoke',(0,.135,0),tip,.035,.025)
 rod('Dexley caster fork',(tip[0],.03,tip[2]),tip,.009,'black-paint',12)
 for side in [-1,1]:rod('Dexley twin caster',(tip[0]+side*.010,.031,tip[2]),(tip[0]+side*.026,.031,tip[2]),.028,'rubber',18)
box('Dexley tilt mechanism',(.22,.055,.24),(0,.425,-.015),'black-plastic',.01)
rod('Dexley tension dial',(.10,.41,.04),(.15,.41,.04),.027,'black-plastic',20)
def patch(name,nx,ny,point):
 verts=[];faces=[];uv=[]
 for j in range(ny+1):
  for i in range(nx+1):u=i/nx;v=j/ny;verts.append(point(u,v));uv.append((u*75,v*85))
 for j in range(ny):
  for i in range(nx):
   a=j*(nx+1)+i;face=(a,a+1,a+nx+2,a+nx+1);faces.append(tuple(reversed(face)) if 'seat' in name else face)
 return surface(name,verts,faces,mesh,uv)
def seat(u,v):return((u-.5)*.5105*(.93+.07*math.sin(v*math.pi)),.493-.019*math.sin(u*math.pi)*math.sin(v*math.pi)-.014*v**5,(v-.5)*.4648+.018)
patch('Dexley open woven seat',32,28,seat)
outline=[seat(i/16,0) for i in range(17)]+[seat(1,i/16) for i in range(1,17)]+[seat(1-i/16,1) for i in range(1,17)]+[seat(0,1-i/16) for i in range(1,17)]
curve('Dexley rounded seat rim',outline+[outline[0]],.014,'black-plastic')
def back(u,v):
 x=(u-.5)*.486*(.88+.12*math.sin(v*math.pi*.8));return(x,.565+v*.50,-.245-.025*v+.075*(x/.243)**2+.05*math.exp(-((v-.22)/.23)**2))
patch('Dexley curved woven back',30,34,back)
outline=[back(i/16,0) for i in range(17)]+[back(1,i/16) for i in range(1,17)]+[back(1-i/16,1) for i in range(1,17)]+[back(0,1-i/16) for i in range(1,17)]
curve('Dexley moulded back rim',outline+[outline[0]],.013,'black-plastic')
for sign in [-1,1]:
 curve('Dexley rear Y brace',[(0,.455,-.14),(sign*.08,.68,-.282),(sign*.18,.96,-.275)],.014,'black-plastic')
 beam('Dexley arm upright',(sign*.265,.46,-.035),(sign*.29,.67,-.02),.035,.035)
 box('Dexley adjustable arm pad',(.070,.032,.245),(sign*.29,.69,.045),'black-plastic',.012)
curve('Dexley lumbar support',[(-.15,.665,-.24),(0,.64,-.255),(.15,.665,-.24)],.025,'black-plastic')
beam('Dexley headrest slider',(0,.96,-.295),(0,1.115,-.285),.035,.025)
def head(u,v):return((u-.5)*.30,1.075+v*.108,-.263+.025*((u-.5)*2)**2-.025*v)
patch('Dexley open woven headrest',20,10,head)
outline=[head(i/12,0) for i in range(13)]+[head(1,i/8) for i in range(1,9)]+[head(1-i/12,1) for i in range(1,13)]+[head(0,1-i/8) for i in range(1,9)]
curve('Dexley rounded headrest frame',outline+[outline[0]],.011,'black-plastic')

activate('object.felt-board');recolor(active_root,{'material.black-mesh'},CFG['materials']['felt'])
# White trolley and walls are reused from V5, including original bottom skirting.
activate('object.window-blinds')
for ob in active_root.children_recursive:
 if ob.type=='MESH' and ob.name.startswith('Window sill'):
  for slot in ob.material_slots:slot.material=materials[CFG['materials']['trim']]
# Recolor only the existing narrow sill, at its original height. No apron or extra mouldings.

collection=bpy.data.collections.new('object.footstool');bpy.context.scene.collection.children.link(collection);active_root=bpy.data.objects.new('object.footstool',None);collection.objects.link(active_root)
pad=CFG['materials']['pad'];box('Footstool padded ivory top',(.38,.070,.30),(0,.315,0),pad,.022)
for x in [-.16,.16]:
 for z in [-.12,.12]:
  # Splayed square legs have flat-cut feet on Y=0, rather than tilted cube end caps.
  vertices=[(cx+dx,y,cz+dz) for cx,y,cz,half in [(x,0,z,.017),(x*.82,.285,z*.78,.0155)] for dx,dz in [(-half,-half),(half,-half),(half,half),(-half,half)]]
  ob=surface('Footstool flat-cut splayed leg',vertices,[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],'black-paint')
  for face in ob.data.polygons:face.use_smooth=False
  bevel=ob.modifiers.new('Small wood edge radius','BEVEL');bevel.width=.0015;bevel.segments=2
for x in [-.133,.133]:
 box('Footstool upper side apron',(.026,.055,.238),(x,.264,0),'black-paint',.003)
 box('Footstool side cross rail',(.029,.030,.242),(x*.99,.130,0),'black-paint',.002)
for z in [-.103,.103]:box('Footstool front apron',(.288,.055,.026),(0,.264,z),'black-paint',.003)
def place(ob,pose):
 ob.location=convert(pose['positionM']);q=pose['quaternionXyzw'];basis=Quaternion((math.sqrt(.5),math.sqrt(.5),0,0));ob.rotation_mode='QUATERNION';ob.rotation_quaternion=basis@Quaternion((q[3],q[0],q[1],q[2]))@basis.conjugated()
for record in DATA['objects']:place(bpy.data.objects[record['id']],record['pose']['value'])
manifest={'version':'v6','objects':[]}
for identifier in CFG['changedMeshes']:
 root=bpy.data.objects[identifier];coll=root.users_collection[0];saved=root.matrix_world.copy();root.matrix_world=Matrix.Identity(4);bpy.context.view_layer.update();key=identifier.removeprefix('object.');source=SRC/(key+'.blend')
 bpy.data.libraries.write(str(source),{coll},fake_user=True,compress=True)
 bpy.ops.object.select_all(action='DESELECT');parts=[];depsgraph=bpy.context.evaluated_depsgraph_get()
 for original in root.children_recursive:
  if original.type not in {'MESH','CURVE','FONT'}:continue
  meshdata=bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph),depsgraph=depsgraph)
  # Evaluated Mesh datablocks do not reliably carry OBJECT-linked overrides.
  # Resolve the actual per-object slots before joining the runtime derivative.
  resolved=[slot.material for slot in original.material_slots];meshdata.materials.clear()
  for material in resolved:meshdata.materials.append(material)
  ob=bpy.data.objects.new('runtime.'+original.name,meshdata);bpy.context.scene.collection.objects.link(ob);ob.matrix_world=root.matrix_world.inverted()@original.matrix_world;ob.select_set(True);parts.append(ob)
 bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();runtime=bpy.context.object;runtime.name=identifier+'.mesh';runtime['entityId']=identifier;bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
 output=RUN/(key+'.glb');bpy.ops.export_scene.gltf(filepath=str(output),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
 manifest['objects'].append({'id':identifier,'source':source.relative_to(ROOT).as_posix(),'runtime':output.relative_to(ROOT).as_posix()});bpy.data.objects.remove(runtime,do_unlink=True);root.matrix_world=saved
bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(SRC/'room-v6.blend'))
(ROOT/'modeling/v6-build-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf8')
print('V6_LOCAL_PATCH_COMPLETE',flush=True)
