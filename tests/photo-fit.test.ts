import test from 'node:test';
import assert from 'node:assert/strict';
import {imageEdges,outlineLoss} from '../src/domain/photo-fit';
test('outline score prefers aligned structure despite exposure/WB changes, rejects empty frames',()=>{
 const image=(offset:number,rgb:number[])=>{const a=new Uint8ClampedArray(80*60*4);for(let y=0;y<60;y++)for(let x=0;x<80;x++){const inside=x>15+offset&&x<60+offset&&y>12&&y<48;for(let c=0;c<3;c++)a[(y*80+x)*4+c]=inside?rgb[c]:rgb[c]*.12;a[(y*80+x)*4+3]=255;}return imageEdges(a,80,60);};
 const base=image(0,[180,150,120]),exposed=image(0,[240,190,170]),moved=image(9,[180,150,120]);
 assert.ok(outlineLoss(base,exposed)<.5);assert.ok(outlineLoss(base,moved)>outlineLoss(base,exposed)+.4);
 assert.equal(outlineLoss(base,imageEdges(new Uint8ClampedArray(80*60*4),80,60)),Infinity);
});
