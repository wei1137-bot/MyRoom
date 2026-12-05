# 数据规范 v1.0.0

visual24 继续只增加显示派生，不改 Scene/schemaVersion、稳定 ID 或 workspace。CalibrationShot.render 新增可选 assetMaterialMode=original/library、windowVisibility、roomReflection、stillSharp；旧记录缺字段时恢复 original/false/false/false，避免改变历史显示。专业材质的原件/作者/库纹理幅面及派生文件哈希独立登记于 assets/source/pbr24/provenance.json、data/render-v24；库幅面不是房间实物测量，未知物理尺度为 null。原模型/UV/事实材料值不覆盖，渲染调参与有限 Cycles 诊断不升级实测状态，不重签旧烘焙指纹。

duvet23以既有duvet-pillow种类的refineDuvet可选项作局部宿主派生，不新增实体或workspace字段。baseMeshVersionId/baseMeshDerivedFrom为旧同稳定网格ID建立版本别名（本轮asset.collection.duvet.base20.mesh），避免新网格derivedFrom自引用；原20网格/源仍登记。原拓扑/UV/颜色图保全，normalTexturePath登记程序化细碎切线法线（Non-Color/OpenGL约定），不把高度参数或粗糙度估计当实测。照片7加入已有来源引用，不新增/覆盖原件；总体外包±25mm不代表逐皱精度。受保护床头承托区位置不动，render/model/试摆事实分离；--no-activate是构建验收选项，非数据schema变化。

daylight22继续仅改运行时显示。CalibrationShot.render可选daylightMode=legacy/diffuse，新记录保存窗外环境；旧v1缺字段恢复legacy以保留原窗光，workspace/schemaVersion和7个独立光源记录不变。矩形有效孔径沿用原估计窗光面积，局部中心/0.18有效通量系数/薄片背照均未标定，不作为现场透射率或新物理Fact。当前原窗组件/全部源GLB和纹理不改；新增渲染源仍跟随原窗稳定ID。方向太阳试验被拒绝，不增加无来源太阳参数、方向光事实或重签旧烘焙指纹。

realism21为显示派生增量，不改Scene/schemaVersion、材质事实、资产或workspace。CalibrationShot.render新增可选contactMode=off/settled/always，新记录保存显示开关；旧v1缺字段恢复off以保留历史外观。AO半径/偏置/强度是未标定的运行时近似参数，不登记为物理测量；缓存版本随实际相机/位姿/剖切变化，不修改旧烘焙输入指纹。自动近照匹配失败仍须人工拒绝，评分下降不升级事实确认状态。

collections20增加床头毛绒和被下枕头两个稳定ID；duvet-pillow为原object.duvet的hostMeshes版本替换，不新增第二床被子或改原根位姿。baseMeshAssetId在派生链引用原被面资产，保留原GLB/UV/材质。kind=cuddle-plush/pillow/duvet-pillow走现有增量构建；additionalTexturePaths登记额外本地表面纹理，poseMethod/dimensionMethod/materialMethod可明确软物照片估算方法，旧批次默认不改。所有尺寸/背面/颜色/位置仍estimated并记录误差，品牌/SKU未知为null。新增product/床头photo/原话document共3来源，无外部商品型号确认。原workspace不写入新默认位姿，继续运行时挂接/用户覆盖优先。

cutaway19按建筑类型区分运行时显示策略：外墙有限前景、短墙实体端面/投影/相邻剖切、顶棚俯视开顶，继续使用实际GLB范围和既有凹形轮廓。诊断hide/keep/distanceM/hidden保留，短墙新增planeHide/planeKeep、screenOverlap、foreground、neighborsCut，顶棚新增downward，各面新增reason；这些均为DEV派生诊断，不写入场景事实或workspace，不新增尺寸/布局来源。短墙没有固定门墙宿主，门/附属物原稳定ID归属不变。

cutaway18的有限墙面缓存、室内视线采样与迟滞阈值仅是运行时显示策略，不新增场景物体/尺寸事实或写入workspace。范围由已登记实际GLB求出，凹形范围复用room.outlineXZ；墙段位姿更新同步变换缓存，门/附属物继续按稳定宿主ID同步显隐。短墙不再绑定任何门墙。旧15/16方案记录作为历史保留。

