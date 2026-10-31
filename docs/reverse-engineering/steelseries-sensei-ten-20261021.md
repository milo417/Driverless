# SteelSeries Sensei Ten ordinary wired: read-only native telemetry

This adapter admits only ordinary wired **1038:1832**, the exact control report layout from its own GG118 image, and reported firmware **0.11**. It reads current five-slot CPI configuration, active slot and configured polling through three native GETs. It exposes no editing capability, SET, SAVE, setup, sensor upload, reset or firmware update. No hardware or vendor code was executed.

The retained package version is0.11.0.0, but native GET90 returns only `0b 00`: minor11, major0. The adapter cannot authenticate the complete image hash or distinguish builds reporting the same revision. `hardwareVerified:false` and `writeMode:'read-only'` are retained. All conclusions below use this model's own image; the included host API declarations are checked against its own native dispatch table.

## Original sources and binding

The [evidence artifact](../../research/artifacts/steelseries-sensei-ten-20261021.json) retains seven original-source SHA256 pins and 44 original byte spans, with raw hex and file/VA locations. Original GG118 files remain under `.mouselab-local/pipelines/brand-round2-20260908/steelseries/`:

- `unpacked/apps/engine/firmware/272111666/firmware-sensei-ten-0.11.bin`: 24576 bytes, SHA256 `343c47e65c5ea2498f332a5307f47d02665a944d9dfdf1078a54a71445e8196d`.
- The same directory's secondary sensor firmware: 4094 bytes, SHA256 `ebf20b62c790d0bd9f504f0ede02b275c6608a8f21f924030919012f68e3e012`.
- Its `version.json` identifies `sensei_ten`, version0.11.0.0. Own decrypted `sensei-ten.scm` binds ordinary1832, boot1833, FFC0:1 and sync interface3 FFC1:1.
- `sensei-ten.scm` explicitly includes `rival-310.scm` for host API declarations. Native protocol facts are independently verified against **Sensei Ten** handlers, not transferred from Rival310. The Neon Rider package272111668 has a different main-image hash and is excluded, as are ordinary1834/boot1835 and all other identities.

The correct image runtime base is **08002000**. Reset vector `08007019` resolves to startup file5018; literals at file5050..5064 copy ROM08007590 into RAM2000012c..20000308 and zero BSS20000308..20001274. The manufacturer getter independently points to ROM0800754d containing `SteelSeries`. Device getter VA08002f40 returns18 bytes at RAM200001a4, mapping to file5608: `1201100100000040381032180b0001020001`, VID1038/PID1832/bcdDevice000b. Configuration getter VA08002c98 returns109 bytes at RAM20000130, file5594.

The four-interface native report table at file519c/VA0800719c binds each RAM report pointer and exact length. Native GET_DESCRIPTOR indexes that table by interface0..3.

| Interface | Report descriptor file / bytes | Root usages | Native report payloads | Endpoint |
| --- | --- | --- | --- | --- |
| 0, control | 5744 /37 | FFC0:1, childless | Input0 64B, Output0 64B, **Feature0 262B** | IN81,64B,interval1 |
| 1, boot mouse | 56e0 /98 | 0001:0002 with children | Input0 9B | IN82,9B,interval1 |
| 2, keyboard/consumer | 5694 /76 | 0001:0006;000c:0001 | Input1 8B; Input2 4B | IN83,9B,interval1 |
| 3, sync | 567c /21 | FFC1:1, childless | Input0 64B only | IN84,64B,interval1 |

The matcher requires exactly one childless root FFC0:1. Each Input/Output/Feature list must contain exactly one report0 and one item, reportSize8 and reportCount64/64/262 respectively. Same-capacity alternate field sizes, split items, duplicate reports, other IDs, missing Feature, extra/ancestor collections and adjacent USB identities are rejected. There is no captured browser descriptor or OS enumeration claim. This gate follows the complete original descriptor; product-name strings do not confer admission.

## GET framing and current values

WebHID uses `sendReport(0, payload64)`: command at byte0, selector0 at byte1 and zeros thereafter. Original host HIDIO65 includes the leading report-ID placeholder; it is not another WebHID payload byte. The interface has no interrupt OUT endpoint; its HID class SET_REPORT receives ordinary Output reports.

The native command callback pointer08004a85 occurs at file5670. VA08004a84 consumes the command, uses its high bit to select GET, strips80 and searches12-byte records. GET table startsVA080072d4. Some handlers run immediately; D5 queues selector onward and is looked up again by the main loop atVA08006de4. No special host initialization or mode switch is required for these getter paths.

| Allowed request prefix | Native handler | Normal response prefix, then zeros to64 bytes |
| --- | --- | --- |
| `90 00` | 08002ec8 | `0b 00`, nominal firmware0.11 |
| `d5 00` | 08002d70 | enable_mask u8, active1based u8, five LE16 CPI factors |
| `d4 00` | 08002d4c | current polling-code u8 |

The Output response wrapper VA08004a38 clears all64 bytes at RAM20000f7c, invokes the getter and submits64B on endpoint81 if the getter returns nonzero. There is **no command echo, request ID, nonce or CRC**. The separate Feature path has different buffer/length behavior and is not used. Busy endpoint delivery may be skipped; timeout never falls back to cached settings.

D5 reads state20000324 offsets564 (mask),559 (active zero-based, plus1 in reply),55a/55c/55e/560/562 (five LE16 factors). GET D6 also reads active, but is unnecessary: D5 already includes it, and D6 would have the same one-byte response shape as D4. This adapter does not send D6.

Own SCM states **configured DPI =50×factor**. Its first-slot configured range is1..360 and other words0..360. Native sensor codeVA08003b9c writes the LE16 factor to registers0e/0f. This supports intended configuration values, not measured displacement accuracy. Native initialization values8/16/24/48/64, mask1f and polling1 are not used as read fallbacks.

