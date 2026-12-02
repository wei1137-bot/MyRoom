"""Fixed linear UV-chart filter for baked irradiance, never base-color or geometry.

The same spatial weights are used for every emitter and RGB channel, preserving
linear superposition. Chart labels prevent opposite wall faces/islands bleeding.
Charts below 100 texels stay untouched; primary textures and geometry are retained.
"""
import numpy as np

def architecture_charts(objects,size):
    labels=np.zeros((size,size),dtype=np.int32);next_id=0
    for ob in objects:
        entity=ob.get('entityId','')
        if not entity:continue
        mesh=ob.data;mesh.calc_loop_triangles();uv=mesh.uv_layers['Lightmap'];parent=list(range(len(mesh.loop_triangles)));edges={}
        def find(i):
            while parent[i]!=i:parent[i]=parent[parent[i]];i=parent[i]
            return i
        triangles=[]
        for i,tri in enumerate(mesh.loop_triangles):
            points=[tuple(round(float(v),7) for v in uv.data[j].uv) for j in tri.loops];triangles.append(np.array(points)*size)
            for a,b in zip(points,points[1:]+points[:1]):
                key=tuple(sorted((a,b)))
                if key in edges:parent[find(i)]=find(edges[key])
                else:edges[key]=i
        groups={}
        for i,points in enumerate(triangles):
            group=find(i)
            if group not in groups:next_id+=1;groups[group]=next_id
            a,b,c=points;area=np.cross(b-a,c-a)
            if abs(area)<1e-9:continue
            lo=np.maximum(np.floor(points.min(axis=0)).astype(int),0);hi=np.minimum(np.ceil(points.max(axis=0)).astype(int),size-1)
            yy,xx=np.mgrid[lo[1]:hi[1]+1,lo[0]:hi[0]+1];p=np.stack([xx+.5,yy+.5],axis=-1)
            u=np.cross(b-p,c-p)/area;v=np.cross(c-p,a-p)/area;w=1-u-v
            region=labels[lo[1]:hi[1]+1,lo[0]:hi[0]+1];region[(u>=0)&(v>=0)&(w>=0)]=groups[group]
    return labels

def filter_architecture(rgb,labels):
    result=rgb.copy();sigma=1.4;radius=4
    # A fixed kernel and fixed chart mask: unlike learned/adaptive denoisers,
    # this operation is mathematically linear in source radiance.
    groups,counts=np.unique(labels,return_counts=True)
    for group,count in zip(groups,counts):
        if group==0 or count<100:continue
        yy,xx=np.where(labels==group)
        if len(xx)<100:continue
        y0,y1=max(0,yy.min()-radius),min(labels.shape[0],yy.max()+radius+1)
        x0,x1=max(0,xx.min()-radius),min(labels.shape[1],xx.max()+radius+1)
        mask=labels[y0:y1,x0:x1]==group;source=rgb[y0:y1,x0:x1];total=np.zeros_like(source);weight=np.zeros(mask.shape,dtype=np.float32)
        for dy in range(-radius,radius+1):
            for dx in range(-radius,radius+1):
                m=np.roll(mask,(dy,dx),(0,1));a=np.roll(source,(dy,dx),(0,1))
                if dy>0:m[:dy]=False
                elif dy<0:m[dy:]=False
                if dx>0:m[:,:dx]=False
                elif dx<0:m[:,dx:]=False
                k=np.exp(-(dx*dx+dy*dy)/(2*sigma*sigma));total+=a*(m*k)[:,:,None];weight+=m*k
        region=result[y0:y1,x0:x1];region[mask]=(total/np.maximum(weight[:,:,None],1e-12))[mask]
    return result
