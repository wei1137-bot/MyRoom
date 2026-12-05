"""Photo-supported cuddling puppies and a covered pillow. Meter/Y-up API.

Sewn soft surfaces, static sparse pile and tileable fibre normals; no particles,
cloth simulation, baked photo lighting or edits to the original duvet asset.
"""
import math
import random
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def cloth(entry,api,key,color,rough=.94,strength=.25):
 m=api['material']('collection.bed-'+key,color,rough)
 b=m.node_tree.nodes.get('Principled BSDF');b.inputs['Sheen Weight'].default_value=.32
 if key.endswith('curly-pile') and entry.get('albedoTexturePath'):
  # Export explicit coloured texture; Blender's MixRGB constant factor is not
  # reliably preserved by its glTF exporter for this two-input shader graph.
  path=entry['albedoTexturePath'] if key.startswith('honey') else entry['additionalTexturePaths'][0]
  tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=bpy.data.images.load(str(api['ROOT']/path),check_existing=True)
  m.node_tree.links.new(tex.outputs['Color'],b.inputs['Base Color'])
 if entry.get('normalTexturePath'):
  tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=bpy.data.images.load(str(api['ROOT']/entry['normalTexturePath']),check_existing=True);tex.image.colorspace_settings.name='Non-Color'
  normal=m.node_tree.nodes.new('ShaderNodeNormalMap');normal.inputs['Strength'].default_value=strength
  m.node_tree.links.new(tex.outputs['Color'],normal.inputs['Color']);m.node_tree.links.new(normal.outputs['Normal'],b.inputs['Normal'])
 return m


def soft_surface(api,name,center,radii,mat,tilt=0,segments=44,rings=28,pile=False,seed=0):
 """Rounded sewn panels with small coherent pile corrugation, not rigid balls."""
 verts=[];uv=[];faces=[]
 def point(phi,theta):
  s=math.cos(phi);x=s*math.sin(theta);y=math.sin(phi);z=s*math.cos(theta)
  wave=1+(.025*math.sin(theta*19+phi*25)+.015*math.sin(theta*31-phi*17))*(.4+.6*s) if pile else 1
  x*=radii[0]*wave;y=math.copysign(abs(y)**.88,y)*radii[1]*wave;z*=radii[2]*wave
  return Vector((center[0]+x*math.cos(tilt)-y*math.sin(tilt),center[1]+x*math.sin(tilt)+y*math.cos(tilt),center[2]+z))
 for j in range(rings+1):
  for i in range(segments+1):
   verts.append(point(-math.pi/2+math.pi*j/rings,2*math.pi*i/segments));uv.append((i/segments*(1.5 if pile else 6),j/rings*(1 if pile else 4)))
 for j in range(rings):
  for i in range(segments):a=j*(segments+1)+i;faces.append((a,a+1,a+segments+2,a+segments+1))
 o=api['mesh'](name,verts,faces,mat,uv)
 for p in o.data.polygons:p.use_smooth=True
 if pile:
  # A single small mesh per panel adds a soft broken silhouette at close range.
  # Sparse curved tufts share the same fabric material, so batch into one draw.
  rng=random.Random(seed);vs=[];fs=[];uvs=[]
  count=max(45,round(radii[0]*radii[1]*150000))
  for k in range(count):
   phi=math.asin(rng.uniform(-.98,.98));theta=rng.uniform(0,2*math.pi);p=point(phi,theta)
   normal=Vector(((p[0]-center[0])/radii[0]**2,(p[1]-center[1])/radii[1]**2,(p[2]-center[2])/radii[2]**2)).normalized()
   tangent=normal.cross(Vector((0,1,0)))
   if tangent.length<.05:tangent=normal.cross(Vector((1,0,0)))
   tangent.normalize();bitangent=normal.cross(tangent);angle=rng.uniform(0,math.tau)
   direction=tangent*math.cos(angle)+bitangent*math.sin(angle);width=rng.uniform(.0006,.0011);length=rng.uniform(.0025,.005);start=len(vs)
   for j in range(4):
    t=j/3;v=p+normal*(length*math.sin(t*math.pi*.8))+direction*(length*t*.55);side=tangent*width*(1-t*.8)
    vs.extend([v-side,v+side]);uvs.extend([(0,t),(1,t)])
   for j in range(3):a=start+j*2;fs.append((a,a+1,a+3,a+2))
  tuft=api['mesh'](name+' short curly plush pile',vs,fs,mat,uvs)
  for p in tuft.data.polygons:p.use_smooth=True
 return o