D4 reads state+565. Native scheduler reloads `1<<(code-1)` ticks for code1..4. SysTick setupVA08004e70 divides coreclock by1000 before writing its reload register; vector15 points toVA08005a5c, incrementing state+42c. Main-loopVA080066f8 gates new-tick processing; VA08006f9a decrements andVA08006c9a reloads the polling counter. Codes1/2/3/4 therefore mean **configured1000/500/250/125Hz**, not measured USB frequency. Code0 and other values are not normalized into1000Hz.

## Raw preservation and limited projection

Both independent read cycles use **FW90 → D5 → D4 → FW90**. All four complete64-byte replies are compared between cycles before publication. Each response must be report0,64B, have the expected getter shape and its proven zero tail. Active must be1..5. Firmware must be0.11 at every boundary. This is shape checking and owned sequencing, not native request-ID correlation, physical provenance or a lock against another owner.

D5's native getter itself does not validate the enable byte. The adapter therefore preserves mask0, high bits, non-contiguous masks and all ten raw factor bytes rather than applying SET normalization as a GET constraint. Disabled status comes from the mask, not from a zero word. Every raw factor, including a disabled/unknown slot, participates in stability comparison.

Telemetry contains nominal firmware and the following independently qualified values:

- Current `dpiX/dpiY` only when the reported active slot is enabled and factor1..360 converts. Active stage is omitted when its enable bit is clear.
- `dpiStages` only for a completely interpretable enabled prefix with exact mask1/3/7/15/31. Disabled rows are not presented as enabled choices; all five raw rows remain in `getRawSnapshot()`.
- `pollingRateHz` only for native code1..4. Unknown rates and zero/out-of-range factors remain raw with bilingual limitation messages; no default or extrapolation is substituted.

The adapter publishes no `dpi`, `dpiControl`, `dpiStageControls`, `dpiTable`, `pollingRate` or `activeDpiStage` editing object. Required setters reject before I/O; optional setters do not exist. The snapshot accessor returns a clone of the last validated observation, does no fresh I/O, and rejects after termination. Limits explicitly describe configured DPI/polling rather than measured performance, disabled-slot handling and firmware revision uncertainty.

## State-changing nominal GET and real unsolicited packets

**GET FF is prohibited.** Its table entry low7f points toVA08002cfc, which sets state+62d=1 and returns0. Thus a name beginning GET is not proof of read-only behavior. No setup/enable packet is sent by this adapter.

With that flag set, native physical CPI-toggle processingVA08006978 increments active while skipping disabled bits, applies the factor and then reachesVA080069c8..6a52. It emits a64B IN81 packet from state+e9d: `aa 55 f0`, zero-based active, five LE16 factors, then uncleared bytes14..63. VA0800690e..6938 also emits64B `aa 55 ff ...` when the flag and button-transition condition are nonzero. These are not ACKs. Another owner might already have enabled notifications even though native BSS starts the flag at0.

Unexpected own control input, either AA55 packet, duplicate/idle reply, wrong report ID, malformed length/padding, timeout, send failure, changed identity/descriptor, cancellation or matching unplug **terminates** this session. The adapter does not guess that ignoring or draining these packets is safe. Foreign-device events cannot answer a query. No late input is reused after a terminal failure.

## Lifecycle, verification and write boundary

The session uses the shared owned HID closer, a bounded serialized queue and abortable30ms command spacing from its own SCM. A late OS open retains its reservation until its owned handle is closed. Failed/pending closes stay reserved and retryable; losing sessions cannot close the owner's handle. Successful send completion is required even if a response arrived synchronously. Publication checks the live session again after synchronous statechange listeners, so cancellation during connect/read/repeated connect cannot return success.

The independent fixture imports no production packet codec and asserts that every transmitted packet is exactly one of90/D5/D4 with selector/padding zero. Tests cover descriptor mismatches including same-capacity shapes, firmware at all four boundaries, complete raw drift including disabled slots, unknown value projection, offset DataViews, fresh reads, spacing, no writes, malformed/unsolicited/duplicate replies, timeouts and queued failures, open/close ownership, late open, unplug, descriptor changes and publication cancellation.

Targeted results: **62/62 tests passed**, no skips; scoped ESLint and whole-project TypeScript passed. Original static verifier: **351 checks /7 source pins /44 byte spans passed**, independently reproduced by the coordinating agent. These are source and synthetic tests, not real WebHID, OS descriptor enumeration, hardware or power-cycle validation. Registry/metadata integration is coordinated separately.

```text
python3 .mouselab-local/strengthen-goal-20261021/sensei-ten-native/verify.py
node --test tests/hid-steelseries-sensei-ten-codec.test.mjs tests/hid-steelseries-sensei-ten.test.mjs
npx eslint lib/protocols/steelseries-sensei-ten-codec.ts lib/protocols/steelseries-sensei-ten-session.ts tests/helpers/steelseries-sensei-ten-device.mjs tests/hid-steelseries-sensei-ten-codec.test.mjs tests/hid-steelseries-sensei-ten.test.mjs
npm run check:types
```

Writes remain blocked. Own native SET55 masks to1f, forces slot1 enabled and trims to a contiguous enabled prefix; applying that normalization to GET would discard real observations. SET54 accepts1..4; SET56 changes active and sensor state. These do not provide a presumed per-command zero ACK. SAVE59 atVA08003a6c only enters its storage path when RAM2000010c==1, then requires a valid storage object entry and length>=264. Backend qualification, complete persistent-record preservation, completion and recovery are not closed by this bounded review. No writer is inferred from host declarations or another model.
