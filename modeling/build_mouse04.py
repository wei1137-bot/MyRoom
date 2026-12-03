"""Photo-constrained MX Master 3S shell; replace only the mouse in delivered V6."""
import bpy,json,ast,math
from pathlib import Path
from mathutils import Matrix,Vector
from mathutils.bvhtree import BVHTree
ROOT=Path(__file__).resolve().parent.parent
CFG=json.loads((ROOT/'modeling/mouse04-layout.json').read_text(encoding='utf8'));DATA=json.loads((ROOT/'modeling/mouse04-prepared.json').read_text(encoding='utf8'))
SRC=ROOT/'assets/source/v6/mouse04';RUN=ROOT/'assets/runtime/v6/mouse04'
for directory in [SRC,RUN]:directory.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(ROOT/CFG['source']))
tree=ast.parse((ROOT/'modeling/build_room.py').read_text(encoding='utf8'))
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,ast.FunctionDef)and n.name in {'convert','attach','mat','assign','box','rod','sphere','surface'}],type_ignores=[]),'existing-metric-primitives','exec'))
materials={m.name.removeprefix('material.'):m for m in bpy.data.materials};active_root=bpy.data.objects['object.mouse'];collection=active_root.users_collection[0];saved=active_root.matrix_world.copy();active_root.matrix_world=Matrix.Identity(4);bpy.context.view_layer.update()
for child in list(active_root.children_recursive):bpy.data.objects.remove(child,do_unlink=True)
for key,identifier in CFG['materials'].items():
 record=next(m for m in DATA['materials']if m['id']==identifier);m=bpy.data.materials.new(identifier);m.use_nodes=True;bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*record['baseColorLinear']['value'],1);bs.inputs['Roughness'].default_value=record['roughness']['value'];bs.inputs['Metallic'].default_value=record['metalness']['value'];materials[key]=m
def path(name,points,radius,material,closed=False):
 cu=bpy.data.curves.new(name,'CURVE');cu.dimensions='3D';cu.bevel_depth=radius;cu.bevel_resolution=1;sp=cu.splines.new('POLY');sp.points.add(len(points)-1)
 for p,co in zip(sp.points,points):p.co=(*convert(co),1)
 sp.use_cyclic_u=closed;ob=bpy.data.objects.new(name,cu);attach(ob);assign(ob,material);return ob
power=lambda v,p:math.copysign(abs(v)**p,v)
# Broad sculpted sidewalls and a left-biased, rearward high palm, rather than a symmetric ellipsoid.
n=72;rings=24;vertices=[];faces=[]
for j in range(rings+1):
 lat=math.pi*j/rings;t=(1+math.cos(lat))/2;y=.004+.047*t;s=math.sin(lat)**.65
 for i in range(n+1):
  a=math.tau*i/n;cx=.008-.016*t*t;cz=-.003+.014*t*t
  x=cx+.035*s*power(math.cos(a),.68)*(1-.08*max(0,-math.sin(a)));z=cz+.064*s*power(math.sin(a),.68)*(1-.10*t)
  vertices.append((x,y,z))
for j in range(rings):
 for i in range(n):a=j*(n+1)+i;faces.append((a,a+1,a+n+2,a+n+1))
body=surface('MX3S sculpted right handed palm and side grip',vertices,faces,'grip')
# Join the palm, flat underside and thumb transition into a single continuous molded shell.
def closed_loft(name,sections,material):
 verts=[p for section in sections for p in section];faces=[];n=len(sections[0])
 for j in range(len(sections)-1):
  for i in range(n):a=j*n+i;b=j*n+(i+1)%n;faces.append((a,b,b+n,a+n))
 faces.extend([tuple(reversed(range(n))),tuple((len(sections)-1)*n+i for i in range(n))]);return surface(name,verts,faces,material)
base_sections=[]
for y,s in [(-.001,.94),(.003,1),(.007,.96)]:
 base_sections.append(list(reversed([(.006+.032*s*power(math.cos(a),.72),y,-.001+.055*s*power(math.sin(a),.72))for a in [math.tau*i/72 for i in range(72)]])))
base=closed_loft('MX3S rounded footprint flat underside',base_sections,'grip')
saddle_sections=[]
for j in range(25):
 t=j/24;s=math.sin(math.pi*t)**.65;z=-.023+.078*t;inner=.003-.021*s;outer=.003-.052*s
 saddle_sections.append([(inner,.004+.033*s,z),(inner-.008*s,.004+.022*s,z),(outer+.010*s,.004+.009*s,z),(outer,.004+.003*s,z),(outer+.003*s,.0005,z),(inner+.007*s,.0005,z)])
