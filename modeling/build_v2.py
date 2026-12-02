"""Local V2 patch: reuse V1 source, build only the bookcase and corrected trolley."""
import bpy,json,math,time
from pathlib import Path
from mathutils import Quaternion,Vector
ROOT=Path(__file__).resolve().parent.parent
PATCH=json.loads((ROOT/'modeling/v2-patch.json').read_text(encoding='utf8'))
SCENE=json.loads((ROOT/'modeling/v2-prepared-scene.json').read_text(encoding='utf8'))
SRC=ROOT/'assets/source/v2';RUN=ROOT/'assets/runtime/v2'
SRC.mkdir(parents=True,exist_ok=True);RUN.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'assets/source/v1/room-v1.blend'))
def convert(v):return(v[0],-v[2],v[1])
def place(ob,pose):
    ob.location=convert(pose['positionM']);q=pose['quaternionXyzw'];ob.rotation_mode='QUATERNION'
    basis=Quaternion((math.sqrt(.5),math.sqrt(.5),0,0))
    ob.rotation_quaternion=basis@Quaternion((q[3],q[0],q[1],q[2]))@basis.conjugated()
for record in SCENE['objects']:
    ob=bpy.data.objects.get(record['id'])
    if ob:place(ob,record['pose']['value'])
old=bpy.data.objects['object.trolley']
for ob in list(old.children_recursive)+[old]:bpy.data.objects.remove(ob,do_unlink=True)
material=bpy.data.materials['material.white-metal']
foil=material.copy();foil.name='material.white-foil'
bs=foil.node_tree.nodes.get('Principled BSDF');bs.inputs['Metallic'].default_value=0;bs.inputs['Roughness'].default_value=.65
manifest={'version':'v2','baseScene':'assets/source/v1/room-v1.blend','objects':[]}
collection=None;root=None
def attach(ob,mat):
    for c in list(ob.users_collection):c.objects.unlink(ob)
    collection.objects.link(ob);ob.parent=root;ob.data.materials.append(mat);return ob
def box(name,size,center,mat,bevel=.001):
    bpy.ops.mesh.primitive_cube_add(size=1,location=convert(center));ob=bpy.context.object;ob.name=name
    ob.dimensions=(size[0],size[2],size[1]);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        m=ob.modifiers.new('Editable edge bevel','BEVEL');m.width=bevel;m.segments=3
        ob.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
    return attach(ob,mat)
def rod(name,a,b,radius,mat,vertices=12):
    a,b=Vector(convert(a)),Vector(convert(b));direction=b-a
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=radius,depth=direction.length,location=(a+b)/2)
    ob=bpy.context.object;ob.name=name;ob.rotation_mode='QUATERNION';ob.rotation_quaternion=direction.to_track_quat('Z','Y')
    for p in ob.data.polygons:p.use_smooth=True
    return attach(ob,mat)
def line(name,points,radius,mat):
    curve=bpy.data.curves.new(name,'CURVE');curve.dimensions='3D';curve.bevel_depth=radius;curve.bevel_resolution=3
    spline=curve.splines.new('POLY');spline.points.add(len(points)-1)
    for p,v in zip(spline.points,points):p.co=(*convert(v),1)
    ob=bpy.data.objects.new(name,curve);collection.objects.link(ob);ob.parent=root;curve.materials.append(mat);return ob
