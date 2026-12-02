export type QualityMode='auto'|'eco'|'balanced'|'high';
export function qualityPolicy(mode:QualityMode,gpu='',cores=8,memoryGiB=8){
  const weak=cores<=4||memoryGiB<=4||/intel|iris|uhd|swiftshader|mali|adreno|radeon.*graphics|vega/i.test(gpu);
  const tier=mode==='auto'?(weak?'eco':'balanced'):mode;
  return {tier,pixelRatioCap:tier==='high'?1.5:1,maxPixels:tier==='high'?1920*1080:tier==='balanced'?1280*800:960*640,shadowSize:tier==='high'?1024:512,reflections:tier!=='eco',transmission:tier==='high',targetFrameMs:tier==='high'?16.67:33.33};
}
