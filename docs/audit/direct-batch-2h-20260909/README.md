# 2026-09-09 批量功能交付

本批从 14:38 UTC 开始，按用户要求直接分析官方源码和原生资源，并行补齐现有适配器的功能。没有使用逆向 skill 工作流。本批没有增加 USB 准入型号，所有新控件仍受现有精确设备身份、连接、固件和字段范围限制。

| 范围 | 本批新增 |
|---|---|
| LAMZU / WLMOUSE classic | Standard / Hyper / 20K FPS 耦合模式；25 种主按键固定动作；键盘组合；DPI Lock。LAMZU 另有次数与间隔可编辑的连点 |
| KO-ONE 有线 | DPI Lock 参数编辑，50–30000 DPI、步进 50 |
| Razer Viper V4 Pro | 独立 X/Y DPI 表和 1–5 档；休眠时间；低功耗阈值；接收器三灯选择；符合官方固件规则的旋转开关和角度 |
| Pulsar eS Xlite vMouse | 直线修正；−30..30° 角度；Standard / Gaming 传感器模式；逐档 RGB |
| Ninjutso Sora V2 3950 | −30..30° 有符号角度；限定 AE14 / AE15 / AE16 / AE8A |
| ATK EEPROM16 | Basic / Competitive 模式；CID1 的 Competitive MAX；ripple |
| Keychron M6 | 1 / 2 mm LOD，保留同报文中的其他传感器字段 |
| Keychron Nape | 当前层方向，以及活动层切换；保留其他层的方向 |
| Endgame XM2 8k v2 | Force max Sensor FPS，保留完整 1024 字节配置中的其他数据 |

共用按键面板支持动作参数：新动作的数值保持空白，填入有效值才允许应用；已有参数可读回、修改，切换动作时保留未提交草稿。设备写入路径在调用时复制参数，检查当前完整快照，按官方顺序发送必需的 SET，然后使用独立 GET 确认目标值及其他设置。只有 ACK、没有实际保存的情况会报错并关闭会话。未知原始字段不会被默认值替换。

复核中修复了 Pulsar 在最后一批可选读取期间状态变化可能漏检的问题：现在末尾重新核对所有 DPI 档、回报率、活动配置、连接和固件。手机 390 px 窄屏的标题与连接状态重叠也已修复，并用重新构建的页面验证。

## 官方客户端虚拟设备试验

用户提出用虚拟硬件接受官方驱动写入。本批在隔离 Chromium 页面实现了 WebHID 虚拟设备。真正的 LAMZU 官方网页驱动识别为 Maya X 8K，通过自己的 UI 完成六次设置操作，发出十帧 SET。十帧与 Driverless 编码完全一致；重新进入官方设置页后可读回修改值。最终模拟器从空白页面启动，也能以零 SET、零接收错误读出三组独立 X/Y DPI。

这项试验的价值是获得官方客户端实际产生的报文。GET 回复来自模拟器，不能由此推导真实固件或断电持久化已验证；它也不是内核 USB 设备。完整步骤、报文和截图见 [官方驱动试验](../../../output/browser/vendor-virtual-hid-20260909/README.md)。

## 验证记录

最终结果与文件 SHA-256 记入 [本批验证清单](../../../research/artifacts/direct-batch-final-verification-20260909.json)。协议 829、应用 319、服务端 38 项通过，合计 **1186 通过、0 失败、1 项 PostgreSQL 环境测试跳过**。原先 1070 通过的记录保留为上一批历史，不覆盖或累加为本批独立用例。

- 浏览器操作记录共 48 项，覆盖 LAMZU、KO-ONE、Razer、Pulsar、Ninjutso、ATK、Nape、M6、Endgame 九类页面。包含成功写入、非法参数、未知字段保留和忽略写入后的错误路径；不是 48 项实机测试。
- [来源复核](../../../research/artifacts/direct-batch-root-source-verification-20260909.json)重新计算了 11 份事实清单涉及的 25 个完整来源、138 处引用片段的哈希，并记录关键语义核对。重复引用不算成独立来源。
- [XM2 原生复核](../../../research/artifacts/xm2-force-fps-root-native-verification-20260909.json)独立确认控件、消息表、严格布尔值和配置偏移。厂商 EXE 未运行。

## 批量型号测试

用户要求尽量覆盖更多鼠标后，继续将官网试验扩为 21 个 LAMZU/WLMOUSE 型号、49 个有线/接收器端点的矩阵。每项都重新加载官方网页，只提供当前测试身份，由官方代码识别。49 项全部与对应官方目录行匹配，设置写入为零，接收错误为零。这批检查只证明模拟身份的官方识别和初始读取；逐功能写入覆盖来自协议测试及两家详细官方 UI 试验。

WLMOUSE 的详细试验新增四次操作、五帧 SET，独立编码全部匹配；返回设备列表后重新进入也读回 DPI Lock 850。与 LAMZU 合计十次官方 UI 操作、十五帧 SET。完整证据见 [官方批测说明](../../../output/browser/vendor-virtual-hid-20260909/README.md)。

现有 [适配器批测矩阵](../../../research/artifacts/current-adapter-batch-matrix-20260909.json)列出 202 个 USB 候选身份，按 15 个适配器 ID 分组，属于 13 个运行时家族。候选身份仍需描述符、内部 CID/MID、固件及实际字段检查；202 不代表 202 款鼠标已经实机验收。后续按协议家族扩展，优先解决能覆盖多个明确型号的共同读写链路；范围与待办见 [当前功能差距](../../reverse-engineering/remaining-device-functions-20260909.md)。

全部新功能仍属来源审阅和模拟传输验证。真实设备、无线环境和断电持久化待实机验收。Ninjutso System Mode、Razer 非对称抬起/落下等未解冲突保持未开放。完整后续范围见 [当前功能差距](../../reverse-engineering/remaining-device-functions-20260909.md)。
