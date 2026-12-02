import sharp from 'sharp';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const pairs=[['entry','图片/1ae8d0909e332106f60a9954d6d14272.jpg'],['desk','图片/0cc3e7e692eff9944854bc019b437893.jpg']];
const panelWidth=800,panelHeight=620;
for(const [name,reference] of pairs){
  const left=await sharp(reference).rotate().resize(panelWidth,panelHeight,{fit:'contain',background:'#202932'}).png().toBuffer();
  const right=await sharp(`artifacts/v1/${name}-cycles.png`).resize(panelWidth,panelHeight,{fit:'contain',background:'#202932'}).png().toBuffer();
  const title=Buffer.from('<svg width="1600" height="70"><rect width="1600" height="70" fill="#17232b"/><text x="24" y="30" fill="#d8e7ed" font-family="Arial" font-size="19">REFERENCE PHOTO</text><text x="824" y="30" fill="#d8e7ed" font-family="Arial" font-size="19">V1 / CYCLES</text><text x="24" y="56" fill="#a9bdc8" font-family="Arial" font-size="14">Qualitative comparison only. Camera intrinsics, pose and exposure are not calibrated.</text></svg>');
  await sharp({create:{width:1600,height:690,channels:3,background:'#202932'}}).composite([{input:title,left:0,top:0},{input:left,left:0,top:70},{input:right,left:800,top:70}]).png().toFile(`artifacts/v1/comparison-${name}.png`);
}
const scene=JSON.parse(await readFile('data/scene.json','utf8'));
const source=await readFile('assets/source/v1/room-v1.blend');
const report=JSON.parse(await readFile('artifacts/v1/cycles-report.json','utf8'));report.sourceBlendSha256=createHash('sha256').update(source).digest('hex');
await writeFile('artifacts/v1/cycles-report.json',JSON.stringify(report,null,2)+'\n');
await writeFile('artifacts/v1/comparison-notes.json',JSON.stringify({sceneRevision:scene.revision,sourceBlendSha256:report.sourceBlendSha256,pairs:pairs.map(([camera,reference])=>({camera,reference,render:`artifacts/v1/${camera}-cycles.png`,comparison:`artifacts/v1/comparison-${camera}.png`})),method:'Letterboxed side-by-side, no image deformation or pixel-error claim. Different viewpoints/exposure remain.',fixed:['Window blind slats were initially too open; changed to a closed orientation based on photos.','Checked exported physical dimensions rather than inferring size from screenshots.','Separated speaker and piano stands from manufacturer body dimensions.','Corrected source light direction conversion between Blender and Y-up.','Corrected piano keys being added above nominal body height.'],remaining:['Collectibles and wall graphics not modeled.','Room height/window geometry and chair model unconfirmed.','Bedding shape is approximate and smoother than the reference.','Camera, illumination and colors are uncalibrated.']},null,2)+'\n');