for identifier in ['object.white-cabinet-near','object.trolley']:
    record=next(o for o in SCENE['objects'] if o['id']==identifier)
    collection=bpy.data.collections.new(identifier+'.v2');bpy.context.scene.collection.children.link(collection)
    root=bpy.data.objects.new(identifier,None);collection.objects.link(root);root['entityId']=identifier;root['units']='m';root['modelingStatus']='draft'
    w,h,d=record['dimensionsM']['value']
    if identifier=='object.white-cabinet-near':
        t=.016
        for x in [-w/2+t/2,w/2-t/2]:box('Paper foil side panel',(t,h,d),(x,h/2,0),foil)
        box('Paper foil top panel',(w-2*t,t,d),(0,h-t/2,0),foil)
        for y in [.065,.402]:box('Open bookcase shelf',(w-2*t,t,d-.004),(0,y,0),foil)
        box('White fibreboard back',(w-2*t,h-.065,.003),(0,(h+.065)/2,-d/2+.0015),foil,.0004)
        box('Recessed lower plinth',(w-2*t,.057,.016),(0,.0285,d/2-.035),foil)
    else:
        rubber=bpy.data.materials['material.rubber']
        for y in [.115,.335,h-.065]:
            # Open wire floor, with separately editable rim and mesh wires.
            for j in range(22):
                z=-d*.42+j*d*.84/21;rod('Tray mesh long wire',(-w*.45,y,z),(w*.45,y,z),.00065,material,6)
            for j in range(29):
                x=-w*.45+j*w*.90/28;rod('Tray mesh cross wire',(x,y,-d*.42),(x,y,d*.42),.00065,material,6)
            for z in [-d/2+.008,d/2-.008]:box('Tray long rim',(w,.055,.016),(0,y+.024,z),material,.005)
            for x in [-w/2+.01,w/2-.01]:box('Tray short rim',(.016,.055,d-.02),(x,y+.024,0),material,.005)
        for x in [-w*.40,w*.40]:
            line('Tubular side frame',[(x,.04,-d*.35),(x,h-.04,-d*.35),(x,h-.009,0),(x,h-.04,d*.35),(x,.04,d*.35)],.009,material)
            for z in [-d*.35,d*.35]:
                rod('Caster fork',(x,.02,z),(x,.08,z),.006,material)
                rod('Caster wheel',(x-.009,.025,z),(x+.009,.025,z),.025,rubber,24)
                box('Caster brake',(.014,.007,.022),(x,.05,z+.015),rubber,.002)
    key=identifier.removeprefix('object.');source_path=SRC/(key+'.blend')
    bpy.data.libraries.write(str(source_path),{collection},fake_user=True,compress=True)
    bpy.ops.object.select_all(action='DESELECT');temporary=[];depsgraph=bpy.context.evaluated_depsgraph_get()
    for original in list(collection.objects):
        if original.type not in {'MESH','CURVE'}:continue
        mesh=bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph),depsgraph=depsgraph)
        ob=bpy.data.objects.new('runtime.'+original.name,mesh);bpy.context.scene.collection.objects.link(ob);ob.matrix_world=original.matrix_local.copy();ob.select_set(True);temporary.append(ob)
    bpy.context.view_layer.objects.active=temporary[0];bpy.ops.object.join();runtime=bpy.context.object;runtime.name=identifier+'.mesh';bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    runtime_path=RUN/(key+'.glb');bpy.ops.export_scene.gltf(filepath=str(runtime_path),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
    manifest['objects'].append({'id':identifier,'source':source_path.relative_to(ROOT).as_posix(),'runtime':runtime_path.relative_to(ROOT).as_posix(),'triangles':sum(len(p.vertices)-2 for p in runtime.data.polygons)})
    bpy.data.objects.remove(runtime,do_unlink=True);place(root,record['pose']['value'])
for record in SCENE['lights']:
    ob=bpy.data.objects.get(record['id'])
    if not ob:continue
    pose=record['pose']['value'];ob.location=convert(pose['positionM']);q=pose['quaternionXyzw'];direction=Quaternion((q[3],q[0],q[1],q[2]))@Vector((0,0,-1))
    ob.rotation_mode='QUATERNION';ob.rotation_quaternion=Vector(convert(direction)).to_track_quat('-Z','Y')
desk=bpy.data.objects['camera.desk'];desk.location=convert([1.5,1.5,2.45]);desk.rotation_euler=(Vector(convert([.18,.9,1.93]))-desk.location).to_track_quat('-Z','Y').to_euler()
for ob in bpy.data.objects:
    ob.hide_render=False
bpy.context.scene.camera=bpy.data.objects['camera.entry'];bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(SRC/'room-v2.blend'))
(ROOT/'modeling/v2-build-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf8')
print('LOCAL_PATCH_COMPLETE',json.dumps(manifest),flush=True)
