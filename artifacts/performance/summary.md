# 实测性能摘要

5s windows; identical 942x619 buffer. Controlled 33ms active driver for 4.5s because embedded host RAF is throttled. GPU timestamp queries; CPU render submission plus scene updates reported separately in raw JSON. Not maximum FPS or measured process CPU/RSS/VRAM.

| 负载 | 模式 | CPU p50 / p95 ms | GPU p50 / p95 ms | 绘制次数 p50 |
| --- | --- | --- | --- | --- |
| 转动视角 | V2 | 3.1 / 6.5 | 31.358 / 47.077 | 493 |
| 转动视角 | V3 auto | 1.5 / 2.8 | 4.329 / 32.141 | 76 |
| 转动视角 | V3 high | 2.1 / 3.4 | 7.765 / 36.26 | 146 |
| 转动视角 | V3 eco | 1.6 / 2.7 | 4.293 / 31.88 | 76 |
| 调灯 | V2 | 3.2 / 6.7 | 31.151 / 46.419 | 511 |
| 调灯 | V3 auto | 1.4 / 2.5 | 7.243 / 34.296 | 85 |
| 调灯 | V3 high | 2.1 / 3.8 | 10.879 / 34.003 | 164 |
| 调灯 | V3 eco | 1.5 / 2.5 | 7.26 / 34.458 | 85 |
| 移动物体 | V2 | 3.3 / 6.4 | 31.067 / 47.234 | 511 |
| 移动物体 | V3 auto | 1.8 / 3.5 | 8.982 / 31.486 | 260 |
| 移动物体 | V3 high | 2.3 / 4.1 | 29.13 / 44.55 | 339 |
| 移动物体 | V3 eco | 1.7 / 3 | 9.302 / 34.596 | 260 |

已统计的 GPU 组成预算：V2 194.7 MiB；V3 默认 27.59 MiB；V3 精细 45.59 MiB。这不是驱动显存实测。
