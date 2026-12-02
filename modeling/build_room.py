"""Editable first-pass meshes from v1-layout.json. Run with the pinned portable Blender.

All helper arguments use meters / Y-up. Conversion to Blender Z-up happens once
in helpers; glTF export converts back. No room shadow is baked into a texture.
"""
import bpy, math, json, sys, random, hashlib, time
from pathlib import Path
from mathutils import Vector, Quaternion

ROOT=Path(__file__).resolve().parent.parent
LAYOUT=json.loads((ROOT/'modeling/v1-layout.json').read_text(encoding='utf-8'))
SCENE=json.loads((ROOT/'modeling/v1-prepared-scene.json').read_text(encoding='utf-8'))
SRC=ROOT/'assets/source/v1'; RUN=ROOT/'assets/runtime/v1'; TEX=ROOT/'assets/source/textures-v1'
SRC.mkdir(parents=True,exist_ok=True); RUN.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.scene.unit_settings.system='METRIC'; bpy.context.scene.unit_settings.scale_length=1
random.seed(42)
materials={}; collection=None; active_root=None
def convert(v): return (v[0],-v[2],v[1])
def attach(ob):
    for c in list(ob.users_collection): c.objects.unlink(ob)
    collection.objects.link(ob)
    if active_root: ob.parent=active_root
    return ob
def mat(name): return materials[name]
def assign(ob, material):
    ob.data.materials.append(mat(material) if isinstance(material,str) else material)
    return ob
def box(name,size,center=(0,0,0),material='black-plastic',bevel=.002):
    bpy.ops.mesh.primitive_cube_add(size=1,location=convert(center));ob=attach(bpy.context.object);ob.name=name
    ob.dimensions=(size[0],size[2],size[1]);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    assign(ob,material)
    if bevel>0:
        mod=ob.modifiers.new('Editable edge radius','BEVEL');mod.width=min(bevel,min(size)*.3);mod.segments=3
        ob.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
    return ob
def rod(name,a,b,r=.009,material='black-paint',vertices=20):
    av,bv=Vector(convert(a)),Vector(convert(b));delta=bv-av
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=r,depth=delta.length,location=(av+bv)/2)
    ob=attach(bpy.context.object);ob.name=name;ob.rotation_mode='QUATERNION';ob.rotation_quaternion=delta.to_track_quat('Z','Y');assign(ob,material)
    for poly in ob.data.polygons:poly.use_smooth=True
    mod=ob.modifiers.new('Soft cylinder rim','BEVEL');mod.width=min(.0015,r*.15);mod.segments=2
    return ob
def sphere(name,size,center,material='black-plastic',segments=32,rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments,ring_count=rings,radius=.5,location=convert(center));ob=attach(bpy.context.object);ob.name=name
    ob.scale=(size[0],size[2],size[1]);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);assign(ob,material)
    for p in ob.data.polygons:p.use_smooth=True
    return ob
def surface(name,vertices,faces,material,uvs=None,solidify=0):
    mesh=bpy.data.meshes.new(name);mesh.from_pydata([convert(v) for v in vertices],[],faces);mesh.update();ob=bpy.data.objects.new(name,mesh);attach(ob);assign(ob,material)
    for p in mesh.polygons:p.use_smooth=True
    if uvs:
        uv=mesh.uv_layers.new(name='UVMap')
        for poly in mesh.polygons:
            for index in poly.loop_indices:uv.data[index].uv=uvs[mesh.loops[index].vertex_index]
    if solidify:
        mod=ob.modifiers.new('Editable surface thickness','SOLIDIFY');mod.thickness=solidify
    return ob
def curve(name,points,radius,material):
    cu=bpy.data.curves.new(name,'CURVE');cu.dimensions='3D';cu.bevel_depth=radius;cu.bevel_resolution=2;cu.resolution_u=12
    spline=cu.splines.new('BEZIER');spline.bezier_points.add(len(points)-1)
    for point,co in zip(spline.bezier_points,points):point.co=convert(co);point.handle_left_type='AUTO';point.handle_right_type='AUTO'
    ob=bpy.data.objects.new(name,cu);attach(ob);assign(ob,material);return ob
def label(text,center,size=.012,material='keycap-white'):
    cu=bpy.data.curves.new('Label '+text,'FONT');cu.body=text;cu.size=size;cu.align_x='CENTER';cu.extrude=.0001
    ob=bpy.data.objects.new('Label '+text,cu);attach(ob);ob.location=convert(center);ob.rotation_euler=(math.pi/2,0,0);assign(ob,material)
    return ob
def rim(name,w,h,z,y=0,material='black-paint',thick=.014):
    box(name+'.top',(w,thick,.022),(0,y+h,z),material)
    box(name+'.bottom',(w,thick,.022),(0,y,z),material)
    for sign in [-1,1]:box(name+'.side', (thick,h,.022),(sign*(w-thick)/2,y+h/2,z),material)
