/** At most one queued frame. No polling timer or RAF survives a settled frame. */
export class DemandLoop {
  private handle:number|null=null;
  private disposed=false;
  constructor(private draw:()=>void,private request:(callback:FrameRequestCallback)=>number=callback=>requestAnimationFrame(callback),private cancel:(id:number)=>void=id=>cancelAnimationFrame(id)){}
  invalidate=()=>{if(!this.disposed&&this.handle===null)this.handle=this.request(()=>{this.handle=null;if(!this.disposed)this.draw();});};
  flush=()=>{if(this.disposed)return;if(this.handle!==null){this.cancel(this.handle);this.handle=null;}this.draw();};
  get pending(){return this.handle!==null;}
  stop(){if(this.handle!==null)this.cancel(this.handle);this.handle=null;}
  dispose(){this.disposed=true;this.stop();}
}
