// CC0 library originals -> bounded, neutral colour derivatives. No AO/displacement in albedo.
import sharp from 'sharp';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const source='assets/source/pbr24',out='assets/runtime/pbr24';await mkdir(out,{recursive:true});
const means=JSON.parse(await readFile('data/render-v24/base-colors.json','utf8'));
const specs=[
 {id:'carpet',source:'dirty_carpet',material:'material.carpet',contrast:.14,normal:.40,rough:[.88,.12],tileM:[.599999905,.599999905]},
 {id:'wood',source:'white_oak_veneer',material:'material.desk-wood',contrast:.38,normal:.20,rough:[.58,.20],tileM:[.5,.5]},
 {id:'cotton',source:'cotton_jersey',material:'material.fabric-white',contrast:.035,normal:.15,rough:[.90,.09],tileM:[.263602747,.263799995]},
 {id:'plaster',source:'painted_plaster_wall',material:'material.wall-gray',contrast:0,normal:.14,rough:[.82,.16],tileM:[2,2]},
 {id:'woven',source:'Carpet014_1K-JPG',material:'material.carpet',contrast:.14,normal:.35,rough:[.90,.09],tileM:null},
];
const manifest={version:1,size:512,assets:[]};
for(const s of specs){
 const acg=s.id==='woven';const path=kind=>`${source}/${s.source}${acg?'_':'-'}${kind}.jpg`;
 const original=path(acg?'Color':'Diffuse');const angle=s.id==='wood'?90:0;const {data}=await sharp(original).rotate(angle).resize(512,512).removeAlpha().raw().toBuffer({resolveWithObject:true});
 const l=[];for(let i=0;i<data.length;i+=3)l.push((data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722)/255);
 const avg=l.reduce((a,b)=>a+b,0)/l.length,base=means[s.material].meanSrgb;
 // Convert to a monochrome, mean-matched reflectance modulation. Original stains,
 // yellowing and direction-dependent source colours are deliberately not copied.
 for(let i=0;i<l.length;i++)for(let c=0;c<3;c++)data[i*3+c]=Math.round(255*base[c]*Math.max(.84,Math.min(1.16,1+(l[i]/avg-1)*s.contrast)));
 await sharp(data,{raw:{width:512,height:512,channels:3}}).png().toFile(`${out}/${s.id}-color.png`);
 const normal=await sharp(path(acg?'NormalGL':'nor_gl')).rotate(angle).resize(512,512).removeAlpha().raw().toBuffer();
 if(angle===90)for(let i=0;i<normal.length;i+=3){const x=normal[i];normal[i]=normal[i+1];normal[i+1]=255-x;}
 await sharp(normal,{raw:{width:512,height:512,channels:3}}).png().toFile(`${out}/${s.id}-normal.png`);
 const rough=await sharp(path(acg?'Roughness':'Rough')).rotate(angle).resize(512,512).greyscale().raw().toBuffer();
 for(let i=0;i<rough.length;i++)rough[i]=Math.round(255*(s.rough[0]+s.rough[1]*(rough[i]/255-.5)));
 await sharp(rough,{raw:{width:512,height:512,channels:1}}).png().toFile(`${out}/${s.id}-rough.png`);
 const files=[];for(const kind of ['color','normal','rough']){const path=`${out}/${s.id}-${kind}.png`,b=await readFile(path);files.push({kind,path,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')});}
 manifest.assets.push({...s,files,baseMeanSrgb:base});
}
await writeFile('data/render-v24/pbr-assets.json',JSON.stringify(manifest,null,2)+'\n');
console.log('Prepared five reversible 512px CC0 material candidates.');