collections17延续私有包，新增整幅黑框画/毛绒挂件2个独立ID，61旧周边/宿主替换直接复用；用户整幅画纠正另登记来源，不改历史照片。plush类型为照片拟合缝制曲面，normalTexturePath登记织物法线；blackFrameM/baseYOffsetM描述实体框。尺寸外包含珠链/脚架，与画面/娃娃体高分开记；布料/挂法/尺寸均estimated，角色/SKU为null。用户新增单件摆位仍优先于默认宿主相对位姿。

mouse04增量：前版V6 details03事实归档data/archive/v6-details03，新增鼠标source/mesh与完整源3资产，既有140资产保留。鼠标dimensionsM的confirmed来自厂家标称84.3×51×124.9mm，uncertainty=null表示未给实物公差，不认定为现场实测；局部曲面和材质仍estimated。用户型号/白色确认与官方标准规格、白壳产品图分别登记；Mac系列图不成为用户SKU证据。稳定ID、根pose和同步覆盖不变，旧照明失效规则不变。

details03增量：前一V6 sill02事实/几何清单归档data/archive/v6-sill02；原131资产不覆盖，新局部版本后缀v6-details03，共9新资产。只更改两椅/双门网格，不变根pose、无关对象与灯光；窗棱lowering保留。新实拍fabric-chair-photo.png按photo登记，其余三张模型问题图按document登记，不当作真实外观证据。灰色软包新增局部材质，数值与遮挡结构保持estimated；微法线复用原织物，不从实拍截取阴影作为albedo。

2026-12-04增量：user-window-correction-03来源登记最新“降低窄窗棱”要求，前版V6事实归档data/archive/v6-sill01。只生成窗组件新source/mesh及完整源，旧128资产保留。局部顶点移动，不更改对象根pose或同步覆盖；窗框/百叶不动。下沿距推车最高点1cm为视觉估计±1cm，按当前虚拟摆位与实际网格外包推导，非现场测量。新资产后缀v6-sill02，运行包仍modelVersion=v6，原烘焙失效策略保持。

V6版本增量：V5事实与几何清单归档data/archive/v5；新增object.footstool及5个局部mesh/source版本，旧对象稳定ID与pose保留。材质改用新ID，不能全局修改共用white-metal/black-mesh。最新用户说明追加user-window-correction-02为来源，不改历史原话；推车保持原白色资产，白墙不变，仅原窄窗棱黑色，窗组件几何和高度不变，不增加板带、横饰线或踢脚线。用户型号/颜色类别确认与数值尺寸/RGB估算分开；订单PNG按product来源登记，不放入房间照片图库。Dexley网布RGBA为程序化纤维/孔隙，不含照明；使用alpha MASK。V5光照仍对归档事实有效，对V6无效，不改旧指纹。


本机工作区同步：`data/local/workspace.json`是独立的用户虚拟摆位文件，不是scene事实或资产清单。version=1，服务器revision、updatedAt、随机clientId与WorkspaceState；位置仍米、旋转仍xyzw。读入仅叠加当前存在的稳定ID，允许模型新增；已移除ID忽略，原字节保留在历史备份。相机、照片和采集参数不在本次同步范围。整个data/local目录为私有本机状态，Git忽略。


渲染接收策略增量：data/render-v5/receiver-policy-02.json以原清单SHA绑定固定基底，声明按稳定对象ID的动态接收边界；不修改旧烘焙指纹或场景事实。CalibrationShot.reference新增可选videoTimeSeconds（秒，非负）用于本地视频帧定位；自动近似相机不升级为测量事实，未知采集参数仍null。普通资料无需填写物理光度或固定相机参数。


V5 渲染增量（2026-12-03）：当前低成本逐灯派生单独放在 `data/render-v5/trial-01.json`，新增可选 modelVersion/jobId/quality、reflectionSize 与 toneMapping，不改旧V2清单或workspace事实契约。源/UV/.blend/EXR/编码与滤波参数派生链见 [实施记录](V5_LIGHTING_TRIAL.md)。

