import sharp from 'sharp';
import { mkdir, writeFile, readFile } from 'node:fs/promises';

const out='assets/source/textures-v1';await mkdir(out,{recursive:true});
let seed=2317;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
for(const [name,w,h] of [['carpet',512,512],['wood',1024,512],['cloth',512,512],['mesh',128,128]]) {
  const buffer=Buffer.alloc(w*h*3),normal=Buffer.alloc(w*h*3),albedo=Buffer.alloc(w*h*3);
  const base={carpet:[188,183,166],wood:[179,155,137],cloth:[233,232,223],mesh:[24,27,28]}[name];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    const i=(y*w+x)*3,r=random()-.5;
    let v=0.5;
    if(name==='carpet')v=.5+.13*r+.045*Math.sin(x*2.1+y*1.8);
    if(name==='wood')v=.5+.065*Math.sin(y*.29+Math.sin(x*.011)*.9)+.025*Math.sin(y*1.7+Math.sin(x*.02))+.025*r;
    if(name==='cloth')v=.5+.06*r+.025*Math.sin(x*3.14)+.025*Math.sin(y*3.14);
    if(name==='mesh')v=((x%8)<2||(y%8)<2)?.18:.62;
    const c=Math.max(0,Math.min(255,Math.round(v*255)));
    buffer[i]=buffer[i+1]=buffer[i+2]=c;
    for(let channel=0;channel<3;channel++)albedo[i+channel]=Math.max(0,Math.min(255,Math.round(base[channel]*(1+(v-.5)*(name==='wood'?.95:.35)))));
    normal[i]=128+Math.round(r*(name==='carpet'?45:12));normal[i+1]=128+Math.round((random()-.5)*(name==='carpet'?45:12));normal[i+2]=251;
  }
  await sharp(buffer,{raw:{width:w,height:h,channels:3}}).png().toFile(`${out}/${name}-variation.png`);
  await sharp(albedo,{raw:{width:w,height:h,channels:3}}).png().toFile(`${out}/${name}-albedo.png`);
  await sharp(normal,{raw:{width:w,height:h,channels:3}}).png().toFile(`${out}/${name}-normal.png`);
}
// Recover only the emitted display content. No furniture shadows are used as albedo.
const source='图片/5bb0b283f88214555d666e6da97b055e.jpg';
const {data,info}=await sharp(source).rotate().resize(1600,1200).ensureAlpha().raw().toBuffer({resolveWithObject:true});
const corners=[[417,514],[864,514],[861,772],[414,763]],w=768,h=432;
const rows=[];
for(let i=0;i<4;i++){const [u,v]=[[0,0],[1,0],[1,1],[0,1]][i],[x,y]=corners[i];rows.push([u,v,1,0,0,0,-u*x,-v*x,x],[0,0,0,u,v,1,-u*y,-v*y,y]);}
for(let col=0;col<8;col++){let pivot=col;for(let r=col+1;r<8;r++)if(Math.abs(rows[r][col])>Math.abs(rows[pivot][col]))pivot=r;[rows[col],rows[pivot]]=[rows[pivot],rows[col]];const scale=rows[col][col];for(let k=col;k<9;k++)rows[col][k]/=scale;for(let r=0;r<8;r++)if(r!==col){const a=rows[r][col];for(let k=col;k<9;k++)rows[r][k]-=a*rows[col][k];}}
const m=rows.map(r=>r[8]),result=Buffer.alloc(w*h*3);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=x/(w-1),v=y/(h-1),d=m[6]*u+m[7]*v+1,sx=(m[0]*u+m[1]*v+m[2])/d,sy=(m[3]*u+m[4]*v+m[5])/d;
  const x0=Math.max(0,Math.min(info.width-2,Math.floor(sx))),y0=Math.max(0,Math.min(info.height-2,Math.floor(sy))),fx=sx-x0,fy=sy-y0;
  for(let c=0;c<3;c++)result[(y*w+x)*3+c]=Math.round((1-fy)*((1-fx)*data[(y0*info.width+x0)*4+c]+fx*data[(y0*info.width+x0+1)*4+c])+fy*((1-fx)*data[((y0+1)*info.width+x0)*4+c]+fx*data[((y0+1)*info.width+x0+1)*4+c]));
}
await sharp(result,{raw:{width:w,height:h,channels:3}}).png().toFile(`${out}/display-content.png`);
await writeFile(`${out}/provenance.json`,JSON.stringify({version:1,procedural:['carpet','wood','cloth','mesh'],notes:'纹理仅生成细小材质变化与法线，不烘焙场景光照。颜色、重复尺度和粗糙度仍需实测校准。',display:{source,cornersAt1600x1200:corners,purpose:'照片中的自发光屏幕内容，仅用于显示图案；不用于恢复屏幕绝对光度。',limitations:'残留相机响应/白平衡未知，不能用作色彩校准参考。'}},null,2));
console.log('Generated lighting-free material detail maps and separately documented display content.');