def emission(name,color=(1,1,1),strength=1,texture=False):
    material=bpy.data.materials.new(name);material.use_nodes=True;bs=material.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*color,1);bs.inputs['Roughness'].default_value=.35
    bs.inputs['Emission Color'].default_value=(*color,1);bs.inputs['Emission Strength'].default_value=strength
    if texture:
        image=bpy.data.images.load(str(TEX/'display-content.png'),check_existing=True);tex=material.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image
        material.node_tree.links.new(tex.outputs['Color'],bs.inputs['Base Color']);material.node_tree.links.new(tex.outputs['Color'],bs.inputs['Emission Color'])
    return material

for record in SCENE['materials']:
    key=record['id'].split('.',1)[1];m=bpy.data.materials.new(record['id']);m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF');color=record['baseColorLinear']['value'];bs.inputs['Base Color'].default_value=(*color,1)
    for field,socket in [('roughness','Roughness'),('metalness','Metallic'),('transmission','Transmission Weight'),('ior','IOR')]:bs.inputs[socket].default_value=record[field]['value']
    if key.startswith('fabric'):bs.inputs['Sheen Weight'].default_value=.22
    detail={'carpet':'carpet','desk-wood':'wood','fabric-white':'cloth','fabric-gray':'cloth','black-mesh':'mesh','speaker-cloth':'mesh'}.get(key)
    if detail:
        # Micro-normal maps contain no directional illumination. Source node remains editable.
        tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=bpy.data.images.load(str(TEX/f'{detail}-normal.png'),check_existing=True);tex.image.colorspace_settings.name='Non-Color'
        normal=m.node_tree.nodes.new('ShaderNodeNormalMap');normal.inputs['Strength'].default_value=.55 if detail=='carpet' else .24
        m.node_tree.links.new(tex.outputs['Color'],normal.inputs['Color']);m.node_tree.links.new(normal.outputs['Normal'],bs.inputs['Normal'])
        if key in ['carpet','desk-wood','fabric-white']:
            albedo=m.node_tree.nodes.new('ShaderNodeTexImage');albedo.image=bpy.data.images.load(str(TEX/f'{detail}-albedo.png'),check_existing=True);m.node_tree.links.new(albedo.outputs['Color'],bs.inputs['Base Color'])
    materials[key]=m
materials['emit.floor']=emission('emit.floor',(1,.86,.67),4)
materials['emit.halo-front']=emission('emit.halo-front',(1,.85,.64),2)
materials['emit.halo-back']=emission('emit.halo-back',(1,.85,.64),2)
materials['emit.monitor']=emission('emit.monitor',(1,1,1),.45,True)
materials['emit.laptop']=emission('emit.laptop',(1,1,1),.35,True)
materials['emit.fan']=emission('emit.fan',(1,.9,.75),0)
for image in bpy.data.images:
    if image.source=='FILE' and not image.packed_file:image.pack()

def wall_segments(width,height,openings,material):
    # openings: x center / width / bottom / height, in asset-local Y-up.
    cuts=[-width/2,width/2]
    for x,w,b,h in openings:cuts.extend([x-w/2,x+w/2])
    cuts=sorted(set(cuts))
    for a,b in zip(cuts,cuts[1:]):
        middle=(a+b)/2;opening=next((o for o in openings if o[0]-o[1]/2<middle<o[0]+o[1]/2),None)
        if opening:
            _,_,bottom,h=opening
            if bottom>0:box('Wall below opening',(b-a,bottom,.10),(middle,bottom/2,0),material,0)
            if bottom+h<height:box('Wall above opening',(b-a,height-bottom-h,.10),(middle,(bottom+h+height)/2,0),material,0)
        else:box('Wall pier',(b-a,height,.10),(middle,height/2,0),material,0)
    for a,b in zip(cuts,cuts[1:]):
        mid=(a+b)/2
        if not any(o[2]==0 and o[0]-o[1]/2<mid<o[0]+o[1]/2 for o in openings):box('Black skirting',(b-a,.075,.016),(mid,.0375,.059),'black-paint',.001)

