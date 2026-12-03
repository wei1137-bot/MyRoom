# MyRoom V5 参考项目源码调研与技术评估

调研日期：2026-12-03。对象是当前 V5 几何、Three 0.187 动态 PBR、逐源低频反弹，以及只对归档 V2 有效的逐灯烘焙。七个指定仓库均已实际 clone、阅读核心源码并运行：六个使用原项目本地 Demo，three-gpu-pathtracer 使用直接导入其源码的最小合成场景。没有把参考房间、通用家具或 AI 图像写入 MyRoom 事实。

**建议保持现有架构，把投入优先放在 V5 版本化逐灯烘焙、可检查的 UV 分配与补边、固定机位照片校准，以及局部反射探针。** OpenPlan3D 的手势撤销和可选吸附值得独立引入。Questopia/3d-room 的整屋成图 Shader、Room at Dawn 的整套顶点 GI 和电影后处理，以及浏览器持续路径追踪，不适合替换当前默认管线。本轮交付调研和决策，不启用尚未验收的新渲染技术。

## 1 研究范围与可复核证据

独立临时研究目录：`artifacts/local/source-research-2026-12-03/`；仓库在其 `repos/`，依赖不进入 MyRoom 的 package.json/package-lock.json。所有 clone 使用 `--depth 1`。安装依赖使用 `--ignore-scripts --no-audit --no-fund`；本地 Demo 适配、锁文件解析差异记录在仓库清单中。研究目录按现有 artifacts/local 规则忽略，不提交整份第三方仓库。

| 仓库 | 固定 commit | 实际阅读的关键入口 |
| --- | --- | --- |
| Leonxlnx/room-at-dawn | `aab8be218aa051bbb2e22b82916962619c951747` | core/geo、core/gi、core/tex、bake/baker、bake/worker、scene/materials、parts/bed、scene/room、render/pipeline、main |
| GlintonLiao/questopia | `407d52ff317dc7dfbccfd18a2736c4d86ac65059` | components/Room、Experience、InteractiveObjects、CameraRig、shaders/baked |
| itsLucas02/3d-room | `aca0dc0348716cc6755a3f9e98d8954fc07b65d9` | Experience/Baked、Renderer、World、ElgatoLight、assets、shaders/baked |
| Ibrahim-3d/three-lightmap-baker | `a25b71b6eb2c6cfe15f08588961257aa8b68ee46` | baker-classic 的 atlas、bake/pipeline、preflight、LightmapperMaterial、CompositeMaterial、Refinement、DenoiseMaterial、DilationMaterial、exportLightmap、ProbeVolume、NativeLightProbeGrid |
| chrisrogers3d/lightmatch | `ebedbc826f62ff213b8dbeef5b8407f382ecc031` | lightmatch.js 全部优化主链及 index.html 的相机锁定、帧调度与对照 UI |
| laanlabs/openPlan3D | `6ead7b5a88eb589009909d0327b3b3f891b23b96` | stores/project、viewerEditing、viewerGizmo、viewerPicking、furnitureGeometry、furnitureStacking、ThreeViewer 及交互测试夹具 |
| gkjohnson/three-gpu-pathtracer | `403849853d69a847ec5a568b4a10c138e5434ce2` | webgpu/WebGPUPathTracer、MegaKernelPathTracer、EmissiveTrianglesInfo、lights.wgsl、OIDNDenoiser、index/package 导出及示例 |

固定版本、原 LICENSE 摘要和临时工作区变化见 [repositories.json](../artifacts/research/2026-12-03/repositories.json)。运行记录见 [demo-results.json](../artifacts/research/2026-12-03/demo-results.json)，算法复核见 [algorithm-checks.json](../artifacts/research/2026-12-03/algorithm-checks.json)，截图和日志的 SHA-256 见 [evidence-index.json](../artifacts/research/2026-12-03/evidence-index.json)。后文链接均指固定 commit 的具体源码，避免上游更新后结论漂移。

### 本地 Demo 检查

使用本机 Edge 无头模式、1280×800 CSS 视口、DPR 1，场景依次加载。网页 WebGL 后端报告为 **ANGLE Intel Iris Xe / D3D11**；这只是本次浏览器选中的后端，不代表整机仅有集显。WebGPU adapter 可用，但未另外读取其硬件标识。所有 MyRoom 操作使用独立的 5324 origin，不读取或写入用户 5173 存档。

| 项目 | 实际操作与结果 | 验证范围 |
| --- | --- | --- |
| Room at Dawn | 载入已有 gi.bin；302 个 GI mesh 匹配、stale 0；bed 相机 1280×720、8 子帧截图；另做反射盒远置消融 | 跑通预烘焙显示和反射，不重新执行整屋 CPU 烘焙 |
| Questopia | 点击 Enter 进入房间；nightMix 从 0 改到 1.00，取得日夜实帧 | 验证成图切换；椅子持续动画，截图不能当严格逐像素光照实验 |
| 3d-room | 加载原 GLB/JPG；取得默认夜景和 uNightMix=0 的日景 | 验证 Shader/资源链；没有把左上 Stats 的数字当正式 GPU 查询 |
| Lightmap Baker | Cornell Classic，128²、32 帧×2 casts、2 bounces；状态 done、1 atlas、32 samples；烘焙调用墙钟约 4.73 秒 | 小型烟雾测试；不是 MyRoom、不是高质量基准；低分辨率有斑块 |
| lightmatch | 原 Joey morning 对照，锁相机，100 次预算加 polish，103 次实际评估，约 1.21 秒墙钟 | 实际运行优化器；参考为仓库的 AI relight，不作为真实房间证据 |
| OpenPlan3D | 载入上游合成 viewer-editing 夹具，2D/3D 切换；store 公共编辑入口两次移动并分组撤销/重做 | x=200→220→240 cm，一次 undo 回 200、redo 回 240；并非鼠标拖拽全链验收 |
| three-gpu-pathtracer | 直接导入 clone 的 WebGPUPathTracer，独立 three 0.187/BVH 0.10；480×300 合成盒、球、墙和面光源 | 真正完成 min=max=avg=8 spp、finished=1；未加载 MyRoom、未跑 OIDN |