bridge=closed_loft('MX3S continuous sloped thumb saddle and rest',saddle_sections,'grip')
bpy.ops.object.select_all(action='DESELECT')
for ob in [body,base,bridge]:ob.select_set(True)
bpy.context.view_layer.objects.active=body;bpy.ops.object.convert(target='MESH');bpy.ops.object.join();body=bpy.context.object
remesh=body.modifiers.new('Local molded shell union','REMESH');remesh.mode='VOXEL';remesh.voxel_size=.001;remesh.use_smooth_shade=True;bpy.ops.object.modifier_apply(modifier=remesh.name)
smooth=body.modifiers.new('Molded transitions','SMOOTH');smooth.factor=.65;smooth.iterations=6;bpy.ops.object.modifier_apply(modifier=smooth.name)
decimate=body.modifiers.new('Local shell budget','DECIMATE');decimate.ratio=.10;bpy.ops.object.modifier_apply(modifier=decimate.name)
for p in body.data.polygons:p.use_smooth=True
bvh=BVHTree.FromPolygons([v.co.copy()for v in body.data.vertices],[tuple(p.vertices)for p in body.data.polygons])
def height(x,z):
 hit=bvh.ray_cast(Vector((x,-z,.12)),Vector((0,0,-1)),.2)[0]
 if hit is None:raise ValueError('MX3S surface sample outside shell '+str((x,z)))
 return hit.z
def limits(z):
 hits=[x*.0005 for x in range(-100,101)if bvh.ray_cast(Vector((x*.0005,-z,.12)),Vector((0,0,-1)),.2)[0]is not None]
 return(min(hits)+.0007,max(hits)-.0007)
front=min(v[2]for v in vertices)+.0045
# Click-panel color regions use the shared shell topology, avoiding overlapping paper-thin skins.
body.data.materials.append(materials['shell']);shell_index=len(body.data.materials)-1
body.data.materials.append(materials['trim']);trim_index=len(body.data.materials)-1
for p in body.data.polygons:
 c=p.center
 if p.normal.z>.45 and -c.y<(-.008 if c.x<.003 else .006):p.material_index=shell_index
 elif p.normal.x<-.55 and .021<c.z<.037 and -.032<-c.y<.028:p.material_index=trim_index
def line_on_shell(name,coords,radius=.00018):
 path(name,[(x,height(x,z)+.00035,z)for x,z in coords],radius,'gap')
line_on_shell('MX3S central front button seam',[(.003,front+.006+i*((-.044)-(front+.006))/20)for i in range(21)])
for side,start,end in [('left',(-.021,-.008),(-.004,-.014)),('right',(.010,.001),(.035,.010))]:
 line_on_shell('MX3S '+side+' click panel rear seam',[(start[0]+(end[0]-start[0])*i/24,start[1]+(end[1]-start[1])*i/24)for i in range(25)])
gesture_y=height(-.040,.017)
box('MX3S thumb gesture key',(.0023,.0007,.009),(-.040,gesture_y+.00025,.017),'shell',.001)
def roller(name,center,axis,width,radius):
 av=Vector(axis);u=Vector((0,1,0));v=av.cross(u);c=Vector(center);verts=[];faces=[];segments=128
 for t,profile in [(-.5,1),(-.055,.985),(.055,.985),(.5,1)]:
  for i in range(segments):
   a=math.tau*i/segments;r=radius*profile*(1+.025*math.cos(32*a));p=c+av*(width*t)+(u*math.cos(a)+v*math.sin(a))*r;verts.append(tuple(p))
 for j in range(3):
  for i in range(segments):a=j*segments+i;b=j*segments+(i+1)%segments;faces.append((a,b,b+segments,a+segments))
 faces.append(tuple(reversed(range(segments))));faces.append(tuple(3*segments+i for i in range(segments)));return surface(name,verts,faces,'metal')
wheel_y=height(.003,-.033)-.002
well_vertices=[];well_faces=[]
for j in range(13):
 for i in range(9):
  x=-.004+i*.014/8;z=-.045+j*.024/12;well_vertices.append((x,height(x,z)+.0004,z))
for j in range(12):
 for i in range(8):a=j*9+i;well_faces.append((a+9,a+10,a+1,a))
