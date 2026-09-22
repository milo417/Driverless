# OpenMouse 当前资料入口（2026-09-22）

本次比较的是 **openmouse.app** 对应的 OpenMouse-Project 项目；[网页 canonical](https://github.com/OpenMouse-Project/openmouse/blob/c0ed20539ee0eabec545a8935d8504d0499c3e96/index.html) 确认了对应关系。核对对象是固定 commit 的源码，不将仓库 HEAD 当成官网已部署版本。没有安装上游软件或连接实机。

## 固定版本

| 范围 | 固定版本 | 用途 |
| --- | --- | --- |
| Driverless 本轮起点 | `293d1b7a37a7dbd88ae04fa52846a2ace61eb1c7` | 上轮交付源码；本轮修改的父版本 |
| 本地生产资料 | `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` | `data/upstream`，保留旧审核的固定输入 |
| mouse-protocol 上游 | `001ade5b7ea4ebe615bac44cc21c3ab455ba40f7` | 本次源码对照；61 个注册项 |
| 网页固定协议 | `0.4.1` / gitHead `de3f94eba81f2e9914fedaaab63b5bc39373a7ba` | 网页 package.json 固定依赖；60 个注册项 |
| OpenMouse 网页 | `c0ed20539ee0eabec545a8935d8504d0499c3e96` | 网页调用与 Bridge 优先逻辑 |
| OpenMouse-Bridge | `3b8d3526051ca2a10f812f959e58daf32aae0a1a` | WebSocket 原生 HID 代理 |
| Desktop | `ce5b50db69dd89402fdd236f23ee598a33ec7674` | Tauri → Rust hidapi 原生路径 |

来源：[旧注册表](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/registry.ts)、[新注册表](https://github.com/OpenMouse-Project/mouse-protocol/blob/001ade5b7ea4ebe615bac44cc21c3ab455ba40f7/src/drivers/registry.ts)、[网页依赖](https://github.com/OpenMouse-Project/openmouse/blob/c0ed20539ee0eabec545a8935d8504d0499c3e96/package.json)、[0.4.1 注册表](https://github.com/OpenMouse-Project/mouse-protocol/blob/de3f94eba81f2e9914fedaaab63b5bc39373a7ba/src/drivers/registry.ts)。

## 实现差异与本轮处理

两边都采用 registry → session/driver → codec → HID 的分层。差异主要在通信入口、协议细节和资料新鲜度，不是“有驱动”和“只有网页”的区别。

| 比较项 | 核对结果 | 本轮处理 |
| --- | --- | --- |
| 原生通信 | OpenMouse 有 Bridge WebSocket 代理和 Desktop hidapi；Driverless 当前设备通道是浏览器 WebHID。网站、API、网关的 HTTP 交付不等于原生 HID Bridge | 更新[通信说明](openmouse-bridge.md)，保留明确的产品边界 |
| Incott 回包 | 上游新硬件记录明确 GET82 回显档位与轴；本地原实现仅匹配 command，连续读取可能接纳旧轴/旧档位 | 加入 request 关联、发送前 drain 和有上限的回复轮询；详情见[协议修复](incott-correlation-20260922.md) |
| Incott 回报率 | 原材料证明 rate 索引，但没有证明有线可用 8K；新硬件记录报告所测有线路径为 1K | 当前有线及非 8K 接收器仅开放至 1K，保留明确识别的 8K 接收器高回报率 |
| 静态导入 | 首次最新源码导入在外部 `controller-protocol` 的 `DUALSENSE_VENDOR_ID` 处失败 | 修复静态依赖定位、记录版本与哈希，另存新版资料及逐条差异；不执行上游代码 |
| 资料计数 | 历史资料混用了来源行、USB 身份和不同日期的能力数 | 明确版本，修正当前账本的 449 个 USB 候选与 1,237 个待验证鼠标来源行 |

仍需后续独立实施的功能包括原生 HID transport、GearHub 正式接入、HID++ BLE/板载配置与 Razer 按键映射等。上游已有实现可用于研究，但移植需要逐项核对协议、生命周期、许可与硬件回读；本轮没有把这些功能标为已交付。

## 计数口径

Driverless 的当前注册范围是 **449 个 USB 候选身份、36 个 adapter ID、31 个 driver component**。这些维度不能相除得到完成率，也不能表述为型号数或实机数。上游最新 61 项含两个键盘注册项和一个 Sony 控制器；网页固定的 60 项含键盘、尚无 Sony。它们不能直接与 Driverless 的 31 个 component 对齐。

生产资料继续保留 **345 个协议目录记录、49 个注册项、363 个发现过滤器**。覆盖账本合并网页观察 668 行、静态列表 226 行、协议目录 345 行，合计 **1,239 条来源行**，其中两个键盘行独立排除，鼠标来源行为 **1,237**。同名来源及共享 VID/PID 会重复出现；所有行都缺本地独立实机验证。

更早的 `locked-catalog` 有 340 条记录、合计 1,234 条来源行（其中鼠标 1,232）。历史数字仍保留在对应版本，不能替代本轮计数。来源见[覆盖账本](coverage.md)及[机器可读账本](../../research/generated/driver-coverage.json)。

## 新版研究快照与复核

新版资料保存在[2026-09-22 研究快照](../../research/protocol-extraction/openmouse/snapshots/2026-09-22/README.md)，有 **410 条目录记录、61 个注册项、424 个发现过滤器**。61 项分别为 58 个鼠标、2 个键盘、1 个排除的控制器注册项。相对旧目录，逐条比较为 **新增 65、移除 0、声明变化 2、未变 343**；两条变化是 DeathAdder V3 Pro 的上游验证声明，不能当成本地实测。新增数同时受上游新增数据与导入器覆盖扩展影响，不能直接说“上游新增 65 款鼠标”。

静态导入仍有明确范围：覆盖 62 个声明，另列 41 个未转为目录行的声明候选（含别名、常量），不是 41 个遗漏型号。具体流程见[导入器说明](openmouse-importer-20260922.md)。

新版资料保存在独立、带日期的研究快照中。`data/upstream`、旧人工审核 sidecar 与旧断言继续使用原版本；新增研究资料不会自动迁移审核、开放设备写入或宣称型号可用。

差异工具 `scripts/research/openmouse-snapshot-diff.mjs` 对稳定记录 ID、协议身份和上游能力声明进行比较，同时校验三个输入文件的 commit、计数及 SHA-256。来源行号或 URL 因版本变化而移动不会单独算能力变化。输出新增、移除、语义变化与未变数量；输出路径不能经符号链接覆盖输入，原子替换也保护硬链接输入。

相关历史页：[Bridge 观察](openmouse-bridge.md)、[旧源码对照](openmouse-comparison.md)、[旧型号差异](openmouse-model-differences-20260909.md)、[多品牌接入](2026-09-08-driver-expansion.md)、[旧功能覆盖](mouse-feature-coverage-20260910.md)。
