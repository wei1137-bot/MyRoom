# 本地环境检查与安装方案

V1 更新（2026-12-02）：已在项目 `.cache/tools/` 安装并校验 Blender **5.2.5 LTS** 可移植版，未修改系统安装或 PATH。官方 Windows x64 zip 的 SHA-256 为 `1fad54a676c3bb08fdcb5a2ae1eaaf02f8c492af02bd5ca292bcdbb28b6bb29a`。已实际通过 **OptiX / RTX 4070 Laptop** 渲染同一房间的三个 1440×1080、48 samples Cycles 参照。当前 `doctor` 会发现该项目内安装；下文其余表格保留 M0 初始探测事实，后续安装状态以新报告与此段为准。

Blender 的 OptiX 系统缓存目录在沙箱下不可写时会退回当前工作目录的 `optix7cache.db`；该缓存已加入忽略规则，未修改系统目录权限。它不属于源资产或事实记录。

2026-12-02 实测。可复跑命令为 `npm.cmd run doctor`，原始报告见 `artifacts/environment.json`。探测不可用表示 PATH 中未找到或访问被阻止，不把它等同于穷尽全盘后确认未安装。

## 硬件检查

| 项目 | 结果 | 对项目的含义 |
| --- | --- | --- |
| 系统 | Windows x64，内核 10.0.26200 | 本地 PowerShell 工作流 |
| CPU | Intel i7-12700H，20 逻辑线程 | 可开展资产处理与分批 SfM，未做处理速度基准 |
| 内存 | 15.64 GiB 系统可见内存 | 大批全分辨率照片处理需控制批次、留出系统余量 |
| GPU | RTX 4070 Laptop，8188 MiB，Compute Capability 8.9 | 有 NVIDIA 加速能力，仍需各工具实际后端测试 |
| 驱动 | 591.74 | nvidia-smi 查询成功；不代表安装了 CUDA Toolkit |
| 磁盘 | 初始检查 C 盘约 361.5 GiB 可用 | 只是检查时值；原图/缓存/重建工程需另行预算 |

常规 CIM/WMI 查询被沙箱阻止，改用 Node 的 OS API 与 nvidia-smi 读取。没有因查询受阻推测更多硬件属性，也没有修改系统设置。

## 依赖检查

| 工具 | 检查结果 |
| --- | --- |
| Node / npm | v22.23.2 / 10.9.8；满足当前 Vite 约束 |
| Git | 2.56.0.windows.4；当前项目尚未初始化仓库 |
| Python | 3.14.7；该 Python 中 Pillow、NumPy、OpenCV、Torch 未找到 |
| Conda | 22.9.0 可调用；未更改已有环境，未探测其他 Conda 环境中的库 |
| Blender / COLMAP / FFmpeg / nvcc | PATH 未找到；Blender/CUDA 常见 Program Files 路径亦未发现 |
| WSL | `wsl --status` 明确报告未安装 |
| Edge | 已找到系统可执行文件；此次页面测试使用 Codex 内置浏览器，而非声称已测试所有浏览器 |

已在本项目安装并锁定 Three.js 0.187.0、Vite 8.4.1、TypeScript 5.9.3、Ajv 8.20.0、Sharp 0.35.6、tsx 4.23.15，以及对应类型依赖。TS 使用明确锁定的 5.9.3 工具链，不追随最新主版本；`package-lock.json` 保存完整传递依赖。安装时 npm audit 报告 0 个已知漏洞（仅代表该时点的报告）。

图片索引使用 Node + Sharp；不依赖全局 Python 图像库。沙箱内 fontconfig 对系统缓存目录的写入会产生告警，但缩略图、标签与联系表已生成并目视检查。M0 不为此写入用户目录或修改系统字体设置。

## 浏览器图形检查

实际点击能力检查后，WebGL2 成功运行；页面报告 `ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Laptop GPU ... Direct3D11 ... D3D11)`。WebGPU 的 `requestAdapter` 成功返回，尚未创建 WebGPU 渲染后端、运行路径追踪或测得整屋 FPS。记录见 `artifacts/browser-qa.json`。

## 后续工具安装/替代路线

| 阶段 | 方案 | 安装后验证 | 尚未安装时如何前进 |
| --- | --- | --- | --- |
| M1 Mesh 建模 | 从 Blender 官方取得 Windows portable 的 5.2 LTS 系列，锁定实际文件版本/校验和到项目工具清单；优先放项目可管理的 tools/ 下 | `blender --version`、后台加载/导出测试；不凭安装成功就认定 OptiX 可用 | 继续完善实测、语义和相机标定；不生成替代房间 |
| M2 摄影测量 | 使用 COLMAP 官方 Windows 预构建 GUI/CLI，选择与本机匹配的发行件，记录版本与参数 | `COLMAP.bat -h`；先用一个实际小物体测特征匹配、尺度和内存 | 尺寸约束 + 手工 Mesh，不让重建工具阻塞规则家具 |
| M3 离线渲染 | 在 Blender 内检测 Cycles 可用设备；尝试 RTX 对应 GPU 后端，记录 CPU 回退情况 | 一个真实资产的同机位渲染、显存/耗时、无默认灯光干扰 | 先验证实时直射光及光度数据，标记间接光未验证 |
| M5 辐射场实验 | 独立、项目专用 Conda 环境，按选定实现锁定 Python/PyTorch/CUDA/编译器；必要时评估 Linux/WSL2 | CUDA 张量及扩展编译小测试、局部数据集训练和渲染 | 暂不训练，保留原始数据和可编辑 Mesh |
| 视频输入（可选） | 从 FFmpeg 官方入口选对应构建，记录来源和版本 | `ffmpeg -version`，抽帧保留原视频与时间戳 | 先使用独立静态照片 |

官方当前列出 Blender 5.2 LTS；实际下载时再次核验所选修订版，不使用 Beta 建立生产源档。[Blender LTS](https://www.blender.org/download/LTS/)

COLMAP 官方提供 Windows 的 GUI 与 CLI 预构建方式，由 `COLMAP.bat` 配置所需库路径；不应仅复制一个 exe 后就认为完成环境配置。[COLMAP 安装](https://colmap.github.io/install.html)

Nerfstudio 官方说明原生 Windows 环境较脆弱，并建议在可行时使用 Linux。其文档列出的依赖组合与系统 Python 3.14 并不构成本机兼容性证明，所以不在全局 Python 中直接 pip 安装训练栈。候选隔离环境可从兼容版本的 Python 3.10/3.11 起评估，但最终必须以所选实现及其锁定依赖的实际安装测试为准。[Nerfstudio 安装](https://docs.nerf.studio/quickstart/installation.html)

以上为按阶段执行的安装方案；M0 只安装了本地网页与索引所必需的 npm 依赖，没有更改显卡驱动、系统 Python、Conda 环境或操作系统功能。当前 npm 网络访问需要在工具中申请沙箱外访问；本次依赖安装已获执行许可。普通离线验证不依赖外网。
