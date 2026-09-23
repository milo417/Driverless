# Panel / Vial 本轮交接

本轮工作窗口：2026-09-10 05:44–08:44 UTC。`/app` 已改成紧凑驱动面板，DPI 可以直接切档，少量枚举改成直接点选；新增多家族按键/宏和 Vial 基础改键。GPT Pro 已完成本轮正式审计，主任务已按实际结果修复。当前进度与边界以本文件及下列最终报告为准。

当前主仓为 `/Users/milo/Projects/Repos/Driverless`，`MouseLab` 是其工作入口。用户原有 `http://127.0.0.1:4173` 开发服务继续保留。本轮开始时工作区已有未提交内容，因此以[开始基线](../../../output/reviews/panel-vial-20260910/before-manifest.json)和[本轮差异](../../../output/reviews/panel-vial-20260910/changes.diff)判断改动，不以 Git HEAD 或旧 DPI 快照覆盖当前实现。

| 产物 | 当前行为 |
|---|---|
| Panel | 中性色调、单次信息、紧凑左侧功能区；性能、按键、宏、灯光、电源按实际能力显示；会话、回读、绘画/录制与导出资料集中在“其他设置”。介绍页沿用原风格。 |
| DPI | 原生指定槽、兼容逐档、整表 XY 三条路径均有紧凑档位选择与单编辑区。直接切换设备活动档不会提交数值草稿；无选择能力的设备只切本地编辑项，未保存新档不能直接写成活动档。 |
| 鼠标 | 补入 KO-ONE 接收器控制；classic LAMZU/WLMOUSE、KO-ONE、Ninjutso、ATK/VGN、Scyrox 宏；MCHOSE、Darmoshark 等按键。[25 家族功能矩阵](../../../docs/reverse-engineering/mouse-feature-coverage-20260910.md)明确已接入与剩余范围。 |
| Vial / VIA | Vial 读取 XZ 固件定义、布局和层，基本键位保存有原值检查及独立回读；VIA 手动 JSON 入口保留。多键未完成修改不会因刷新、另一键保存或断开丢失；关闭失败保留 owner 并显示重试。 |
| 草稿目标 | DPI、宏、按键和其他待保存设置保留来源。profile、会话或按钮基线改变后保留输入，要求明确核对；核对本身不写设备。缓存位于浏览器内存，不承诺跨页面关闭持久化。 |

[实现说明](../../../output/reviews/panel-vial-20260910/implementation.md)列出功能入口与源码；[Pro 完整回复](../../../output/reviews/panel-vial-20260910/pro-review.md)和[逐项处理表](../../../output/reviews/panel-vial-20260910/pro-resolution.md)记录 8 个发现。7 个代码问题已修复；F7 是 Ninjutso 3395 目录自动更新、排序和尾部归零的固件假设，已修正证据表述并明确仍需实机捕获，未宣称已证明。修复后做了独立代码复核和本地验证，没有再次提交 Pro。

[最终验证清单](../../../output/reviews/panel-vial-20260910/post-pro-validation.json)：界面/草稿 156 项、目录 42 项、EEPROM16/Scyrox 222 项、Ninjutso 133 项、VIA/Vial 关闭 57 项、GW 宏 9 项分别通过；这些组有重叠，不合计总数。类型检查、Lint 和 VPS / SSR / Edge 三种本地构建通过。Lint 保留 11 条既有 warning，构建提示保留在日志。

[最终鼠标页面](../../../output/reviews/panel-vial-20260910/panel-koone-post-pro-desktop.png)、[键盘恢复页面](../../../output/reviews/panel-vial-20260910/keyboard/root-final-desktop.png)与[真实页面操作记录](../../../output/reviews/panel-vial-20260910/keyboard/root-final-browser.json)来自 Ego Lite 中的实际 React/生产 session 和内存 HID。本轮新增物理 HID 操作 **0**，没有提交或部署；不将模拟读写解释为实机兼容、固件行为证明或断电持久化验证。

[审计输入](../../../output/reviews/panel-vial-20260910/review-input.json)的 840 文件[最终 hash/bytes 校验](../../../output/reviews/panel-vial-20260910/snapshot-integrity-final.json)全部一致。[来源完整性](../../../output/reviews/panel-vial-20260910/sources-integrity-final.json)、[最终源码清单](../../../output/reviews/panel-vial-20260910/after-manifest.json)与[证据清单](../../../output/reviews/panel-vial-20260910/evidence-manifest.json)支持继续复核。

后续从功能矩阵中的 G / ? 项继续补协议证据和实机验证，优先关注 Ninjutso 3395 目录行为、3950 重叠目录、尚未接入的宏格式和 receiver 特定分支。未适配、读取失败和证据缺失均不能写成“硬件不支持”。旧报告里的 `final` 是各阶段文件名，本文件链接的末轮报告才代表本次交付状态。
