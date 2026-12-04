"""Photo-supported desk pegboard and small mounting hardware; no room rebuild."""
import math
from mathutils import Vector

def desk_board(entry,api):
 mesh,box,rod,material,rounded,ring=(api[k] for k in ['mesh','box','rod','material','rounded','ring'])
 w,h,_=entry['sizeM'];front=.008;back=.002;rim=.010
 white=material('collection.desk-pegboard-white',(.78,.79,.75),.62)
 hardware=material('collection.desk-pegboard-foot-white',(.80,.81,.77),.55)
 screw=material('collection.desk-pegboard-fastener',(.55,.56,.53),.4)
 vertices=[];faces=[];rows=27
 for row in range(rows):
  cy=(h+(rows-1)*.020)/2-row*.020
  xs=[k*.040 for k in range(-6,7)] if row%2==0 else [k*.040+.020 for k in range(-7,7)]
  for col,cx in enumerate(xs):
   left=-w/2+rim if col==0 else (xs[col-1]+cx)/2;right=w/2-rim if col==len(xs)-1 else (xs[col+1]+cx)/2
   bottom=rim if row==rows-1 else cy-.010;top=h-rim if row==0 else cy+.010
   cap_points=[(.003*math.cos(a),center+.003*math.sin(a)) for center,start in [(.005,0),(-.005,math.pi)] for a in [start+i*math.pi/4 for i in range(5)]]
   angles=sorted(set([0,math.pi]+[math.atan2(y,x)%(2*math.pi) for x,y in cap_points]+[math.atan2(y-cy,x-cx)%(2*math.pi) for x,y in [(left,bottom),(right,bottom),(right,top),(left,top)]]))
   outer=[];inner=[]
   for a in angles:
    dx,dy=math.cos(a),math.sin(a);tx=((right-cx) if dx>0 else (left-cx))/dx if abs(dx)>1e-9 else 1e9;ty=((top-cy) if dy>0 else (bottom-cy))/dy if abs(dy)>1e-9 else 1e9;t=min(tx,ty)
    outer.append((cx+dx*t,cy+dy*t))
    # True capsule: straight sides and semicircular ends, 6 x 16mm estimated.
    radius=.003;half_straight=.005;side=radius/abs(dx) if abs(dx)>1e-9 else 1e9
    if abs(dy*side)<=half_straight:t=side
    else:
     center=math.copysign(half_straight,dy);b=dy*center;t=b+math.sqrt(max(0,b*b-half_straight**2+radius**2))
    inner.append((cx+dx*t,cy+dy*t))
   n=len(outer);k=len(vertices);vertices.extend([(x,y,z) for z in [back,front] for x,y in outer+inner])
   for j in range(n):
    a=(j+1)%n;faces.extend([(k+j,k+n+j,k+n+a,k+a),(k+2*n+j,k+2*n+a,k+3*n+a,k+3*n+j),(k+n+j,k+3*n+j,k+3*n+a,k+n+a)])
 panel=mesh('Desk staggered open capsule slots',vertices,faces,white);panel['slotRows']=rows;panel['slotPitchX']=.040;panel['slotPitchY']=.020
 outer=rounded(w,h,.010);inner=[(x,y+rim) for x,y in rounded(w-rim*2,h-rim*2,.0001)]
 ring('Desk rounded outer border',outer,inner,front,white)
 n=len(outer);mesh('Desk panel perimeter thickness',[(x,y,z) for z in [back,front] for x,y in outer],[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],white)
 for x in [-.220,.220]:
  box('Desk board upright foot bracket',(.024,.090,.010),(x,.033,.016),hardware,.007)
  box('Desk board resting foot',(.026,.010,.044),(x,-.005,.029),hardware,.004)
  for y in [.012,.073]:
   rod('Desk board round foot screw',(x,y,.021),(x,y,.023),.006,hardware,20)
   box('Desk board screw slot',(.004,.0006,.0004),(x,y,.0233),screw)

def mounting(entry,api):
 mesh,box,rod,material,rounded=(api[k] for k in ['mesh','box','rod','material','rounded'])
 white=material('collection.photo-mount-white',(.81,.82,.78),.50)
 silver=material('collection.photo-ball-chain',(.42,.44,.46),.26,1,.8)
 black=material('collection.photo-small-black-clips',(.018,.020,.023),.5)
 for cap in entry.get('roundCaps',[]):
  x,y,z=cap['positionM'];radius=cap.get('radiusM',.010)
  rod('White round pegboard cap',(x,y,z-.003),(x,y,z+.003),radius,white,24)
 for clip in entry.get('pillClips',[]):
  x,y,z=clip['positionM'];w,h=clip.get('sizeM',[.022,.075]);outline=rounded(w,h,w/2);n=len(outline)
  verts=[(u+x,v+y-h/2,depth+z) for depth in [-.0025,.0025] for u,v in outline]
  faces=[tuple(reversed(range(n))),tuple(range(n,n*2))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
  mesh('White elongated rounded clip',verts,faces,white)
 for holder in entry.get('ledgeClips',[]):
  x,y,z=holder;box('Small white badge retaining ledge',(.004,.014,.006),(x,y,z),white,.0015)
 for holder in entry.get('wireClips',[]):
  x,y,z=holder;rod('Small black photo retaining clip',(x,y-.004,z),(x,y+.004,z),.00065,black)
 verts=[];faces=[]
 for path in entry.get('chainPaths',[]):
  for start,end in zip(path,path[1:]):
   a,b=Vector(start),Vector(end);length=(b-a).length;count=max(1,int(length/.0024))
   rod('Fine metal ball-chain core',a,b,.00022,silver)
   for i in range(count+1):
    p=a.lerp(b,i/count);radius=.00072;k=len(verts);verts.append(tuple(p+Vector((0,radius,0))))
    for latitude in [math.pi/3,math.pi*2/3]:
     for j in range(6):verts.append(tuple(p+Vector((radius*math.sin(latitude)*math.cos(j*math.pi/3),radius*math.cos(latitude),radius*math.sin(latitude)*math.sin(j*math.pi/3)))))
    verts.append(tuple(p+Vector((0,-radius,0))))
    for j in range(6):
     n=(j+1)%6;faces.extend([(k,k+1+j,k+1+n),(k+1+j,k+7+j,k+7+n,k+1+n),(k+7+j,k+13,k+7+n)])
 if verts:
  o=mesh('Joined metal ball-chain beads',verts,faces,silver)
  for polygon in o.data.polygons:polygon.use_smooth=True
