/** Horizontal point-in-polygon test for the explicitly recorded room footprint. */
export function insideFootprint(x:number,z:number,polygon:readonly (readonly [number,number])[]):boolean {
  let inside=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
    const [xi,zi]=polygon[i],[xj,zj]=polygon[j];
    if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)inside=!inside;
  }
  return inside;
}
