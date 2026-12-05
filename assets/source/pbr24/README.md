# PBR24 原件与派生链

公开 CC0 资产原件，不含实拍房间照片。获取日期 2026-12-05，来源、作者、提供方物理幅面、MD5/SHA256 见 `provenance.json`。Poly Haven 使用 API 获取文件清单和具名 User-Agent，提供方 MD5 逐项校验。ambientCG 原始 ZIP 保留，同时解出其中 JPG。

链路：库原件 → `modeling/prepare-pbr24.mjs` → `assets/runtime/pbr24` / `data/render-v24/pbr-assets.json` → `scripts/sync-assets.mjs` → 网页本地纹理。重建脚本读取 `data/render-v24/base-colors.json`，其均值从 dcd3991 的公开主体运行 GLB 原颜色图提取，不含私人照片；不能偷偷用新房间照片代替。

- dirty_carpet，Rohit Seervi，599.999905mm 方幅：只取有限中性色差、绒面法线与重映射粗糙度。原脏污/黄色不直接覆盖现有地毯。
- white_oak_veneer，Jenelle van Heerden，500mm 方幅：保留房间原木色均值，旋转纹理 90° 保持原长向纹理关系，切线法线的 XY 分量一并旋转。
- cotton_jersey，colormass 摄影 / Rico Cilliers 处理，263.603×263.800mm：实际试验低幅白织物细节叠加于 duvet23 原宏观褶皱法线，原网格/UV 不变。近景收益很小，最终不加载，避免增加 4MiB 纹理预算；保留原件和派生候选以便复验。
- painted_plaster_wall，Amal Kumar，2000mm 方幅：已试验，粗糙石膏外观不符现有墙漆，未启用。
- ambientCG Carpet014：已下载并实际试验，白色编织外观不符绒面，未启用。API 实际尺寸为 0（未知），在来源记录中保存为 null；其方法代码与可读标签不一致，不声称已确认扫描工艺。

颜色派生不读取 AO、位移或房间阴影；均值来自旧程序化运行材质，属于显示外观保全，未声称完成色度/织纹实测。提供方纹理尺寸也不能当作实物地毯或桌板尺寸。运行法线、粗糙度为线性数据，颜色为 sRGB，512px 带 mip，沿用现有 UV，通过三角形 UV 度量确定重复率。被面用既有 1.68×2.08m / 4×5 UV 展开关系，非重展开。

来源与许可：[Poly Haven](https://polyhaven.com/license)、[API](https://api.polyhaven.com/)、[ambientCG](https://docs.ambientcg.com/license/)。素材本身为 CC0，原作者署名留档。