def tube(api,name,points,radii,mat,segments=12):
 verts=[];uv=[];faces=[]
 for j,point in enumerate(points):
  p=Vector(point);t=(Vector(points[min(j+1,len(points)-1)])-Vector(points[max(j-1,0)])).normalized();u=t.cross(Vector((0,0,1)))
  if u.length<.01:u=t.cross(Vector((0,1,0)))
  u.normalize();v=t.cross(u)
  for i in range(segments):
   a=math.tau*i/segments;verts.append(p+(u*math.cos(a)+v*math.sin(a))*radii[j]);uv.append((i/segments*3,j/len(points)*3))
 for j in range(len(points)-1):
  for i in range(segments):a=j*segments+i;b=j*segments+(i+1)%segments;faces.append((a,b,b+segments,a+segments))
 faces.extend([tuple(reversed(range(segments))),tuple((len(points)-1)*segments+i for i in range(segments))])
 o=api['mesh'](name,verts,faces,mat,uv)
 for p in o.data.polygons:p.use_smooth=True
 return o


def bezier(points,n=24):
 p=[Vector(v) for v in points]
 return [p[0]*(1-t)**3+p[1]*3*(1-t)**2*t+p[2]*3*(1-t)*t*t+p[3]*t**3 for t in [i/n for i in range(n+1)]]


def cuddle_dogs(entry,api):
 tan=cloth(entry,api,'honey-tan-curly-pile',(.43,.275,.125),strength=.4)
 cream=cloth(entry,api,'ivory-white-curly-pile',(.87,.855,.80),strength=.4)
 muzzle_tan=cloth(entry,api,'tan-short-muzzle',(.48,.32,.17),strength=.13)
 muzzle_white=cloth(entry,api,'ivory-short-muzzle',(.91,.89,.84),strength=.13)
 black=cloth(entry,api,'black-embroidered-thread',(.009,.007,.005),strength=.05)
 brown=cloth(entry,api,'brown-embroidered-thread',(.15,.055,.025),strength=.05)
 seam=cloth(entry,api,'honey-sewn-seam',(.29,.17,.075),strength=.1)
 # Front is +Z. Both heads lean inward, with drooping outer ears and closed eyes.
 for side,mat,muzzle,thread in [(-1,tan,muzzle_tan,black),(1,cream,muzzle_white,brown)]:
  x=side*.059;tilt=side*.14;head=(side*.052,.191,.002)
  soft_surface(api,'Honey puppy stuffed body' if side<0 else 'White puppy stuffed body',(x,.076,-.006),(.054,.075,.049),mat,-side*.09,pile=True,seed=11+side)
  soft_surface(api,'Inward leaning puppy head',head,(.062,.057,.052),mat,tilt,56,34,True,21+side)
  # Hand-sewn drooping ears, narrowing at attachment and broad at the bottom.
  soft_surface(api,'Outer drooping soft ear',(side*.122,.165,-.002),(.027,.038,.021),mat,-side*.40,40,26,True,31+side)
  soft_surface(api,'Rear inner puppy ear',(side*.008,.216,-.030),(.020,.019,.018),mat,side*.35,32,20,True,41+side)
  for pawx in [x-.026,x+.026]:soft_surface(api,'Seated rounded puppy hind paw',(pawx,.027,.030),(.026,.026,.032),mat,0,36,22,True,51+side)
  soft_surface(api,'Soft raised muzzle',(x-side*.006,.174,.048),(.032,.023,.019),muzzle,-side*.1,44,24)
  soft_surface(api,'Stitched puppy nose',(x-side*.018,.181,.065),(.0075,.006,.0045),thread,side*.1,28,16)
  for ex in [head[0]-.025,head[0]+.025]:
   pts=[]
   for i in range(21):
    t=i/20;px=ex+(t-.5)*.017;py=.199+.0038*math.sin(t*math.pi)
    # Embroidery follows the actual rounded head and remains above the pile.
    dx=px-head[0];dy=py-head[1];ux=dx*math.cos(tilt)+dy*math.sin(tilt);uy=-dx*math.sin(tilt)+dy*math.cos(tilt)
    z=head[2]+.052*math.sqrt(max(.03,1-(ux/.062)**2-abs(uy/.057)**(2/.88)))+.0012
    pts.append((px,py,z))
   tube(api,'Closed smiling embroidered puppy eye',pts,[.0008]*len(pts),thread,6)
  pts=bezier([(x-side*.018,.176,.066),(x-side*.013,.162,.067),(x+side*.009,.162,.065),(x+side*.014,.173,.063)],18)
  tube(api,'Small sewn muzzle smile',pts,[.00055]*len(pts),thread,6)
  # A subtly indented stitched toe line, without painted shadow.
  pts=bezier([(x+.013,.012,.057),(x+.013,.018,.062),(x+.014,.026,.062),(x+.015,.030,.060)],10)
  tube(api,'Fine paw seam',pts,[.00022]*len(pts),seam if side<0 else muzzle_white,5)
 # Crossed arms are continuous soft tubes, physically wrapping the partner.
 for name,pts,mat in [
  ('Honey puppy embracing white puppy',[(-.095,.140,.012),(-.058,.123,.068),(.015,.116,.081),(.061,.143,.042)],tan),
  ('White puppy embracing honey puppy',[(.094,.132,.005),(.059,.108,.071),(-.010,.121,.089),(-.061,.139,.046)],cream)]:
  p=bezier(pts,32);tube(api,name,p,[.014+.003*math.sin(i/32*math.pi) for i in range(33)],mat,20)
  soft_surface(api,name+' rounded paw',p[-1],(.020,.017,.020),mat,0,28,20,True,80)
 for side,mat in [(-1,tan),(1,cream)]:
  pts=bezier([(side*.091,.031,-.025),(side*.138,.012,-.028),(side*.145,.030,-.013),(side*.130,.043,-.012)],24)
  tube(api,'Curled puppy tail',pts,[.012*(1-i/30)+.002 for i in range(25)],mat,14)


