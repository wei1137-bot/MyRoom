# visual24：专业材质、窗光遮挡与有限离线诊断

基于 dcd3991 / 本机 collections23，108 个根对象。房间布局、用户 workspace、主体/周边 GLB、原 UV/拓扑、稳定 ID、独立灯光未改；没有新增家具、全屋烘焙或持续路径追踪。截图、完整当前场景 `.blend`、性能与云端原始日志均在本机 `artifacts/local/visual24`，不公开私人房间资料。

## 已实现与取舍

默认采用 Poly Haven `dirty_carpet` 与 `white_oak_veneer` 的 512px 本地派生。旧颜色图均值保留，以库材质细节替代规则程序纹理；木纹保持原长向关系，原脏污、黄色和库素材色调不直接覆盖实物。法线/粗糙度为线性，颜色为 sRGB；没有把 AO、位移或照片阴影放进基础色。原件、作者、校验和、物理纹理幅面见 `assets/source/pbr24/provenance.json`，可用 `modeling/prepare-pbr24.mjs` 从已保留原件重建。

现有 UV 不重展开。按运行三角形的米/UV 度量计算重复率：地毯约 600mm 方幅，木纹 500mm 方幅。此为库纹理物理尺度，并不代表实物尺寸或纤维精度已实测。对照可在“画面设置 → 表面材质”切回原材质。

已实际试验但未采用：ambientCG Carpet014 为白色编织面，Poly Haven painted_plaster_wall 为粗糙石膏面，都不符房间实物。棉织物 cotton_jersey 保留原件与派生候选，叠加到 duvet23 后近景收益极小，最终不加载，避免增加 4MiB 纹理预算和额外采样。duvet23 的几何/褶皱法线保持。ambientCG API 的尺寸 0 按未知记录为 null；其工艺代码/标签存在不一致，不把该候选称为已确认专业扫描。

窗光继续是 daylight22 的同一个有效 RectAreaLight，198 的默认有效通量和曝光 0.65 保持。新增窗内三代表点的 256² 缓存线性深度矩、横/纵空间滤波和方差可见性，打包为单张图集；只衰减该面积光的直接漫反射/高光。原窗 Spot 不重新开启，不改变源加权反弹、SSAO 强度或其他独立灯光。透明玻璃不当作实心遮挡，alpha-test 面按其 alpha 开孔；房外剖切的实体仍在遮挡相机层。

只有遮挡物/窗位姿变化才重算三次几何通道及两次小图滤波。移动相机、改变色温/亮度复用缓存；窗光关闭、legacy/有效旧烘焙模式不用该结果。缺少浮点目标支持时绕过。它近似面积光可见性，不是精确面积积分；细物、贴近表面和强光差仍可能偏差，方差阴影也可能有残余漏光。

拒绝迭代：初稿 3 张独立深度图加实验贴图超过集显 16 个采样器限制；合并图集后，点采样阴影在桌椅近景仍出现层带/三角斑块，未作为最终交付。最终平滑矩阴影的同机位结果在 `moments-*` 和最终重验截图；旧证据留在 `point-shadow/`。不以构建成功替代此项肉眼验收。

可选“房间反射”：当前真实场景 64px×6 面静止捕获，经 PMREM、盒投影，仅用于选定玻璃/亚克力、钢琴和屏幕的镜面项，保留原材质参数，不增加一层环境漫反射。世界盒近似凹形房间，近处反射视差不精确；实际收益主要在玻璃柜，钢琴/屏幕很弱，默认关闭。编辑后停顿约 300ms 才更新，相机移动复用；捕获时关闭屏幕空间 AO、显示所有遮挡墙体并避免前次探针自反馈，完成后停止。Three r187 原生 PMREM 最小为 256px 六面，64px 仅指场景捕获；按输出完整 mip 和生成器保留源图计算，可选探针目标预算约 8.281MiB，关闭释放源图缓存，不能低报为 64px 单张图。

可选“静止清晰”：停止约 220ms 后用原交互像素比的 1.2 倍补画，运动立即回原预算，随后继续零重绘。属于有限静止超采样，不是时间累积或持续 PT；默认关闭以保留原运行负担。PNG 导出也遵循该选择。上述开关写入照片对照记录，旧记录缺少字段时恢复原材质/无新遮挡/无真实探针/无静止超采样。

