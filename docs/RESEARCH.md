# 技术可行性与方案比较

2026-12-03 源码复核：已完成七个参考仓库的固定版本 clone、核心源码阅读、本地 Demo 与技术适配评估，见 [MyRoom V5 源码调研](SOURCE_RESEARCH_2026-12-03.md)。该报告按当前 V5、动态 PBR/逐源反弹和旧 V2 烘焙实际实现评估；下文为 2026-12-02 的历史可行性记录，不代表本机当前工具安装状态。此次 three-gpu-pathtracer 主线已对普通 emissive triangles 建立 light tree/MIS，TSL emissive graph 仍有例外，覆盖下文旧版“发光材质不参与 MIS”的概括。优先补 V5 版本化烘焙、UV/补边/照片校准，再做局部反射和手势撤销；未改运行管线。

调研日期：2026-12-02。以下选型是可调整的工程决定，依据为当前目标、本机环境及下列一手资料。尚未用实际房间资产做性能或还原度基准。

## 可实现的目标与边界

真实尺寸、逐物体语义模型、PBR 材质、独立光源、视角交互及版本化状态可以在网页中组合实现。高还原度取决于采集覆盖、尺寸约束、材质/光照分离和匹配机位校准；单靠几张照片无法唯一解出被遮挡几何、反射率和灯光功率。不能承诺一轮自动重建即可达到照片级一致。

采用分层主表示：**实测约束的可编辑 Mesh + PBR + 独立光源**。保留摄影测量、深度扫描与辐射场产物，但不让它们代替可编辑主场景。对同一物体逐项选择工艺，不要求所有资产都来自程序化几何。

## 建模比较

| 方法 | 本项目适合的部分 | 限制及处理 | 决定 |
| --- | --- | --- | --- |
| 实测约束 Mesh / Blender 手工建模 | 墙体、门窗、柜体、桌、床架、电子设备；可标识的局部细节 | 需要正交/多角度照片和尺寸；倒角、接缝不能用统一方盒代替最终资产 | 主干；参数化用于尺寸明确的重复结构，复杂形状用编辑网格 |
| 产品资料/CAD/厂家模型 | 能确认型号的键盘、显示器、钢琴等 | 先核对型号、实物版本、尺寸及使用许可；产品图不证明当前摆放 | 优先复用准确源资产；保留原档并做单位、材质、拓扑整理 |
| COLMAP 摄影测量 SfM/MVS | 不规则摆件、布料褶皱、雕塑等有纹理物体 | 白墙、玻璃、镜面、黑色光滑物与遮挡困难；结果需尺度锚、清理、重拓扑，纹理需去光照 | 局部辅助；先做一个小物体采集试验 |
| 深度/LiDAR（若设备支持） | 房间轮廓和家具外包尺寸的辅助约束 | 反光、边缘、尺度漂移需独立测距复核，不能自动视为实测真值 | 可选；不是第一批数据的必需条件 |
| NeRF / 标准 3D Gaussian Splatting | 原房间视角回放、复杂杂物的视觉参考 | 记录的是外观/辐射场；标准结果不直接提供逐件、可换灯的 PBR 语义资产 | 可选参考层，不作为独立灯光编辑的主表示 |
| 可重光照 Gaussians / 逆渲染 | 材质、光照分解的研究分支 | 与标准 GS 不同，需要特定假设、数据和验证，不能假设适用于本房间 | M5 再做受控小实验，不阻塞 Mesh 主线 |

