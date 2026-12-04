import sharp from 'sharp';
// Four measured image corners -> planar UV. The original photo is never edited.
export function homography(from,to){
 const m=[];for(let i=0;i<4;i++){const[x,y]=from[i],[u,v]=to[i];m.push([x,y,1,0,0,0,-u*x,-u*y,u],[0,0,0,x,y,1,-v*x,-v*y,v]);}
 for(let i=0;i<8;i++){let pivot=i;for(let j=i+1;j<8;j++)if(Math.abs(m[j][i])>Math.abs(m[pivot][i]))pivot=j;[m[i],m[pivot]]=[m[pivot],m[i]];const d=m[i][i];if(Math.abs(d)<1e-9)throw Error('退化的照片四边形');for(let k=i;k<9;k++)m[i][k]/=d;for(let j=0;j<8;j++)if(j!==i){const f=m[j][i];for(let k=i;k<9;k++)m[j][k]-=f*m[i][k];}}
 return [...m.map(r=>r[8]),1];
}
export function project(h,x,y){const d=h[6]*x+h[7]*y+1;return[(h[0]*x+h[1]*y+h[2])/d,(h[3]*x+h[4]*y+h[5])/d];}
export async function warp(input,quad,width,height){
 const {data,info}=await sharp(input).ensureAlpha().raw().toBuffer({resolveWithObject:true}),output=Buffer.alloc(width*height*4),h=homography([[0,0],[width-1,0],[width-1,height-1],[0,height-1]],quad);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const [sx,sy]=project(h,x,y),x0=Math.floor(sx),y0=Math.floor(sy);if(x0<0||y0<0||x0+1>=info.width||y0+1>=info.height)continue;const fx=sx-x0,fy=sy-y0;for(let c=0;c<4;c++)output[(y*width+x)*4+c]=Math.round(data[(y0*info.width+x0)*4+c]*(1-fx)*(1-fy)+data[(y0*info.width+x0+1)*4+c]*fx*(1-fy)+data[((y0+1)*info.width+x0)*4+c]*(1-fx)*fy+data[((y0+1)*info.width+x0+1)*4+c]*fx*fy);}
 return sharp(output,{raw:{width,height,channels:4}}).png().toBuffer();
}
export async function matte(input,outline,holes=[]){
 const {data,info}=await sharp(input).ensureAlpha().raw().toBuffer({resolveWithObject:true});
 const contours=[outline,...holes].map(p=>p.map(([x,y])=>[x*info.width,y*info.height]));
 const contains=(points,x,y)=>{let inside=false;for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;};
 for(let y=0;y<info.height;y++)for(let x=0;x<info.width;x++)if(!contains(contours[0],x,y)||contours.slice(1).some(p=>contains(p,x,y)))data[(y*info.width+x)*4+3]=0;
 return sharp(data,{raw:{...info,channels:4}}).png().toBuffer();
}

/** Correct photographed print exposure in linear light, preserving alpha and hue. */
export async function exposePrint(input,ev){
 const {data,info}=await sharp(input).ensureAlpha().raw().toBuffer({resolveWithObject:true}),gain=2**Math.max(-2,Math.min(2,ev)),lut=new Uint8Array(256);
 for(let i=0;i<256;i++){const s=i/255,l=s<=.04045?s/12.92:((s+.055)/1.055)**2.4,v=Math.min(1,l*gain);lut[i]=Math.round(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055));}
 for(let i=0;i<data.length;i+=4)for(let c=0;c<3;c++)data[i+c]=lut[data[i+c]];
 return sharp(data,{raw:{...info,channels:4}}).png().toBuffer();
}
/** Recover a closed silhouette; dark bead interiors must not become holes. */
export async function darkFeltMatte(input){
 const {data,info}=await sharp(input).ensureAlpha().raw().toBuffer({resolveWithObject:true}),{width:w,height:h}=info,left=[],right=[];
 for(let y=0;y<h;y++){left[y]=w;right[y]=-1;for(let x=0;x<w;x++){const i=(y*w+x)*4;if(data[i+3]&&((data[i]+data[i+1]+data[i+2]>285)||(data[i+2]>85&&data[i+2]>data[i]*1.15))){left[y]=Math.min(left[y],x);right[y]=Math.max(right[y],x);}}}
 for(let y=1;y<h-1;y++)if(right[y]<0&&right[y-1]>=0&&right[y+1]>=0){left[y]=Math.round((left[y-1]+left[y+1])/2);right[y]=Math.round((right[y-1]+right[y+1])/2);}
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;if(x<left[y]-1||x>right[y]+1||right[y]<0)data[i+3]=0;}
 const rows=Array.from({length:h},(_,i)=>i).filter(y=>right[y]>=0),sample=rows.filter((y,i)=>i===0||i===rows.length-1||i%3===0||Math.abs(left[y]-left[y-1])>3||Math.abs(right[y]-right[y-1])>3);
 const outline=[...sample.map(y=>[Math.max(0,left[y]-1)/w,y/h]),...sample.reverse().map(y=>[Math.min(w,right[y]+2)/w,(y+1)/h])];
 return {image:await sharp(data,{raw:{...info,channels:4}}).png().toBuffer(),outline};
}