照片校准记录另用 `CalibrationShot.version=1` 和 `room-twin.calibration.v1`：以米记录相机/目标、up、垂直FOV、aspect、near/far，附物理基准指纹、workspace、渲染显示、参考文件SHA/代理尺寸、ISO/快门/WB/镜头高度。未知采集值为null；人工对齐仅estimated-visual-match。JSON不嵌照片像素，不自动生成新测量事实；真实采集材料仍按来源登记流程保存。详见 [PHOTO_CALIBRATION.md](PHOTO_CALIBRATION.md)。

workspace新增可选objectGroups数组：{id,label,objectIds}，至少两成员，物体ID必须存在，每个物体只属一个组。它只定义虚拟刚体联动，不改变基准坐标/资产或隐式增加父变换。旧存档缺此字段视为无组合；当前保存/导入导出保留此字段；恢复跨模型时过滤已删除成员并丢弃单成员组。Schema版本保持1.0.0的可选字段扩展；旧版程序不保证识别新字段。

V5事实场景与几何包新增版本，旧V4事实/几何清单保留在data/archive/v4。百叶向外（-Z）覆盖此前V4解释；15.6寸为用户确认。2cm琴面差、外退厘米数、音箱架高度与桌面设备位置仍estimated。Schema及workspace键保持；历史资产继续登记，旧存档仅叠加用户试摆，不回滚模型。

## V4 局部修正与两类渲染派生分离

本轮事实场景修订为V4、42对象；归档 `data/archive/v2/scene.json` 保留此前43对象及其照明输入。新增用户原话/方向确认2来源，旧98资产字节保持不变。删除虚构对象只作用于当前对象/关系，原垫高盒模型仍留在历史资产中。

`data/runtime/manifest.json` 为当前几何压缩包的独立版本化清单，含稳定根节点、输入指纹、mesh SHA/bytes、三角形数/外包误差及构建源。`data/render-v3/manifest.json` 仍只描述V2实验光照，不覆盖或伪造其指纹。网页分别判断几何和光照有效性，因而新布局仍可加载压缩几何，同时明确拒绝旧烘焙。旧烘焙校验针对归档V2事实，当前几何校验针对最新事实，不能混同。

双柜方向的定性确认由关系/来源记录表达；完整pose仍为estimated，因为绝对位置未测。桌边1.5cm、柜列约2cm、百叶10cm外凸/4cm上移均是建模数值，不能标confirmed。窗帘组合dimensions为GLB派生外包，不是用户确认的窗洞尺寸。Schema与workspace形状不变。

## V3 渲染派生数据（不改变事实Schema版本）

本轮 `data/scene.json` 和原登记资产不变。`data/render-v3/manifest.json` 为独立只读派生清单，其 `version:1` 是渲染清单版本，不是Scene schemaVersion。字段包括：mesh/path/bytes/sha256；atlasSize；逐灯diffuse/reflection的路径、尺寸约定、RGBM range和SHA；sourceScene；geometry（三角形数/最大外包误差）；derivation.sources（脚本、UV源、原/滤波EXR哈希）及采样/滤波说明。

`inputSignature`以稳定ID排序，覆盖对象资产/位姿/材质、网格哈希、材质PBR属性和灯具几何/基础输出。开关、相对亮度和CCT属于可重组合权重，不改变几何传输。此指纹不代表物理事实已确认，也不能代替文件SHA或编辑后重烘焙。`validate:render`会核对源派生链；布局/材质更改前先保存新源版本，再生成新派生版本。

主UV/颜色/法线是材质数据，次级UV/独立Lightmap是光照数据，不得混写。在线 `.rgbm.bin` 是gzip的原始数值RGBA，alpha为乘数而非透明度；不能预乘alpha或应用sRGB变换。实验Lightmap包含DIFFUSE直接+间接光，故不能同时叠加相同解析灯或环境diffuse IBL。详见 [渲染报告](RENDER_PERFORMANCE.md)。

渲染质量/模式是当前浏览器显示设置，未新增到事实JSON；原workspace仍只存虚拟位姿和灯光覆盖，现有快照兼容性保持。实验资产不合格/失效时可回退动态PBR，不能更改真实布局来适配旧光照图。

JSON Schema 为结构契约，`src/domain/validate.ts` 补充跨记录引用及物理语义。`src/domain/types.ts` 为 TypeScript 类型。三者变更须同步；不兼容变更增加 schemaVersion 并提供迁移，当前不接受其他版本的快照。

## 单位与坐标

