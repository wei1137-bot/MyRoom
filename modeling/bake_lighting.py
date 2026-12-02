"""Fixed-layout per-emitter linear RGB diffuse transport. Original scene/assets are read-only.

Run Blender --background --python modeling/bake_lighting.py. ROOM_BAKE_SIZE=1024 default.
No albedo lighting bake, no world/ambient term, no simultaneous analytic + emissive lamp lighting.
"""
import bpy,json,math,os,time,hashlib,sys
import numpy as np
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'modeling'))
from lightmap_encoding import encode
DATA=json.loads((ROOT/'data/scene.json').read_text(encoding='utf8'))
OUT=ROOT/'assets/runtime/lighting-v3';SRC=ROOT/'assets/source/lighting-v3';ART=ROOT/'artifacts/performance'
for directory in [OUT,SRC,ART]:directory.mkdir(parents=True,exist_ok=True)
SIZE=int(os.environ.get('ROOM_BAKE_SIZE','1024'));SAMPLES=int(os.environ.get('ROOM_BAKE_SAMPLES','512'))
bpy.ops.wm.open_mainfile(filepath=str(ROOT/'assets/source/v2/room-v2.blend'))
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=SAMPLES;scene.cycles.max_bounces=7
scene.cycles.use_denoising=False;scene.cycles.use_adaptive_sampling=False;scene.render.bake.margin=1;scene.render.bake.use_clear=False
scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=0
prefs=bpy.context.preferences.addons['cycles'].preferences;prefs.compute_device_type='OPTIX';prefs.get_devices()
for device in prefs.devices:device.use=device.type=='OPTIX'
scene.cycles.device='GPU' if any(d.use for d in prefs.devices) else 'CPU'
report={'atlasSize':SIZE,'samples':SAMPLES,'basis':'white-emitter linear RGB; fixed geometry/material RGB transport is channelwise linear','diffusePass':'DIRECT + INDIRECT, COLOR excluded; Three.js irradiance uses PI times baked radiance/albedo','worldStrength':0,'sourceScene':'assets/source/v2/room-v2.blend','sourceSceneSha256':hashlib.sha256((ROOT/'assets/source/v2/room-v2.blend').read_bytes()).hexdigest(),'objects':[],'lights':[]}
runtime=[];roots=[];depsgraph=bpy.context.evaluated_depsgraph_get()
for record in DATA['objects']:
    root=bpy.data.objects[record['id']];roots.append(root);originals=list(root.children_recursive)
    bpy.ops.object.select_all(action='DESELECT');parts=[]
    for original in originals:
        if original.type not in {'MESH','CURVE','FONT'}:continue
        mesh=bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph),depsgraph=depsgraph)
        ob=bpy.data.objects.new('bake.part',mesh);scene.collection.objects.link(ob);ob.matrix_world=original.matrix_local.copy();ob.select_set(True);parts.append(ob)
    bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();ob=bpy.context.object
    ob.name=record['id']+'.baked-mesh';bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    ob.parent=root;ob['entityId']=record['id'];ob['sourceAssetId']=record['assetId'];runtime.append(ob)
    if not ob.data.uv_layers:ob.data.uv_layers.new(name='UVMap')
    ob.data.uv_layers[0].name='UVMap';ob.data.uv_layers[0].active_render=True
    ob.data.uv_layers.new(name='Lightmap');ob.data.uv_layers.active_index=1
    for original in originals:bpy.data.objects.remove(original,do_unlink=True)
    root['entityId']=record['id'];root['modelingStatus']='draft';root['units']='m'
    report['objects'].append({'id':record['id'],'triangles':sum(len(p.vertices)-2 for p in ob.data.polygons),'vertices':len(ob.data.vertices)})
    print('PREPARED',record['id'],flush=True)
# One non-overlapping atlas, secondary UV only. Primary material UV stays unchanged.
bpy.ops.object.select_all(action='DESELECT')
for ob in runtime:ob.select_set(True)
bpy.context.view_layer.objects.active=runtime[0];bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66),island_margin=.003,area_weight=.5,correct_aspect=True,scale_to_bounds=False)
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True,margin_method='FRACTION',margin=2/SIZE,shape_method='CONVEX',scale=True)
bpy.ops.object.mode_set(mode='OBJECT')
print('UV_ATLAS_READY',SIZE,flush=True)
materials=set(mat for ob in runtime for mat in ob.data.materials if mat)
for mat in materials:
    uv=mat.node_tree.nodes.new('ShaderNodeUVMap');uv.uv_map='UVMap'
    for node in list(mat.node_tree.nodes):
        if node.type=='TEX_IMAGE' and not node.inputs['Vector'].is_linked:mat.node_tree.links.new(uv.outputs['UV'],node.inputs['Vector'])
        if node.type=='NORMAL_MAP':node.uv_map='UVMap'
    node=mat.node_tree.nodes.new('ShaderNodeTexImage');node.name='Lighting basis bake target';mat.node_tree.nodes.active=node