def recipe(item):
    kind=item['recipe'];w,h,d=item['size'];m=item['material']
    if kind=='floor':
        # Photo-estimated entry recess is represented explicitly, not hidden under a rectangle.
        W=LAYOUT['room']['width'];D=LAYOUT['room']['depth'];F=LAYOUT['room']['closetFrontZ'];R=LAYOUT['room']['recessX']
        vertices=[(x-W/2,h,z-D/2) for x,z in [(0,0),(W,0),(W,F),(R,F),(R,D),(0,D)]]
        surface('Carpet footprint',vertices,[(0,5,4,3,2,1)],m,[(v[0]*8,v[2]*8) for v in vertices],solidify=.035)
    elif kind=='ceiling':
        W=LAYOUT['room']['width'];D=LAYOUT['room']['depth'];F=LAYOUT['room']['closetFrontZ'];R=LAYOUT['room']['recessX']
        vertices=[(x-W/2,0,z-D/2) for x,z in [(0,0),(W,0),(W,F),(R,F),(R,D),(0,D)]]
        surface('Ceiling footprint',vertices,[tuple(range(6))],m,solidify=.04)
    elif kind=='wall':
        box('Surface',(w,h,d),(0,h/2,0),m,0)
        if kind=='wall':
            if w<d:box('Black skirting',(.018,.075,d),(.058 if item['id']=='wall-west' else -.058,.0375,0),'black-paint',.001)
            else:box('Black skirting',(w,.075,.018),(0,.0375,-.058),'black-paint',.001)
    elif kind=='window-wall':
        window=LAYOUT['window'];wall_segments(w,h,[(window['left']+window['width']/2-w/2,window['width'],window['bottom'],window['height'])],m)
    elif kind=='entry-wall':wall_segments(w,h,[(.01,.9514,0,2.13)],m)
    elif kind=='closet-wall':
        door=next(o for o in LAYOUT['objects'] if o['id']=='door-closet');wall_segments(w,h,[(door['position'][0]-item['position'][0],.9514,0,2.13)],m)
    elif kind=='door':
        box('Door leaf',(w,h,.038),(0,h/2,0),m,.006)
        for cy,ch in [(1.39,.88),(.44,.60)]:
            box('Recessed panel',(w-.22,ch,.016),(0,cy,.026),m,.008)
            rim('Raised panel moulding',w-.17,ch+.05,.032,cy-ch/2-.025,m,.022)
        rim('Door casing',w+.13,h+.055,.016,0,m,.065)
        rod('Door handle rose',(-w*.36,.94,.037),(-w*.36,.94,.067),.028,m)
        rod('Door lever',(-w*.36,.94,.080),(-w*.18,.94,.080),.009,m)
        for y in [.32,1.03,1.78]:box('Hinge',(.016,.065,.014),(w/2,y,.015),'dark-metal',.002)
    elif kind=='blinds':
        box('White headrail',(w,.09,.085),(0,h-.045,0),m,.004)
        for x in [-w/2+.025,w/2-.025]:box('Window frame upright',(.05,h,.07),(x,h/2,-.015),m,.003)
        box('Window sill',(w+.055,.035,.12),(0,.02,.018),m,.004)
        count=32
        for i in range(count):
            y=.07+i*(h-.16)/(count-1)
            ob=box(f'Blind slat {i+1}',(w-.06,.008,.05),(0,y,.025),m,.002);ob.rotation_euler.x=math.radians(-68)
        for x in [-w*.34,0,w*.34]:rod('Ladder tape',(x,.055,.055),(x,h-.09,.055),.0013,m,8)
        curve('Blind pull cord',[(w*.44,h-.12,.07),(w*.44,h*.5,.07),(w*.44,h*.25,.08)],.0012,'blind-white')
    elif kind=='desk':
        box('Rounded wood desktop',(w,.028,d),(0,h-.014,0),m,.018)
        for x in [-w*.39,w*.39]:
            box('Standing desk foot',(.065,.027,d*.88),(x,.0135,0),'black-paint',.008)
            box('Telescopic leg outer',(.06,h*.46,.07),(x,h*.25,0),'black-paint',.005)
            box('Telescopic leg inner',(.05,h*.48,.06),(x,h*.70,0),'black-paint',.004)
            box('Desktop support',(.24,.025,.055),(x,h-.055,0),'black-paint',.004)
        box('Cross rail',(w*.80,.065,.055),(0,h-.11,-d*.17),'black-paint',.004)
        box('Desk control panel',(.13,.025,.025),(-w*.37,h-.06,d*.47),'dark-metal',.004)
        for i in range(6):sphere('Control button',(.007,.003,.005),(-w*.41+i*.018,h-.058,d*.488),'keycap-white',12,8)
        curve('Monitor cable',[(0,h-.03,-d*.3),(.12,h-.18,-d*.36),(.30,.31,-d*.37),(.5,.20,-d*.34)],.003,'rubber')
    elif kind=='bed-frame':
        for x in [-w/2+.025,w/2-.025]:box('Long platform rail',(.035,.19,d-.05),(x,.185,0),m,.004)
        for z in [-d/2+.025,d/2-.025]:box('Bed end rail',(w,.19,.035),(0,.185,z),m,.003)
        for i in range(14):box('Mattress slat',(w-.06,.018,.045),(0,.265,-d*.44+i*d*.88/13),'black-paint',.002)
        for x in [-w*.45,0,w*.45]:
            for z in [-d*.43,d*.43]:box('Bed support',(.045,.24,.045),(x,.12,z),m,.002)
        box('Flat black headboard',(w,h-.20,.028),(0,.20+(h-.20)/2,-d/2+.014),m,.006)
        for z in [-.53,.15,.73]:box('Under-bed fabric storage box',(w*.40,.23,.53),(-w*.26,.115,z),'fabric-gray',.009)
    elif kind=='mattress':box('Soft rounded mattress',(w,h,d),(0,h/2,0),m,.07)
    elif kind=='duvet':
        nx,nz=72,96;verts=[];faces=[];uv=[]
        for j in range(nz+1):
            v=j/nz;z=(v-.5)*d
            for i in range(nx+1):
                u=i/nx;rawx=(u-.5)*w;x=rawx
                if abs(x)>.75:x=math.copysign(.75+(1-math.exp(-(abs(x)-.75)*16))*.025,x)
                drape=max(abs(rawx)-.72,0)*2.25+max(z-.94,0)*1.9
                folds=.010*math.sin(x*8+z*4)+.006*math.sin(z*13+x*7)
                ridge=0
                for k in range(11):
                    center=-.66+k*.127+.075*math.sin(z*2.7+k*1.8)+.045*z*math.sin(k)
                    width=.014+.008*(1+math.sin(k*2.9))
                    amplitude=.012+.015*(1+math.cos(k*3.2))
                    ridge+=amplitude*math.exp(-((x-center)/width)**2)*(.48+.52*math.sin(z*2+k)**2)
                top=.060+folds+ridge-drape+.012*math.sin(v*10)*math.sin(u*7)
                verts.append((x,top,z));uv.append((u*4,v*5))
        for j in range(nz):
            for i in range(nx):
                a=j*(nx+1)+i;faces.append((a,a+nx+1,a+nx+2,a+1))
        surface('Editable fitted duvet folds',verts,faces,m,uv,solidify=.007)
    elif kind=='black-shelf':
        for x in [-w/2+.012,w/2-.012]:
            for z in [-d/2+.012,d/2-.012]:box('Square black upright',(.019,h,.019),(x,h/2,z),m,.003)
        for y in [.025,.425,.825,1.225,h-.015]:
            box('Glass shelf',(w-.025,.004,d-.025),(0,y,0),'glass',.001)
            for x in [-w/2+.01,w/2-.01]:box('Shelf rail side',(.018,.022,d),(x,y-.008,0),m,.002)
            for z in [-d/2+.01,d/2-.01]:box('Shelf rail front/back',(w,.022,.018),(0,y-.008,z),m,.002)
    elif kind=='baggebo':
        for x in [-w/2+.009,w/2-.009]:
            for z in [-d/2+.009,d/2-.009]:box('White metal upright',(.018,h,.018),(x,h/2,z),m,.002)
        for y in [.09,h-.01]:box('Metal top/bottom',(w,.015,d),(0,y,0),m,.003)
        for y in [.40,.78]:box('Tempered glass shelf',(w-.025,.004,d-.025),(0,y,0),'glass',.001)
        box('Rear white panel',(w-.02,h-.11,.006),(0,(h+.09)/2,-d/2+.004),m,.001)
        for x in [-w/2+.008,w/2-.008]:
            # Editable open side mesh; wire spacing is an approximation from photographs.
            for j in range(28):rod('Mesh vertical wire',(x,.11,-d/2+.02+j*(d-.04)/27),(x,h-.025,-d/2+.02+j*(d-.04)/27),.0007,m,6)
            for j in range(45):rod('Mesh horizontal wire',(x,.11+j*(h-.14)/44,-d/2+.02),(x,.11+j*(h-.14)/44,d/2-.02),.0007,m,6)
        box('Glass door',(w-.028,h-.14,.003),(0,(h+.09)/2,d/2-.002),'glass',.0006)
        rim('Door white frame',w-.015,h-.12,d/2+.001,.10,m,.014)
        sphere('White round door knob',(.017,.017,.017),(w*.37,h*.50,d/2+.012),m,16,10)
    elif kind=='clear-shelf':
        for x in [-w/2+.015,w/2-.015]:
            for z in [-d/2+.015,d/2-.015]:rod('Clear round leg',(x,0,z),(x,h,z),.007,m,16)
        for y in [h*.47,h-.004]:box('Clear acrylic shelf',(w,.006,d),(0,y,0),m,.002)
    elif kind=='trolley':
        for y in [.12,.36,h-.035]:
            box('Tray floor',(w-.018,.008,d-.018),(0,y,0),m,.014)
            for z in [-d/2+.012,d/2-.012]:box('Rounded tray long rim',(w-.01,.060,.018),(0,y+.025,z),m,.018)
            for x in [-w/2+.012,w/2-.012]:box('Rounded tray short rim',(.018,.060,d-.03),(x,y+.025,0),m,.018)
        for x in [-w*.40,w*.40]:
            curve('Bent side frame',[(x,.04,-d*.35),(x,h-.045,-d*.35),(x,h-.005,0),(x,h-.045,d*.35),(x,.04,d*.35)],.009,m)
            for z in [-d*.35,d*.35]:
                rod('Caster fork',(x,.015,z),(x,.07,z),.006,m)
                rod('Caster wheel',(x-.009,.025,z),(x+.009,.025,z),.025,'rubber',20)
    elif kind=='monitor':
        box('Monitor stand base',(.26,.012,d),(0,.006,.0),m,.015)
        box('Monitor stand neck',(.052,.13,.035),(0,.075,-.025),m,.006)
        box('Display housing',(w,.355,.035),(0,h-.1775,-.015),m,.009)
        sw=.5977;sh=.3362;y=h-.1775
        surface('Active 27 inch display',[(-sw/2,y-sh/2,.004),(sw/2,y-sh/2,.004),(sw/2,y+sh/2,.004),(-sw/2,y+sh/2,.004)],[(0,1,2,3)],materials['emit.monitor'],[(0,0),(1,0),(1,1),(0,1)])
        label('AOC',(0,h-.355+.006,.005),.009)
    elif kind=='speaker':
        box('Speaker enclosure',(w,h,d-.010),(0,h/2,-.005),'black-plastic',.005)
        # Actual grille remains attached in references, so drivers are not invented on its surface.
        box('Fitted black fabric grille',(w-.004,h-.004,.010),(0,h/2,d/2-.005),m,.008)
        label('SONY',(0,.024,d/2+.0002),.008,'fabric-gray')
    elif kind=='speaker-stand':
        box('Bottom plate',(w,.009,d),(0,.0045,0),m,.005);box('Top plate',(w*.85,.006,d*.85),(0,h-.003,0),m,.004)
        rod('Support column',(0,.008,0),(0,h-.004,0),.022,m)
    elif kind=='halo2':
        rod('Cylindrical lamp bar',(-w/2,h-.013,.022),(w/2,h-.013,.022),.013,m,32)
        box('Front diffuser',(w-.024,.006,.012),(0,h-.026,.025),'emit.halo-front',.003)
        box('Monitor clip',(.07,.05,.045),(0,.025,0),m,.008)
        rod('Rear diffuser housing',(0,.054,-.105),(0,.054,-.082),.040,m,40)
        rod('Rear luminous disk',(0,.054,-.108),(0,.054,-.106),.036,'emit.halo-back',40)
    elif kind=='halo-controller':
        rod('Circular controller',(0,0,0),(0,h,0),w/2,m,48)
        rod('Glossy top',(0,h-.001,0),(0,h,0),w*.43,'black-plastic',48)
        for angle in [-1.1,0,1.1]:sphere('Touch icon',(.003,.001,.003),(math.sin(angle)*.022,h+.0002,math.cos(angle)*.022),'fabric-gray',12,8)
    elif kind=='laptop':
        box('Laptop lower chassis',(w,.018,.245),(0,.009,.018),m,.007)
        for row in range(5):
            for col in range(14):box('Laptop key',(.018,.0018,.016),(-.143+col*.022,.019,-.045+row*.021),'black-paint',.001)
        box('Touchpad',(.10,.001,.052),(0,.018,.104),'dark-metal',.005)
        # A tilted screen is an editable thin mesh; the image is emitted content, not baked room light.
        sh=.21;zb=-.104;tilt=.28
        verts=[(-w/2,.025,zb),(w/2,.025,zb),(w/2,.025+sh,zb-sh*tilt),(-w/2,.025+sh,zb-sh*tilt)]
        surface('Laptop screen housing',verts,[(0,1,2,3)],m,solidify=.006)
        sw=w-.018;inner=[(-sw/2,.036,zb+.002),(sw/2,.036,zb+.002),(sw/2,.025+sh-.012,zb-(sh-.012)*tilt+.002),(-sw/2,.025+sh-.012,zb-(sh-.012)*tilt+.002)]
        surface('Laptop active display',inner,[(0,1,2,3)],materials['emit.laptop'],[(0,0),(1,0),(1,1),(0,1)])
    elif kind=='riser':box('Laptop cardboard riser',(w,h,d),(0,h/2,0),m,.004)
    elif kind=='computer-keyboard':
        box('Mechanical keyboard case',(w,.019,d),(0,.01,0),'keycap-purple',.006)
        for row in range(5):
            for col in range(16):
                material='keycap-purple' if (row==0 or col in [0,15]) else 'keycap-white'
                box('Sculpted keycap',(.0175,.009,.0175),(-w*.45+col*w*.90/15,.025,-d*.40+row*d*.79/4),material,.003)
        box('Spacebar',(.101,.008,.016),(-.025,.029,d*.39),'keycap-white',.003)
    elif kind=='pad':box('Fabric mousepad',(w,h,d),(0,h/2,0),m,.018)
    elif kind=='mouse':
        sphere('Mouse curved shell',(w,h,d),(0,h/2,0),m)
        curve('Left/right button seam',[(0,h,.03),(0,h*.99,-.01),(0,h*.70,-d*.43)],.0006,'dark-metal')
        rod('Scroll wheel',(-.004,h*.89,-.022),(.004,h*.89,-.022),.007,'rubber',16)
    elif kind=='tablet':
        box('Tablet rounded chassis',(w,h,d),(0,h/2,0),m,.007)
        box('Dark reflective screen',(w-.012,.001,d-.012),(0,h+.0005,0),'dark-metal',.004)
        rod('White stylus',(-w*.43,h*.7,d*.56),(w*.43,h*.7,d*.56),.0035,'blind-white',16)
    elif kind=='pegboard':
        # Build strips around actual open slots instead of painting black circles on the board.
        spacing=.022;nx=24;ny=24;verts=[];faces=[]
        # A perforated plane with rounded slot shapes is kept as one editable mesh.
        for iy in range(ny):
            for ix in range(nx):
                cx=-w/2+(ix+.5)*w/nx;cy=(iy+.5)*h/ny;cw=w/nx;ch=h/ny;rx=.003;ry=.007
                outer=[(cx-cw/2,cy-ch/2),(cx+cw/2,cy-ch/2),(cx+cw/2,cy+ch/2),(cx-cw/2,cy+ch/2)]
                inner=[(cx-rx,cy-ry),(cx+rx,cy-ry),(cx+rx,cy+ry),(cx-rx,cy+ry)]
                a=len(verts);verts.extend([(x,y,0) for x,y in outer+inner]);faces.extend([(a+j,a+(j+1)%4,a+4+(j+1)%4,a+4+j) for j in range(4)])
        surface('Open pegboard slot grid',verts,faces,m,solidify=d)
        for x,y in [(-.18,.42),(-.06,.48),(.12,.40),(.20,.22)]:curve('Small hanging hook',[(x,y,-.004),(x,y,.02),(x,y-.02,.028)],.002,'chrome')
    elif kind=='felt-board':box('Dark felt panel',(w,h,d),(0,h/2,0),m,.012)
    elif kind=='piano':
        box('FP-40 main case',(w,h-.020,d),(0,(h-.020)/2,0),m,.012)
        box('Upper control and speaker panel',(w,.020,.16),(0,h-.010,-.086),m,.006)
        ww=1.225/52;start=-1.225/2
        for i in range(52):box('88-key white set',(ww-.0006,.018,.145),(start+(i+.5)*ww,h-.022,.075),'keycap-white',.001)
        # 52 white / 36 black keys, A0 to C8.
        midi_white=[n for n in range(21,109) if n%12 in [0,2,4,5,7,9,11]]
        for i,n in enumerate(midi_white[:-1]):
            if n%12 in [0,2,5,7,9]:box('88-key black set',(.013,.030,.086),(start+(i+1)*ww,h-.015,.042),'rubber',.0015)
        # Two upper speaker perforation fields, represented as editable slots.
        for sign in [-1,1]:
            for row in range(6):
                for col in range(20):box('Piano grille slot',(.009,.001,.002),(sign*.44+(col-9.5)*.008,h+.0006,-.103+row*.009),'rubber',.0005)
        for i in range(8):rod('Piano control button',(-.14+i*.036,h-.003,-.073),(-.14+i*.036,h,-.073),.006,'dark-metal',12)
        mark=label('Roland',(-.45,h+.001,-.11),.018);mark.rotation_euler=(0,0,0)
    elif kind=='piano-stand':
        for z in [-d*.38,d*.38]:
            rod('X brace A',(-w*.38,.035,z),(w*.38,h-.02,z),.015,m)
            rod('X brace B',(w*.38,.035,z),(-w*.38,h-.02,z),.015,m)
        for x in [-w*.40,w*.40]:
            rod('Stand floor bar',(x,.025,-d/2),(x,.025,d/2),.018,m)
            rod('Stand top bar',(x,h-.015,-d/2),(x,h-.015,d/2),.014,m)
        rod('Hinge axle',(0,h/2,-d*.43),(0,h/2,d*.43),.022,m)
    elif kind=='music-rest':
        ob=box('Angled music rest',(w,h,.012),(0,h/2,0),m,.007);ob.rotation_euler.x=math.radians(12)
        box('Music rest lower lip',(w,.016,.04),(0,.008,.015),m,.003)
    elif kind in ['chair','piano-chair']:
        if kind=='chair':
            rod('Chair gas lift',(0,.08,0),(0,.45,0),.028,'dark-metal')
            for a in range(5):
                theta=a*math.tau/5;tip=(math.sin(theta)*.30,.065,math.cos(theta)*.30)
                rod('Five-spoke base',(0,.15,0),tip,.022,m)
                rod('Caster axle',(tip[0]-.018,.03,tip[2]),(tip[0]+.018,.03,tip[2]),.027,'rubber',20)
            seat_y=.49
            for x in [-.285,.285]:
                box('Arm support',(.029,.24,.035),(x,.56,0),'black-paint',.004)
                box('Armrest',(.065,.033,.25),(x,.695,.02),'black-plastic',.016)
        else:
            seat_y=.46
            for x in [-.17,.17]:
                for z in [-.16,.16]:rod('Four chair legs',(x,.01,z),(x*.9,seat_y,z*.9),.011,'black-paint')
        seat_w=.49 if kind=='chair' else .44;seat_d=.46 if kind=='chair' else .43
        sphere('Rounded upholstered seat',(seat_w,.065,seat_d),(0,seat_y,0),m,40,18)
        bw=.47 if kind=='chair' else .42;by=.62 if kind=='chair' else .55;bh=.43 if kind=='chair' else .30
        verts=[];faces=[];uv=[];nx=22;ny=26
        for j in range(ny+1):
            v=j/ny;y=by+v*bh
            for i in range(nx+1):
                u=i/nx;x=(u-.5)*bw*(.91+.09*math.sin(v*math.pi));z=-.20-.045*math.sin(v*math.pi)+.11*(x/bw*2)**2
                verts.append((x,y,z));uv.append((u*7,v*8))
        for j in range(ny):
            for i in range(nx):a=j*(nx+1)+i;faces.append((a,a+1,a+nx+2,a+nx+1))
        if kind=='chair':
            netverts=[];netfaces=[]
            def back_point(u,v):
                x=(u-.5)*bw*(.91+.09*math.sin(v*math.pi));return (x,by+v*bh,-.20-.045*math.sin(v*math.pi)+.11*(x/bw*2)**2)
            for row in range(ny):
                for col in range(nx):
                    uc=(col+.5)/nx;vc=(row+.5)/ny;outer=[(uc-.5/nx,vc-.5/ny),(uc+.5/nx,vc-.5/ny),(uc+.5/nx,vc+.5/ny),(uc-.5/nx,vc+.5/ny)];inner=[(uc-.37/nx,vc-.37/ny),(uc+.37/nx,vc-.37/ny),(uc+.37/nx,vc+.37/ny),(uc-.37/nx,vc+.37/ny)];a=len(netverts);netverts.extend([back_point(u,v) for u,v in outer+inner]);netfaces.extend([(a+j,a+(j+1)%4,a+4+(j+1)%4,a+4+j) for j in range(4)])
            surface('Open curved chair mesh',netverts,netfaces,m,solidify=.001)
        else:surface('Curved upholstered back',verts,faces,m,uv,solidify=.005)
        for sign in [-1,1]:curve('Curved back frame',[(sign*bw*.46,by,-.13),(sign*bw*.49,by+.12,-.16),(sign*bw*.48,by+bh-.02,-.13)],.014,'black-plastic')
        curve('Back upper frame',[(-bw*.46,by+bh-.02,-.13),(0,by+bh+.012,-.23),(bw*.46,by+bh-.02,-.13)],.017,'black-plastic')
        curve('Back lower frame',[(-bw*.46,by,-.13),(0,by-.03,-.22),(bw*.46,by,-.13)],.014,'black-plastic')
        if kind=='chair':
            curve('Headrest curved support',[(0,.85,-.29),(0,1.03,-.32),(0,1.12,-.21)],.018,'black-plastic')
            sphere('Oval mesh headrest',(.34,.16,.09),(0,1.12,-.21),m,40,20)
    elif kind=='floor-lamp':
        rod('Round base',(0,0,0),(0,.025,0),.13,m,48)
        rod('Thin telescopic stem',(0,.025,0),(0,h-.12,0),.008,m)
        rod('Tilting disk back',(.001,h-.125,.004),(-.005,h-.115,-.015),.115,m,48)
        rod('Diffuse luminous face',(-.006,h-.113,-.018),(-.007,h-.111,-.022),.108,'emit.floor',48)
        box('Inline lamp control',(.018,.13,.018),(0,1.07,0),m,.003)
        curve('Power lead',[(0,.03,0),(-.08,.004,.09),(-.22,.003,.14),(-.34,.003,.17)],.0025,'rubber')
    elif kind=='fan':
        rod('Ceiling canopy',(0,h-.03,0),(0,h,0),.075,m,40)
        rod('Fan downrod',(0,.13,0),(0,h-.02,0),.013,m)
        sphere('Motor body',(.23,.11,.23),(0,.11,0),m,40,20)
        for i in range(4):
            a=i*math.pi/2+.30;shape=[(.08,-.045),(.60,-.075),(.625,-.02),(.61,.055),(.10,.045)]
            verts=[]
            for x,z in shape:verts.append((x*math.cos(a)-z*math.sin(a),.13+.02*x,x*math.sin(a)+z*math.cos(a)))
            surface('Swept fan blade',verts,[tuple(range(5))],m,solidify=.008)
        rod('Central white cover',(0,.055,0),(0,.062,0),.070,'emit.fan',40)
    elif kind=='vent':
        box('Vent trim',(w,h,d),(0,h/2,0),m,.004)
        box('Vent opening',(w-.024,.002,d-.024),(0,-.001,0),'black-plastic',.002)
        for i in range(24):box('Vent louvre',(.006,.004,d-.025),(-w*.45+i*w*.9/23,-.003,0),m,.001)
    else:raise ValueError('Unknown recipe '+kind)

