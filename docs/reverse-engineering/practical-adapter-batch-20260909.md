# Protocol adapters and practical batch — 2026-09-09

Driverless now registers 16 mouse runtime families and 269 exact USB endpoint candidates. This batch adds K-snake X11, Zaunkoenig M2K/M3K and Glorious Model O Eternal, and enables the existing 64 Razer command profiles to attempt their actual browser configuration path. Candidate endpoints are connection options; capabilities still come from successful device reads.

The integration is ordinary protocol translation: shared controls call `setDpi`, `setPollingRate` or other semantic operations; the selected TypeScript adapter sends the manufacturer's existing HID messages and decodes its replies. The mouse keeps its original firmware. Automatic selection uses USB identity and the available HID channel, followed by real configuration queries. A first browser connection still requires the user's device selection. A shared MCU is a useful source-search clue, not a universal wire protocol.

| Adapter | Added working scope | Source / implementation |
| --- | --- | --- |
| Razer | Current-DPI GET/SET independent of optional stage tables; battery/charging probes independent; Mouse Feature0 access; existing V4 advanced controls retained | [Chromium and official Razer correction](razer-browser-access-official-20260909.md), [OpenMouse comparison](razer-browser-access-upstream-20260909.md), [shared runtime](razer-family-controls.md) |
| K-snake X11 USB / receiver | Current and six stored DPI stages, active stage, connection-specific polling, LOD and finite button actions; optional battery/firmware | [Vendor source and runtime](ksnake-x11-implementation-20260909.md) |
| Zaunkoenig M2K / M3K | Model-specific DPI/polling/LOD, angle snapping and button swapping; complete config-word preservation and independent readback | [Source and runtime](zaunkoenig.md) |
| Glorious Model O Eternal | Stored profile 1–3 selection for editing, stage DPI and polling; routing across the data/query interfaces returned together by one browser chooser action | [Source and runtime](glorious-eternal-runtime.md) |

The Razer restriction in earlier handoff documents was incorrect: Chromium has allowed Generic Desktop Mouse Feature reports since May 2023. The implementation now distinguishes these reports from protected mouse input/output. A stored-stage query that is unsupported or initially uninterpretable no longer hides current DPI and polling. When a table is available, it is read again after basic queries to detect concurrent changes before a whole-table write.

The Glorious connection wrapper reuses its identity for the same original interface objects, so selecting the device again can finish a pending or failed close. Stored-profile changes use a separate settings target to clear drafts from the prior profile. K-snake button edits preserve at least one actual left-click assignment. Its official GET reads seven entries and its SET writes a fixed scroll suffix; there is no evidence that GET bytes 36–39 represent an eighth mutable button entry, so no invented gate was added for that tail.

[EloShapes intake](../../research/artifacts/eloshapes-batch-20260909.md) collects 21 model labels and 12 MCU labels from five public comparison pages. The reproducible collector connects each to available driver source leads. Thirteen remain source-to-runtime follow-ups; this batch does not count those as implemented adapters.

Browser results and screenshots are in the six-scenario run (`output/browser/practical-batch-20260909/README.md`, local only). It uses the actual application in Chromium with synthetic HID responses. No physical HID device or vendor executable was opened during this batch. Hardware acceptance remains limited to the previously recorded devices and actions.

## 本批最终验证

- 新增适配器、目录/注册表/连接与 coverage 共八个测试文件：131/131 通过。
- Razer 本次改动相关用例：13/13 通过，覆盖当前 DPI、可选档位表及变化中的非活动档位。未修改的 V4 路径已在此前同批完整 Razer 执行中通过。
- 最后一次 UI 和 Glorious 回归：74/74 通过，包含跨配置草稿、双接口重选与关闭恢复。以上测试范围重叠，不累加为唯一用例总数。
- TypeScript、定向 ESLint、VPS 生产构建、coverage/research 确定性检查及 diff 检查通过。构建保留现有大包体积提示。
- 六个真实浏览器场景使用合成 HID 完成读写回读；Glorious 配置 2 的独立编辑、配置 1 保留与双接口拔出清理通过。所有合成会话和本任务浏览器空间已关闭，原有 4173 开发服务器保留。

初次集成有两项目录测试夹具尚未认识新协议，补齐对应描述后已复验通过。没有增加物理设备验证。机器可读记录见 [本批验证](../../research/artifacts/practical-adapter-batch-20260909-validation.json)。