for root in roots:root.select_set(True)
for ob in runtime:ob.data.uv_layers.active_index=0
bpy.ops.export_scene.gltf(filepath=str(OUT/'room-uv.glb'),export_format='GLB',use_selection=True,export_apply=False,export_yup=True,export_texcoords=True,export_extras=True,export_cameras=False,export_lights=False)
for ob in runtime:ob.data.uv_layers.active_index=1;ob.data.uv_layers['Lightmap'].active_render=True
bpy.ops.wm.save_as_mainfile(filepath=str(SRC/'room-lighting-source.blend'))
lamps={record['id']:bpy.data.objects.get(record['id']) for record in DATA['lights']}
emission={name:bpy.data.materials.get(name) for name in ['emit.floor','emit.halo-front','emit.halo-back','emit.monitor','emit.laptop','emit.fan']}
def set_basis(identifier):
    for light in lamps.values():
        if light:light.data.energy=0;light.data.color=(1,1,1)
    for material in emission.values():
        if material:material.node_tree.nodes.get('Principled BSDF').inputs['Emission Strength'].default_value=0
    if identifier in ['light.monitor','light.laptop']:
        name='emit.'+identifier.split('.')[1];bs=emission[name].node_tree.nodes.get('Principled BSDF')
        bs.inputs['Emission Strength'].default_value=.45 if identifier=='light.monitor' else .35
        # Screen image already carries its fixed spatial RGB pattern. No duplicate area light.
        bs.inputs['Emission Color'].default_value=(1,1,1,1)
    else:
        record=next(l for l in DATA['lights'] if l['id']==identifier)
        lamps[identifier].data.energy=record['output']['value']['value']/300
camera_data=bpy.data.cameras.new('camera.reflection-basis');camera_data.type='PANO';camera_data.panorama_type='EQUIRECTANGULAR'
probe=bpy.data.objects.new('camera.reflection-basis',camera_data);scene.collection.objects.link(probe)
probe.location=(1.6,-1.6,1.3);probe.rotation_euler=(Vector((1.6,-.6,1.3))-probe.location).to_track_quat('-Z','Y').to_euler()
for record in DATA['lights']:
    identifier=record['id'];key=identifier.split('.')[1];set_basis(identifier);start=time.time()
    image=bpy.data.images.new('basis.'+key,width=SIZE,height=SIZE,alpha=True,float_buffer=True);image.colorspace_settings.name='Non-Color'
    for mat in materials:node=mat.node_tree.nodes.get('Lighting basis bake target');node.image=image;mat.node_tree.nodes.active=node
    bpy.ops.object.select_all(action='DESELECT')
    for ob in runtime:ob.select_set(True)
    bpy.context.view_layer.objects.active=runtime[0]
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},use_clear=False,margin=1,uv_layer='Lightmap')
    image.filepath_raw=str(SRC/(key+'.exr'));image.file_format='OPEN_EXR';image.save()
    diffuse=encode(image,OUT/(key+'.png'))
    scene.camera=probe;scene.cycles.samples=24;scene.render.resolution_x=512;scene.render.resolution_y=256;scene.render.resolution_percentage=100;scene.render.image_settings.file_format='OPEN_EXR';scene.render.image_settings.color_depth='32';scene.render.filepath=str(SRC/(key+'-probe.exr'))
    bpy.ops.render.render(write_still=True);probe_image=bpy.data.images.load(scene.render.filepath,check_existing=False)
    reflection=encode(probe_image,OUT/(key+'-probe.png'));bpy.data.images.remove(probe_image);scene.cycles.samples=SAMPLES
    result={'id':identifier,'diffuse':{'path':f'assets/runtime/lighting-v3/{key}.png',**diffuse},'reflection':{'path':f'assets/runtime/lighting-v3/{key}-probe.png',**reflection},'seconds':round(time.time()-start,2)}
    report['lights'].append(result);(ART/'bake-report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8');print('BAKED_BASIS',json.dumps(result),flush=True)
    bpy.data.images.remove(image)
(ART/'bake-report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print('BAKE_COMPLETE',flush=True)

