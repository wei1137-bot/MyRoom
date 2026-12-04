"""Photo-fitted sewn plush panels and physical print frames. Y-up API, meters.

No hair particles, cloth simulation, invented back artwork or emissive print.
"""
import math
from pathlib import Path
import bpy


def framed_print(entry,api):
 box,material=api['box'],api['material']
 w,h,d=entry['sizeM'];b=entry['blackFrameM'];lean=entry.get('leanRad',0);offset=entry.get('baseYOffsetM',0)
 black=material('collection.third-frame-satin-black',(.012,.013,.014),.42)
 def part(name,size,pos,mat,bevel=0):
  x,y,z=pos;o=box(name,size,(x,y*math.cos(lean)-z*math.sin(lean),y*math.sin(lean)+z*math.cos(lean)),mat,bevel);o.rotation_euler.x=lean;return o
 part('Unknown plain frame back',(w+b*2,h+b*2,.009),(0,offset+h/2,-.008),black,.002)
 for x in [-w/2-b/2,w/2+b/2]:part('Black frame vertical rail',(b,h+b*2,.014),(x,offset+h/2,0),black,.0016)
 for y in [offset-b/2,offset+h+b/2]:part('Black frame horizontal rail',(w,b,.014),(0,y,0),black,.0016)
 for x in [-w*.30,w*.30]:
  box('Clear frame support flat foot',(.078,.003,.045),(x,.0015,.009),api['clear'],.001)
  part('Clear frame support front lip',(.078,.012,.003),(x,.009,.012),api['clear'],.001)