运行过程没有 pageerror。控制台仍有需保留的情况：部分 favicon 404；OpenPlan3D 的 Svelte 废弃 API 提示；Baker 的重复树 key、辅助 Gizmo 材质不支持提示和 atlas 重试；路径追踪的 timestamp query 配置提示。Baker 首次研究脚本误将 texelsPerMeter 设为 0，被参数检查拒绝，改为 1 后重新完成；路径追踪第一次只等 80 次 renderSample，仍处于编译，随后改为等待真实采样完成。失败尝试保留，不列作成功画质证据。

3d-room 原 dev 配置打开 0.0.0.0 并自动开窗，研究用独立 `webpack.research.cjs` 限定回环地址、关闭自动开窗。MyRoom 第二 Vite 实例使用其提示的 `--bypass-lock`，保留已有 PID 41580/5173 服务。研究启动的子服务在脚本 finally 中停止。

### 截图视觉比较

实际截图在本地 [六场景并排图](../artifacts/local/source-research-2026-12-03/evidence/source-demo-comparison.png)。它用于比较表现方式，房间、机位、曝光不同，不能用平均亮度或 RMSE 排名哪个更“真实”。

- [Dawn](../artifacts/local/source-research-2026-12-03/evidence/dawn.png)：布料轮廓、细织纹、窗边软光和反射形成丰富层次，但明显冷调；不能把其 look 当温馨灯光的通用参数。
- [Questopia 日](../artifacts/local/source-research-2026-12-03/evidence/questopia.png)与[夜](../artifacts/local/source-research-2026-12-03/evidence/questopia-night.png)：画面低成本且阴影完整，蓝紫夜景来自成图和遮罩，未展示家具移动后的重光照。
- [3d-room 夜](../artifacts/local/source-research-2026-12-03/evidence/3d-room.png)与[日](../artifacts/local/source-research-2026-12-03/evidence/3d-room-day.png)：摆件细节和软阴影主要依赖烘焙外观，独立 RGB 氛围色很鲜明。
- [Baker 前](../artifacts/local/source-research-2026-12-03/evidence/baker-before.png)与[后](../artifacts/local/source-research-2026-12-03/evidence/baker.png)：反弹带来红绿染色和抬升暗面，同时 128² 的顶面、块体阴影有明显低频斑块；完成任务不等于达到最终画质。
- [lightmatch 前](../artifacts/local/source-research-2026-12-03/evidence/lightmatch.png)与[后](../artifacts/local/source-research-2026-12-03/evidence/lightmatch-after.png)：对比和亮度确实变化，但平均亮度接近参考不能证明物理光照准确。
- [MyRoom V5 暖光](../artifacts/local/source-research-2026-12-03/evidence/myroom.png)：现有阴影、控制 UI 和 PBR 保持可用；墙顶/家具暗面相对平，符合当前低频反弹缺少家具遮挡的算法边界。
- [OpenPlan3D](../artifacts/local/source-research-2026-12-03/evidence/openplan-plan.png)展示测量、吸附和二维布局；[路径追踪 8 spp](../artifacts/local/source-research-2026-12-03/evidence/pathtracer.png)仍明显有噪声，不能用这张合成小场景承诺整屋速度。

## 2 MyRoom 当前源码基线

| 能力 | 当前源码 | 对选型的影响 |
| --- | --- | --- |
| V5 局部几何与派生链 | modeling/build_v5.py、prepare-v5.ts、data/runtime/manifest.json | 42 个稳定对象根、267372 三角形，运行包 6135912 B；百叶 -Z、15.6 寸、琴面高差均保留 |
| 动态直接光 | src/render/room.ts:190 起、lighting.ts | 逐灯开关/倍率/CCT、灯具刚体跟随已经有；无需参考项目重建灯控系统 |
| 低频反弹 | src/render/night-lighting.ts:12 起 | 按源估算能量和房间 AABB 首交点，不求家具遮挡、非矩形墙段或真实多反弹 |
| 低成本反射 | night-lighting.ts 的 environment/install | 64×32 宽方向瓣→PMREM，最多约 180ms 合并更新；只有 specular，没有真实房间几何捕获 |
| 按需绘制与阴影缓存 | demand-loop.ts、room.ts、quality.ts | 已有静止 0 帧、autoUpdate=false、质量分档；不能再次计为移植收益 |
| 旧逐灯烘焙 | modeling/bake_lighting.py、lightmap_filter.py、precomputed.ts | Cycles 每源 DIRECT+INDIRECT、排除 COLOR；固定 chart 线性滤波；RGBM→HalfFloat 合成；优于 RGB 成图遮罩的可物理组合性 |
| 烘焙有效性 | bake-state.ts、scripts/build-lighting.mjs、validate-render.ts | 旧 V2 签名保留，V5 不兼容就动态回退；新烘焙必须新版本作业 |
| 编辑与存档 | main.ts、domain/groups.ts、persistence.ts | 实时数值、TransformControls、刚体组合、400ms 自动保存已有；多步撤销、可选吸附、相机对照包未完成 |

