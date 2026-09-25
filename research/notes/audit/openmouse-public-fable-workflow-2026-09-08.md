# OpenMouse 公开源码：Claude Fable 5.1 Workflow 审计

2026-09-08 已实际运行 Claude Code Workflow，运行 ID `wf_5f625916-a0f`，任务 ID `w9s6hvlhn`。三个独立审阅组与一个交叉复核组全部完成，四个审阅代理均为 `claude-fable-5-1`。运行结果为 `success`，耗时约 12 分钟。阶段、模型、完成状态、38 个公开文件的 URL 与 SHA256 见[审计清单](openmouse-public-fable-workflow-2026-09-08.json)。

审计对象是公开仓库 `OpenMouse-Project/mouse-protocol` 的固定提交 `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4`。本次实时 GitHub API 查询确认它仍是 HEAD。审阅分为 Keychron/G-Wolves、Glorious/Endgame、Logitech 三组，随后独立复核引用与候选发现。Claude Code 为脚本补上 Workflow 必需的 `export const meta` 头；审阅正文和分组保持不变。临时设置开启 Workflow，文件工具只读，禁用 shell、编辑、网络工具和 HID 操作。

**此结果不代表 Fable 审计了 Driverless 私有代码。** 此前准备的[项目 40 文件审计范围](fable-driver-expansion-scope.md)在启动前被自动审批拒绝，原因是将私有源码发送到外部 Claude 服务仍需用户对具体清单作出确认。那次进程未启动；公开审计没有包含其中的私有源码。项目审计仍待该确认。

## 已复核、会影响接入决策的发现

| 公开实现 | 审计发现 | Driverless 的处理 |
| --- | --- | --- |
| Logitech HID++ | 第一次无 DPI 功能的探测结果被缓存，切换设备索引后未清除；恢复路径会继续使用旧结果。扩展回报率读取也可能让旧通知缓存覆盖新 GET。 | 本地接收器/蓝牙发现仍未开放；不能直接移植这套索引与缓存逻辑。根审阅也重新检查了这些代码。 |
| Keychron M6 | 发送失败可能留下旧定时器，随后清掉新请求；状态表长度为零时上游默认成六项并回写；型号/报告匹配偏宽。 | 新独立实现使用有界串行事务、完整描述符校验、严格状态解析、写前快照检查与完整独立回读。共享 Link-KM 仅按 FFC1 协议候选处理。 |
| G-Wolves | 损坏值会变成 800 DPI/1000 Hz；多个 PID 只有声明，共享接收器不能可靠识别后方型号。 | 只接入 HTX Ultra 有线 `33e4:5618`，异常不填默认值，保留完整 EEPROM 并回读。官方当前目录另外确认 `3854` 跨不兼容传感器型号共用，故排除它。 |
| Glorious 两类实现 | DPI/回报率读数来自 localStorage 或默认配置；首次 SET 可能用缓存全量覆盖板载设置，缺少独立设置回读。 | 不把这些路径加入“已实现硬件设置回读”的适配范围。真实电量 GET 不能证明 DPI 写入成功。 |
| Endgame OP1 | 通用 `setDpi` 会将所有启用档改成同一个值，而读取的单一 DPI 只是第一档。 | 现有独立实现只编辑用户指定的已保存档位，保留其他档；不虚构当前活动档。Endgame 无线仍需单独处理。 |

上述公开代码可在固定提交中复核：[Logitech 索引恢复](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L678)、[Logitech DPI 缓存](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/logitech/hidpp.ts#L2698)、[M6](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/keychron/m6-hid.ts)、[G-Wolves](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/gwolves/index.ts)、[Glorious](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/drivers/glorious/hid.ts#L89)、[Endgame 档位写入](https://github.com/OpenMouse-Project/mouse-protocol/blob/3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4/src/endgame-gear/op1.ts#L300)。

## 限度与补充核验

Workflow 快照缺少部分依赖，包括 Logitech Bolt/板载配置模块、厂商注册表、M6/Logitech 测试以及 PR 原始抓包附件。因此它只能审计所列文件，不能代表整个上游仓库通过或所有疑点已证实。跨品牌休眠单位、Glorious 电量前缀和部分通知字段仍需各自原始证据，不在这里计为已确认硬件错误。交叉审阅还撤回了将 Endgame WE 只回显低地址字节直接判作代码缺陷的结论。

Workflow 之外，本地研究另外读取了 M6 的 [PR 33 作者实测记录](https://github.com/OpenMouse-Project/mouse-protocol/pull/33)、M6 测试源码、G-Wolves [PR 31 原始附件](https://github.com/user-attachments/files/31278573/PROTOCOL-NOTES.md)和[当前官方模型目录](https://www.mouse.fit/Config/env-models.json)。这些补充事实不应冒充 Workflow 已看过的内容。G-Wolves 单次抓包的完整 ACK echo 也没有被推广成所有 SET 必须完整 echo；成功以独立配置回读为准。

后续结果见 [M6 独立实现](../../../docs/reverse-engineering/keychron-m6-write-support.md)、[HTX Ultra 独立实现](../../../docs/reverse-engineering/gwolves-write-support.md)、[四组协议可用性](../../../docs/reverse-engineering/openmouse-usable-protocols-2026-09-08.md)和[截图九行报告核对](../../../docs/reverse-engineering/openmouse-report-audit-2026-09-08.md)。本轮没有新品牌本地实机验收、上游消息/PR 提交或部署。
