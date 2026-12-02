import { ACESFilmicToneMapping, AxesHelper, Color, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/** M0: a renderer capability probe with a coordinate helper, never a fabricated room. */
export function createCalibrationViewport(host: HTMLElement) {
  const renderer = new WebGLRenderer({antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  const scene = new Scene();
  scene.background = new Color('#101b23');
  const axes = new AxesHelper(0.8);
  scene.add(axes);
  const camera = new PerspectiveCamera(45,1,0.01,100);
  camera.position.set(2,1.6,2);
  const controls = new OrbitControls(camera,renderer.domElement);
  controls.enableDamping = true;
  host.append(renderer.domElement);
  renderer.domElement.setAttribute('aria-label','坐标系技术测试；仅显示 XYZ 辅助轴，不代表房间');
  const resize = new ResizeObserver(()=>{
    const {width,height}=host.getBoundingClientRect();
    renderer.setSize(width,height);
    camera.aspect=width/Math.max(height,1); camera.updateProjectionMatrix();
  });
  resize.observe(host);
  renderer.setAnimationLoop(()=>{controls.update();renderer.render(scene,camera);});
  const gl=renderer.getContext(), extension=gl.getExtension('WEBGL_debug_renderer_info');
  const device=extension ? String(gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  return {device,dispose(){renderer.setAnimationLoop(null);resize.disconnect();controls.dispose();axes.dispose();renderer.dispose();renderer.domElement.remove();}};
}