- 主场景长度一律米；角度弧度；色温 K；光度必须显式标注 lm、cd、cd/m² 或 lx。原始测量可记 mm，但进入主场景时记录换算方法，不能只改单位标签。
- 右手系，+Y 向上。原点应选可重复定位的墙地交点 C0，须提供照片和草图。当前原点为照片提出的窗墙/桌侧墙交点，状态 estimated；+X指向床侧墙，+Z从窗墙向门。尚未现场确认。建议站在 C0 面向室内时 +X 沿选定墙边向右，室内为 -Z；非矩形或不方便的房间可另定，但必须满足右手系，并在草图标注。
- 位姿为 `positionM: [x,y,z]`，`quaternionXyzw: [x,y,z,w]`。四元数归一化。物体位姿相对房间根坐标，不存在隐式 parent 变换；关系表仅表达语义，不额外乘一次变换。
- 物体尺寸 `dimensionsM` 为物体局部 X/Y/Z 轴的物理外包尺寸。它是验收约束，不是无条件将模型拉伸到这个尺寸的指令。GLB 以米导出、root scale 为 1；变形性缩放应烘入几何并记录。
- Blender 原生 Z-up。若直接脚本写 Blender 坐标，约定 `(x_b,y_b,z_b)=(x,-z,y)`；用 glTF 导出器的轴转换回到 Y-up。不能同时手工绕轴再让导出器重复转换。M1 增加非对称标定资产的往返检查。
- 边界不是一定为矩形。width/depth 是可选总体跨度，均可未知；墙轮廓、门窗和墙段在建模阶段用独立实体及 measurements 扩充，不能用三项尺寸伪装完整结构。

## 属性级证据 Fact<T>

```json
{
  "value": null,
  "status": "unknown",
  "sourceIds": [],
  "uncertainty": null,
  "method": "not-collected",
  "notes": "等待实际测量"
}
```

| 状态 | 含义 |
| --- | --- |
| unknown | 未采集或无法可靠推断，value 必须为 null |
| observed | 从照片/文件直接观察到的属性；不等于物理测量或用户确认 |
| estimated | 明确估算；必须记录依据、获取方法与绝对误差 |
| measured | 工具测量；必须记录原始测量文件、方法与绝对误差 |
| confirmed | 经核对接受的该属性；仍需来源与方法，不能抹掉原测量误差 |

所有非空 Fact 必须有 sourceIds 和 method。不要使用没有校准含义的“95% 信心”代替误差。`uncertainty.absolute` 为非负绝对误差，`unit` 必填；它不是统计置信区间。数值尺寸使用 m，旋转使用 rad。向量当前用保守最大分量误差；Pose 混合位移与旋转，单一误差字段不够表达两者时在 notes 分列并创建独立 measurement，后续版本扩展协方差。不能以单个误差标量声称六自由度标定完整。

confirmed 是证据核对状态，accepted 是模型验收进度，两者不同。当前代码仅防止“没有模型、位姿和尺寸”被标 accepted；图像相似度、细节、材质等仍须按阶段人工/工具验收并留下报告。不要把通过 schema 当作通过还原度验收。

## 稳定 ID 与引用

主场景和各类实体 ID 使用小写字母开头的 `a-z0-9_.-`，全局唯一，如 `object.desk-main`；命名本身不声明物体已确认。来源 ID 默认为 `ref.<完整SHA-256>`，内容变化产生新 ID。文档中的 12 位哈希只是人类阅读简称，机器外键必须用完整 ID。

objects、lights、materials、assets、measurements、relationships、cameras、presets 和 issues 均独立列表。对象的 assetId 引用 mesh 运行资产，materialIds 引用材质记录。资产的 sourceIds 引用证据，derivedFrom 引用源资产；校验禁止悬空引用与派生循环。资产使用 `assets/` 内相对路径，不接受外部 URL、绝对路径、目录穿越或脚本地址。

当前材料支持线性 baseColor、roughness、metalness、transmission、IOR 及纹理资产列表。V1 已登记独立纹理与哈希，具体通道、UV 和采样绑定保存在可编辑 .blend 和标准 glTF 材质中，由 GLTFLoader 读取；metadata 中的 baseColor 是未校准的代表色。**统一材质编辑器的通道/UV 契约、材质槽、PBR 扩展、可动层级和窗口太阳模型仍需扩展**，不能把目前少量字段当成完整材质网络。