def pillow(entry,api):
 w,h,d=entry['sizeM'];mat=cloth(entry,api,'pillow-cotton',(.84,.83,.78),strength=.12)
 # Fit the compressed pillow below the *actual triangulated cover*, including
 # its existing folds, rather than trusting an idealized height envelope.
 imported=set(bpy.data.objects);bpy.ops.import_scene.gltf(filepath=str(api['ROOT']/entry['coverModelPath']));imported=set(bpy.data.objects)-imported
 cv=[];cf=[]
 for ob in imported:
  if ob.type=='MESH':
   start=len(cv);cv.extend(ob.matrix_world@v.co for v in ob.data.vertices);cf.extend(tuple(start+i for i in p.vertices) for p in ob.data.polygons)
 cover=BVHTree.FromPolygons(cv,cf)
 for ob in imported:bpy.data.objects.remove(ob,do_unlink=True)
 px,py,pz=entry['localPose']['positionM']
 def fit(x,y,z):
  hit=cover.ray_cast(Vector((x+px,-z-pz,1)),Vector((0,0,-1)))[0]
  return (x,min(y,hit.z-py-.008) if hit else y,z)
 verts=[];uv=[];faces=[];n=72;rings=20
 for j in range(rings+1):
  phi=-math.pi/2+j/rings*math.pi
  for i in range(n+1):
   a=math.tau*i/n;c=math.cos(phi);x=w/2*math.copysign(abs(math.sin(a))**.48,math.sin(a))*c;z=d/2*math.copysign(abs(math.cos(a))**.48,math.cos(a))*c
   y=h/2+h/2*math.sin(phi)*(1-.08*math.cos(a*4));verts.append(fit(x,y,z));uv.append((i/n*8,j/rings*3))
 for j in range(rings):
  for i in range(n):a=j*(n+1)+i;faces.append((a,a+1,a+n+2,a+n+1))
 o=api['mesh']('Soft cotton pillow under the duvet',verts,faces,mat,uv)
 for p in o.data.polygons:p.use_smooth=True
 pts=[fit(w/2*math.copysign(abs(math.sin(a))**.48,math.sin(a)),h/2,d/2*math.copysign(abs(math.cos(a))**.48,math.cos(a))) for a in [i*math.tau/96 for i in range(97)]]
 tube(api,'Narrow pillowcase stitched perimeter',pts,[.0007]*len(pts),mat,6)


def duvet_pillow(entry,api):
 """Deform the existing mesh locally; keep its UVs, materials and remote folds."""
 before=set(bpy.data.objects);bpy.ops.import_scene.gltf(filepath=str(api['ROOT']/entry['baseMeshPath']))
 imported=set(bpy.data.objects)-before;active=api['active'];cx,cz=entry['pillowCenterXZ'];rx,rz=entry['supportRadiusXZ'];lift=entry['liftM']
 for ob in imported:
  if ob.type!='MESH':continue
  world=ob.matrix_world.copy();inverse=world.inverted()
  for v in ob.data.vertices:
   p=world@v.co;dx=(p.x-cx)/rx;dz=(-p.y-cz)/rz;r=dx*dx+dz*dz
   # Compact support is exactly zero away from the head. Existing folds remain.
   if r<1:p.z+=lift*(1-r)**2+.003*math.sin(dx*14+dz*3)*(1-r)**2
   v.co=inverse@p
  ob.data.update();ob.parent=active;ob.matrix_world=world;ob.name='Original duvet folds with gentle covered pillow rise'
 for ob in imported:
  if ob.type!='MESH':bpy.data.objects.remove(ob,do_unlink=True)
