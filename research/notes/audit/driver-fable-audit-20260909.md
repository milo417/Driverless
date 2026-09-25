# 全驱动审计与官网功能对齐 — 2026-09-09

实际 Fable 5.1 审计已经完成：4 个独立小组覆盖 49 个协议文件和 13 个注册驱动，第 5 组交叉核对，再补审 54 个遗漏的证据与共享 schema 文件。没有确认 P0/P1/P2 运行时缺陷；这不表示厂商完整功能已实现。

完整结论、冻结版本、文件哈希、原始 Fable 文本及逐项分级见 [全量审计](fable-full-drivers-20260909.md) 和 [机器记录](fable-full-drivers-20260909.json)。独立 Finalmouse 审计确认 `361d:0102` 是正常有线应用/更新身份；ULX 设置仍需 `0100` 接收器，现有 matcher 可以接受实测复合描述符。Endgame 当前 8 kHz 加 Motion Sync 时不能降档的问题已由 Fable 修复，root 审查导入；25 项测试与 lint 通过，新回归用例对修复前版本失败。

补审纠正 KO-ONE A0 判断：361 条 native 回复和 236 条 browser 回复全部为 A1，没有 GET 或 SET 的 A0 实测。SET pending 轮询只能列为待证的一致性问题，不能宣称已复现实机故障。Ninjutso 的 false runtime 标记属于较早的历史检查点，不是当前驱动未注册；少数旧文档需指向后续实现。

## 功能归类

LOD、按键延迟、Motion Sync、竞技模式、角度修正、休眠等是基础设置。是否有这些标量控件，不能代表驱动达到完整功能。完整功能对齐还需要按键记录、独立 X/Y、分项延迟、配置管理、灯光与宏等结构化能力，并按型号和连接方式核对。

新抓取的全部家族官方入口、静态 JS/JSON 与扩展来源已经汇入 [官网功能清单](../../../docs/reverse-engineering/official-source-inventory-20260909.md) 和 [机器下载记录](../../artifacts/official-web-acquisition-20260909.json)。实际 Fable 官网源码工作流的四组原始结果见 [执行记录及报告入口](fable-source-instructions-20260909/execution.json)，第 5 组因 API 429 会话额度限制未完成。新 G HUB/Razer native 材料与较晚取得的官方源码已另建冻结快照，但新 Fable 会话首轮也因相同额度限制失败，尚未审阅。没有替换模型冒充结果。该工作与以上冻结代码审计分开：新页面能证明当前官网发布内容；历史固定哈希仍只能证明对应历史版本。所有下载均为静态文本读取，没有执行厂商程序或调用实物 HID。