## 来源登记

来源表记录原始路径、SHA-256、字节数、像素宽高、原始方向标记、缩略图、登记时间、实际拍摄时间、批次、灯光状态、核实进度。像素尺寸为原始编码尺寸，预览按 EXIF 自动转正。登记时间不是拍摄时间；capturedAt 无可靠证据时保持 null，即使文件日期可见也不自动代入。

原始 EXIF 保留在照片本体中，M0 没有完整解析相机内参和曝光。相机/灯光日志需补齐；相机 FOV 和姿态也是有来源的 Fact。照片文件名和哈希不能用来推测拍摄次序或灯光组合。

```powershell
# 图片：复制到 图片/ 或 data/raw/<batch>/ 后登记
npm.cmd run references:index
# 非图片证据：先以新文件放进 data/raw/；不自动下载商品网页
npm.cmd run source:register -- data/raw/<batch>/measurements.json measurement
npm.cmd run source:register -- data/raw/<batch>/product-info.html product
npm.cmd run validate
```

商品 URL、型号、访问日期、尺寸图和许可声明保存在本地证据文件中；登记的是该文件。URL 本身不是可复现的快照。照片去噪、裁切、去畸变、遮罩、去光照等均生成新派生文件，记录处理参数，不能覆盖原图。

## 状态与更新

`revision` 是单调递增的场景元数据修订号，updatedAt 为带时区 ISO 8601。浏览器 localStorage 只保存一个临时快照；导出的 JSON 不含图像/模型二进制，也不能脱离它引用的来源和资产独立复现。

JSON 导入在完整结构与语义校验后替换内存；未注册来源会被拒绝。V1 浏览器额外核对快照中的 mesh ID、路径与 SHA-256 是否匹配本地可提供的版本，并在取回 GLB 二进制时再次校验内容。旧模型版本不能悄悄加载已被替换的文件。撤销历史、多快照库和工程侧编辑持久化仍未实现。

## V1 的可选扩展字段

本项目尚未发布稳定数据 API；在 1.0.0 预发布契约中增加了两个可选字段，M0 文件仍可通过通用校验。`room.outlineXZ` 是地面 X/Z 多边形的 Fact，不能用其代表实测完成；V1 用六点轮廓表达用户报告的门墙进深差。`workspace` 是虚拟方案覆盖，含 objectPoses 与 lightOverrides，不含来源状态。它们改变虚拟物体与灯光，不会改写 objects.pose、lights.output 或其他实物事实。

当前编辑器保存物体和灯光方案；当前 Orbit 相机姿态不随快照保存。灯光组合预设已可应用，家具预设管理器和撤销历史仍待实现。可选字段并非允许任意附加属性；schema 继续使用 additionalProperties:false。

### 本机周边附加数据（collections05）

私有inventory与manifest位于data/local/collections05，纹理、独立GLB、.blend、压缩包在assets/local/collections05。使用同一RoomObject/Material/Asset与Fact规范，来源引用既有目录ID；未知角色/SKU/遮挡后图为null。estimated尺寸和位姿附米制绝对误差，预览误差不冒充测量。attachments用hostId与米制Y-up localPose记录宿主内摆位，叠加当前宿主workspace后得到默认世界位姿；单件workspace世界覆盖优先，未修改既有宿主覆盖或用户组合。宿主和周边共同移动时可使用已有组合。运行清单的baseSignature绑定原主体，不修改历史烘焙签名。端点只服务清单及登记/哈希验证的GLB，不服务原图、工作区存档或可编辑源。

周边增量版本：data/local/collections-active.json的{version:1,batch:"collections06"}选择活动批次，仅允许collections后接数字；缺失则兼容collections05。inventory/manifest在data/local/<batch>，源/纹理/逐件模型与压缩包在assets/local/<batch>。新增版本保留旧目录，mesh路径/校验和随版本变化，避免覆盖历史交付。标称12×6.9×4.25in只确认整体宽/深/高，半高台、柱径、盒厚/倾角继续estimated。门距新增confirmed用户给定记录，注明照片左右对应、门框外缘与参考墙面解释；整个door pose仍estimated，不能把局部距离确认升级为全房间绝对坐标实测。

