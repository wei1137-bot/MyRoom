import test from 'node:test';
import assert from 'node:assert/strict';
import {Color,Matrix4,RectAreaLight,Scene,Vector3} from 'three';
import {createDaylight,daylightTuning} from '../src/render/daylight';

test('effective window conserves the configured sky flux, follows the window, and removes all sources when off',()=>{
 const scene=new Scene(),day=createDaylight(scene);
 const matrix=new Matrix4().makeRotationY(.4).setPosition(1.2,.7,.1),color=new Color(1,.98,.95);
 assert.equal(day.configure(matrix,false,color,1100,'diffuse'),0);assert.equal(scene.children.length,0);
 const flux=day.configure(matrix,true,color,1100,'diffuse'),sky=scene.children.find(o=>o instanceof RectAreaLight) as RectAreaLight;
 assert.equal(flux,1100*daylightTuning.fluxGain);assert.ok(Math.abs(sky.power-flux)<1e-10);
 assert.ok(sky.position.distanceTo(new Vector3(...daylightTuning.localCenter).applyMatrix4(matrix))<1e-10);
 assert.equal(scene.children.length,1);assert.equal(sky.castShadow,false);
 day.configure(matrix,true,color,1100,'legacy');assert.equal(scene.children.length,0);assert.equal(day.resources().daylightSkyPower,0);
 day.configure(matrix,true,color,550,'diffuse');assert.ok(Math.abs(sky.power-flux/2)<1e-10);
 day.configure(matrix,false,color,1100,'diffuse');assert.equal(scene.children.length,0);assert.equal(day.resources().daylightSkyPower,0);day.dispose();
});