surface('MX3S conformal recessed main wheel well',well_vertices,well_faces,'gap')
roller('MX3S MagSpeed knurled steel main wheel',(.003,wheel_y,-.033),(1,0,0),.009,.0085)
def left_side(y,z):
 hit=bvh.ray_cast(Vector((-.12,-z,y)),Vector((1,0,0)),.2)[0]
 if hit is None:raise ValueError('No thumb side sample')
 return hit.x
roller('MX3S perpendicular knurled thumb wheel',(left_side(.031,-.009)+.001,.031,-.009),(0,0,1),.022,.0049)
for z in [.010,.025]:box('MX3S side navigation key',(.0023,.003,.011),(left_side(.022,z)-.0005,.022,z),'shell',.001)
mode_y=height(.003,.001)+.001
box('MX3S wheel mode button outline',(.006,.001,.008),(.003,mode_y,.001),'gap',.0015)
box('MX3S wheel mode button',(.0053,.001,.0073),(.003,mode_y+.0005,.001),'shell',.0014)
port_vertices=[];port_faces=[]
for j in range(5):
 for i in range(9):
  x=.0016+i*.0088/8;y=.0106+j*.0028/4;hit=bvh.ray_cast(Vector((x,.12,y)),Vector((0,-1,0)),.2)[0]
  assert hit is not None;port_vertices.append((x,y,-hit.y-.0002))
for j in range(4):
 for i in range(8):a=j*9+i;port_faces.append((a,a+9,a+10,a+1))
surface('MX3S conformal USB C front recess',port_vertices,port_faces,'gap')
# Hidden glide-pad contours are not separately modeled without an underside reference.
cu=bpy.data.curves.new('MX3S logi mark','FONT');cu.body='logi';cu.size=.004;cu.align_x='CENTER';cu.resolution_u=4;cu.extrude=.00001;logo=bpy.data.objects.new('MX3S gray logi mark',cu);attach(logo);logo.location=convert((-.013,height(-.013,-.005)+.00045,-.005));assign(logo,'trim')
normal=bvh.ray_cast(Vector((-.013,.005,.12)),Vector((0,0,-1)),.2)[1];logo.rotation_mode='QUATERNION';logo.rotation_quaternion=normal.to_track_quat('Z','Y')
bpy.context.view_layer.update()
# Match the manufacturer's complete envelope once, without changing the stable mouse root.
depsgraph=bpy.context.evaluated_depsgraph_get();points=[]
for original in active_root.children_recursive:
 if original.type not in {'MESH','CURVE','FONT'}:continue
 mesh=bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph),depsgraph=depsgraph);points.extend([original.matrix_world@v.co for v in mesh.vertices]);bpy.data.meshes.remove(mesh)
lo=Vector(tuple(min(p[i]for p in points)for i in range(3)));hi=Vector(tuple(max(p[i]for p in points)for i in range(3)));target=Vector((CFG['sizeM'][0],CFG['sizeM'][2],CFG['sizeM'][1]));scale=Vector(tuple(target[i]/(hi[i]-lo[i])for i in range(3)));normalizer=bpy.data.objects.new('MX3S nominal envelope normalization',None);collection.objects.link(normalizer);normalizer.parent=active_root
children=[ob for ob in active_root.children if ob!=normalizer]
for ob in children:ob.parent=normalizer
normalizer.scale=scale;normalizer.location=(-(lo.x+hi.x)/2*scale.x,-(lo.y+hi.y)/2*scale.y,CFG['bottomYM']-lo.z*scale.z);bpy.context.view_layer.update()
bpy.data.libraries.write(str(SRC/'mouse.blend'),{collection},fake_user=True,compress=True)
bpy.ops.object.select_all(action='DESELECT');parts=[];depsgraph=bpy.context.evaluated_depsgraph_get()
for original in active_root.children_recursive:
 if original.type not in {'MESH','CURVE','FONT'}:continue
 mesh=bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph),depsgraph=depsgraph);resolved=[s.material for s in original.material_slots];mesh.materials.clear()
 for m in resolved:mesh.materials.append(m)
 ob=bpy.data.objects.new('runtime.'+original.name,mesh);bpy.context.scene.collection.objects.link(ob);ob.matrix_world=original.matrix_world;ob.select_set(True);parts.append(ob)
bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();runtime=bpy.context.object;runtime.name='object.mouse.mesh';runtime['entityId']='object.mouse';bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
bpy.ops.export_scene.gltf(filepath=str(RUN/'mouse.glb'),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
bpy.data.objects.remove(runtime,do_unlink=True);active_root.matrix_world=saved;bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(SRC/'room-v6-mouse04.blend'))
print('MOUSE04_COMPLETE',flush=True)
