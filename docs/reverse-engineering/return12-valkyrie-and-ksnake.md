# Return12: Valkyrie settings and K-snake snapshot consistency

## Delivered scope

Two existing product session files changed. Existing candidate identities, protocol codecs, shared settings types, registry and runtime admission remain unchanged. The changes consist of K-snake X11 refresh consistency, Valkyrie full-snapshot consistency, and an independently sourced Valkyrie ripple correction setting. No new model admission or hardware validation is claimed.

The current working tree is not release-ready. The selected 15-file run completed with 566 tests: 544 passed and 22 failed. Those 22 failures belong to the unapplied axes/color feature implementation. The earlier 25 metadata/MCHOSE/Pulsar failures were outside this selection and remain unresolved. TypeScript still reports the pre-existing Endgame unit TS2322. The ripple mount script failed its busy-state assertion; a complete UI acceptance result is unavailable.

## K-snake X11

The wired A8A4:2255 and receiver A8A5:2255 sessions formerly captured configuration before reading battery, firmware and button metadata, then published that earlier configuration. A device-side change during those intervening reads could be published as a stale snapshot.

The shared refresh path now reads configuration both before and after metadata. It compares the existing semantic configuration key and publishes the final configuration only if they agree. Differences invalidate the displayed state without sending settings writes. A fresh explicit read can recover; an unreadable final configuration never falls back to the earlier one.

Comparison covers the existing decoded fields: light mode, polling, stage count and active stage, all six stored DPI values, scroll/LOD/sensor/debounce/sleep/high-speed and the two lighting/wake nibbles. It does not claim equality of uninterpreted report bytes or atomic correlation of battery and button metadata. A change that occurs and reverses between observations can remain undetectable.

Ten new regression assertions cover both identities and changes during battery, firmware and button reads, queued writes after a conflicting refresh, and loss of the final read. They failed before the correction and passed after it. The complete K-snake file has 22 passing tests.

This is host-side correctness work on existing semantics. The full original K-snake bundle was hash-checked and statically parsed, but the subsequent method-navigation request stopped. No new K-snake protocol capability was derived from that unfinished analysis.

## Valkyrie complete-driver batch

### 2026-09-21 Valkyrie follow-up

本节更新仅适用于 Valkyrie。本文开头的 selected-run 数字和后续旧 UI 记录保留为历史记录，不代表本次工作区的当前集成状态。第三轮经明确扩权，实际修改 `valkyrie-codec.ts` 和 `valkyrie-session.ts`，没有修改候选身份或 K-snake。

已从固定 `b7f456a5d347f967f858032e62d8124aeb0dd383` 临时归档完整协议依赖和原测试做有界对照：`hid-valkyrie.test.mjs` 为 39/61 通过，22 个失败名称与第二轮完全一致。实施本次修改后，未改动的同一测试文件完整 61/61 通过；新增 `pro-review-02-codecs-valkyrie.test.mjs` 18/18 通过。两次绿色测试均没有取消或跳过。模拟测试不证明硬件接受、实际灯光表现或断电持久化。

一手静态证据及 21 个 UTF-8 字节片段的独立 SHA256 位于 `research/artifacts/valkyrie-color-axes-source-20260921.json`。本次重新核验旧 source manifest 的 10 个原件哈希；全文读取 common、DPI 页面、loader 和四个子类，主 app 仅定点读取型号、传感器资格和 DPI 调用链。没有运行厂商代码。

Common `getDPI` 固定读取八槽，X 为 LE16 `8+2*i`，Y 为 LE16 `24+2*i`，RGB 为 `40+3*i` 的 R/G/B，活动槽在 byte2。`setDPI` 用 byte1/2/3 写 profile/active/count，发送整表，并在颜色全零时返回而不发送。GET byte3 没有被该 getter 解释为 count；本实现继续使用已有型号声明的六槽 SET，不猜测未知 GET 头字段。

App 型号 2914 对应 PAW3395，3395 和 3572 对应 PAW3950，3090 Lite 对应 PAW3311；独立轴资格表包含前两类传感器，未包含 PAW3311。四个精确型号 loader 的子类只覆盖按键矩阵，沿用 common DPI 方法。DPI 页面有分别保留另一轴和 RGB 的 X/Y 保存回调；未确认该页面存在颜色选择器，颜色写入依据来自 common 的显式 RGB 字段。

已增加启用槽 1 至 6 的 `valkyrie-axes-N` 和 `valkyrie-color-N` 设置组。Lite 仅增加颜色。未知 Y 只隐藏所在槽的轴编辑，颜色修改逐字保留原始 Y。修改前后均拒绝六槽颜色全零；第 7/8 槽存在非零 X/Y 时不进行整表 SET，它们的 dormant RGB 保留。profile、活动槽、其他启用和禁用槽、未编辑轴和颜色保持不变；不增加档位开关、总数更改或 profile 切换。

