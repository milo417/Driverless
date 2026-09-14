# 凌豹平台与型号边界 R01

证据根目录为 `output/reviews/oem-expansion-20260912/pro/lingbao-gearhub/`。本批完成来源核验、平台分类和共享 ODM 比较；凌豹型号均未注册为新鼠标支持。

## 官方保存资料对应关系

| 官网鼠标型号 | 保存的网页入口 | 本批分析边界 |
| --- | --- | --- |
| M5 Pro Max | `qmk.top` | 当前 GearHub-V5 5.0.10；不得移用为 M5 Pro 的准入证据 |
| M5 Max+ | `hud.lingbaoes.com` | 单独 bundle，报告格式尚未完成对应 |
| M9 Pro Max | `hua.lingbaoes.com` | 独立 driveGather 原件，混淆字符串表未执行 |
| M9 Ultra | `huc.lingbaoes.com` | 独立 driveGather 原件，保留与 hua 的区别 |
| K68 键盘 | `hub.lingbaoes.com` | 从鼠标列表及支持统计中排除 |

来源 `.mouselab-local/oem-expansion-20260912/lingbao/raw/d2eedab8a13d-online-driver`，SHA-256 `4f340ef57bb5972a368c76640b23ac05de440c585f24f6ffdcaeac792bf7cf54`。官网商品目录 `raw/04b3e75f2e20-all-goods` 的 mouseGoodsList 包含 14 个型号；完整名称与各版本下载状态见 `MODEL_FUNCTION_MATRIX.json`。

`official.lingbaoes.com` 的采集 TLS 失败和旧 runtime config 线索仅保留历史状态，没有重新访问。保存的 `qmk.top/js/CONFIG.json` 为 HTML 回退页，不能视为配置。输入中的不完整安装包保留 partial/interrupted 状态，不用于完整协议证明。

`lingbao-platform-evidence.ts` 仅做精确 URL 主机分类和来源型号映射，不联网、不连接设备、不注册适配器。它拒绝未知主机、用户名密码、非默认端口和相似域名。不为名称 M5 Pro 返回 M5 Pro Max 的资料。

## M5 Pro 原生驱动与内部 ID 冲突

已核验的 M5 Pro 原件为 `.mouselab-local/oem-expansion-20260912/gearhub/raw/98b1c33df7a4eeea-21_driver_v1.0.1_win_1775879434791.zip`，另有相同内容的凌豹采集文件 `.mouselab-local/oem-expansion-20260912/lingbao/raw/a0d0373e8fb7-21_driver_v1.0.1_win_1775879434791.zip`。两者大小均为 4014795 字节，SHA-256 均为 `98b1c33df7a4eeeada86cd31beceea442d8b6a0121e3e609e1aa7d68090c05fe`。

保存的解包目录为 `.mouselab-local/oem-expansion-20260912/gearhub/extracted/98b1c33df7a4eeea/inno-payload/app/`。静态查看了 Mouse.exe、hiddriver_1.dll、hiddriver_2.dll、hiddriver_4k.dll 和 hiddriver_8k.dll，记录 PE 身份、导出和字符串。Mouse.exe 包含 `Leop-M5 PRO` 字符串，但尚未把完整的主程序配置调用链对应到可安全使用的读写格式。一次有界候选常量反汇编没有命中；该结果不能证明目标协议不存在。没有执行原生程序或 DLL。

旧 iotdriver bundle 的内部 ID 2285 明确显示 `M5PRO Max`、`LBM5PROMax` 及 `mouse_pan1080_xmg_m5promax_1k_8k`。上游目录将同一 ID 标记为 M5 Pro，两者冲突保留。`gearhubModelEvidence(2285)` 返回 conflicting，Pan1080 session 拒绝准入。

R2 的 1893/3009 与 3016 又分属 Pan1080 和 CommonMSCH585 两条路径。安装包数量、文件数量、传感器型号或相同 VID/PID 都不能替代内部型号、协议家族和连接方式确认。

## 本轮来源完整性

输入的 205 条来源记录中，197 条具有可验证本地哈希。另核验 1052 条选定组件记录。首次校验无不匹配，分析后 1249 条哈希记录复核仍全部匹配。记录计数包含重复内容和不完整文件，不能据此计算可用鼠标数量。

`SOURCE_VERIFICATION.json`、`SOURCE_POSTCHECK.json`、`SOURCE_EVIDENCE.json`、`NATIVE_COMPONENT_IDENTITIES.json` 和逐型号矩阵保留实际证据。厂商原件及其他品牌资料均未修改。

## 后续独立入口

M5 Pro 应沿已保存原生程序的真实调用点确认读取命令、响应头、配置身份及固件边界，不复用 2285 标签猜测。M9 Pro Max、M9 Ultra 和 M5 Max+ 分别沿各自已保存网页静态调用链继续，不执行混淆包或字符串解码运行时。需要共享 ODM 文件时，由主 agent 分配明确文件归属后再集成。
