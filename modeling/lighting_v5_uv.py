"""V5-only UV derivative. No source geometry or primary UV edits."""
import bpy, json, math, hashlib, time, sys
import numpy as np
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'modeling'))
from lightmap_filter import architecture_charts

def prepare(data,cfg):
    started=time.time(); src=ROOT/cfg['sourceDirectory']; out=ROOT/cfg['outputDirectory']; art=ROOT/cfg['reportDirectory']
    for d in [src,out,art]:d.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.open_mainfile(filepath=str(ROOT/cfg['sourceScene']))
    scene=bpy.context.scene; runtime=[]; roots=[]; records=[]
    depsgraph=bpy.context.evaluated_depsgraph_get()
    for record in sorted(data['objects'],key=lambda o:o['id']):
        root=bpy.data.objects[record['id']]; roots.append(root); originals=list(root.children_recursive)
        bpy.ops.object.select_all(action='DESELECT'); parts=[]
        for original in originals:
            if original.type not in {'MESH','CURVE','FONT'}:continue
            mesh=bpy.data.meshes.new_from_object(original.evaluated_get(depsgraph),depsgraph=depsgraph)
            ob=bpy.data.objects.new('v5.bake.part',mesh);scene.collection.objects.link(ob)
            ob.matrix_world=root.matrix_world.inverted()@original.matrix_world
            ob.select_set(True);parts.append(ob)
        bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();ob=bpy.context.object
        ob.name=record['id']+'.lighting';bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
        ob.parent=root;ob['entityId']=record['id'];ob['sourceAssetId']=record['assetId'];runtime.append(ob)
        for original in originals:bpy.data.objects.remove(original,do_unlink=True)
        root['entityId']=record['id']
        if not ob.data.uv_layers:ob.data.uv_layers.new(name='UVMap')
        ob.data.uv_layers[0].name='UVMap';ob.data.uv_layers[0].active_render=True
        primary=np.array([tuple(l.uv) for l in ob.data.uv_layers[0].data],dtype=np.float32)
        ob.data.uv_layers.new(name='Lightmap');ob.data.uv_layers.active_index=1
        records.append({'id':record['id'],'triangles':sum(len(p.vertices)-2 for p in ob.data.polygons),'areaM2':sum(p.area for p in ob.data.polygons),'primaryUvSha256':hashlib.sha256(primary.tobytes()).hexdigest(),'densityWeight':cfg['densityWeights'].get(record['id'],1)})
    # Physical area normalization across all objects first, then view-important relative density.
    bpy.ops.object.select_all(action='DESELECT')
    for ob in runtime:ob.select_set(True)
    bpy.context.view_layer.objects.active=runtime[0];bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(80),island_margin=0,area_weight=0,correct_aspect=True,scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT');bpy.ops.uv.average_islands_scale();bpy.ops.object.mode_set(mode='OBJECT')
    for ob in runtime:
        w=cfg['densityWeights'].get(ob['entityId'],1)
        for loop in ob.data.uv_layers['Lightmap'].data:loop.uv*=w
    bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.uv.select_all(action='SELECT')
    # Pixel-budgeted separation; never silently normalize an overflowing atlas.
    result=bpy.ops.uv.pack_islands(udim_source='ACTIVE_UDIM',rotate=True,margin_method='FRACTION',margin=cfg['gutterPixels']/cfg['atlasSize'],shape_method='CONVEX',scale=True)
    print('PACK_RESULT',result,'selected',len(bpy.context.objects_in_mode),flush=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    materials={mat for ob in runtime for mat in ob.data.materials if mat}
    for mat in materials:
        uv=mat.node_tree.nodes.new('ShaderNodeUVMap');uv.uv_map='UVMap'
        for node in list(mat.node_tree.nodes):
            if node.type=='TEX_IMAGE' and not node.inputs['Vector'].is_linked:mat.node_tree.links.new(uv.outputs['UV'],node.inputs['Vector'])
            if node.type=='NORMAL_MAP':node.uv_map='UVMap'
        node=mat.node_tree.nodes.new('ShaderNodeTexImage');node.name='V5 lighting target';mat.node_tree.nodes.active=node
    size=cfg['atlasSize']
    bounds=[{'id':o['entityId'],'min':min(min(l.uv) for l in o.data.uv_layers['Lightmap'].data),'max':max(max(l.uv) for l in o.data.uv_layers['Lightmap'].data)} for o in runtime]
    (art/'uv-bounds.json').write_text(json.dumps(bounds,indent=2)+'\n')
    bad=[b for b in bounds if b['min']<-.00001 or b['max']>1.00001]
    if bad:raise RuntimeError('UV pack outside atlas: '+json.dumps(bad))
    labels=architecture_charts(runtime,size)
    # Fixed geometry-only nearest donor map, reused byte-for-byte for every source.
    donor=np.arange(size*size,dtype=np.int32).reshape(size,size);owners=labels.copy()
    yy,xx=np.mgrid[:size,:size]
    for step in range(cfg['gutterPixels']):
        next_owner=owners.copy();next_donor=donor.copy();best=np.full((size,size),np.inf)
        for dy,dx in [(0,-1),(-1,0),(0,1),(1,0),(-1,-1),(-1,1),(1,-1),(1,1)]:
            own=np.roll(owners,(dy,dx),(0,1));dn=np.roll(donor,(dy,dx),(0,1));valid=(owners==0)&(own>0)
            if dy>0:valid[:dy]=False
            if dy<0:valid[dy:]=False
            if dx>0:valid[:,:dx]=False
            if dx<0:valid[:,dx:]=False
            distance=(yy-dn//size)**2+(xx-dn%size)**2
            take=valid&(distance<best)&(distance<=cfg['gutterPixels']**2)
            next_owner[take]=own[take];next_donor[take]=dn[take];best[take]=distance[take]
        owners,donor=next_owner,next_donor
    np.savez_compressed(src/'uv-guides.npz',labels=labels,owners=owners,donor=donor)
    for ob,r in zip(runtime,records):
        mesh=ob.data;mesh.calc_loop_triangles();uv=mesh.uv_layers['Lightmap'];uv_area=0;under=0;areas=[]
        for t in mesh.loop_triangles:
            a,b,c=[uv.data[i].uv for i in t.loops];area=abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x))/2
            uv_area+=area;under+=area*size*size<.25;areas.append(area*size*size)
        current=np.array([tuple(l.uv) for l in mesh.uv_layers['UVMap'].data],dtype=np.float32)
        if hashlib.sha256(current.tobytes()).hexdigest()!=r['primaryUvSha256']:raise RuntimeError('Primary UV changed '+r['id'])
        r.update(uvArea=uv_area,texelsPerM=math.sqrt(uv_area*size*size/max(r['areaM2'],1e-12)),trianglesBelowQuarterTexel=under,triangleTexelAreaP50=float(np.median(areas)))
    for ob in runtime:ob.data.uv_layers.active_index=0;ob.data.uv_layers['UVMap'].active_render=True
    bpy.ops.object.select_all(action='DESELECT')
    for root in roots:root.select_set(True)
    for ob in runtime:ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=str(out/'room-uv.glb'),export_format='GLB',use_selection=True,export_apply=False,export_yup=True,export_texcoords=True,export_extras=True,export_cameras=False,export_lights=False)
    for ob in runtime:ob.data.uv_layers.active_index=1;ob.data.uv_layers['Lightmap'].active_render=True
    bpy.ops.file.pack_all();bpy.ops.wm.save_as_mainfile(filepath=str(src/'uv-source.blend'))
    unique,counts=np.unique(labels[labels>0],return_counts=True)
    report={'jobId':cfg['jobId'],'atlasSize':size,'objects':records,'triangles':sum(r['triangles'] for r in records),'chartCount':len(unique),'chartsBelow4Texels':int(np.sum(counts<4)),'coveredTexels':int(np.sum(labels>0)),'paddedTexels':int(np.sum(owners>0)),'gutterPixels':cfg['gutterPixels'],'uvGuideSha256':hashlib.sha256((src/'uv-guides.npz').read_bytes()).hexdigest(),'seconds':round(time.time()-started,3),'primaryUvUnchanged':True,'geometryChanged':False,'notes':'Density is a render allocation, not a physical measurement. Subtexel fine structures remain a trial limitation.'}
    (art/'uv-report.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    # Owner preview, with stable colors derived from integer chart ID, not albedo.
    from lightmap_encoding import png
    rgba=np.zeros((size,size,4),dtype=np.uint8);rgba[:,:,3]=255
    for c,k in enumerate([53,97,173]):rgba[:,:,c]=np.where(labels>0,(labels*k)%190+40,0).astype(np.uint8)
    png(art/'uv-charts.png',rgba)
    print('V5_UV_READY',json.dumps({k:v for k,v in report.items() if k!='objects'}),flush=True)
    return runtime

def refine(rgb,cfg,guides):
    labels=guides['labels'];donor=guides['donor'];owners=guides['owners'];result=np.zeros_like(rgb);total=np.zeros_like(rgb);weight=np.zeros(labels.shape,dtype=np.float32)
    radius=cfg['filterRadiusPixels'];sigma=cfg['filterSigmaPixels']
    for dy in range(-radius,radius+1):
        for dx in range(-radius,radius+1):
            shifted=np.roll(rgb,(dy,dx),(0,1));mask=(np.roll(labels,(dy,dx),(0,1))==labels)&(labels>0)
            if dy>0:mask[:dy]=False
            if dy<0:mask[dy:]=False
            if dx>0:mask[:,:dx]=False
            if dx<0:mask[:,dx:]=False
            k=math.exp(-(dx*dx+dy*dy)/(2*sigma*sigma));total+=shifted*(mask*k)[:,:,None];weight+=mask*k
    valid=labels>0;result[valid]=total[valid]/weight[valid,None]
    padding=(labels==0)&(owners>0);result[padding]=result.reshape(-1,3)[donor[padding]]
    return result
