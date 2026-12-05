"""Build only locally documented flat collectibles. No room rebuild, no light bake."""
import bpy,json,math,sys,re
from pathlib import Path
from mathutils import Vector
ROOT=Path(__file__).resolve().parent.parent;BATCH=sys.argv[sys.argv.index('--')+1] if '--' in sys.argv else 'collections05'
assert re.fullmatch(r'collections\d+',BATCH)
DIR=ROOT/'assets/local'/BATCH;CFG=json.loads((ROOT/'data/local'/BATCH/'prepared.json').read_text(encoding='utf8'))
sys.path.insert(0,str(ROOT/'modeling'))
from desk_pegboard import desk_board,mounting
from collection_softgoods import plush,framed_print
from bed_softgoods import cuddle_dogs,pillow,duvet_pillow
from duvet_refinement import refine_duvet
bpy.ops.wm.read_factory_settings(use_empty=True)
def vec(p):return(p[0],-p[2],p[1])
def material(name,color,rough=.5,alpha=1,metal=0):
 m=bpy.data.materials.new(name);m.use_nodes=True;m.use_backface_culling=True;b=m.node_tree.nodes.get('Principled BSDF');b.inputs['Base Color'].default_value=(*color,alpha);b.inputs['Roughness'].default_value=rough;b.inputs['Metallic'].default_value=metal;b.inputs['Alpha'].default_value=alpha
 if alpha<1:m.surface_render_method='DITHERED'
 return m
clear=material('collection.clear-acrylic-edge',(.66,.70,.73),.22,.32);paper=material('collection.neutral-unseen-backing',(.82,.80,.76),.7);metal=material('collection.silver-hardware',(.42,.43,.45),.26,1,.7);gold=material('collection.cardboard-edge',(.45,.33,.12),.45)
patchback=material('collection.perler-dark-pvc',(.025,.025,.03),.65)
riser_clear=material('collection.riser-clear',(.86,.90,.93),.12,.16);riser_clear['thinClearDisplay']=True
def mesh(name,verts,faces,mat,uv=None):
 m=bpy.data.meshes.new(name);m.from_pydata([vec(v) for v in verts],[],faces);m.update();o=bpy.data.objects.new(name,m);bpy.context.collection.objects.link(o);o.parent=active;o.data.materials.append(mat)
 if uv:
  layer=m.uv_layers.new(name='UVMap')
  for poly in m.polygons:
   for li in poly.loop_indices:layer.data[li].uv=uv[m.loops[li].vertex_index]
 return o
def box(name,size,pos,mat,bevel=0):
 bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0,0));o=bpy.context.object;o.name=name;o.parent=active;o.location=vec(pos);o.dimensions=(size[0],size[2],size[1]);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(mat)
 if bevel:mod=o.modifiers.new('Physical edge bevel','BEVEL');mod.width=bevel;mod.segments=2;mod=o.modifiers.new('Weighted face normals','WEIGHTED_NORMAL')
 return o
def rod(name,a,b,r,mat,segments=8):
 a=Vector(vec(a));b=Vector(vec(b));bpy.ops.mesh.primitive_cylinder_add(vertices=segments,radius=r,depth=(b-a).length,location=(a+b)/2);o=bpy.context.object;o.name=name;o.parent=active;o.rotation_euler=(b-a).to_track_quat('Z','Y').to_euler();o.data.materials.append(mat);return o
def rounded(w,h,r):
 return [(cx+r*math.cos(a),cy+r*math.sin(a)) for cx,cy,start in [(w/2-r,h-r,0),(-w/2+r,h-r,90),(-w/2+r,r,180),(w/2-r,r,270)] for a in [math.radians(start+i*90/6) for i in range(7)]]
def ring(name,outer,inner,z,mat):
 n=len(outer);mesh(name,[(x,y,z) for x,y in outer+inner],[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],mat)
