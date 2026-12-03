import test from 'node:test';
import assert from 'node:assert/strict';
import {MeshPhysicalMaterial,type WebGLRenderer} from 'three';
import {installBakedReceiverGuard} from '../src/render/receiver-policy';
import {createNightLighting} from '../src/render/night-lighting';
import type {Scene} from '../src/domain/types';
import raw from '../data/scene.json';
import policy from '../data/render-v5/receiver-policy-02.json';

test('atlas receiver disables direct equations and bounce; dynamic receiver has no extra guard',()=>{
 const material=new MeshPhysicalMaterial(),night=createNightLighting({} as WebGLRenderer,raw as unknown as Scene);let atlas=true;
 night.install(material,()=>atlas);installBakedReceiverGuard(material,()=>atlas);
 const compile=()=>{const shader={uniforms:{},vertexShader:'',fragmentShader:'#include <lights_fragment_begin>\n#include <lights_fragment_maps>'};material.onBeforeCompile(shader as Parameters<MeshPhysicalMaterial['onBeforeCompile']>[0],{} as WebGLRenderer);return shader.fragmentShader;};
 const baked=compile();assert.ok(baked.includes('#undef RE_Direct\n'));assert.ok(baked.includes('#undef RE_Direct_RectArea'));assert.ok(!baked.includes('float facing='));
 const key=material.customProgramCacheKey();atlas=false;const dynamic=compile();assert.ok(!dynamic.includes('#undef RE_Direct'));assert.ok(dynamic.includes('float facing='));assert.notEqual(key,material.customProgramCacheKey());night.dispose();material.dispose();
});
test('intersecting cloth/mattress pair and thin geometry use the same dynamic strategy',()=>{
 for(const id of ['object.duvet','object.mattress','object.pegboard','object.window-blinds','object.chair'])assert.ok(policy.dynamicObjectIds.includes(id));
 assert.ok(!policy.dynamicObjectIds.includes('object.floor'));assert.ok(!policy.dynamicObjectIds.includes('object.wall-west'));assert.equal(policy.visualAcceptedAsDefault,false);
});
