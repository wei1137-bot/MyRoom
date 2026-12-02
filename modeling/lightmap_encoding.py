"""Numeric linear RGBM storage; alpha is a multiplier, never opacity."""
import numpy as np,math,struct,zlib

def png(path,array):
    height,width,_=array.shape
    def chunk(name,data):return struct.pack('>I',len(data))+name+data+struct.pack('>I',zlib.crc32(name+data)&0xffffffff)
    raw=b''.join(b'\x00'+row.tobytes() for row in np.flipud(array))
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',width,height,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw,6))+chunk(b'IEND',b''))

def encode(image,path):
    width,height=image.size;pixels=np.empty(width*height*4,dtype=np.float32);image.pixels.foreach_get(pixels)
    rgb=np.maximum(pixels.reshape(height,width,4)[:,:,:3],0);rgb=np.nan_to_num(rgb,nan=0,posinf=0)
    max_value=float(np.max(rgb));scale=max(1,math.ceil(max_value));m=np.ceil(np.max(rgb,axis=2,keepdims=True)/scale*255)/255;m=np.maximum(m,1/255)
    encoded=np.concatenate([np.clip(rgb/(m*scale),0,1),m],axis=2)
    png(path,np.round(encoded*255).astype(np.uint8))
    decoded=(np.round(encoded[:,:,:3]*255)/255)*(np.round(m*255)/255)*scale
    return {'range':scale,'maxLinear':max_value,'rgbmRmse':float(np.sqrt(np.mean((rgb-decoded)**2)))}
