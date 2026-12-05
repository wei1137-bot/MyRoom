"""Static photo-guided duvet refinement on the existing UV/topology.

No real-time cloth, new room layout or lighting baked into colour. The compact
covered-pillow region from collections20 is left byte-equivalent in position.
"""
import math
import bpy


def smooth(a,b,x):
 t=max(0,min(1,(x-a)/(b-a)))
 return t*t*(3-2*t)


def old_folds(x,z,u,v):
 ridge=0
 for k in range(11):
  center=-.66+k*.127+.075*math.sin(z*2.7+k*1.8)+.045*z*math.sin(k)
  width=.014+.008*(1+math.sin(k*2.9))
  amplitude=.012+.015*(1+math.cos(k*3.2))
  ridge+=amplitude*math.exp(-((x-center)/width)**2)*(.48+.52*math.sin(z*2+k)**2)
 return .010*math.sin(x*8+z*4)+.006*math.sin(z*13+x*7)+ridge+.012*math.sin(v*10)*math.sin(u*7)


def crease(x,z,points,width,height):
 # Finite cubic curves, soft shoulders and tapered endpoints avoid identical
 # full-length ridges. Closest segment interpolation remains smooth at this grid.
 best=1e9;along=0
 last=points[0]
 for i in range(1,33):
  t=i/32;s=1-t
  p=(s*s*s*points[0][0]+3*s*s*t*points[1][0]+3*s*t*t*points[2][0]+t*t*t*points[3][0],
     s*s*s*points[0][1]+3*s*s*t*points[1][1]+3*s*t*t*points[2][1]+t*t*t*points[3][1])
  dx=p[0]-last[0];dz=p[1]-last[1];q=max(0,min(1,((x-last[0])*dx+(z-last[1])*dz)/max(1e-9,dx*dx+dz*dz)))
  distance=(x-last[0]-q*dx)**2+(z-last[1]-q*dz)**2
  if distance<best:best=distance;along=(i-1+q)/32
  last=p
 taper=smooth(0,.17,along)*(1-smooth(.78,1,along))
 w=width*(.65+.6*math.sin(along*math.pi))
 # Rounded ridge and broad shallow side compression, never a painted dark line.
 return height*taper*(math.exp(-best/(w*w))-.19*math.exp(-best/(w*w*6)))


FOLDS=[
 ([(-.64,-.66),(-.42,-.48),(-.58,-.05),(-.31,.38)],.039,.047),
 ([(-.20,-.30),(-.44,-.02),(-.10,.27),(-.32,.72)],.040,.052),
 ([(.18,-.20),(-.05,.08),(.26,.26),(.07,.69)],.043,.057),
 ([(.64,-.52),(.43,-.25),(.58,.16),(.35,.45)],.040,.044),
 ([(-.69,.34),(-.40,.41),(-.30,.70),(-.05,.89)],.040,.048),
 ([(.61,.13),(.33,.40),(.50,.68),(.67,1.09)],.038,.054),
 ([(-.37,.80),(-.24,.67),(.06,.74),(.30,.64)],.032,.036),
 ([(.04,.97),(.22,.85),(.44,.83),(.51,1.09)],.046,.035),
 ([(-.82,.66),(-.65,.53),(-.51,.66),(-.48,.95)],.026,.034),
 ([(.74,-.04),(.57,.09),(.44,.05),(.30,.22)],.025,.030),
]


def refine_duvet(entry,api):
 before=set(bpy.data.objects);bpy.ops.import_scene.gltf(filepath=str(api['ROOT']/entry['baseMeshPath']))
 imported=set(bpy.data.objects)-before;active=api['active']
 for ob in imported:
  if ob.type!='MESH':continue
  world=ob.matrix_world.copy();inverse=world.inverted();uvs={}
  layer=ob.data.uv_layers.active
  for loop in ob.data.loops:uvs[loop.vertex_index]=tuple(layer.data[loop.index].uv)
  changed=0;maximum=0
  for vertex in ob.data.vertices:
   p=world@vertex.co;x=p.x;z=-p.y
   protection=math.sqrt((x/.55)**2+((z+.64)/.50)**2)
   weight=smooth(1.05,1.55,protection)
   if weight==0:continue
   u,v=uvs[vertex.index];u/=4;v/=5
   rawx=(u-.5)*1.68;rawz=(v-.5)*2.08
   # Recover the original sheet's analytic folds, preserving its draped envelope
   # and collections20 lift. Use the same UV on top and bottom to keep thickness.
   sx=rawx
   if abs(sx)>.75:sx=math.copysign(.75+(1-math.exp(-(abs(sx)-.75)*16))*.025,sx)
   natural=.009*math.sin(x*4.6+z*2.7)+.008*math.sin(z*6.2-x*3.1+.7)
   natural+=sum(crease(sx,rawz,points,width*1.30,height*.80) for points,width,height in FOLDS)
   natural+=.014*math.exp(-((x+.25)/.32)**2-((z-.29)/.42)**2)
   natural=-.008+.004*math.log1p(math.exp((natural+.008)/.004))
   delta=(natural-old_folds(sx,rawz,u,v))*weight
   # A softly gathered hanging hem; no extra thickness layers or furniture move.
   edge=smooth(.66,.84,abs(rawx));foot=smooth(.88,1.04,rawz)
   lift=.023*(.5+.5*math.sin(z*8.2+(1 if x>0 else 3.7)))*edge
   p.z+=delta+weight*lift
   p.x+=weight*edge*.005*math.sin(z*9.3+(2.2 if x>0 else 0))
   p.y-=weight*foot*.004*math.sin(x*11+1.1)
   maximum=max(maximum,abs(delta+weight*lift));changed+=1
   vertex.co=inverse@p
  ob.data.update()
  # The old exported custom normals describe old ridges and must not survive.
  bpy.context.view_layer.objects.active=ob
  if ob.data.has_custom_normals:
   bpy.ops.mesh.customdata_custom_splitnormals_clear()
  for poly in ob.data.polygons:poly.use_smooth=True
  for material in ob.data.materials:
   bsdf=material.node_tree.nodes.get('Principled BSDF')
   bsdf.inputs['Roughness'].default_value=.95
   bsdf.inputs['Sheen Weight'].default_value=.26
   # Keep the original neutral fabric albedo and UV; lower the coarse weave's
   # relief so a white duvet does not read as gridded plastic at room distance.
   for node in list(material.node_tree.nodes):
    if node.type=='NORMAL_MAP':
     node.inputs['Strength'].default_value=.42 if entry.get('normalTexturePath') else .13
     if entry.get('normalTexturePath'):
      texture=material.node_tree.nodes.new('ShaderNodeTexImage')
      texture.image=bpy.data.images.load(str(api['ROOT']/entry['normalTexturePath']),check_existing=True)
      texture.image.colorspace_settings.name='Non-Color'
      material.node_tree.links.new(texture.outputs['Color'],node.inputs['Color'])
  ob.parent=active;ob.matrix_world=world;ob.name='Photo-guided finite duvet folds and gathered hanging hem'
  print('DUVET_REFINED',changed,'vertices; max displacement',maximum,flush=True)
 for ob in imported:
  if ob.type!='MESH':bpy.data.objects.remove(ob,do_unlink=True)