COLMAP 官方建议保持照明相近、有足够纹理和高重叠，让目标从至少三个不同视点可见；只站原地转动相机不等于有效的多视图采集。由此制定本项目的绕行与多高度拍摄流程。[COLMAP 教程](https://colmap.github.io/tutorial.html)

3DGS 原论文针对新视角合成，使用可优化的三维 Gaussians 表示辐射场。我们据此判断它适合补充视觉参照，不能把这一表示直接当成测量与编辑所需的语义 Mesh。可重光照是独立研究方向，已有工作显式建模反射及光照条件。[原始论文](https://arxiv.org/abs/2308.04079)、[RNG：Relightable Neural Gaussians](https://openaccess.thecvf.com/content/CVPR2025/papers/Fan_RNG_Relightable_Neural_Gaussians_CVPR_2025_paper.pdf)

## 网页与渲染比较

| 路线 | 优点 | 本项目的代价/边界 | 当前安排 |
| --- | --- | --- | --- |
| Three.js + TypeScript + Vite | 场景、材质和加载流程可以精细控制，数据模型不绑编辑器框架 | 编辑器、光度适配和校验须自行建设 | 采用；M0 用 WebGL2 作基线能力测试，逻辑与渲染分离 |
| Babylon.js | 官方提供 PBR、图像照明、WebGPU 支持，适合完整引擎式应用 | 仍需本项目的证据、尺度、资产和视觉校准层；替换引擎不会解决采集缺口 | 保留为备选；目前没有优势足以抵消双引擎维护成本 |
| Three.js WebGPURenderer / TSL | WebGPU 后端及 WebGL2 回退，支持新的节点材质与后处理 | 官方仍标实验性；ShaderMaterial 与 EffectComposer 路线不能直接迁移 | 独立适配器验证；不把 WebGPU 当成自动获得路径追踪 |
| three-gpu-pathtracer / WebGPU | 逐步累积的物理路径追踪，可探索多次反弹与面光源 | 当前上游标记不稳定；需要 WebGPU，支持材质有边界，运动/改灯后需重置累积 | M5 锁定 three、pathtracer、BVH 后验证，未安装或实现 |
| Blender Cycles | 可编辑源场景的离线路径追踪参照与高质量输出 | 不能替代流畅网页交互；光源、色彩和材质转换须校准 | 建模阶段建立第二个渲染基准；当前未安装、未运行 |

Babylon.js 的 PBR 与 WebGPU 能力见官方说明；选用 Three.js 是本项目的控制粒度和架构取舍，不是画质高低的结论。[Babylon PBR](https://doc.babylonjs.com/features/featuresDeepDive/materials/using/introToPBR)、[WebGPU 支持](https://doc.babylonjs.com/setup/support/webGPU)

Three.js 官方说明 WebGPURenderer 可回退 WebGL2，但节点材质、后处理与旧渲染路线存在迁移边界，且仍为实验性。保留渲染适配层避免让场景数据依赖其 API。[WebGPURenderer 手册](https://threejs.org/manual/pages/webgpurenderer)

路径追踪项目当前 README 明确要求 WebGPU，仅支持 Standard/Physical 材质，部分显式灯光依赖 MIS，发光材质不参与其 MIS 优化，且提示 BVH API 可能变化。尤其是“显示器发亮”和“显示器对房间有效照明”须分别验证，不能只修改 emissive 后声称完成。[项目 README](https://github.com/gkjohnson/three-gpu-pathtracer)

## 光照、材质与资产决定

- 几何、反射率/纹理、灯具光度和相机曝光分开记录。颜色贴图按 sRGB 输入，粗糙度/金属度/法线为非颜色数据，场景运算使用 Linear-sRGB。不同渲染器的曝光与显示变换固定并记录后才比较。[Three.js 色彩管理](https://threejs.org/manual/pages/color-management.html)
- 面光源、灯带和显示器记录发光面积、朝向、输出和分布。Three.js 的 RectAreaLight 当前没有原生阴影支持；实时模式中的辅助阴影近似必须单独标注，不能同时重复计算能量。[RectAreaLight 文档](https://threejs.org/docs/pages/RectAreaLight.html)
- 自然光按窗口/窗帘几何、太阳方向、天空环境和拍摄时刻建模；环境贴图不能把本房间的固定光影再次叠加。不能用室内环境图替代所有灯具。
- 运行资产选 glTF 2.0/GLB；这是交付格式，源模型仍保存 `.blend` / CAD / 摄影测量工程。glTF 能携带 PBR，但完整 Blender 节点网络不应假定能无损转移。[Khronos glTF](https://www.khronos.org/gltf/)
- 每物体独立源模型/集合、稳定 ID、局部原点、物理尺寸及模型版本；纹理保留无损源图与派生链。压缩、LOD、KTX2、Meshopt 在视觉误差验证后引入。

## 本机可行性与资源策略

RTX 4070 Laptop GPU 8188 MiB，约 15.64 GiB RAM。适合从局部资产和合理纹理预算起步；不得承诺整屋高分辨率摄影测量或训练必然装得下。GS 官方参考实现以论文评估质量训练时列出 24 GB VRAM 要求，8 GB 本机需降低图像分辨率、分块或换训练方案并实测；不应直接照搬完整规模。[GS 官方实现与要求](https://github.com/graphdeco-inria/gaussian-splatting)

工具与版本安装路线在 [ENVIRONMENT.md](ENVIRONMENT.md)。尚未安装 Blender、COLMAP、训练环境，不在 M0 自动引入庞大且未用到的依赖。选择 GS 实现时还要核对实现及依赖许可证；原始参考实现采用专门的研究/评估许可，不能假定所有 GS 实现都是相同许可。[原实现许可证](https://github.com/graphdeco-inria/gaussian-splatting/blob/main/LICENSE.md)
