import test from 'node:test';import assert from 'node:assert/strict';import{readFile}from'node:fs/promises';import{NodeIO}from'@gltf-transform/core';import{ALL_EXTENSIONS}from'@gltf-transform/extensions';import{MeshoptDecoder}from'meshoptimizer';import{BufferGeometry,Float32BufferAttribute,Group,Mesh,Matrix4,PerspectiveCamera,Vector3}from'three';
import{attachedShell,FiniteCutaway,measureShell,outsideShell,poseMatrix,shellPlanes,dollhousePolicy,type ShellSurface}from'../src/render/cutaway';import type{Scene}from'../src/domain/types';
const scene=JSON.parse(await readFile('data/scene.json','utf8')) as Scene;await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder}),doc=await io.read('assets/runtime/v6/doors06/room.glb'),surfaces=new Map<string,ShellSurface>();
for(const[id,plane]of shellPlanes(scene)){const record=scene.objects.find(o=>o.id===id)!,node=doc.getRoot().getDefaultScene()!.listChildren().find(n=>n.getExtras().entityId===id)!,inverse=poseMatrix(record.pose.value!).invert(),positions:number[]=[];
 const walk=(n:typeof node)=>{for(const p of n.getMesh()?.listPrimitives()??[]){const a=p.getAttribute('POSITION')!,matrix=new Matrix4().multiplyMatrices(inverse,new Matrix4().fromArray(n.getWorldMatrix()));for(let i=0;i<a.getCount();i++)positions.push(...new Vector3().fromArray(a.getElement(i,[])).applyMatrix4(matrix).toArray());}for(const c of n.listChildren())walk(c);};walk(node);
 const root=new Group();root.add(new Mesh(new BufferGeometry().setAttribute('position',new Float32BufferAttribute(positions,3))));surfaces.set(id,measureShell(root,plane.normal)!);
}
const controller=(reverse=false)=>{const c=new FiniteCutaway(scene);for(const[id,s]of (reverse?[...surfaces].reverse():surfaces))c.setShell(id,s,poseMatrix(scene.objects.find(o=>o.id===id)!.pose.value!));return c;};
const camera=(eye:number[],aim:number[],fov=48,aspect=948/647)=>{const c=new PerspectiveCamera(fov,aspect,.025,50);c.position.fromArray(eye);c.lookAt(new Vector3().fromArray(aim));return c;};

test('recess return is independent, while doors, window and ceiling attachments retain their hosts',()=>{
 assert.equal(attachedShell('object.wall-recess-return'),'object.wall-recess-return');assert.equal(attachedShell('decoration',new Map([['decoration','object.wall-recess-return']])),'object.wall-recess-return');
 for(const[a,b]of [['object.door-entry','object.wall-entry'],['object.door-closet','object.wall-closet'],['object.window-blinds','object.wall-window'],['object.fan','object.ceiling'],['object.ceiling-vent','object.ceiling']])assert.equal(attachedShell(a),b);
});
test('real wall mesh bounds and faces exclude a skirting overhang and finite extensions cannot cut the return',()=>{
 const returned=surfaces.get('object.wall-recess-return')!,west=surfaces.get('object.wall-west')!;assert.ok(Math.abs(returned.bounds.max.z-returned.bounds.min.z-.508)<.0001);assert.ok(Math.abs(west.plane.constant+.05)<.0001);assert.ok(west.bounds.max.x>.066,'keep projecting skirting in bounds');
 const c=controller(),eye=camera([5,1.5,1.2],[.5,1.1,1.1]),world=poseMatrix(scene.objects.find(o=>o.id==='object.wall-recess-return')!.pose.value!);assert.equal(outsideShell(eye.position,returned.plane,world),true);assert.equal(c.evaluate(eye).has('object.wall-recess-return'),false);
 assert.equal(c.evaluate(camera([5,1.5,1.2],[8,1.5,1.2])).size,0,'looking away does not cut offscreen walls');assert.equal(c.evaluate(camera([100,1.5,1.2],[1.7,1.1,1.8])).size,0,'room beyond the far clip is not an occlusion target');
});
test('the short return cuts only for finite obstruction, without following either door facade',()=>{
 const c=controller(),cut=c.evaluate(camera([2.3,1.6,3.65],[.5,1.1,3.4]));assert(cut.has('object.wall-recess-return'));assert(!cut.has('object.wall-entry'));
 assert(c.evaluate(camera([1.6,1.6,3.65],[1.7,1,1.6])).has('object.wall-recess-return'),'foreground short wall must not remain as a post');
 const background=c.evaluate(camera([1.7,1.6,-3],[1.7,1.1,1.9]));assert(!background.has('object.wall-recess-return'));assert(!background.has('object.wall-entry'));assert(!background.has('object.wall-closet'));
});
test('every interior lobe and disabled cutaway restores all real walls immediately',()=>{
 const c=controller();for(const eye of [[.3,1.5,3.45],[1.1,1.5,3.6],[1.7,1.3,1.8],[3.4,2.3,3.0]]){c.evaluate(camera([6,4,6],[1.7,1,1.8]));assert.equal(c.evaluate(camera(eye,[1.7,1,1.8])).size,0);}
 assert(c.evaluate(camera([1.7,5,1.6],[1.7,1,1.8])).has('object.ceiling'));assert.equal(c.evaluate(camera([6,4,6],[1.7,1,1.8]),false).size,0);
});
test('spatial coverage hysteresis holds both states through millimetre jitter, without idle timers',()=>{
 const probes:Array<{eye:number[];id:string;score:number}>=[];let band:typeof probes[number]|undefined,seed:typeof probes[number]|undefined;
 for(let i=0;i<240;i++){const a=i/240*Math.PI*2,eye=[1.7+4.4*Math.cos(a),1.8,1.9+4.4*Math.sin(a)],c=controller();c.evaluate(camera(eye,[1.7,1.1,1.9]));for(const m of c.diagnostics().shells)if(m.hide!==undefined&&m.id.startsWith('object.wall-'))probes.push({eye,id:m.id,score:m.hide});}
 for(const p of probes)if(p.id!=='object.wall-recess-return'&&p.score>dollhousePolicy.wall.keep+.01&&p.score<dollhousePolicy.wall.hide-.01){const s=probes.find(s=>s.id===p.id&&s.score>.6);if(s){band=p;seed=s;break;}}
 assert(band&&seed,'real-room path must exercise both thresholds');const visible=controller(),hidden=controller();assert(hidden.evaluate(camera(seed.eye,[1.7,1.1,1.9])).has(seed.id));
 for(let i=0;i<40;i++){const p=band.eye.map((v,j)=>v+(j===0?.002*Math.sin(i):0));assert(!visible.evaluate(camera(p,[1.7,1.1,1.9])).has(band.id));assert(hidden.evaluate(camera(p,[1.7,1.1,1.9])).has(band.id));}
});
test('edited shell transforms update finite extents instead of retaining a stale occluder',()=>{
 const c=controller(),eye=camera([-4,1.5,1.8],[1.7,1.1,1.8]);assert(c.evaluate(eye).has('object.wall-west'));
 const pose=poseMatrix(scene.objects.find(o=>o.id==='object.wall-west')!.pose.value!);pose.elements[12]-=20;c.setShell('object.wall-west',surfaces.get('object.wall-west')!,pose);assert(!c.evaluate(eye).has('object.wall-west'));
});

