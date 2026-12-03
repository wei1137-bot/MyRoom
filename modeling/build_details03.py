"""Localized chair and door fixes from delivered V6 sill02; no lighting bake."""
import bpy,json,ast,math
from pathlib import Path
from mathutils import Matrix,Vector
ROOT=Path(__file__).resolve().parent.parent
CFG=json.loads((ROOT/'modeling/details03-layout.json').read_text(encoding='utf8'))
DATA=json.loads((ROOT/'modeling/details03-prepared.json').read_text(encoding='utf8'))
SRC=ROOT/'assets/source/v6/details03';RUN=ROOT/'assets/runtime/v6/details03'
for directory in [SRC,RUN]:directory.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(ROOT/CFG['source']))
tree=ast.parse((ROOT/'modeling/build_room.py').read_text(encoding='utf8'))
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,ast.FunctionDef)and n.name in {'convert','attach','mat','assign','box','rod','sphere','surface'}],type_ignores=[]),'existing-metric-primitives','exec'))
materials={m.name.removeprefix('material.'):m for m in bpy.data.materials};active_root=None;collection=None
def activate(identifier):
 global active_root,collection
 active_root=bpy.data.objects[identifier];collection=active_root.users_collection[0]
def loop(name,points,radius,material):
 cu=bpy.data.curves.new(name,'CURVE');cu.dimensions='3D';cu.bevel_depth=radius;cu.bevel_resolution=2
 sp=cu.splines.new('POLY');sp.points.add(len(points)-1)
 for p,co in zip(sp.points,points):p.co=(*convert(co),1)
 sp.use_cyclic_u=True;ob=bpy.data.objects.new(name,cu);attach(ob);assign(ob,material);return ob

# Duplicate endpoints on open AUTO Beziers produced long return handles down the left edge.
# Rebuild only the three existing perimeters as actual cyclic paths, retaining all supports.
activate('object.chair')
for ob in active_root.children_recursive:
 if ob.name.startswith(('Dexley moulded back rim','Dexley rounded headrest frame','Dexley rounded seat rim')):
  original=ob.data;spline=original.splines[0];points=[p.co.copy()for p in spline.bezier_points]
  if (points[0]-points[-1]).length<1e-6:points.pop()
  cu=bpy.data.curves.new(original.name+' cyclic fix','CURVE');cu.dimensions='3D';cu.bevel_depth=original.bevel_depth;cu.bevel_resolution=2
  sp=cu.splines.new('POLY');sp.points.add(len(points)-1)
  for p,co in zip(sp.points,points):p.co=(*co,1)
  sp.use_cyclic_u=True
  for m in original.materials:cu.materials.append(m)
  ob.data=cu

# Photo-backed dark fabric visitor chair: padded seat/back, central lift and wheeled base.
activate('object.piano-chair')
for ob in list(active_root.children_recursive):bpy.data.objects.remove(ob,do_unlink=True)
fabric=bpy.data.materials['material.fabric-gray'].copy();fabric.name=CFG['fabricMaterial']
record=next(m for m in DATA['materials']if m['id']==fabric.name);bs=fabric.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*record['baseColorLinear']['value'],1);bs.inputs['Roughness'].default_value=.96;bs.inputs['Sheen Weight'].default_value=.3
materials['photo-fabric']=fabric
verts=[];uv=[];faces=[];n=64;rings=24
power=lambda a,p:math.copysign(abs(a)**p,a)
for j in range(rings+1):
 lat=math.pi*j/rings;s=math.sin(lat)**.72
 for i in range(n+1):
  theta=math.tau*i/n;x=.235*s*power(math.cos(theta),.68);z=.222*s*power(math.sin(theta),.68)
  y=.458+.035*math.cos(lat)-.008*(z/.222)+.003*math.cos(theta*2)*math.sin(lat)**2
  verts.append((x,y,z));uv.append((i/n,j/rings))
for j in range(rings):
 for i in range(n):a=j*(n+1)+i;faces.append((a,a+1,a+n+2,a+n+1))
surface('Fabric chair shaped padded seat',verts,faces,'photo-fabric',uv)
loop('Fabric chair seat perimeter seam',[(.234*power(math.cos(a),.68),.457-.008*power(math.sin(a),.68),.221*power(math.sin(a),.68))for a in [math.tau*i/128 for i in range(128)]],.0012,'photo-fabric')
nx,ny=32,28;vertices=[];uv=[];faces=[]
def back(u,v,front=True):
 x=(u-.5)*2*(.218-.015*abs(2*v-1)**8);y=.533+v*.326+(1-2*v)*.022*abs(2*u-1)**10
 z=-.178-.075*v+.057*((u-.5)*2)**2
 pad=.017+.009*math.sin(u*math.pi)*math.sin(v*math.pi)
 return(x,y,z+(pad if front else -pad))