def plate(name,w,h,d,outline,front,back,base_y=0,lean=0,substrate=False,substrate_mat=None):
 # Outline is a true concave mesh, not a rectangular background billboard.
 n=len(outline);v=[((u-.5)*w,(1-v)*h+base_y,z) for z in [-d/2,d/2] for u,v in outline]
 v=[(x,y*math.cos(lean)-z*math.sin(lean),y*math.sin(lean)+z*math.cos(lean)) for x,y,z in v]
 # Polygon traversal in source image can be either winding. Set front toward +Z room coordinates.
 area=sum(outline[i][0]*outline[(i+1)%n][1]-outline[(i+1)%n][0]*outline[i][1] for i in range(n));indices=list(range(n));front_ids=[i+n for i in indices]
 if area>0:front_ids.reverse()
 uv=[(u,1-v) for u,v in outline]*2
 if substrate:
  backing=[(x,y+.00015*math.sin(lean),z-.00015*math.cos(lean)) for x,y,z in v]
  mesh(name+' opaque card substrate (unseen artwork unknown)',backing,[tuple(front_ids)],substrate_mat or paper)
 mesh(name+' printed face',v,[tuple(front_ids)],front,uv)
 # No mirrored front art on the unknown back.
 mesh(name+' thickness and back',v,[tuple(reversed([i-n for i in front_ids]))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],back)