// Synthetic display poses near the existing return plane, not new room facts.
test('nearly coplanar end caps and isolated foreground returns open with both door facades',()=>{
 const c=controller();for(const x of [1.170,1.176,1.182,1.174]){const cut=c.evaluate(camera([x,3,6.6],[.5,1.5,4.15],68,2));assert(cut.has('object.wall-entry'));assert(cut.has('object.wall-closet'));assert(cut.has('object.wall-recess-return'));assert(!cut.has('object.wall-window'));assert(!cut.has('object.wall-east'));
  const m=c.diagnostics().shells.find(m=>m.id==='object.wall-recess-return')!;assert(Math.abs(m.distanceM!)<.025);assert.equal(m.planeHide,0);assert(m.hide!>.02);assert(m.screenOverlap!>.01);assert.equal(m.neighborsCut,2);assert.equal(m.reason,'open-front-return');}
});
test('looking down from above opens the roof even when sparse coverage is zero, with vertical hysteresis',()=>{
 const c=controller(),view=(h:number)=>camera([1.17,h,6.6],[.5,1.2,4.15],68,2);assert(c.evaluate(view(2.70)).has('object.ceiling'));const m=c.diagnostics().shells.find(m=>m.id==='object.ceiling')!;assert(m.hide!<.06);assert.equal(m.reason,'overhead-opening');
 assert(c.evaluate(view(2.452)).has('object.ceiling'));assert(!controller().evaluate(view(2.452)).has('object.ceiling'));assert(!c.evaluate(camera([1.17,2.7,6.6],[1.17,5,10],68,2)).has('object.ceiling'));
});
test('dollhouse roof is open across heights and distances; the opposite room backdrop stays intact',()=>{
 for(const y of [2.75,4.1])for(const radius of [3.2,6])for(let i=0;i<8;i++){const a=i*Math.PI/4,eye=[1.7+radius*Math.cos(a),y,1.9+radius*Math.sin(a)],c=controller(),cut=c.evaluate(camera(eye,[1.7,1,1.9],68,2));assert(cut.has('object.ceiling'));
  for(const id of ['object.wall-west','object.wall-east','object.wall-window','object.wall-entry','object.wall-closet']){const m=c.diagnostics().shells.find(m=>m.id===id)!;if(m.distanceM!>.03)assert(!cut.has(id),'far wall '+id);}}
});
test('foreground return cleanup uses current neighbor results independent of registration order',()=>{
 const a=controller(),b=controller(true);for(const h of [1.55,2.7,4.0]){const view=camera([1.17,h,6.6],[.5,1.1,4.15],68,2);assert.deepEqual([...a.evaluate(view)].sort(),[...b.evaluate(view)].sort());}
});