恢复与同步修正（recovery07）：restoreLayout恢复的是workspace，旧快照的asset SHA/path不约束当前模型；它只接受同工程、同米制/右手Y-up/四元数约定，并在当前Scene严格验证位姿/灯光/组合。旧模型事实全部忽略，不能经布局导入换回旧几何。初次同步缺失项不代表删除；较旧快照不覆盖较新服务器记录。当前会话删除必须通过removals声明{objectIds,lightIds,groupIds}，CAS仍有效；无声明删除返回422且不改文件。Scene修订、同步record修订与模型版本各自独立。

### collections08：局部重建与尺寸事实

活动批次现为collections08。inventory可用buildTargets和reuseBatch指定局部重建；prepared的reuseModelPath/reusedSourceAssets保留其他物件原网格与原Blender源，不能把仅含12件的08源冒称52件完整源。manifest可选measurements复用Scene测量规范，合并后仍由assertScene验证。12枚圆面直径各记录confirmed用户给定0.10m，18°后倾记录estimated及±3°；物体含支撑的整体尺寸仍estimated。错位20mm、中心距86mm和投影重叠14mm为实现估计，不冒称用户实测。新增原话独立登记于data/raw/2026-12-04-badges08，不覆盖旧来源；稳定ID与原宿主关系不变，单件workspace覆盖继续优先。


### navigation09：浏览器观察偏好与照片机位分离

room-twin.navigation.v1:<Scene.id>保存{version:1,projectId,mode:'fly'|'orbit',speedMps,camera:CameraState}，使用原CameraState字段，targetM在飞行时表示当前视线上的点，不驱动公转。读取验证同工程、相机合法值和0.1–8m/s范围；缺失/损坏仅回退默认室内飞行，不影响workspace。该偏好不入Scene事实、布局JSON或本机跨窗口同步，不恢复Pointer Lock/按键/照片机位锁定等暂态。飞行位姿在300ms安静后保存，pagehide/正常销毁补存；照片校准画幅启用期间不写普通偏好，现有CalibrationShot和校准恢复结构不变。家具、灯光、组合的原同步与跨版本保护不变。


collections11沿用私有附加包/稳定ID/原workspace契约。20件本版局部源，36件保留08/06原GLB及原可编辑源，不能把局部源冒称整屋源。inventory新增felt-frame/pegboard程序化类型，riserLevelsM独立前后层高、textureMax/perlerContour近照轮廓预算、独立登记的程序化albedoTexturePath/normalTexturePath。约20度以estimated rad记录、暂估±3度；新增尺寸/位姿分别附估计误差，产品/角色未知仍null。剖切归属沿hostId解析至shellAttachments，单件编辑覆盖和宿主随动优先级保持。新截图为document，不当作实物来源；私有图案和用户存档不入公开Git。


collections13的inventory.poseTargets明确指定只更新默认位姿/相应来源与说明的物件，复用旧GLB和原编辑源；buildTargets仍负责真正的局部网格重建。不在poseTargets的复用项继续原样，不隐式搬动黑柜或其他物件。mountingRailAboveM仅调整安装片露出板面的高度；旧批次缺失时保留原95mm。用户workspace独立覆盖优先。


collections14私有manifest可选hostMeshes:[{hostId,assetId}]：hostId须是基准对象、不得重复，assetId须是本包登记mesh。GLB同名entityId替代该宿主的运行网格，原Scene对象/根位姿/覆盖和原资产不覆盖，附加对象计数不包含替换宿主。pack.objects/attachments仍一一对应真实新增周边。inventory.replaceHostId声明此类局部源，后续复用可解析hostMeshes资产及原Blender源。加载只注册一个宿主根；替换存在时旧光照预计算失效，避免旧板UV/几何被误用。

textureExposureEV是单件照片印刷的派生曝光校正，在线性光域乘2^EV后回到sRGB，alpha不变；不是相机曝光、光源输出或自发光。roundCaps/pillClips/chainPaths/printPieces分别描述本地夹扣/链路/实际窗口分块，照片占位背景不作为窗口。板面沿用既有55.88cm参考，孔距/附件尺寸与位姿均估计；未知角色/型号仍null，图案及源资产继续私有。
