import {Mesh,Texture,WebGLRenderer,type Scene} from 'three';

const percentile=(values:number[],p:number)=>{if(!values.length)return null;const sorted=[...values].sort((a,b)=>a-b);return +sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))].toFixed(3);};
export function createProfiler(renderer:WebGLRenderer,scene:Scene,report:(value:unknown)=>void){
  const gl=renderer.getContext() as WebGL2RenderingContext,ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let active=false,start=0,last=0,timer:ReturnType<typeof setTimeout>|undefined,query:WebGLQuery|null=null;
  let cpu:number[]=[],intervals:number[]=[],gpu:number[]=[],calls:number[]=[],triangles:number[]=[],taskMs=0,frames=0;
  const pending:WebGLQuery[]=[];
  let extraResources:()=>object=()=>({});
  const resources=()=>{
    const geometries=new Set<object>(),buffers=new Set<ArrayBufferLike>(),textures=new Set<Texture>();let geometryBytes=0,textureBytes=0;
    scene.traverse(object=>{if(!(object instanceof Mesh))return;const geometry=object.geometry;if(!geometries.has(geometry)){geometries.add(geometry);for(const attribute of [...Object.values(geometry.attributes),geometry.index]){if(!attribute)continue;const array='array'in attribute?attribute.array:attribute.data.array;if(!buffers.has(array.buffer)){buffers.add(array.buffer);geometryBytes+=array.byteLength;}}}
      for(const material of Array.isArray(object.material)?object.material:[object.material]){for(const value of Object.values(material))if(value instanceof Texture)textures.add(value);for(const value of material.userData.assetTextures??[])if(value instanceof Texture)textures.add(value);}
    });
    for(const texture of textures){if(texture.isRenderTargetTexture)continue;const image=texture.image as {width?:number;height?:number}|undefined;textureBytes+=(image?.width??0)*(image?.height??0)*4*(texture.generateMipmaps?4/3:1);}
    const debug=gl.getExtension('WEBGL_debug_renderer_info');
    return {renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),visibility:document.visibilityState,drawingBuffer:[renderer.domElement.width,renderer.domElement.height],dpr:renderer.getPixelRatio(),geometryCount:geometries.size,geometryBufferMiB:+(geometryBytes/1048576).toFixed(2),materialTextureCount:textures.size,materialTextureRgba8EstimateMiB:+(textureBytes/1048576).toFixed(2),allocatedTextureCount:renderer.info.memory.textures,programCount:renderer.info.programs?.length??0,jsHeapMiB:+(((performance as Performance&{memory?:{usedJSHeapSize:number}}).memory?.usedJSHeapSize??0)/1048576).toFixed(2),...extraResources(),estimateNote:'RGBA8/mips estimate excludes driver allocations and render targets; JS heap is Chromium-specific; not measured VRAM/RSS'};
  };
  const collect=()=>{for(let i=pending.length-1;i>=0;i--){const q=pending[i];if(!gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))continue;if(!gl.getParameter(ext.GPU_DISJOINT_EXT))gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);gl.deleteQuery(q);pending.splice(i,1);}};
  return {
    start(label:string,duration=5000){if(timer)clearTimeout(timer);for(const q of pending)gl.deleteQuery(q);pending.length=0;active=true;start=performance.now();last=0;cpu=[];intervals=[];gpu=[];calls=[];triangles=[];taskMs=0;frames=0;
      report({sampling:true,label,durationMs:duration});
      timer=setTimeout(()=>{active=false;if(ext)collect();report({label,durationMs:+(performance.now()-start).toFixed(1),frames,renderedFramesPerSecond:+(frames*1000/(performance.now()-start)).toFixed(2),cpuRenderMs:{p50:percentile(cpu,.5),p95:percentile(cpu,.95),total:+cpu.reduce((a,b)=>a+b,0).toFixed(2)},frameIntervalMs:{p50:percentile(intervals,.5),p95:percentile(intervals,.95)},gpuRenderMs:{available:!!ext,samples:gpu.length,p50:percentile(gpu,.5),p95:percentile(gpu,.95)},sceneUpdateCpuTotalMs:+taskMs.toFixed(2),drawCalls:{p50:percentile(calls,.5),p95:percentile(calls,.95)},triangles:{p50:percentile(triangles,.5)},resources:resources()});},duration);
    },
    begin(){if(!active)return 0;const now=performance.now();if(last)intervals.push(now-last);last=now;if(ext){collect();query=gl.createQuery();if(query)gl.beginQuery(ext.TIME_ELAPSED_EXT,query);}return now;},
    end(time:number){if(!time)return;if(query){gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push(query);query=null;}frames++;cpu.push(performance.now()-time);calls.push(renderer.info.render.calls);triangles.push(renderer.info.render.triangles);},
    task(time:number){if(active)taskMs+=time;},
    resources,
    setResourceReader(reader:()=>object){extraResources=reader;},
    dispose(){active=false;if(timer)clearTimeout(timer);for(const q of pending)gl.deleteQuery(q);pending.length=0;},
  };
}