新入口复用原 `mutate`：显式确认和只读门禁、displayed/fresh 完整快照比较、单 SET、settle、两次完整 snapshot 与精确期望比较。没有增加独立发送入口、SET 重试、回滚或额外 SAVE。原始 GET 头仍按原合同处理，载荷 byte8 至63按原始值保持和比较。取消或超时不能发布成功；新增回归覆盖 send、settle、timeout 三个阶段且 close 仍仅一次。

The top-level batch is the saved Valkyrie Web Hub and its CommonMSCH585 family. The examined existing bindings are VK M5 374A:A321/runtime2914, VK M5 Lite 374A:A318/runtime3090, and VK M5 Pro 374A:A328/runtime3395 or3572. Three commercial model labels and four runtime conditions must remain distinct. All are limited to the existing wired FFFF:0002 Feature0 64-byte interface and successful live identity checks. Receiver, Bluetooth and other OEM clients are outside these changes.

The first pass used the existing implementation report, source manifest, codec and session. The second pass read the complete saved common class and all four small subclass files, the class loader, original DPI page, and bounded ranges in the complete saved main bundle. No vendor module was imported or executed. Full-file hashes establish source identity, not complete semantic review of every member or feature.

Original common-class SHA-256: `75e727d663293b6f86d5dea0b47094e00d0dca2e3e9988dc1874cdb8619e8ca6`.
Original main-bundle SHA-256: `8f7ce688bbc38d767608e44050ffbb25e4498dd3202318714864530b05488d8d`.
The complete source identities and specific reviewed byte ranges are in `output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return12/valkyrie/`.

### Full snapshot correction

Consecutive matching replies for one GET previously established each field separately. DPI could change after its GET and before polling, sensor or final identity reads, yielding a mixed snapshot under an unchanged profile and firmware.

The session now compares two complete snapshots. It preserves all existing identity/profile checks. A missing optional sensor value in either complete read removes that sensor control from the result, while the primary configuration can still succeed. Observed differences in mandatory fields or consistently readable optional values reject the snapshot. This adds reads and latency; it provides no hardware lock or atomicity guarantee.

Eight new failing-before/passing-after assertions cover all four runtime identities and both late polling and late identity phases. A ninth assertion checks optional sensor failure isolation. Existing malformed-data, cancellation, ownership, no-retry, unrelated-byte and identity tests remain in the executed suite.

### Ripple correction

The complete source class defines GET0x93 and SET0x13. GET returns the setting at byte1; SET transmits byte1 as0 or1. Requests use Feature report0 and 64 bytes. Byte7 equals255 minus the low byte of the sum of bytes0..6. The four exact subclasses override their default button matrix, leaving these separate GET/SET methods inherited. This does not authorize any other shared-client model.

The local setting appears only when repeated GETs return the correct command and a strict0/1 value. The source's broad boolean comparison is not used to turn unknown bytes into false. The setting group is `valkyrie-ripple`, on the existing performance page, with an explicit save. No new shared UI implementation is introduced.

SET is sent once after a fresh snapshot matches the displayed state. The session then independently rereads the complete scoped configuration and compares it to the requested result. An ignored SET, unexpected DPI/color change, profile or runtime identity change, or lost readback cannot publish success. Failure does not trigger SET retry, rollback, automatic save commands or a profile switch. The source does not supply a transaction ID; persistence across power cycles remains unverified.

All13 ripple-specific assertions passed in the final selected regression. They include four exact runtime identities, malformed payloads, optional-query failures and five post-write failure modes. The UI script did mount the real shared components and reach its first Save, but failed at the subsequent busy-input assertion before completing its four scenarios. The busy-state fixture modification was stopped. Accordingly the software protocol behavior and UI integration status are recorded separately.

### Remaining driver scope

旧 axes/color 未落盘缺口已由上述 2026-09-21 第三轮关闭。原来 22 个红测现在通过，原测试未修改。型号资格、读写边界、未解释原始字节和取消/关闭行为的验证范围见本次证据文件及 `output/reviews/pro-full-review-20260921/reviews/02-codecs/VALIDATION.md`。主控负责所有组源码稳定后的 scanner baseline、coverage、类型和构建集成；本节没有把旧构建结果当成本次源码的重新验证。

Profile getter/setter code and eight-layer declarations were observed. An initially captured generic caller belongs to keyboard-layer handling and does not establish the mouse-profile lifecycle. The mouse-specific caller investigation did not complete. Profile switching is unimplemented.

Other incomplete parts of this driver include button and macro lifecycle, receiver/BT routing, broader native-installer comparison, lights and power settings, and real-device verification. No complete OEM batch or corpus completion is claimed. The full1675-model/191-brand, old224-package and all-new-material goal remains open.
