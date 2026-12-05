"""Finite Cycles comparisons, latest runtime + collections23 + current-workspace snapshot.
No baking; no modifications to source .blend, room facts, UVs or live workspace.
"""
import bpy, json, math, time
from pathlib import Path
from mathutils import Vector, Quaternion, Matrix
ROOT=Path(__file__).resolve().parent.parent;OUT=ROOT/'artifacts/local/visual24'
job=json.loads((OUT/'offline-input.json').read_text(encoding='utf-8'))
specs=json.loads((ROOT/'data/render-v24/pbr-assets.json').read_text(encoding='utf-8'))['assets']
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=24;scene.cycles.use_denoising=True
scene.render.threads_mode='FIXED';scene.render.threads=4;scene.cycles.device='CPU'
scene.world=bpy.data.worlds.new('Black world; independent sources only');scene.world.use_nodes=True;scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=0
def root_objects():return [o for o in scene.objects if o.parent is None and o.get('entityId')]
def erase(o):
 for child in list(o.children):erase(child)
 bpy.data.objects.remove(o,do_unlink=True)
bpy.ops.import_scene.gltf(filepath=str(ROOT/job['baseMesh']))
for o in root_objects():
 if o.get('entityId') in job['replace']:erase(o)
bpy.ops.import_scene.gltf(filepath=str(ROOT/job['collectionMesh']))
roots={o['entityId']:o for o in root_objects()}
assert len(roots)==108,len(roots)
def vec(p):return Vector((p[0],-p[2],p[1]))
def quat(q):return Quaternion((q[3],q[0],-q[2],q[1]))
for r in job['roots']:
 p=r['pose'];o=roots[r['id']];o.location=vec(p['positionM']);o.rotation_mode='QUATERNION';o.rotation_quaternion=quat(p['quaternionXyzw'])
bpy.context.view_layer.update()
# Keep source emitters visually switched off with this daylight-only preset.
for m in bpy.data.materials:
 if not m.use_nodes:continue
 for n in m.node_tree.nodes:
  if n.type=='BSDF_PRINCIPLED' and m.name.startswith('emit.'):n.inputs['Emission Strength'].default_value=0
  elif n.type=='EMISSION' and m.name.startswith('emit.'):n.inputs['Strength'].default_value=0
# Match the viewer's existing thin display glass approximation, rather than
# changing the geometry or silently rendering this host as a milky solid slab.
for ob in roots['object.white-cabinet'].children_recursive:
 if ob.type!='MESH':continue
 for slot_index,slot in enumerate(ob.material_slots):
  m=slot.material
  if not m or not m.use_nodes:continue
  bs=m.node_tree.nodes.get('Principled BSDF')
  if bs and bs.inputs['Transmission Weight'].default_value>.5:
   m=m.copy();slot.material=m;bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Transmission Weight'].default_value=0;bs.inputs['Roughness'].default_value=.035
   nodes=m.node_tree.nodes;links=m.node_tree.links;transparent=nodes.new('ShaderNodeBsdfTransparent');mix=nodes.new('ShaderNodeMixShader');mix.inputs[0].default_value=.08
   links.new(transparent.outputs[0],mix.inputs[1]);links.new(bs.outputs[0],mix.inputs[2]);links.new(mix.outputs[0],nodes.get('Material Output').inputs['Surface'])
w=job['window'];host=roots[w['host']];center=host.matrix_world@vec(w['localCenter']);direction=host.matrix_world.to_quaternion()@vec((0,0,1))
ld=bpy.data.lights.new('Same effective transmitted aperture','AREA');ld.shape='RECTANGLE';ld.size=w['widthM'];ld.size_y=w['heightM'];ld.energy=w['effectiveFlux'];ld.color=w['color']
lo=bpy.data.objects.new('window.sky-effective-aperture',ld);scene.collection.objects.link(lo);lo.location=center;lo.rotation_euler=direction.to_track_quat('-Z','Y').to_euler()
# Backlit slats are camera-only appearance, not a second emitter illuminating room.
for m in list(bpy.data.materials):
 if not m.name.startswith('material.blind-white') or not m.use_nodes:continue
 n=m.node_tree.nodes;l=m.node_tree.links;bs=n.get('Principled BSDF');out=n.get('Material Output');path=n.new('ShaderNodeLightPath');emit=n.new('ShaderNodeEmission');emit.inputs['Color'].default_value=(*w['color'],1);emit.inputs['Strength'].default_value=.8
 mix=n.new('ShaderNodeMixShader');l.new(path.outputs['Is Camera Ray'],mix.inputs[0]);l.new(bs.outputs[0],mix.inputs[1]);l.new(emit.outputs[0],mix.inputs[2]);l.new(mix.outputs[0],out.inputs['Surface'])
