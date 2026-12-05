import sharp from'sharp';

/** Periodic tangent normals from millimetre-scale height derivatives. No colour,
 * shadow, photograph projection or new geometry. Existing UV tile is ~0.42m. */
export async function duvetNormal(destination){
 const{data:weave,info}=await sharp('assets/source/textures-v1/cloth-normal.png').removeAlpha().raw().toBuffer({resolveWithObject:true});
 const n=512,output=Buffer.alloc(n*n*3),waves=[
  [3,2,.00072,.3],[2,-5,.00046,1.9],[7,3,.00040,2.7],[-4,8,.00031,.8],
  [11,-3,.00023,1.1],[5,13,.00018,2.3],[-13,9,.00013,4.8],
 ];
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const u=x/n,v=y/n,k=(y*n+x)*3,old=((y%info.height)*info.width+x%info.width)*info.channels;
  let dx=0,dy=0;for(const[fx,fy,a,phase]of waves){const c=a*Math.cos(Math.PI*2*(fx*u+fy*v)+phase)*Math.PI*2;dx+=c*fx/.420;dy+=c*fy/.416;}
  let nx=-dx+(weave[old]-127.5)/Math.max(40,weave[old+2])*.10,ny=-dy+(weave[old+1]-127.5)/Math.max(40,weave[old+2])*.10,nz=1;
  const length=Math.hypot(nx,ny,nz);for(const[i,value]of[nx,ny,nz].entries())output[k+i]=Math.round((value/length*.5+.5)*255);
 }
 await sharp(output,{raw:{width:n,height:n,channels:3}}).png().toFile(destination);
}