## 已验证：离线诊断及判断边界

`modeling/prepare-diagnostic24.ts` 用现有 collectionPose 解析最新运行主体、23 周边/两宿主替换与 revision225 workspace 快照，选用与网页相同的日光入口相机；没有打开历史 V2/V4 完整场景冒充当前版本。

`modeling/render_diagnostic24.py` 导入同两份 GLB、断言 108 根、转换一次坐标，使用相同数值有效窗光辐射基准，黑色 world、AgX 与固定曝光比例。四 CPU 线程、24 samples、800px 宽，输出原材质全反弹、最终库材质全反弹、库材质直接光三张图，保留新的诊断 `.blend`。不改任何历史 `.blend`，不生成光照贴图。百叶相机可见发光为简化外观，不会再发出第二份照明；该区域不可作为真实百叶亮度验收。Three/Blender 的 AgX 和 RGB 光度单位仍有差别，不把此对照声称为实测照度。

有限诊断显示：库材质细节主要改善近景与地毯重复感；整体空间层次差距更受家具遮挡与间接光分布影响。Cycles 全反弹与仅直接光的后墙、桌底差异明显，说明不能靠提高 AO 或改变全局曝光补齐。现有大件几何已经足以承接更合理的光照，但复杂人偶资产仍不足；不据此宣称全部资产已真实。

最终网页同机位、夜景不变、实际资源预算、按需性能及用户存档保全记录见 `VALIDATION.md` 对应 visual24 项。未验证其他 GPU/浏览器、真实 RSS/VRAM/功耗、精确光度、物理面积光积分和全部玻璃视差。

## 云端复杂资产：未完成，已实际调用

核对 Tripo API 计费与 TRELLIS.2 官方公开服务。没有已连接的 Tripo/TRELLIS/Blender MCP 工具；插件发现仅找到可选 fal，未代用户安装连接或开启付费 API。

通过官方 Space 配置与 app.py 确认 Gradio generate_glb 参数，实际提交服务自己的公开人偶样例（不是私人房间照片）。有效 512 / 100000 面 / 1024 贴图请求返回 `ZeroGPU quota exceeded`，提示匿名额度已用尽、需认证获得更多额度，见 `trellis-generate-valid.txt`。没有绕过额度、使用私人凭证或产生费用；未产出银发人偶模型，不能把旧程序化人偶或公开样例图片称为本轮云端生成结果。后续需可用的免费账号/已授权工具额度，再用非私人测试图生成与验收；私人照片上传仍需明确授权。

## 外部工具研究来源

[Poly Haven API](https://api.polyhaven.com/)、[CC0 许可](https://polyhaven.com/license)、[ambientCG API](https://docs.ambientcg.com/api/v2/full_json/)、[CC0 许可](https://docs.ambientcg.com/license/)。材质选择与本轮来源元数据逐项保留，浏览器运行时不请求这些远程站点。

[Blender MCP 源码](https://github.com/ahujasid/mcp-for-blender/blob/main/src/blender_mcp/server.py) 的 Poly Haven 下载路径使用 asset_id、asset_type、resolution、file_format 转发给 Blender 插件，纹理下载会创建材质并返回来源/尺度提示。已核对但未重装控制框架；本轮直接通过同一官方素材 API 下载，由现有 Blender Python/collections 方式导入与诊断。

[VSM 原理与漏光限制](https://developer.nvidia.com/gpugems/gpugems3/part-ii-light-and-shadows/chapter-8-summed-area-variance-shadow-maps)、[Three PMREMGenerator](https://threejs.org/docs/#PMREMGenerator)、[TRELLIS.2 官方代码](https://github.com/microsoft/TRELLIS.2)、[官方 Space](https://huggingface.co/spaces/microsoft/TRELLIS.2)、[ZeroGPU](https://huggingface.co/docs/hub/en/spaces-zerogpu)、[Tripo API 计费](https://docs.tripo3d.ai/get-started/pricing.html)。
