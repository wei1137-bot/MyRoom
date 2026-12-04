"""Patch two door roots and their wall openings, preserving the delivered room."""
import bpy,json,ast
from pathlib import Path
from mathutils import Matrix
ROOT=Path(__file__).resolve().parent.parent
CFG=json.loads((ROOT/'modeling/doors06-layout.json').read_text(encoding='utf8'));DATA=json.loads((ROOT/'modeling/doors06-prepared.json').read_text(encoding='utf8'))
SRC=ROOT/'assets/source/v6/doors06';RUN=ROOT/'assets/runtime/v6/doors06'
for p in [SRC,RUN]:p.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(ROOT/CFG['source']))
tree=ast.parse((ROOT/'modeling/build_room.py').read_text(encoding='utf8'))
exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n,ast.FunctionDef)and n.name in {'convert','attach','mat','assign','box','wall_segments'}],type_ignores=[]),'existing-metric-wall-builder','exec'))
materials={m.name.removeprefix('material.'):m for m in bpy.data.materials};active_root=None;collection=None
for side in [CFG['leftPhoto'],CFG['rightPhoto']]:bpy.data.objects[side['id']].location.x=side['centerX']
for identifier,door_id in [('object.wall-entry','object.door-entry'),('object.wall-closet','object.door-closet')]:
 active_root=bpy.data.objects[identifier];collection=active_root.users_collection[0]
 for ob in list(active_root.children_recursive):bpy.data.objects.remove(ob,do_unlink=True)
 record=next(o for o in DATA['objects'] if o['id']==identifier);door=next(o for o in DATA['objects'] if o['id']==door_id);w,h,d=record['dimensionsM']['value'];center=door['pose']['value']['positionM'][0]-record['pose']['value']['positionM'][0]
 wall_segments(w,h,[(center,.9514,0,2.13)],record['materialIds'][0].removeprefix('material.'))
 saved=active_root.matrix_world.copy();active_root.matrix_world=Matrix.Identity(4);bpy.context.view_layer.update();key=identifier.removeprefix('object.')
 bpy.data.libraries.write(str(SRC/(key+'.blend')),{collection},fake_user=True,compress=True)
 bpy.ops.object.select_all(action='DESELECT');parts=[];depsgraph=bpy.context.evaluated_depsgraph_get()
 for ob in active_root.children_recursive:
  if ob.type!='MESH':continue
  m=bpy.data.meshes.new_from_object(ob.evaluated_get(depsgraph),depsgraph=depsgraph);tmp=bpy.data.objects.new('runtime.'+ob.name,m);bpy.context.scene.collection.objects.link(tmp);tmp.matrix_world=ob.matrix_world;tmp.select_set(True);parts.append(tmp)
 bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();ob=bpy.context.object;ob.name=identifier+'.mesh';ob['entityId']=identifier;bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
 bpy.ops.export_scene.gltf(filepath=str(RUN/(key+'.glb')),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
 bpy.data.objects.remove(ob,do_unlink=True);active_root.matrix_world=saved
bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(SRC/'room-v6-doors06.blend'))
