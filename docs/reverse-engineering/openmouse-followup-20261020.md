# OpenMouse 差异处理 — 2026-10-20

本轮接续[云端复核](openmouse-cloud-recheck-20261020.md)，完成 Logitech 查询修正、Finalmouse SLX 能力限制，以及 Endgame OT 长度冲突核验。上游固定为 `OpenMouse-Project/mouse-protocol@bac031567b28f2a55c616fc525b03f2d5fa452cc`，对应 `@openmouse/protocol@0.45.2`。

## 实现结果

| 项目 | 修改与依据 | 验证边界 |
|---|---|---|
| Logitech `0x8061` | GET `0x10/0x20` 按已确认连接传入 cable=`0`、receiver=`1`。无线列表仍不超过 1 kHz 时查询 function `0`，仅在返回包含更高档位时采用其 mask。SET `0x30` 保持原有单个 rate code 格式。 | 未确认连接不推断无线；fallback 的协议拒绝可恢复，超时、短包、无效 mask 仍中止。合成测试不证明具体零售固件已支持 8 kHz。 |
| Finalmouse SLX | 保留回报率 GET 和 telemetry；不发布可编辑的 `pollingRate`、`motionSync`，直接 setter 也在 HID I/O 前拒绝。覆盖 PID `0300/0301/0310/0311`。 | 原厂 XPanel 留存源码将普通回报率和 Motion Sync 页面限定为 ULX，SLX 使用 PerfectPolling。保留原始状态漂移检查；ULX 的读写和独立读回继续通过。 |
| Endgame OT | 保留当前 64 字节 WebHID payload。原厂 v1.6.400 JS 构造 65 字节；随包 `HID.node` 将完整 buffer 和长度传给 `HidD_SetFeature`，没有再剥掉一字节。 | 65 字节 native buffer 包含 report ID，因此对应 64 字节 WebHID payload。上游 63 字节描述符来自合成测试；本轮未取得真实设备描述符，不能推断所有 OT 固件的长度。 |

Logitech 依据为[固定版本的查询实现](https://github.com/OpenMouse-Project/mouse-protocol/blob/bac031567b28f2a55c616fc525b03f2d5fa452cc/src/drivers/logitech/hidpp.ts#L3334)。本地变更位于 [runtime.ts](../../lib/protocols/runtime.ts) 和 [finalmouse-session.ts](../../lib/protocols/finalmouse-session.ts)。Finalmouse 官方文件来自 2026-10-11 留存的 XPanel 静态源码；本轮重新核对了页面路由、family 过滤和拒绝错误页面的分支，未把该留存日期写成新的线上部署确认。文件 SHA-256、摘录及字节偏移保存在本轮证据目录。

SLX 限制依据的是厂商公开功能边界，不是证明底层命令永远不能执行。旧版 SLX 固件即使接受这些命令，目前也会被保守限制，等待对应版本的独立证据。

Endgame 的原厂版本、原生地址、原始证据和未决描述符问题详见[专门核验记录](endgame-ot-framing-recheck-20261020.md)。其生产代码本轮未改动。

## 验证

- Logitech 运行时测试：87 项通过。
- Finalmouse 四个测试文件：136 项通过；包含 SLX 无 I/O 拒绝、读数保留、状态漂移保护及 ULX 写入读回。
- Endgame profile 与 native oracle 测试：47 项通过。
- 全项目 TypeScript 类型检查、修改文件 ESLint、差异空白检查通过。

共 270 项定向离线测试通过。未执行真实 HID 读写、厂商程序或刷写；未进行浏览器硬件操作或全量 E2E。上述结果是源码、原生静态分析及合成回归证据，不能标记为实机验证。

本轮只修改两个生产文件和四个测试文件，并新增研究记录。使用开工前文件快照核对差异，保留此前工作区修改。机器索引为 [openmouse-followup-20261020.json](../../research/artifacts/openmouse-followup-20261020.json)，本地原始证据位于 `.mouselab-local/openmouse-followup-20261020/`。