manifest={'version':LAYOUT['version'],'blenderVersion':bpy.app.version_string,'generatedAt':time.strftime('%Y-%m-%dT%H:%M:%S%z'),'objects':[]}
for item in LAYOUT['objects']:
    identifier='object.'+item['id'];collection=bpy.data.collections.new(identifier);bpy.context.scene.collection.children.link(collection)
    active_root=bpy.data.objects.new(identifier,None);collection.objects.link(active_root);active_root['entityId']=identifier;active_root['modelingStatus']='draft';active_root['units']='m';active_root['sourceRecipe']=item['recipe']
    recipe(item)
    # Independent editable object library before placement in the room.
    source_path=SRC/(item['id']+'.blend');bpy.data.libraries.write(str(source_path),{collection},fake_user=True,compress=True)
    bpy.ops.object.select_all(action='DESELECT');temporary=[]
    depsgraph=bpy.context.evaluated_depsgraph_get()
    for original in list(collection.objects):
        if original.type not in {'MESH','CURVE','FONT'}:continue
        evaluated=original.evaluated_get(depsgraph);mesh=bpy.data.meshes.new_from_object(evaluated,depsgraph=depsgraph)
        ob=bpy.data.objects.new('runtime.'+original.name,mesh);bpy.context.scene.collection.objects.link(ob);ob.matrix_world=original.matrix_local.copy();ob.select_set(True);temporary.append(ob)
    if not temporary:raise RuntimeError('No geometry for '+identifier)
    bpy.context.view_layer.objects.active=temporary[0];bpy.ops.object.join();runtime=bpy.context.object;runtime.name=identifier+'.mesh';bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    runtime['entityId']=identifier;runtime['modelingStatus']='draft'
    minb=[min(v.co[i] for v in runtime.data.vertices) for i in range(3)];maxb=[max(v.co[i] for v in runtime.data.vertices) for i in range(3)]
    bounds={'min':[minb[0],minb[2],-maxb[1]],'max':[maxb[0],maxb[2],-minb[1]]}
    runtime_path=RUN/(item['id']+'.glb')
    bpy.ops.export_scene.gltf(filepath=str(runtime_path),export_format='GLB',use_selection=True,export_apply=True,export_yup=True,export_extras=True,export_cameras=False,export_lights=False)
    manifest['objects'].append({'id':identifier,'source':source_path.relative_to(ROOT).as_posix(),'runtime':runtime_path.relative_to(ROOT).as_posix(),'boundsM':bounds,'vertices':len(runtime.data.vertices),'triangles':sum(len(p.vertices)-2 for p in runtime.data.polygons),'materials':[m.name for m in runtime.data.materials if m]})
    bpy.data.objects.remove(runtime,do_unlink=True)
    active_root.location=convert(item['position']);a=math.radians(item.get('yaw',0));active_root.rotation_mode='QUATERNION';active_root.rotation_quaternion=Quaternion((math.cos(a/2),0,0,math.sin(a/2)))
    print('BUILT',identifier,flush=True)