for entry in CFG['items']:
 if entry.get('reuseModelPath'):continue
 id=entry['id'];active=bpy.data.objects.new(id,None);active['entityId']=id;bpy.context.collection.objects.link(active)
 w,h,d=entry['sizeM'];kind=entry['kind'];offset=entry.get('baseYOffsetM',.004 if kind=='standee' else 0)
 if kind=='desk-pegboard':
  desk_board(entry,globals())
 elif kind=='plush':
  plush(entry,globals())
 elif kind=='cuddle-plush':
  cuddle_dogs(entry,globals())
 elif kind=='pillow':
  pillow(entry,globals())
 elif kind=='duvet-pillow':
  if entry.get('refineDuvet'):refine_duvet(entry,globals())
  else:duvet_pillow(entry,globals())
 elif kind=='riser':
  m=material('material.collection.'+id.split('object.collection.')[1],(.86,.90,.93),.12,.16);m['thinClearDisplay']=True
  levels=entry.get('riserLevelsM',[h,h/2])
  for stage,height in [(-1,levels[0]),(1,levels[1])]:
   z=stage*d/4;box('Clear two-tier acrylic platform',(w,.003,d/2),(0,height-.0015,z),m,.0005)
   for x in [-w/2+.012,w/2-.012]:
    for dz in [-d/4+.010,d/4-.010]:
     rod('Clear cylindrical riser post',(x,0,z+dz),(x,height-.003,z+dz),.0035,m)
     rod('Silver riser joint collar',(x,height-.012,z+dz),(x,height-.003,z+dz),.0044,metal)
 elif kind=='felt-frame':
  m=material('material.collection.'+id.split('object.collection.')[1],(.045,.047,.055),.96)
  rim=material('collection.felt-raised-rounded-rim',(.037,.039,.045),.94);groove=material('collection.felt-recess-shadow-groove',(.018,.020,.023),1)
  outer=rounded(w,h,.012);inner=[(x,y+.027) for x,y in rounded(w-.054,h-.054,.007)]
  ring('Rounded raised felt frame',outer,inner,d,rim)
  n=len(outer);mesh('Rounded felt outer thickness',[(x,y,z) for z in [0,d] for x,y in outer],[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],rim)
  inset=[(x,y+.032) for x,y in rounded(w-.064,h-.064,.005)]
  ring('Inset narrow recessed groove',inner,inset,d-.0015,groove)
  panel=mesh('Woven charcoal felt inset',[(x,y,d-.003) for x,y in inset],[tuple(range(len(inset)))],m,[(x/w+.5,y/h) for x,y in inset])
  if entry.get('albedoTexturePath'):
   node=m.node_tree.nodes.new('ShaderNodeTexImage');node.image=bpy.data.images.load(str(ROOT/entry['albedoTexturePath']));m.node_tree.links.new(node.outputs['Color'],m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
  if entry.get('normalTexturePath'):
   node=m.node_tree.nodes.new('ShaderNodeTexImage');node.image=bpy.data.images.load(str(ROOT/entry['normalTexturePath']));node.image.colorspace_settings.name='Non-Color'
   normal=m.node_tree.nodes.new('ShaderNodeNormalMap');normal.inputs['Strength'].default_value=.28;m.node_tree.links.new(node.outputs['Color'],normal.inputs['Color']);m.node_tree.links.new(normal.outputs['Normal'],m.node_tree.nodes.get('Principled BSDF').inputs['Normal'])
  # Photograph shows a faint joint in the outer rim, not a stripe across the whole panel.
  for y in [.014,h-.014]:box('Subtle felt frame join',(.0008,.022,.0007),(.15,y,d+.0002),rim)
 elif kind=='pegboard':
  m=material('material.collection.'+id.split('object.collection.')[1],(.78,.78,.74),.65)
  pitch=.025;nx=int((w-.04)/pitch);ny=int((h-.04)/pitch);gw=nx*pitch;gh=ny*pitch;bottom=(h-gh)/2
  verts=[];faces=[]
  for iy in range(ny):
   for ix in range(nx):
    cx=-gw/2+(ix+.5)*pitch;cy=bottom+(iy+.5)*pitch;outer=[];inner=[]
    for i in range(8):
     a=math.pi/4*i;co,si=math.cos(a),math.sin(a);r=pitch/2/max(abs(co),abs(si));outer.append((cx+r*co,cy+r*si));inner.append((cx+.0031*co,cy+.007*si))
    k=len(verts);verts.extend([(x,y,z) for z in [-d/2,d/2] for x,y in outer+inner])
    for j in range(8):
     a=(j+1)%8;faces.extend([(k+j,k+a,k+8+a,k+8+j),(k+16+j,k+24+j,k+24+a,k+16+a),(k+8+j,k+8+a,k+24+a,k+24+j)])
  mesh('Actual open rounded pegboard slots',verts,faces,m)
  mx=(w-gw)/2;my=(h-gh)/2
  for x in [-w/2+mx/2,w/2-mx/2]:box('Rounded pegboard side border',(mx,h,d),(x,h/2,0),m,.004)
  for y in [my/2,h-my/2]:box('Rounded pegboard horizontal border',(gw,my,d),(0,y,0),m,.003)
  for x in [-w*.38,w*.38]:
   above=entry.get('mountingRailAboveM',.095);overlap=.025
   box('Cabinet side mounting rail',(.028,above+overlap,.014),(x,h+(above-overlap)/2,-.010),m,.003)
   for y in [h-.025,h+above-.03]:rod('Small mounting screw',(x,y,.004),(x,y,.006),.002,metal)
 elif kind=='box':
  m=material('material.collection.'+id.split('object.collection.')[1],(.36,.19,.065),.82)
  box('Observed plain brown storage box',(w,h-.002,d),(0,(h-.002)/2,0),m,.0008)
  box('Plain box lid',(w,.002,d),(0,h-.001,0),m,.0005)
 else:
  m=material('material.collection.'+id.split('object.collection.')[1],(1,1,1),.46 if kind in ['print','patch'] else .3)
  node=m.node_tree.nodes.new('ShaderNodeTexImage');node.image=bpy.data.images.load(str(ROOT/entry['texturePath']));m.node_tree.links.new(node.outputs['Color'],m.node_tree.nodes.get('Principled BSDF').inputs['Base Color']);m.node_tree.links.new(node.outputs['Alpha'],m.node_tree.nodes.get('Principled BSDF').inputs['Alpha']);m.surface_render_method='DITHERED'
  substrate=material('collection.unseen-dark-printed-card-base',entry['unknownSubstrateColor'],.8) if entry.get('unknownSubstrateColor') else None
  for i,outline in enumerate(entry.get('printPieces',[entry['outline']])):
   plate(entry['label']+(' part '+str(i) if entry.get('printPieces') else ''),w,h,d,outline,m,paper if entry.get('paperBacking') else clear if kind in ['standee','block'] else gold if kind=='print' else patchback if kind=='patch' else paper,offset,entry.get('leanRad',0),bool(entry.get('occluders')),substrate)
  if entry.get('edgeDetail'):
   # Physical bevel on octagonal acrylic blocks / narrow gilded cardboard perimeter.
   outline=entry['outline'];n=len(outline);b=min(w,h)*(.012 if kind=='block' else .004);lean=entry.get('leanRad',0);vertices=[]
   for inset,z in [(0,d/2-.0005),(b,d/2+.00015)]:
    for u,v in outline:
     x=(u-.5)*(w-2*inset);y=(1-v)*(h-2*inset)+offset+inset
     vertices.append((x,y*math.cos(lean)-z*math.sin(lean),y*math.sin(lean)+z*math.cos(lean)))
   mesh('Beveled clear acrylic rim' if kind=='block' else 'Fine gold paper edge',vertices,[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],clear if kind=='block' or entry.get('edgeMaterial')=='clear' else gold)
  if kind=='standee':
   bw,bh,bd=entry['baseSizeM'];outline=[(.5+.5*math.cos(i*2*math.pi/32),.5+.5*math.sin(i*2*math.pi/32)) for i in range(32)]
   # Shallow rounded acrylic foot, separate from character print.
   verts=[((u-.5)*bw,y,(v-.5)*bd) for y in [0,bh] for u,v in outline];faces=[tuple(reversed(range(32))),tuple(range(32,64))]+[(i,(i+1)%32,(i+1)%32+32,i+32) for i in range(32)];foot=material('collection.observed-dark-standee-base',entry['footColorLinear'],.6) if entry.get('footColorLinear') else clear;mesh('Acrylic standee foot',verts,faces,foot)
   if entry.get('baseTexturePath'):
    bm=material(m.name+'.base-print',(1,1,1),.3);node=bm.node_tree.nodes.new('ShaderNodeTexImage');node.image=bpy.data.images.load(str(ROOT/entry['baseTexturePath']));bm.node_tree.links.new(node.outputs['Color'],bm.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
    mesh('Printed standee base top',verts,[tuple(reversed(range(32,64)))],bm,[(u,1-v) for u,v in outline]*2)
  elif kind=='badge' and not entry.get('mounted'):
   # Transparent easel, with raised rear rows as seen, but no invented riser blocks.
   half=entry.get('easelHalfWidthM',w*.26);toe=entry.get('easelToeZM',.016)
   for x in [-half,half]:rod('Clear badge easel front foot',(x,-.014,toe),(x,h*.38,-.007),.0012,clear)
   rod('Clear badge easel rear leg',(0,h*.45,-.006),(0,-.014,-.027),.0014,clear)
  elif kind=='block':
   box('Clear slotted illustration foot',(w*.52,.008,.032),(0,.004,.003),clear,.001)
   for x in [-w*.2,w*.2]:rod('Small silver screw',(x,.006,.017),(x,.009,.017),.0015,metal)
  elif kind=='frame':
   # The photographed acrylic screw frame has a front sheet and four metal standoffs.
   for x in [-w*.5+.004,w*.5-.004]:
    for y in [.004,h-.004]:rod('Frame corner screw',(x,y,.003),(x,y,.007),.002,metal)
   box('Clear frame foot',(w*.84,.005,.044),(0,.0025,-.008),clear,.001)
  elif kind=='hanging' and not entry.get('chainPaths'):
   for x in [-w*.37,w*.37]:
    rod('Fine hanging chain',(x,h,-.001),(x*.5,h+.065,-.002),.00055,metal)
    box('White pegboard hook cap',(.007,.006,.004),(x*.5,h+.066,-.002),paper,.002)
  if entry.get('displayEasel'):
   for x in [-w*.22,w*.22]:
    a=(x,.001,.015);b=(x,.001,-.038);lean=entry.get('leanRad',0);c=(x,h*.35*math.cos(lean),h*.35*math.sin(lean)-d/2) if entry.get('edgeDetail') else (x,h*.35,-.022)
    for u,v in [(a,b),(a,c),(b,c)]:rod('Clear illustration easel',u,v,.0012,clear)
 if entry.get('blackFrameM'):framed_print(entry,globals())
 if any(entry.get(key) for key in ['roundCaps','pillClips','ledgeClips','wireClips','chainPaths']):mounting(entry,globals())
 if kind in ['plush','cuddle-plush','pillow']:
  # Keep all sculpted panels but submit them in material batches.
  groups={}
  for ob in list(active.children_recursive):
   if ob.type=='MESH':groups.setdefault(tuple(m.name for m in ob.data.materials),[]).append(ob)
  for names,objects in groups.items():
   if len(objects)<2:continue
   bpy.ops.object.select_all(action='DESELECT')
   for ob in objects:ob.select_set(True)
   bpy.context.view_layer.objects.active=objects[0];bpy.ops.object.join();objects[0].name='Sewn plush '+names[0]
 # Every standalone mesh asset is in its own local coordinate system, Y-up in GLB.
 bpy.ops.object.select_all(action='DESELECT');active.select_set(True)
 for ob in active.children_recursive:ob.select_set(True)
 bpy.context.view_layer.objects.active=active
 bpy.ops.export_scene.gltf(filepath=str(DIR/'models'/(id.split('object.collection.')[1]+'.glb')),export_format='GLB',use_selection=True,export_yup=True,export_extras=True,export_materials='EXPORT',export_apply=True)
bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(DIR/'source'/(BATCH+'.blend')))
print('COLLECTIONS_BUILT',len(CFG['items']),flush=True)
