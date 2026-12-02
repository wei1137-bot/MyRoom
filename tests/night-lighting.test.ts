import test from 'node:test';
import assert from 'node:assert/strict';
import {Color,MeshPhysicalMaterial,ShaderChunk,Vector3,type WebGLRenderer} from 'three';
import raw from '../data/scene.json';
import {bounceEnergy,createNightLighting,sourceFlux} from '../src/render/night-lighting';
import type {Scene} from '../src/domain/types';
const scene=raw as unknown as Scene;

test('source luminance is converted to flux using emitter area, preserving screen scale',()=>{
 const screen=scene.lights.find(l=>l.id==='light.monitor')!;
 assert.ok(Math.abs(sourceFlux(screen,75)-75*Math.PI*.5977*.3362)<1e-9);
 assert.equal(sourceFlux(scene.lights[0],1000),1000);assert.equal(bounceEnergy(0,50),0);assert.equal(bounceEnergy(-1,50),0);assert.equal(bounceEnergy(200,50),2*bounceEnergy(100,50));
});
test('bounce uniforms preserve independent linear color contributions and all-off darkness',()=>{
 const night=createNightLighting({} as WebGLRenderer,scene),material=new MeshPhysicalMaterial();night.install(material,()=>false);
 const shader={uniforms:{} as Record<string,{value:any}>,vertexShader:'',fragmentShader:'#include <lights_pars_begin>\n#include <lights_fragment_maps>'};material.onBeforeCompile(shader as Parameters<MeshPhysicalMaterial['onBeforeCompile']>[0],{} as WebGLRenderer);
 const colors=shader.uniforms.roomBounceColors.value as Color[];
 night.setSource(0,scene.lights[0],new Vector3(3,1.6,2.8),new Vector3(-1,0,0),new Color().setRGB(1,.6,.3),100);
 const first=colors[0].clone();night.setSource(0,scene.lights[0],new Vector3(3,1.6,2.8),new Vector3(-1,0,0),new Color().setRGB(1,.6,.3),200);
 first.multiplyScalar(2);assert.ok(colors[0].toArray().every((v,i)=>Math.abs(v-first.toArray()[i])<1e-10));assert.ok(colors.slice(1).every(c=>c.r===0&&c.g===0&&c.b===0));
 night.setSource(0,scene.lights[0],new Vector3(3,1.6,2.8),new Vector3(-1,0,0),new Color(1),0);assert.ok(colors.every(c=>c.r===0&&c.g===0&&c.b===0));
 night.setEnabled(false);assert.equal(shader.uniforms.roomBounceEnabled.value,0);assert.equal(night.resourceEstimate().nightReflectionTargetMiB,0);night.dispose();material.dispose();
});
test('baked mode omits approximate diffuse and direct regularization; both probes are specular only',()=>{
 const night=createNightLighting({} as WebGLRenderer,scene),material=new MeshPhysicalMaterial();let baked=false;night.install(material,()=>baked);
 const compile=()=>{const shader={uniforms:{},vertexShader:'',fragmentShader:'#include <lights_pars_begin>\n#include <lights_fragment_maps>'};material.onBeforeCompile(shader as Parameters<MeshPhysicalMaterial['onBeforeCompile']>[0],{} as WebGLRenderer);return shader.fragmentShader;};
 const dynamic=compile();assert.ok(dynamic.includes('distance2'));assert.ok(!dynamic.includes('iblIrradiance += getIBLIrradiance'));assert.ok(!dynamic.includes('max( pow( lightDistance, decayExponent ), 0.01 )'));
 baked=true;const precomputed=compile();assert.ok(!precomputed.includes('float facing='));assert.ok(precomputed.includes('#include <lights_pars_begin>'));assert.ok(!precomputed.includes('iblIrradiance += getIBLIrradiance'));
 assert.ok(ShaderChunk.lights_pars_begin.includes('max( pow( lightDistance, decayExponent ), 0.01 )'),'upstream attenuation anchor must exist');night.dispose();material.dispose();
});