历史烘焙的核心关系为 `E(x)=πΣ_i w_i⊙B_i(x)`。每灯是 RGB 传输而非一张灰度遮罩；albedo 由 PBR 只乘一次。当前 LightMap 包含直接与间接光，所以 baked 模式会关解析灯、动态反弹及 probe diffuse IBL。独立灯光来自每源权重，并不要求每帧重新射线追踪。

### MyRoom 本轮性能检查

独立 5324、V5、温柔夜晚、均衡档、894×658 绘制缓冲/DPR 1，原有显式五秒转动负载：CPU 提交 p50/p95 **1.1/1.9ms**，GPU 查询 p50/p95 **4.678/13.52ms**，137 个 GPU 查询样本，绘制调用 p50=76。结束后稳定静止五秒 **0 新帧**。测试设置限制交互调度，27.36 次绘制/秒不是设备最高 FPS。

JS Heap 为该次采样约 29.38MiB；几何缓冲 6.51MiB 是 TypedArray 统计；纹理 12.44MiB、阴影 6MiB、夜景反射输出 0.5MiB 是组成预算。没有测 RSS、驱动 VRAM、共享 GPU 内存或功耗。研究脚本同时保留其他空闲 dev server，但同一浏览器场景依次运行；这些数字只说明当前默认成本已经较低，不是任何参考技术移植后的收益。

## 3 Room at Dawn

### 程序化几何与材质