# Full source scene includes physical geometry and independent lights for offline verification.
active_root=None;collection=bpy.context.scene.collection
for record in SCENE['lights']:
    if record['kind']=='area':continue # Actual screen surface already emits in Cycles.
    data=bpy.data.lights.new(record['id'],'AREA' if record['id']=='light.window' else 'SPOT')
    output=record['output']['value'];data.energy=output['value']/300 if record['enabled']['value'] else 0
    data.color=(1,.82,.64) if record['colorTemperatureK']['value']<5000 else (.82,.9,1)
    if data.type=='SPOT':data.spot_size=record['distribution']['value']['coneAngleRad'] or 2.5;data.spot_blend=.7;data.shadow_soft_size=.07 if record['id']=='light.floor' else .035
    else:data.shape='RECTANGLE';data.size=1.6;data.size_y=1.45
    ob=bpy.data.objects.new(record['id'],data);collection.objects.link(ob);ob.location=convert(record['pose']['value']['positionM']);q=record['pose']['value']['quaternionXyzw'];direction=Quaternion((q[3],q[0],q[1],q[2])) @ Vector((0,0,-1));ob.rotation_mode='QUATERNION';ob.rotation_quaternion=Vector(convert(direction)).to_track_quat('-Z','Y')
world=bpy.data.worlds.new('Uncalibrated low-level exterior radiance');world.use_nodes=True;world.node_tree.nodes['Background'].inputs[0].default_value=(.7,.78,.85,1);world.node_tree.nodes['Background'].inputs[1].default_value=.06;bpy.context.scene.world=world
def camera(name,position,target):
    data=bpy.data.cameras.new(name);ob=bpy.data.objects.new(name,data);bpy.context.scene.collection.objects.link(ob);ob.location=convert(position);ob.rotation_euler=(Vector(convert(target))-ob.location).to_track_quat('-Z','Y').to_euler();data.lens=23;data.sensor_width=36;return ob
W=LAYOUT['room']['width'];D=LAYOUT['room']['depth']
camera('camera.entry',[1.10,1.48,LAYOUT['room']['closetFrontZ']-.18],[W*.54,.95,.30]);camera('camera.overview',[W+2.2,4.2,D+2.1],[W/2,.65,D/2]);camera('camera.desk',[1.8,1.35,1.55],[.30,1.0,1.04])
bpy.context.scene.camera=bpy.data.objects['camera.entry'];bpy.context.scene.render.engine='CYCLES';bpy.context.scene.cycles.samples=48;bpy.context.scene.cycles.use_denoising=True;bpy.context.scene.cycles.max_bounces=7
bpy.context.scene.render.resolution_x=1200;bpy.context.scene.render.resolution_y=900;bpy.context.scene.render.resolution_percentage=100
bpy.context.scene.view_settings.view_transform='AgX';bpy.context.scene.view_settings.exposure=2
bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(SRC/'room-v1.blend'))
(ROOT/'modeling/v1-build-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
print('COMPLETED',len(manifest['objects']),'objects',flush=True)