c=job['camera'];cam=bpy.data.objects.new('Exact web entry camera',bpy.data.cameras.new('Exact web entry camera'));scene.collection.objects.link(cam);scene.camera=cam
cam.location=vec(c['positionM']);cam.rotation_euler=(vec(c['targetM'])-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.sensor_fit='VERTICAL';cam.data.sensor_height=24;cam.data.lens=24/(2*math.tan(math.radians(c['fovDegrees'])/2));cam.data.clip_start=c['nearM'];cam.data.clip_end=c['farM']
scene.render.resolution_x=800;scene.render.resolution_y=round(800/c['aspect']);scene.render.resolution_percentage=100;scene.render.image_settings.file_format='PNG'
scene.view_settings.view_transform='AgX';scene.view_settings.exposure=math.log2(job['exposure'])
try:scene.view_settings.look='AgX - Base Contrast'
except:pass
scene.cycles.max_bounces=8;scene.cycles.transparent_max_bounces=12;scene.cycles.diffuse_bounces=5;scene.cycles.glossy_bounces=4;scene.cycles.transmission_bounces=6
report={'input':job,'engine':'Cycles CPU, 4 threads','samples':24,'renders':[],'note':'Camera and root poses exact; same numerical aperture radiance. Camera-only slat appearance is simplified. Physical GI vs source-weighted bounce; no actual photometric calibration.'}
def render(label,bounces):
 scene.cycles.diffuse_bounces=bounces;scene.render.filepath=str(OUT/(label+'.png'));start=time.time();bpy.ops.render.render(write_still=True)
 report['renders'].append({'label':label,'seconds':round(time.time()-start,2),'diffuseBounces':bounces});(OUT/'cycles-report.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
render('cycles-original',5)
# Original UVs stay untouched. Use the same per-triangle UV metric as the viewer.
def uv_metric(ob,slot):
 mesh=ob.data;mesh.calc_loop_triangles();uv=mesh.uv_layers.active;largest=0;result=(1,1)
 if not uv:return result
 for t in mesh.loop_triangles:
  if t.material_index!=slot:continue
  p=[ob.matrix_world@mesh.vertices[i].co for i in t.vertices];u=[uv.data[i].uv.copy() for i in t.loops];a=p[1]-p[0];b=p[2]-p[0];area=a.cross(b).length;du=u[1]-u[0];dv=u[2]-u[0];det=du.x*dv.y-du.y*dv.x
  if area<=largest or abs(det)<1e-8:continue
  largest=area;result=((a*dv.y-b*du.y).length/abs(det),(b*du.x-a*dv.x).length/abs(det))
 return result
for root in roots.values():
 for ob in root.children_recursive:
  if ob.type!='MESH':continue
  for slot_index,slot in enumerate(ob.material_slots):
   old=slot.material
   s=next((s for s in specs if s['id'] in ['carpet','wood'] and old and old.name.startswith(s['material'])),None)
   if not s:continue
   m=old.copy();slot.material=m;n=m.node_tree.nodes;l=m.node_tree.links;bs=n.get('Principled BSDF')
   metric=(1.68/4,2.08/5) if s['id']=='cotton' else uv_metric(ob,slot_index)
   uv=n.new('ShaderNodeTexCoord');mapping=n.new('ShaderNodeVectorMath');mapping.operation='MULTIPLY';mapping.inputs[1].default_value=(metric[0]/s['tileM'][0],metric[1]/s['tileM'][1],1);l.new(uv.outputs['UV'],mapping.inputs[0])
   for kind,socket in [('color','Base Color'),('rough','Roughness'),('normal','Normal')]:
    f=next(f for f in s['files'] if f['kind']==kind);image=bpy.data.images.load(str(ROOT/f['path']),check_existing=True)
    if kind!='color':image.colorspace_settings.name='Non-Color'
    tex=n.new('ShaderNodeTexImage');tex.image=image;l.new(mapping.outputs['Vector'],tex.inputs['Vector'])
    if kind=='normal':
     # Keep duvet23's macro normal. Offline add a small physical cloth bump via
     # the existing normal; this differs slightly from the real-time tangent blend.
     normal=n.new('ShaderNodeNormalMap');normal.inputs['Strength'].default_value=s['normal'];l.new(tex.outputs['Color'],normal.inputs['Color'])
     if s['id']!='cotton':l.new(normal.outputs['Normal'],bs.inputs['Normal'])
    else:l.new(tex.outputs['Color'],bs.inputs[socket])
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'diagnostic-current.blend'))
render('cycles-library',5);render('cycles-library-direct',0)