/** Close-up perler art: retain dark outlines/interiors, remove exterior felt, and trace
 * the actual stepped silhouette rather than spanning each image row with a strip. */
export async function perlerMatte(input){
 const {data,info}=await sharp(input).ensureAlpha().raw().toBuffer({resolveWithObject:true}),w=info.width,h=info.height,n=w*h;
 let mask=new Uint8Array(n);
 for(let i=0;i<n;i++){const [r,g,b,a]=data.subarray(i*4,i*4+4);mask[i]=a>0&&(r+g+b>320||(b>88&&b>r*1.18))?1:0;}
 // Include the photographed dark bead perimeter. This is a mask operation, not a blur of the art.
 const dilate=(src,r)=>{const dst=new Uint8Array(n);for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(src[y*w+x])for(let dy=-r;dy<=r;dy++)for(let dx=-r;dx<=r;dx++)if(x+dx>=0&&x+dx<w&&y+dy>=0&&y+dy<h)dst[(y+dy)*w+x+dx]=1;return dst;};
 mask=dilate(mask,2);
 // Keep the principal connected collectible, then fill enclosed bead holes in its silhouette.
 const seen=new Uint8Array(n);let largest=[];
 for(let i=0;i<n;i++)if(mask[i]&&!seen[i]){const q=[i];seen[i]=1;for(let k=0;k<q.length;k++){const p=q[k],x=p%w,y=Math.floor(p/w);for(const j of [x? p-1:-1,x<w-1?p+1:-1,y?p-w:-1,y<h-1?p+w:-1])if(j>=0&&mask[j]&&!seen[j]){seen[j]=1;q.push(j);}}if(q.length>largest.length)largest=q;}
 if(largest.length<30)throw Error('Perler foreground could not be recovered');mask.fill(0);for(const i of largest)mask[i]=1;
 const outside=new Uint8Array(n),q=[];const seed=i=>{if(!mask[i]&&!outside[i]){outside[i]=1;q.push(i);}};
 for(let x=0;x<w;x++){seed(x);seed((h-1)*w+x);}for(let y=0;y<h;y++){seed(y*w);seed(y*w+w-1);}
 for(let k=0;k<q.length;k++){const p=q[k],x=p%w,y=Math.floor(p/w);for(const j of [x?p-1:-1,x<w-1?p+1:-1,y?p-w:-1,y<h-1?p+w:-1])if(j>=0)seed(j);}
 for(let i=0;i<n;i++){mask[i]=outside[i]?0:1;if(!mask[i])data[i*4+3]=0;}
 const edges=new Map(),add=(x,y,a,b)=>{const k=x+','+y;if(!edges.has(k))edges.set(k,[]);edges.get(k).push([a,b]);};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(mask[y*w+x]){if(!y||!mask[(y-1)*w+x])add(x,y,x+1,y);if(x===w-1||!mask[y*w+x+1])add(x+1,y,x+1,y+1);if(y===h-1||!mask[(y+1)*w+x])add(x+1,y+1,x,y+1);if(!x||!mask[y*w+x-1])add(x,y+1,x,y);}
 let contour=[];while(edges.size){const start=edges.keys().next().value,loop=[],limit=edges.size+1;let key=start;for(let k=0;k<limit;k++){loop.push(key.split(',').map(Number));const a=edges.get(key);if(!a?.length)break;const next=a.pop();if(!a.length)edges.delete(key);key=next.join(',');if(key===start)break;}if(loop.length>contour.length)contour=loop;}
 contour=contour.filter((b,i,a)=>{const p=a[(i+a.length-1)%a.length],c=a[(i+1)%a.length];return(b[0]-p[0])*(c[1]-b[1])!==(b[1]-p[1])*(c[0]-b[0]);});
 return {image:await sharp(data,{raw:{...info,channels:4}}).png().toBuffer(),outline:contour.map(([x,y])=>[x/w,y/h])};
}