[geo.js:24](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/core/geo.js#L24) 的 roundedBox 先在每面生成网格，将点投到内盒和圆角半径形成真实倒角，UV 以米表达。maxEdge 决定细分密度，因为 GI 最后按顶点插值。tube、lathe、surface 是可复用的几何构件。

[bed.js:109](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/scene/parts/bed.js#L109) 的 relaxUV 按三维边长做多尺度松弛，解决悬垂区域布纹拉伸；布料本身是手工设计的高度场、折痕场、drape 和法线细节，并非布料仿真或真实被褥重建。materials.js 把微结构高度转换成有物理纹理尺度的法线/粗糙度通道，缓存重复材质；这些方法可以用于有照片支持的局部材质细化。不能导入其随机构造的褶皱、墙纸斑驳、污渍或装饰来填补 MyRoom 的证据空缺。

本地场景实际统计 312 meshes、1829336 triangles、878060 vertices，构建日志约 5.8 秒；仅被褥模块就约 42 万三角形。相较 MyRoom 当前约 26.7 万三角形，整套移植会明显增加几何和启动成本，程序化不等于更省本地计算。适合离线生成有依据的局部派生资产，继续保留 .blend/源脚本和稳定 ID。

### 顶点 GI 与预计算

[baker.js](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/bake/baker.js#L18) 将场景展开为遮挡三角形和平均材料参数，按位置约 0.2mm、法线分箱焊接采样点，建立拓扑邻接，以 3000 点块分给多个 Worker。每个 Worker 建立 BVH；采样点向面内轻移以减少接缝漏光。

[worker.js:122](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/bake/worker.js#L122) 用窗口 portal 采样与余弦半球采样的 balance MIS；路径深度来自配置，场景为 9，第三层开始 Russian roulette。先做少量完整路径，再用平滑后的顶点辐射缓存做单跳 final gather。窗口外方向辐射还被制成低分辨率查表，减少树叶带来的方差。这是围绕窗外晨光写的专用近似，不是 MyRoom 七个近场灯的现成求解器。

[baker.js:150](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/bake/baker.js#L150) 修复几何内样本并按法线和亮度差做图滤波。滤波权重依赖辐射值，因此也不能直接用于严格逐灯线性基底。烘焙用平均 albedo，没有按命中 UV 读取完整纹理的空间颜色；这会影响真实彩色表面的反弹。

[gi.js](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/core/gi.js#L109) 保存 gi=E/π、gd=平均入射方向，双面薄物另有 giB；文件用 half float，载入后转换成 Float32 顶点属性。Shader 用平均方向修正法线贴图响应，再把 gi×π 加入 irradiance。它能让法线保留层次，但单方向近似不能表达多灯相反方向、锐利遮挡或完整方向分布。

gi.bin 实际 13064380 B；载入元数据声称原作者烘焙 160 spp、约 1808 秒，这个耗时**不是本轮重测**。正面 gi+gd 上传后至少 24B/受光顶点，另加双面属性；若扩成七灯会按源增加缓存或合成步骤。用顶点代替 UV 消除了 atlas 接缝，却把阴影精度绑到细分密度；不值得为了修复 UV 而替换 MyRoom 全部模型。

applyBake 主要按路径、顶点数量和双面标志判定匹配。同拓扑下物体移动仍可能被接受，不能替代 MyRoom 的模型/位姿/材质/灯具输入指纹。

### 反射与后处理

[gi.js:34](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/core/gi.js#L34) 将世界反射射线与房间包围盒求交，再用“交点减 probe 位置”得到 cubemap 采样方向。它只增加少量片元运算，是本轮最有价值的低成本反射参考。但**MyRoom 当前动态环境只是宽方向瓣，没有房间图像**；仅加盒投影不会凭空产生家具反射。需要先有匹配 V5/灯光状态的真实捕获或离线逐灯探针。

[captureEnv](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/core/gi.js#L210) 使用 256 cubemap→PMREM，启动时执行两遍；自定义窗玻璃同步 envMap，但捕获时 scene.environment 被清空，不能据“两遍”就宣称标准 PBR 多次反射已经收敛。每次捕获有六视面场景绘制，不能按相机移动逐帧更新。MyRoom 适合显式实验模式、按灯光/布局签名刷新和节流，省电档关闭捕获。非矩形房间、门洞和近距离玻璃仍须分区或多探针验收。

同 bed 相机将反射盒远置到 ±10000m 近似无视差修正，整帧显示 RMSE 约 1.621/255（精确值见 visual-observations.json）。该视角主要是粗糙表面，不能据此宣称盒投影在 MyRoom 有明显收益；后续必须挑选钢琴亮面、显示器边框、柜玻璃的匹配近景。

[pipeline.js](https://github.com/Leonxlnx/room-at-dawn/blob/aab8be218aa051bbb2e22b82916962619c951747/src/render/pipeline.js) 包含半分辨率接触 AO、双向模糊、六级 bloom、电影调色、颗粒、暗角和可选子帧/景深累积，另有 HDR10 输出。视觉结果来自整体制作；其 exposure=19、窗外压暗和冷色白平衡不是测光参数。MyRoom 不引入这套多 pass 默认链。若接触阴影仍不足，可单独 A/B 一项可关闭 AO，并检查烘焙 GI/AO 是否重复遮蔽。

## 4 Questopia 与 My Room in 3D

[Questopia fragment.glsl](https://github.com/GlintonLiao/questopia/blob/407d52ff317dc7dfbccfd18a2736c4d86ac65059/src/shaders/baked/fragment.glsl#L20) 先混合日/夜成图，再取一张 RGB lightMap：R 控屏幕、G 控台灯、B 控书架。每个独立 uniform 调颜色和强度，使用 `mix(base,max(base,color),mask×strength)`。Room.tsx 把同一 ShaderMaterial 赋给房间各网格；不是继续使用各物体的 PBR 漫反射和视角相关 BRDF。

[3d-room fragment.glsl](https://github.com/itsLucas02/3d-room/blob/aca0dc0348716cc6755a3f9e98d8954fc07b65d9/src/Experience/shaders/baked/fragment.glsl#L21) 同样使用 lighten，另多一张 neutral 成图。TV/desk/PC 对应 RGB 通道。[Baked.js](https://github.com/itsLucas02/3d-room/blob/aca0dc0348716cc6755a3f9e98d8954fc07b65d9/src/Experience/Baked.js) 暴露独立颜色和倍率，ElgatoLight 只是发白的 MeshBasicMaterial 外观，并未实现对应可移动、带阴影的物理灯。

这种方式每片元约三至四张纹理采样、没有实时光源循环和阴影投影，适合固定作品集。可借鉴它把“日常氛围选择”与“专业参数”分层的操作方式，但 MyRoom 已有灯光卡、临时 solo、方案和折叠专业参数，新增交互收益有限。

不能移植为 MyRoom 的照明主链，原因如下：

1. 关闭遮罩贡献仍保留底图中的灯光；不能保证七灯全关后只剩已登记环境光。
2. max/lighten 非辐射线性叠加，顺序可能影响结果；一张灰度通道也不能表达彩色反弹的 RGB 传输。
3. 固定成图中的阴影/反射不会随家具移动更新；这违背 MyRoom 的实时试摆和精度目标。
4. 日/夜 JPG 是外观结果，不能把它同时当 albedo 再做 PBR，也不能把 sRGB 插值称线性能量混合。
5. 两个项目仍有连续动画/RAF；Questopia `frameloop="always"`。整套移植会失去 MyRoom 的静止零帧优势。

如需严格低端固定展览模式，可以将经验证的场景烘焙成低成本展示资产，但须保留当前可编辑 PBR 模式和基准绑定；现阶段收益不足以新增一条成图模式。也不为了三灰度灯组把 MyRoom 七组 RGB 基底降格。库文件许可证和素材来源需分别核查：3d-room LICENSE 是 MIT，package.json 却写 UNLICENSED，readme 又注明 Bruno Simon 原作/资产；本轮不复制其模型或贴图。

## 5 Three Lightmap Baker

### UV 与 atlas 生成

[generateAtlas.ts](https://github.com/Ibrahim-3d/three-lightmap-baker/blob/a25b71b6eb2c6cfe15f08588961257aa8b68ee46/packages/baker-classic/src/atlas/generateAtlas.ts#L160) 使用 xatlas WASM Worker，实际分辨率下至少六像素 padding，按世界表面积、texelsPerUnit 和每 mesh scale 分配密度。检测内部 atlas 数、UV 范围和有效 padding；打包不足时回滚几何快照并降低密度重试，最多六次。它有多 atlas 分区入口；不能误以为每次重打包会保留已有 chart 地址。

[unwrap.ts:27](https://github.com/Ibrahim-3d/three-lightmap-baker/blob/a25b71b6eb2c6cfe15f08588961257aa8b68ee46/packages/baker-classic/src/atlas/unwrap.ts#L27) 使用旧顶点索引映射重建所有属性，保留类型和 normalized，写 uv2。当前 xatlasjs 0.2.0 包装为 Uint16，输入/输出超过 65535 顶点会拒绝，需要预拆分，不能直接丢整屋单网格进去。

MyRoom 旧 `smart_project→pack_islands` 仅约 2px 分区 margin、1px bake margin，滤波半径却为 4px；小 chart 低于 100 texels 又不滤。增加质量的第一步是**稳定保存每对象/chart 分配、报告 texels/m 和最薄结构覆盖、按采样/降噪/插值需要联合设 gutter**，而非只增加 Cycles 样本。六像素是参考项目配置，不是 MyRoom 必然足够的阈值。

优先保留 Blender 源链，在新 V5 作业中先改 UV 预算、标注、补边和可视诊断；若原生 unwrap 仍无法满足，再以成熟 xatlas 工具做离线 UV 阶段，避免自写新的展开算法。baker 把 UV 放 uv2/channel 2，MyRoom GLB 的第二套 UV 是 uv1/channel 1；适配必须显式映射并验证，不按名字复制。

### GI 与材质支持

[LightmapperMaterial.ts](https://github.com/Ibrahim-3d/three-lightmap-baker/blob/a25b71b6eb2c6cfe15f08588961257aa8b68ee46/packages/baker-classic/src/lightmap/LightmapperMaterial.ts#L381) 对 atlas 栅格化的世界位置/法线发射余弦半球路径，BVH 求交；每跳 NEE 遍历支持的 light，乘表面 albedo、按 π 约定转换，第三跳起 Russian roulette；direct/indirect 分成 MRT 输出，AO 为另一条独立 pass。命中材料可查 per-triangle 参数，并按重心 UV 和纹理变换采样 albedo atlas，比 Dawn 的平均色更适合有色纹理反弹。

[preflight.ts](https://github.com/Ibrahim-3d/three-lightmap-baker/blob/a25b71b6eb2c6cfe15f08588961257aa8b68ee46/packages/baker-classic/src/bake/preflight.ts#L100) 明确提示透明/透射、vertex colors、normal/displacement/emissive map 等会退化成不透明漫反射传输；小发光面依靠随机路径命中，不能假定与已支持的解析面灯同等收敛。MyRoom 有玻璃柜、透明支架、显示器图片发光、细孔板；不能因普通 Cornell 跑通就替换 Cycles。

bake/pipeline 会创建合并场景/BVH、材质/UV 查找纹理、position/normal atlas、direct/indirect 累积、AO、合成和精修目标，结束还显式 gl.finish 排空队列。源码把它作为避免部分 NVIDIA D3D11 TDR 的措施，仍有阻塞成本。浏览器烘焙把构建负担转给用户，不符合“日常尽量低本地负担”的首选路线。

### 降噪、补边和资产

[DilationMaterial](https://github.com/Ibrahim-3d/three-lightmap-baker/blob/a25b71b6eb2c6cfe15f08588961257aa8b68ee46/packages/baker-classic/src/lightmap/DilationMaterial.ts) 为有效 chart 保存 owner，在空像素复制最近邻 owner 和颜色，而不是跨 chart 平均。这个思想值得直接借鉴到 MyRoom 的离线光照派生阶段：固定几何决定 owner/邻域，对所有灯使用相同算子，补边只改光照图。

[DenoiseMaterial](https://github.com/Ibrahim-3d/three-lightmap-baker/blob/a25b71b6eb2c6cfe15f08588961257aa8b68ee46/packages/baker-classic/src/denoise/DenoiseMaterial.ts#L10) 结合 chart ID、法线和 RGB 差做双边滤波。比无引导模糊更能保边，但 RGB 差让权重依赖每灯能量。MyRoom 若分别降噪每源，再合成组合，不能保证等于组合后降噪。可改为**仅由 chart、几何法线、位置决定的固定权重**；或使用同一参考解冻结的权重，并新增组合验证。OIDN 等非线性降噪同样需要验证，不凭名称认定线性。

另一个必须避开的细节：[CompositeMaterial.ts:96](https://github.com/Ibrahim-3d/three-lightmap-baker/blob/a25b71b6eb2c6cfe15f08588961257aa8b68ee46/packages/baker-classic/src/lightmap/CompositeMaterial.ts#L96) 在 `(direct+indirect)×AO` 后做 `pow(value,1/1.1)`，尽管类注释称保持 linear。这是额外外观映射。合成数值实验中，两份 0.25 分别经过该映射后相加为 0.56716，而先相加再映射为 0.53252，差约 **6.50%**。因此逐灯资产应导出其原始 direct/indirect 层，统一能量约定；不要使用默认 composite 当物理基底，也不额外把 AO 乘到已经充分遮挡的 GI 上。

[exportLightmap.ts](https://github.com/Ibrahim-3d/three-lightmap-baker/blob/a25b71b6eb2c6cfe15f08588961257aa8b68ee46/packages/baker-classic/src/utils/exportLightmap.ts) 区分线性 HDR EXR、原始 Float32 bin 和 Reinhard+sRGB 的 PNG 预览。MyRoom 已有原 EXR、RGBM 数值二进制和 manifest/哈希；无需重写导出格式。若参考 baker 产出被使用，仍要补每源 stable ID、几何/材质/灯具签名、chart 映射和来源记录，文件下载本身不等于完整资产管线。

### 探针与整库适配判断

ProbeVolume 是 CPU RGB irradiance 网格加三线性插值，不包含方向 SH；ProbeLightingBinding 以物体原点采样后注入 indirectDiffuse，大物体上会过于均匀。NativeLightProbeGrid 是另一条 Three 原生 L2 SH 路线，不能混为同一算法。可用于未来动态小物体的间接光实验；静态探针不会自动知道移动椅子对墙面 GI 的影响，不能据此取消整屋失效回退。

package.json peer 明确 `three >=0.185.1 <0.186.0`，本轮 Demo 实际使用其依赖版本；MyRoom 是 0.187。**决定：借鉴 UV 诊断、分区、补边、原始层分离；暂不将整个 baker 加入 MyRoom 运行依赖。** 需要浏览器自助烘焙时才做版本锁定和材质支持矩阵实验。

## 6 lightmatch

[lightmatch.js:136](https://github.com/chrisrogers3d/lightmatch/blob/ebedbc826f62ff213b8dbeef5b8407f382ecc031/lightmatch.js#L136) 缩小到 160 像素宽，计算均值、百分位、最亮 5%、最暗 30%、色调/饱和度、crushed 比例及三个水平带均值。它在显示编码像素上算统计，再把部分汇总值转近似线性求 stops；这不是先逐像素线性化再积分，也没有逆掉 AgX/ACES 和照片相机曲线。

六个参数是 exposure、ambient、普通灯组、Area 灯组、统一暖冷 tint、emissive。除暖冷 tint 的自定义解释外，倍率在 log2 空间搜索，有边界。[Nelder-Mead generator:833](https://github.com/chrisrogers3d/lightmatch/blob/ebedbc826f62ff213b8dbeef5b8407f382ecc031/lightmatch.js#L833) 每渲染帧评价一次，反射/扩展/收缩/缩 simplex，无需可微渲染。最后用曝光一维割线 polish 拉近平均亮度；时间关键帧按 log 空间在日周期插值。

可借鉴的成熟模块是其无依赖优化器、低分辨率测量、相机/参考图/显示变换绑定，以及取消/恢复与关键帧出处。对真实房间需要改变目标与适配方式：

- 固定相机、曝光、白平衡，先收集全关、逐灯和保留组合照；未标定照片只作外观参照。
- 通过 stable light ID 优化每灯倍率/CCT，保留逐灯独立性，不只优化所有 Spot/Area 的总乘数。
- 锁定或强约束显示曝光，关闭无来源的全局 ambient 调节；使用墙/桌/床等对应 ROI 和阴影边界/反射残差，不能仅追均值。
- 从 workspace 输入候选，正常走 room.update、反弹、阴影失效和 probe 刷新。直接改 Three light.intensity 会绕过 nightLighting 和未来烘焙权重，导致测量到不一致候选。
- 开启优化时临时驱动 DemandLoop，每次等相关合成/180ms probe 更新稳定后测量，完成/取消即停止；不能把 always RAF 带入日常模式。
- 默认 `ambientRewritten=true` 依赖天空每帧重写基值；MyRoom 的静态输入必须用 false 或自己的确定性应用器，否则倍率会帧间累乘。

本地原 Demo 的 pre-polish best loss 为 **0.24410**；polish 后实时重算 loss 为 **0.54210**，起始为 **0.75936**，均值由 0.5136 变到 0.5626（参考 0.5629）。源码 finish 报告保留的 best loss 没有重新反映曝光 polish 后的全部统计，因此不能只报告界面最佳值。参数还触及 ambient、tint、emissive 的边界，说明单一最小值不代表真实参数被唯一恢复。

另用其真实 statsFromPixels/loss 做合成复核：把每个水平带的像素左右镜像，统计完全相等、loss=0，但 RGB 像素 RMSE 约 **120.31/255**。这证明它不检查横向光斑与阴影位置。其 Nelder-Mead 在二维已知二次函数上可以收敛，验证了优化器可运行；没有证明真实房间逆光照问题可辨识。

**决定：引入受约束的照片校准实验值得做，先复用优化器和对照记录，不直接移植六旋钮 LightTuner。** 现在优先补正确机位/曝光和 ROI 数据。可先用已有线性基底离线优化：冻结相机下为每源渲染单位响应图，在少量低分辨率像素/ROI 中解非负权重，再使用保留组合照验证。固定 RGB 传输和线性 RAW 输入下这是更直接的问题；普通手机 JPEG 则需相机响应处理或弱化物理参数解释。这里是适配设计，尚未实现求解器。

## 7 OpenPlan3D

该 clone 的 package 名称为 open3dfloorplan，许可证主体是 theLodgeStudio；按实际源码评估，不从仓库名推断技术栈。项目为 SvelteKit/Svelte 5，三维几何和编辑属性大量使用 **厘米、平面角度度数**，与 MyRoom 的米、四元数存在边界。

[project.ts:135](https://github.com/laanlabs/openPlan3D/blob/6ead7b5a88eb589009909d0327b3b3f891b23b96/src/lib/stores/project.ts#L135) 支持嵌套 begin/endUndoGroup；手势前只保存一次状态，结束判断内容变化再写历史，空操作保留 redo。相同实体/字段 800ms 内数值输入合并；快照含选择状态，undo/redo 后恢复选中对象。历史最多 50 步，并按字符串估算限 32MiB，避免照片串进历史导致无限增长。MyRoom 应只记录 workspace/选中状态的轻量快照，不复制完整 sources/assets/图片。

[viewerGizmo.ts](https://github.com/laanlabs/openPlan3D/blob/6ead7b5a88eb589009909d0327b3b3f891b23b96/src/lib/utils/viewerGizmo.ts#L18) 将平移、升高、旋转分开：射线交水平面；近地平线限制交距；升高用朝向观察者的垂直面，近俯视时退到屏幕像素换算；旋转支持 Shift 15° 步进。MyRoom 已用成熟 TransformControls，不重写整套 Gizmo，优先补“水平移动/绕 Y 转/高度”的简单入口、对象锁定和 Esc 撤销当前手势。

[furnitureGeometry.ts](https://github.com/laanlabs/openPlan3D/blob/6ead7b5a88eb589009909d0327b3b3f891b23b96/src/lib/utils/furnitureGeometry.ts) 的贴墙吸附将中心分解为沿墙/法线坐标，按墙厚和家具半深度保持接触，再只对沿墙方向栅格取整，避免网格吸附破坏贴墙。viewerPicking 通过对象/祖先的语义 pick tag 和可见性选取，透明墙优先让用户选到后方家具；这比依赖 GLB 自动名称稳健，MyRoom 已有 entityId 可直接衔接。

furnitureStacking 基于旋转矩形足迹、面积和目录语义推断支撑：较小对象中心落在较大对象足迹上就抬高，但椅子、床、固定设备有排除列表；手工高度优先。这是编辑便利近似，不是刚体碰撞或真实接触证明。MyRoom 的 Roland、被褥、支架和笔记本支撑应基于已知实体关系/实际网格，不能自动套目录默认尺寸或把中心重叠当新事实。

**决定：优先手势撤销/重做，再评估默认关闭的贴墙/支撑吸附和距离提示。** 吸附只写 workspace，用户可自由关闭；小间距保持 estimated，不升级为 measured/confirmed。保留现有刚体组和灯具联动，禁止重建已确认对象或强制自动转向。完整 2D 建墙、目录家具库、楼层系统和 Svelte 状态架构暂不移植；它们无法直接提高现有真实房间的几何精度。

## 8 three-gpu-pathtracer

当前 package 0.0.28、peer three>=0.187 / BVH>=0.10，WebGPUPathTracer 位于 `/webgpu` 子入口；根 index 不等于旧教程中的 WebGLPathTracer。WebGPURenderer 与 MyRoom WebGLRenderer 不能原位替换。

[WebGPUPathTracer](https://github.com/gkjohnson/three-gpu-pathtracer/blob/403849853d69a847ec5a568b4a10c138e5434ce2/src/webgpu/WebGPUPathTracer.js#L1015) 为缺失 mesh 创建 BVH，支持 Worker 并发、场景更新、相机/材质/光源更新后重置累积；renderSample 包含编译阶段、低分辨率预览、渐进累积、采样预算和完成检测。调用次数不等于 spp，必须查询实际 sample counts。本轮第二次测试等到 480×300 的 8 spp 全像素完成；263 次调用包含编译等待，不能除成 FPS。

[EmissiveTrianglesInfo](https://github.com/gkjohnson/three-gpu-pathtracer/blob/403849853d69a847ec5a568b4a10c138e5434ce2/src/webgpu/EmissiveTrianglesInfo.js#L15) 当前会按发光三角形面积和亮度建立 light tree，lights.wgsl 将 emissive triangle 纳入 MIS。**此前 docs/RESEARCH.md 中“发光材质不参与 MIS”的概括不适用于此次主线。** 仍有边界：TSL emissive graph 不作为 light 采样，多种 node/自定义属性受限；MyRoom 的 onBeforeCompile 夜景 Shader 也不是路径追踪材质定义，不能自动继承。

ShapedAreaLight/PhysicalSpotLight 可为后续物理灯形、有限源与 IES 参照提供成熟实现方向；当前没有把 MyRoom 标称光度、屏幕纹理或灯罩材质自动转换成已标定参数。不要保留解析 Area 又让相同发光面被采样两次。

[OIDNDenoiser](https://github.com/gkjohnson/three-gpu-pathtracer/blob/403849853d69a847ec5a568b4a10c138e5434ce2/src/webgpu/denoise/OIDNDenoiser.js) 通过外部传入 initUNetFromURL 和权重，分 tile 处理 aux 数据，有限 maxSamples 停止后再执行；无上限累积并不会自动得到该降噪。权重下载和工作缓冲也是本地负担，不能作为免费后处理。本轮未运行它。

**决定：保留为用户显式触发的高质量单帧/参考模式候选，日常仍用现有按需 PBR。** 有 Blender/Cycles 源链时，先改善已有离线基准，不再自己编写路径追踪器。若未来做网页参考模式，必须独立 renderer 生命周期、懒加载、改变布局/灯光/相机就 reset、采样封顶后停机，并提供材质不支持列表和退出释放验证。8 spp 小合成场景不支持整屋集显可用性承诺。

## 9 适配优先级与收益

成本为工程判断的人日区间，包含适配与验证，不是报价或进度承诺；照片采集等待和高质量烘焙机器时间另计。表内“收益”均是预期方向，尚无 MyRoom 移植后的 A/B 性能数据。

| 顺序与决定 | 最小适配边界 | 预期视觉收益 | 运行成本与风险 | 估计成本 |
| --- | --- | --- | --- | --- |
| P0 值得做：V5 新逐灯烘焙作业 | 新源/输出/manifest；旧 V2 不动；稳定 ID/chart；修复 UV 密度、owner 补边、线性滤波；复用现有 Cycles 和合成器 | 有遮挡/彩色反弹，改善柜内漏光、床/钢琴接触与墙顶层次 | 主要移到离线；运行时替代动态 light/shadow，但新增 lightmap/probe 常驻资源，必须按档位限制 | 5–9 人日 |
| P0 值得做：照片校准包 | 匹配机位、固定曝光/WB、逐灯与保留组合；先做 ROI/残差展示再接优化器 | 直接提高真实房间匹配，比任意暖色调色更有效 | 求解显式触发，完成后无持续负担；未采集前不可宣称测光完成 | 3–6 人日，采集另计 |
| P1 值得小范围实验：真实局部探针+盒投影 | 新 V5 探针，桌/琴/玻璃材质显式绑定；先一个 probe 验证，再按需要增加 | 光泽面能反射真实窗/家具位置 | 盒投影本身轻；捕获 6 视面和 PMREM 不轻，必须缓存/节流/省电关闭；新增探针基底乘灯数 | 3–6 人日 |
| P1 值得做：手势撤销与重做 | workspace before/after、组内全部对象/光源；输入合并、空操作不入栈、Esc 回滚 | 不直接改画质，降低精确摆位试错成本 | 事件驱动，CPU/GPU持续负担基本不增加；历史需有容量限制 | 1–3 人日 |
| P2 值得可选实验：贴墙/支撑吸附与距离提示 | meter/quaternion 适配；已知墙/支撑关系；组约束；默认关闭 | 减少悬空/穿插，便于毫米/厘米级复核 | 仅编辑时局部计算；不能自动改 confirmed 基准或目录补值 | 2–4 人日 |
| 暂缓：direct/indirect 分层混合 | 新烘焙必须分层；材质能量/法线/反射互斥策略 | 可保实时高光和动态直接阴影 | 移动物体仍会改变间接遮挡，不能据此让旧 GI 继续有效；比当前互斥回退复杂 | 首轮额外 3–6 人日 |
| 暂缓：原生 SH 动态小物照明 | 单独探针层、静态贡献隔离、逐灯 SH 权重 | 小物体移动时比整屋平均反弹更有方向感 | 薄墙漏光、probe 位置和动态遮挡未解决；依赖正确 V5 基底 | 4–7 人日 |
| 不进入默认：整套顶点 GI / 成图 lighten / 持续 PT / 电影多 pass | 不实施 | 各有展示价值，但不直接满足当前精度、编辑和低负担组合 | 顶点细分与源数、固定光影、持续采样或额外 pass 的代价明确 | 无需为采用而迁移 |

四项已有成熟能力继续复用：Cycles 烘焙、Three PMREM/TransformControls、当前逐灯合成器、当前 DemandLoop/资源压缩。新的 UV 展开需求先评估 Blender/xatlas，不自造展开器；校准先评估现成 Nelder-Mead/非负最小二乘；路径追踪直接评估上游，不自研 BVH/积分器。

### 分辨率与资源预算检查

当前旧实验 7×1024² RGBA8 基底约 28MiB，另有 probe 基底/合成目标/PMREM；旧总额见 RENDER_PERFORMANCE。单张 atlas 升 2048²，基底同项就变约 112MiB，不能只说“提高一档分辨率”。应先修 chart/padding/密度，再对被褥、细杆/琴键、墙面分级分区；多 atlas 也必须设总像素预算。

RGBM 数值层应先解码再做任意尺寸重采样。附带实验对归档 V2 atlas 做四邻域半 texel 比较，说明编码域插值与线性域插值不等价；该实验包含 atlas 空区，**不是 MyRoom 当前图像误差**。当前 composer 按相同尺寸、texel 中心读基底并写 HalfFloat，后续在解码结果上滤波，因此本轮没有据此认定现有合成有缺陷。未来降分辨率/跨 atlas 采样时才需要显式解码四点再插值。

## 10 下一轮实施前的验收门槛

### V5 资产与 UV 检查

保留 V5 的百叶 -Z、15.6 寸有效屏幕、琴面高于被子 2cm、双柜方向与无垫高盒。新 bake 源与输出单独版本化，不能改 data/render-v3 旧指纹。输出每 stable ID 的 world-area、UV-area、texels/m、重叠、最小 chart 面积、gutter 和小结构覆盖；主 UV、baseColor 和全部无关几何保持。先选被褥、Halo 附近、琴键/孔板三类局部试验，不一开始全屋高分辨率重烘焙。

### 光照与视觉检查

固定机位、画幅、曝光、显示变换；保存全关、每源单开、强弱与色温变化、两个未参与调参的组合。分别检查阴影边界、接触、墙顶梯度、柜内漏光、UV接缝、彩色反弹和近景反射。数值合成正确与视觉合格分开验收；移灯/移动椅子/改材质均应触发正确回退，恢复基准再复用有效资产。照片曝光和灯光状态未知时保持 null/unknown，不用优化器填成事实。

### 性能与交互检查

相同分辨率、灯光方案和相机负载，分静止/转动/调灯/移动物体四类记录 CPU 提交与 GPU 查询 p50/p95；单独记录 JS Heap、组成预算、进程 RSS、实测独显/共享 GPU 内存和功耗。省电档不得被迫载入全量探针/光照基底。静止和优化完成后仍停止绘制；切回动态/退出参考模式释放新增目标。

撤销需覆盖组合刚体与灯具跟随、数值输入中间态、取消手势、JSON/自动保存、恢复历史后烘焙有效性；吸附不能修改事实层或已确认无关对象。未通过以上门槛的技术继续显式实验，不改变默认。

## 11 本轮状态

已实现：本地研究环境、Demo/算法检查脚本、固定 commit 清单、实际截图、性能样本和本评估记录。已验证：七仓库源码可读，六原 Demo 和一源码合成场景可运行，Baker 小型烘焙完成，lightmatch 实际求解与统计局限、OpenPlan 分组撤销、MyRoom 当前静止零帧及一次转动采样。

待实现：表中选定的 V5 烘焙/UV/照片校准/反射/撤销改进。未验证：它们对 MyRoom 的最终收益、真实照片光度与几何精度、整屋浏览器 PT、RSS/VRAM/功耗、完整办公集显跨设备负载。本轮没有改 src、modeling、场景数据、原图或已登记资产，没有部署或上传房间资料。

本地复现入口为 `artifacts/local/source-research-2026-12-03/run-demos.mjs`、`algorithm-checks.mjs`、`collect-evidence.mjs`，前提是已存在固定版本 clone/隔离依赖和本机 Edge。研究脚本不是 MyRoom 常规启动依赖，也不由 npm run check 自动调用。

项目完整检查已通过：`npm.cmd run check` 为60项测试、0失败，数据/文件SHA/渲染派生链/TypeScript/生产构建成功；既有Three大分块告警保留。文档本地链接和固定commit源码链接逐项复核，证据SHA已核对，见 [validation.json](../artifacts/research/2026-12-03/validation.json)。