def plush(entry,api):
 mesh,rod,material=api['mesh'],api['rod'],api['material']
 normal=bpy.data.images.load(str(api['ROOT']/entry['normalTexturePath']));normal.colorspace_settings.name='Non-Color'
 def fabric(key,color,rough=.91,satin=False):
  m=material('collection.plush-'+key,color,rough);b=m.node_tree.nodes.get('Principled BSDF');b.inputs['Sheen Weight'].default_value=.26 if not satin else .12
  tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=normal;n=m.node_tree.nodes.new('ShaderNodeNormalMap');n.inputs['Strength'].default_value=.17 if not satin else .08;m.node_tree.links.new(tex.outputs['Color'],n.inputs['Color']);m.node_tree.links.new(n.outputs['Normal'],b.inputs['Normal']);return m
 hair=fabric('ivory-grey-pile',(.67,.65,.59));skin=fabric('warm-face',(.86,.71,.62));white=fabric('ivory-satin',(.85,.84,.79),.34,True)
 charcoal=fabric('charcoal-waist-and-shoes',(.037,.039,.038),.82);lavender=fabric('lavender-cloth-bow',(.62,.60,.77));seam=fabric('ivory-stitch',(.55,.54,.48));red=fabric('red-embroidered-eye',(.46,.006,.018));dark=fabric('dark-red-eye-thread',(.16,.003,.007));highlight=fabric('eye-white-embroidery',(.91,.91,.85));gold=fabric('gold-leaf-and-brooch',(.49,.29,.075),.56)
 cx,cy,cz=0,.202,0;rx,ry,rz=.078,.071,.058
 def face_z(x,y,extra=0):return cz+rz*math.sqrt(max(.02,1-(x/rx)**2-abs((y-cy)/ry)**(2/.91)))+extra
 def surface(name,verts,faces,mat,uv=None):
  o=mesh(name,verts,faces,mat,uv)
  for p in o.data.polygons:p.use_smooth=True
  return o
 def ellipsoid(name,center,radius,mat,segments=40,rings=22):
  # Sewn, slightly squared cushion profile instead of a stack of rigid spheres.
  verts=[];uv=[];faces=[]
  for j in range(rings+1):
   phi=-math.pi/2+math.pi*j/rings
   for i in range(segments+1):
    theta=2*math.pi*i/segments;x=math.cos(phi)*math.sin(theta);z=math.cos(phi)*math.cos(theta);y=math.sin(phi)
    verts.append((center[0]+radius[0]*x,center[1]+radius[1]*math.copysign(abs(y)**.91,y),center[2]+radius[2]*z));uv.append((i/segments*5,j/rings*4))
  for j in range(rings):
   for i in range(segments):a=j*(segments+1)+i;faces.append((a,a+1,a+segments+2,a+segments+1))
  return surface(name,verts,faces,mat,uv)
 def line(name,points,r,mat):
  for a,b in zip(points,points[1:]):rod(name,a,b,r,mat,6)
 def flat_patch(name,outline,z,mat,bulge=0):
  # A thick quilted applique with its own cut silhouette and folded center.
  x=sum(p[0] for p in outline)/len(outline);y=sum(p[1] for p in outline)/len(outline);verts=[(x,y,z+bulge)]+[(a,b,z) for a,b in outline];n=len(outline)
  faces=[(0,i+1,(i+1)%n+1) for i in range(n)]
  if sum(outline[i][0]*outline[(i+1)%n][1]-outline[(i+1)%n][0]*outline[i][1] for i in range(n))<0:faces=[tuple(reversed(f)) for f in faces]
  o=surface(name,verts,faces,mat,[(a*100,b*100) for a,b,_ in verts]);s=o.modifiers.new('Sewn fabric applique thickness','SOLIDIFY');s.thickness=.0007;return o
 ellipsoid('Single fitted stuffed face',(cx,cy,cz),(rx,ry,rz),skin,64,36)
 # Hair scalp: front scallops, lower side hem and rounded back form one shell.
 seg=72;rings=24;verts=[];uv=[];faces=[]
 for j in range(rings+1):
  for i in range(seg+1):
   theta=-math.pi+2*math.pi*i/seg
   # Sewn bang tips follow the reference rather than a smooth helmet edge.
   profile=[(-math.pi,2.40),(-1.57,2.15),(-1.15,2.05),(-.85,1.53),(-.65,1.84),(-.45,1.50),(-.10,1.83),(.25,1.48),(.62,1.78),(.80,1.49),(1.05,1.95),(1.57,2.15),(math.pi,2.40)]
   limit=2.4
   for (ta,va),(tb,vb) in zip(profile,profile[1:]):
    if ta<=theta<=tb:
     t=(theta-ta)/(tb-ta);t=t*t*(3-2*t);limit=va+(vb-va)*t;break
   a=.015+(limit-.015)*j/rings;x=(rx+.002)*math.sin(a)*math.sin(theta);y=cy+(ry+.002)*math.copysign(abs(math.cos(a))**.91,math.cos(a));z=(rz+.002)*math.sin(a)*math.cos(theta)
   verts.append((x,y,z));uv.append((i/seg*8,j/rings*6))
 for j in range(rings):
  for i in range(seg):a=j*(seg+1)+i;faces.append((a,a+seg+1,a+seg+2,a+1))
 cap=surface('Sewn continuous scalloped hair cap',verts,faces,hair,uv);cap.modifiers.new('Layered fabric hair thickness','SOLIDIFY').thickness=.0012
 # Side panels are curved sewn flaps with a pointed lower cloth hem.
 for side in [-1,1]:
  verts=[];uv=[];faces=[];nx=10;ny=20
  for j in range(ny+1):
   v=j/ny
   for i in range(nx+1):
    u=i/nx;x=side*(.049+.026*u-.004*v);y=.210-.091*v+.010*(u-.5)**2-.010*v**6*math.sin(u*math.pi)**2;z=.032-.038*u+.004*math.sin(v*math.pi)+.003*math.sin(u*math.pi)
    verts.append((x,y,z));uv.append((u*3,v*5))
  for j in range(ny):
   for i in range(nx):a=j*(nx+1)+i;f=(a,a+1,a+nx+2,a+nx+1);faces.append(tuple(reversed(f)) if side==1 else f)
  panel=surface('Layered side hair cloth panel',verts,faces,hair,uv);panel.modifiers.new('Soft hair panel backing','SOLIDIFY').thickness=.002
 # Fine seams follow the rear sewn panels; they are never dark outline strokes.
 for theta in [-2.6,-2.0,2.0,2.6]:
  pts=[]
  for j in range(17):
   a=.16+2.06*j/16;pts.append(((rx+.0025)*math.sin(a)*math.sin(theta),cy+(ry+.0025)*math.cos(a),(rz+.0025)*math.sin(a)*math.cos(theta)))
  line('Soft hair panel stitch',pts,.00019,seam)
 def eye_disc(name,x,y,a,b,mat,extra):
  verts=[(x,y,face_z(x,y,extra))];uv=[(.5,.5)]
  for i in range(49):
   t=i*math.pi/24;px=x+a*math.cos(t);py=y+b*math.sin(t);verts.append((px,py,face_z(px,py,extra)));uv.append((.5+.5*math.cos(t),.5+.5*math.sin(t)))
  return surface(name,verts,[(0,i+1,i+2) for i in range(48)],mat,uv)
 for side in [-1,1]:
  x=side*.027;y=.182
  eye_disc('Dark stitched oval eye border',x,y,.0107,.0155,dark,.0006);eye_disc('Red oval embroidered iris',x,y,.0091,.0136,red,.00085)
  for i in range(9):
   ex=x-.0075+i*.001875;dy=.0117*math.sqrt(max(0,1-((ex-x)/.0085)**2));points=[(ex,y-dy+j*dy/4,face_z(ex,y-dy+j*dy/4,.00105)) for j in range(9)];line('Parallel eye satin stitches',points,.00011,red)
  eye_disc('White embroidered eye highlight',x+.0013,y+.0052,.0041,.0047,highlight,.0013)
  points=[]
  for i in range(22):
   a=i*math.pi*2/21;px=x+.0013+.0022*math.cos(a);py=y+.0052+.0026*math.sin(a);points.append((px,py,face_z(px,py,.00155)))
  line('Red highlight thread ring',points,.00022,red)
  ellipsoid('Small plush ear',(side*.075,.176,-.004),(.010,.015,.009),skin,24,16)
 line('Small embroidered smile',[(x,.157+.0015*(x/.006)**2,face_z(x,.157+.0015*(x/.006)**2,.001)) for x in [-.006,-.004,-.002,0,.002,.004,.006]],.00048,seam)
 # A continuous fitted dress with folds; the hem and waist are separate sewn layers.
 def dress(name,levels,mat,fold=.0015):
  verts=[];uv=[];faces=[];n=64
  for j,(y,xr,zr) in enumerate(levels):
   for i in range(n+1):
    a=i*2*math.pi/n;wave=fold*math.cos(a*12)*(1-j/max(1,len(levels)-1));verts.append(((xr+wave)*math.sin(a),y,(zr+wave)*math.cos(a)));uv.append((i/n*8,j/len(levels)*3))
  for j in range(len(levels)-1):
   for i in range(n):a=j*(n+1)+i;faces.append((a,a+1,a+n+2,a+n+1))
  faces.extend([tuple(reversed(range(n+1))),tuple((len(levels)-1)*(n+1)+i for i in range(n+1))]);return surface(name,verts,faces,mat,uv)
 dress('Fitted satin dress with soft skirt pleats',[(.033,.047,.031),(.045,.047,.031),(.060,.041,.030),(.080,.035,.027),(.102,.037,.027),(.121,.030,.022)],white)
 dress('Charcoal diagonal waist ribbon',[(.067,.0415,.0308),(.072,.040,.0305),(.080,.0375,.0293),(.084,.036,.028)],charcoal,.0001)
 # Gathered ruffle strip, modeled as a continuous folded textile mesh.
 verts=[];faces=[];uv=[];n=160
 for j in range(4):
  for i in range(n+1):
   a=i*2*math.pi/n;pleat=.0012*math.cos(a*40);x=(.048+pleat)*math.sin(a);z=(.032+pleat)*math.cos(a);y=.030+j*.0026+.0005*math.cos(a*40)
   verts.append((x,y,z));uv.append((i/n*12,j/4))
 for j in range(3):
  for i in range(n):a=j*(n+1)+i;faces.append((a,a+1,a+n+2,a+n+1))
 frill=surface('Gathered satin hem lace with forty pleats',verts,faces,white,uv);frill.modifiers.new('Ruffle fabric thickness','SOLIDIFY').thickness=.0004
 for side in [-1,1]:
  ellipsoid('Soft black fabric shoe',(side*.019,.019,.002),(.017,.019,.022),charcoal,28,18)
  ellipsoid('Stuffed sleeve',(side*.039,.103,.000),(.012,.026,.015),white,28,18)
  ellipsoid('Small cloth hand',(side*.045,.088,.015),(.010,.012,.010),skin,24,16)
 # Neck ribbon / narrow front collar.
 for y in [.112,.116]:line('Collar stitched trim',[(-.029,y,.021),(-.014,y-.002,.027),(0,y-.003,.029),(.014,y-.002,.027),(.029,y,.021)],.00055,white)
 flat_patch('Dark triangular collar inset',[(-.019,.115),(.019,.115),(0,.102)],.028,charcoal)
 flat_patch('Small gold brooch rim',[(0,.115),(.0035,.109),(0,.101),(-.0035,.109)],.029,gold,.0004)
 flat_patch('Red brooch inset',[(0,.113),(.002,.109),(0,.103),(-.002,.109)],.030,red,.0003)
 # Large lavender fabric bow/leaf ornament fitted to upper-left of the plush head.
 flat_patch('Lavender bow upper loop',[(-.069,.252),(-.074,.263),(-.066,.274),(-.055,.280),(-.042,.277),(-.040,.265),(-.050,.251)],.045,lavender,.003)
 flat_patch('Lavender bow right loop',[(-.050,.254),(-.040,.270),(-.027,.278),(-.014,.274),(-.012,.266),(-.025,.254),(-.042,.248)],.047,lavender,.003)
 flat_patch('Lavender bow lower tails',[(-.049,.252),(-.062,.249),(-.074,.233),(-.069,.223),(-.059,.226),(-.055,.214),(-.045,.225),(-.034,.236)],.048,lavender,.002)
 line('Gold leaf branch on bow',[(-.064,.219,.052),(-.050,.241,.053),(-.035,.263,.053),(-.031,.279,.052)],.00075,gold)
 for x,y,a,b in [(-.030,.272,.005,.010),(-.043,.256,.007,.004),(-.051,.241,.006,.0035)]:
  poly=[(x+a*math.sin(t),y+b*math.cos(t)) for t in [j*math.pi/8 for j in range(16)]];flat_patch('Gold appliqued leaf',poly,.053,gold,.0003)
 for points in [[(-.069,.263,.049),(-.058,.260,.051),(-.050,.252,.052)],[(-.025,.269,.051),(-.034,.261,.052),(-.046,.253,.052)],[(-.066,.232,.052),(-.057,.234,.052),(-.050,.243,.052)]]:line('Lavender bow fold stitching',points,.00024,seam)
 # White satin shoulder bow, visible on the right of the reference photograph.
 flat_patch('Satin shoulder bow upper loop',[(.029,.117),(.036,.132),(.052,.144),(.056,.128),(.047,.116)],.033,white,.004)
 flat_patch('Satin shoulder bow lower loop',[(.031,.115),(.046,.118),(.059,.111),(.048,.100),(.036,.107)],.034,white,.003)
 flat_patch('Satin shoulder ribbon tail',[(.036,.113),(.046,.111),(.042,.092),(.033,.097)],.035,white,.001)
 line('Small thread loop for hanging',[(-.004,.273,-.008),(0,.282,-.005),(.004,.273,-.008)],.00075,white)
