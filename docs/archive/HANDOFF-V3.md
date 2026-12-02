# 当前交接：V2 模型 / V3 渲染

更新：2026-12-02。先读 README、RENDER_PERFORMANCE、DATA_SPEC、VALIDATION。V2 的建模交接和验收已完整保存在 docs/archive/HANDOFF-V2.md、VALIDATION-V2.md。

## 当前默认与不可误解的边界

43对象、7光源、98已登记资产、68来源（62照片+6资料），事实数据 data/scene.json、本轮前的模型/照片原件没有改变。房间仍是未校准的第一版，沿用已确认的 BAGGEBO 双柜、RÅSKOG 与原布局，不重新猜型号/改位置。

默认是动态 PBR + 阴影缓存 + 按需绘制，自动/办公/均衡/精细质量。逐灯预计算已实现但为显式实验模式；低分辨率UV接缝和反射近似尚未达到默认画质门槛。不要因为数值线性测试通过就把它写成“视觉验收完成”。默认不加载14张光照/反射基底。浏览器没有实时路径追踪；Cycles是显式离线构建/固定参照。

## 关键实现

- src/render/room.ts：稳定物体ID、压缩整屋GLB加载/独立GLB回退、PBR与预计算互斥、选择/编辑、缓存阴影、相机/剖切/行走。只有布局、光源几何、开关或质量改变需要重算阴影；亮度/CCT/相机变化复用。
- demand-loop.ts：合并RAF请求；默认原生API用箭头包装，不能把裸 requestAnimationFrame 当作类方法调用（会 Illegal invocation）。阻尼/按键结束后没有持续RAF；隐藏页取消按键和待执行任务。
- quality.ts：像素/DPR上限和保守设备档；默认512阴影、精细1024，精细保留玻璃透射。深度bias按分辨率调整；更粗阴影仍是明确的画质权衡。
- bake-state.ts：完整传输输入指纹；开关/亮度/CCT仅权重。任何布局编辑使实验模式整屋临时动态回退，恢复基准即可复用预计算，不保留陈旧GI。
- precomputed.ts：核验SHA后读取数值RGBM，7源线性合成HalfFloat atlas；逐灯探针+PMREM只作specular，移除重复的diffuse IBL。上传后释放完整CPU数组；恢复context时重新验证/加载。返回默认会释放基底和目标；异步加载期间切回也会清理结果。
- profiling.ts：GPU时间查询、CPU提交、场景更新、Draw Calls、几何字节、分项纹理/目标预算、JS Heap。不要把预算写成驱动显存实测，也不要把渲染提交ms写成进程CPU百分比。
- benchmarks/v2/room.ts：冻结的旧管线，用开发参数 render-baseline；benchmark-dpr=1 用于相同942×619对照。生产编译移除该入口。

## 资产派生与命令

原高精度源 assets/source/v2/room-v2.blend 和逐物体源/GLB保留。新 assets/runtime/lighting-v3/room.glb 为7.55MB，Meshopt+无损WebP，仍43个独立根ID、267548三角形；最大外包量化误差0.025mm，图片解码像素不变。Three会规范化带点节点名，所以载入时按 userData.entityId 找根，再恢复原ID，不能仅 getObjectByName。

新 data/render-v3/manifest.json 是只读派生清单，记录源、脚本、UV源档、原/滤波EXR与运行资产哈希及指纹，不替代事实场景。光照 `.rgbm.bin` 内为gzip的数值RGBA；不能换成普通透明PNG加载，也不使用 .gz 后缀触发HTTP自动解压再重复解压。当前只有主UV使用材质，lightMap使用channel1，不能把灯光写进baseColor。

npm.cmd run lighting:build 显式运行全UV/逐灯512采样7反弹/滤波/两灯独立验证/压缩/同步/校验；ROOM_BLENDER_BIN可改可执行文件，ROOM_BAKE_SIZE、ROOM_BAKE_SAMPLES只影响离线成本。正常 dev/build 不烘焙。Blender流程必须带 --python-exit-code 1；否则Python失败可能仍退出0。当前脚本绑定V2源场景，基准几何改动时先同步源模型，不能仅改指纹掩盖失配。

npm.cmd run check：35测试、原始数据/资产哈希、渲染派生链、TS与生产构建。node scripts/report-performance.mjs：从实际JSON和导出帧生成摘要/对照图。完整取舍和一手研究链接在 RENDER_PERFORMANCE。

## 已验证与未完成

同942×619：转动 GPU p50，旧31.358ms、新默认4.329ms、精细7.765ms；Draw Calls 493→76/146。默认稳定静止5秒0帧。已统计GPU组成预算194.70→27.59MiB（精细45.59），这不是总VRAM。JS Heap受GC影响，没有证明稳定的进程RSS降幅。设备为本机RTX4070 Laptop，集显实机、跨浏览器、功耗仍未验证。

逐灯数值：两灯彩色同时Cycles对照相对RMSE0.537%；GPU合成64点误差约0.039%。实际网页已验证实验加载、家具编辑临时回退/恢复、切回默认释放基底、第一人称行走/Esc、房外剖切、手机375px内容宽无横向溢出。浏览器最终warn/error为空；原快照逻辑由回归测试覆盖，没有覆盖用户的已有localStorage。

artifacts/performance/ 保存原始四负载JSON、真实网页导出PNG、comparison.png、构建/线性验证与摘要。experimental-baked-* 是实验研究数据，不是默认管线。计时结束后只微调阴影bias，最终帧反映修正；没有改变通道、纹理尺寸或几何预算。

后续优先：真实集显上同样采样并测RSS/共享显存/功耗；修复实验UV密度/边距、被褥/细结构接缝并用固定曝光逐灯照片校准；之后才考虑默认预计算、多探针/视差校正、KTX2、受控LOD/实例化和局部重烘焙。远程GPU只做可行性调研，未购买、部署、上传房间资料。现有 localhost:5173 服务是用户已在运行的进程，本轮未停止它。