for front in [True,False]:
 for j in range(ny+1):
  for i in range(nx+1):vertices.append(back(i/nx,j/ny,front));uv.append((i/nx,j/ny))
count=(nx+1)*(ny+1)
for j in range(ny):
 for i in range(nx):
  a=j*(nx+1)+i;face=(a,a+1,a+nx+2,a+nx+1);faces.append(face);faces.append(tuple(v+count for v in reversed(face)))
border=list(range(nx+1))+[j*(nx+1)+nx for j in range(1,ny+1)]+[ny*(nx+1)+i for i in range(nx-1,-1,-1)]+[j*(nx+1)for j in range(ny-1,0,-1)]
for i,a in enumerate(border):b=border[(i+1)%len(border)];faces.append((a,b,b+count,a+count))
surface('Fabric chair thick curved upholstered back',vertices,faces,'photo-fabric',uv)
loop('Fabric chair back subtle stitched edge',[back(i/nx,0)for i in range(nx+1)]+[back(1,j/ny)for j in range(1,ny+1)]+[back(i/nx,1)for i in range(nx-1,-1,-1)]+[back(0,j/ny)for j in range(ny-1,0,-1)],.0012,'photo-fabric')
box('Fabric chair underseat support',(.20,.045,.21),(0,.412,-.025),'black-plastic',.012)
rod('Fabric chair lift cylinder',(0,.10,0),(0,.422,0),.022,'dark-metal',24)
rod('Fabric chair cylinder cover',(0,.105,0),(0,.24,0),.031,'black-plastic',24)
for sign in [-1,1]:rod('Fabric chair back mounting bracket',(sign*.12,.415,-.12),(sign*.13,.557,-.18),.012,'black-paint',16)
for i in range(5):
 a=math.tau*i/5;tip=Vector((math.sin(a)*.267,.056,math.cos(a)*.267));rod('Fabric chair five star spoke',(0,.127,0),tuple(tip),.014,'black-paint',20)
 rod('Fabric chair swivel caster stem',(tip.x,.025,tip.z),tuple(tip),.008,'dark-metal',12)
 tangent=Vector((math.cos(a),0,-math.sin(a)))
 for sign in [-1,1]:
  c=Vector((tip.x,.027,tip.z))+tangent*(sign*.014)
  rod('Fabric chair twin caster',tuple(c-tangent*.006),tuple(c+tangent*.006),.026,'rubber',24)

# The original leaf stops at 2.04m but the opening continues to 2.13m.
# Fill the missing structural top jamb through the wall depth, behind existing casing.
for identifier in ['object.door-entry','object.door-closet']:
 activate(identifier);leaf=next(ob for ob in active_root.children_recursive if ob.name.startswith('Door leaf'))
 width=leaf.dimensions.x
 box('Solid black upper door jamb',(width+.044,.096,.115),(0,2.087,0),'black-paint',.001)

diagnostic={}
for identifier in CFG['changed']:
 root=bpy.data.objects[identifier];saved=root.matrix_world.copy();root.matrix_world=Matrix.Identity(4);bpy.context.view_layer.update();key=identifier.removeprefix('object.')
 bpy.data.libraries.write(str(SRC/(key+'.blend')),{root.users_collection[0]},fake_user=True,compress=True)
 bpy.ops.object.select_all(action='DESELECT');parts=[];depsgraph=bpy.context.evaluated_depsgraph_get();diagnostic[identifier]=[]
 for original in root.children_recursive:
  if original.type not in {'MESH','CURVE','FONT'}:continue
  mesh=bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph),depsgraph=depsgraph);resolved=[s.material for s in original.material_slots];mesh.materials.clear()
  for m in resolved:mesh.materials.append(m)
  ob=bpy.data.objects.new('runtime.'+original.name,mesh);bpy.context.scene.collection.objects.link(ob);ob.matrix_world=original.matrix_world;ob.select_set(True);parts.append(ob)
  pts=[ob.matrix_world@v.co for v in mesh.vertices]
  diagnostic[identifier].append({'name':original.name,'minY':min(p.z for p in pts),'maxY':max(p.z for p in pts)})
 bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();runtime=bpy.context.object;runtime.name=identifier+'.mesh';runtime['entityId']=identifier;bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
 bpy.ops.export_scene.gltf(filepath=str(RUN/(key+'.glb')),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
 bpy.data.objects.remove(runtime,do_unlink=True);root.matrix_world=saved
bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(SRC/'room-v6-details03.blend'))
(ROOT/'artifacts/v6-details03/source-parts.json').write_text(json.dumps(diagnostic,indent=2)+'\n')
print('DETAILS03_COMPLETE',flush=True)
