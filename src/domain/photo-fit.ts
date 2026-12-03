import type {CameraState} from './calibration';

type Point={x:number;y:number;direction:number};
export interface EdgeField{width:number;height:number;points:Point[];distance:Float32Array[]}
/** Structure-only score: independent of exposure and RGB white balance.
 * Trimmed bidirectional distances tolerate unmodelled display items and crops.
 * This is a coarse visual pose estimate, never a measurement of room geometry.
 */
export function imageEdges(data:Uint8ClampedArray,width:number,height:number):EdgeField{
 const gray=new Float32Array(width*height),blur=new Float32Array(gray.length),dx=new Float32Array(gray.length),dy=new Float32Array(gray.length),mag=new Float32Array(gray.length);
 for(let i=0;i<gray.length;i++)gray[i]=(.2126*data[i*4]+.7152*data[i*4+1]+.0722*data[i*4+2])/255;
 for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){let sum=0;for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)sum+=gray[(y+j)*width+x+k];blur[y*width+x]=sum/9;}
 const strengths:number[]=[];
 for(let y=3;y<height-3;y++)for(let x=3;x<width-3;x++){const i=y*width+x;dx[i]=blur[i+1]-blur[i-1];dy[i]=blur[i+width]-blur[i-width];mag[i]=Math.hypot(dx[i],dy[i]);strengths.push(mag[i]);}
 strengths.sort((a,b)=>a-b);const threshold=Math.max(.004,strengths[Math.floor(strengths.length*.8)]??0),points:Point[]=[];
 for(let y=5;y<height-5;y++)for(let x=5;x<width-5;x++){
  const i=y*width+x;if(mag[i]<threshold)continue;const direction=Math.abs(dx[i])>Math.abs(dy[i])?0:1;
  let support=0;for(let k=-3;k<=3;k++){const j=i+(direction===0?k*width:k);if(mag[j]>threshold*.6&&(Math.abs(dx[j])>Math.abs(dy[j])?0:1)===direction)support++;}
  if(support>=5&&(x+y)%2===0)points.push({x,y,direction});
 }
 const distance=[new Float32Array(gray.length).fill(24),new Float32Array(gray.length).fill(24)];
 for(const p of points)distance[p.direction][p.y*width+p.x]=0;
 for(const a of distance){for(let y=1;y<height;y++)for(let x=1;x<width;x++){const i=y*width+x;a[i]=Math.min(a[i],a[i-1]+1,a[i-width]+1,a[i-width-1]+1.414);}for(let y=height-2;y>=0;y--)for(let x=width-2;x>=0;x--){const i=y*width+x;a[i]=Math.min(a[i],a[i+1]+1,a[i+width]+1,a[i+width+1]+1.414);}}
 return{width,height,points,distance};
}
export function outlineLoss(a:EdgeField,b:EdgeField){
 if(a.width!==b.width||a.height!==b.height||a.points.length<20||b.points.length<20)return Infinity;
 const trimmed=(source:EdgeField,target:EdgeField,fraction:number)=>{const values=source.points.map(p=>target.distance[p.direction][p.y*source.width+p.x]).sort((x,y)=>x-y);const n=Math.max(1,Math.floor(values.length*fraction));return values.slice(0,n).reduce((s,v)=>s+v,0)/n;};
 return .65*trimmed(a,b,.7)+.35*trimmed(b,a,.5);
}
export async function estimatePhotoCamera(initial:CameraState,reference:EdgeField,evaluate:(camera:CameraState)=>Promise<EdgeField>,cancelled:()=>boolean,progress:(count:number,score:number)=>void){
 const aspect=initial.aspect,started=performance.now();let evaluations=0,best=structuredClone(initial),bestLoss=Infinity,initialLoss=Infinity;
 const check=async(c:CameraState)=>{if(cancelled())throw Error('已停止自动对齐');const score=outlineLoss(await evaluate(c),reference);evaluations++;if(evaluations===1)initialLoss=score;if(score<bestLoss){bestLoss=score;best=structuredClone(c);}progress(evaluations,bestLoss);return score;};
 await check(best);
 const seeds=[[[1.1,1.48,3.11],[1.92,.96,.35]],[[1.9,1.4,1.3],[.31,1.04,.98]],[[1.4,1.5,3.1],[.2,1,1.6]],[[.7,1.55,.8],[2.7,.8,1.5]],[[1.8,1.5,.8],[1.8,1.2,3.65]],[[1.5,1.5,3.25],[2.7,.5,2.3]],[[1.8,1.3,2.8],[1.8,2.25,1.65]]];
 for(const [positionM,targetM] of seeds)for(const fovDegrees of [52,72,88]){if(performance.now()-started>7000)break;await check({...initial,aspect,positionM:positionM as [number,number,number],targetM:targetM as [number,number,number],fovDegrees});}
 const unpack=(c:CameraState)=>{const v=c.targetM.map((n,i)=>n-c.positionM[i]);return[...c.positionM,Math.atan2(v[0],v[2]),Math.atan2(v[1],Math.hypot(v[0],v[2])),c.fovDegrees];};
 const pack=(p:number[]):CameraState=>({...initial,aspect,positionM:p.slice(0,3) as [number,number,number],targetM:[p[0]+Math.sin(p[3])*Math.cos(p[4])*2,p[1]+Math.sin(p[4])*2,p[2]+Math.cos(p[3])*Math.cos(p[4])*2],fovDegrees:p[5]});
 for(const scale of [1,.5,.25])for(let axis=0;axis<6;axis++){
  if(performance.now()-started>9000)break;const p=unpack(best);
  for(const sign of [-1,1]){const q=[...p];q[axis]+=[.3,.15,.3,.15,.1,9][axis]*scale*sign;if(q[1]<.5||q[1]>2.3||q[5]<30||q[5]>105)continue;await check(pack(q));}
 }
 return{camera:best,loss:bestLoss,initialLoss,evaluations,elapsedMs:performance.now()-started,accepted:Number.isFinite(bestLoss)&&bestLoss<6};
}
