# Finalmouse advanced, receiver LED and TMR-DS controls

Implemented from reviewed official XPanel files on 2026-09-08 and 2026-09-09. This extends the [DPI and polling implementation](finalmouse-razer-write-support.md); the original [static review](finalmouse.md) records descriptor and identity evidence. All five exact endpoints remain experimental protocol candidates, with `hardwareVerified: false` and `identityVerified: false`. No physical HID or vendor program was executed. Persistence and radio settling have not been tested.

The existing `361d:0100` ULX receiver and `361d:0300/0301` SLX receivers, plus `361d:0310/0311` SLX wired endpoints, use their existing 63-byte control channels. The reviewed sender maps the same advanced commands to ULX output/input report IDs 4/5 and SLX IDs 1/2. No new USB identities, profile writes, pairing, firmware updates, or arbitrary command path are added. The 2026-09-09 Bhop extension also reads mouse firmware through command `0x0c` on ULX.

| Property | GET and SET command | GET payload | SET payload | Published options |
| --- | --- | --- | --- | --- |
| Lift-off distance | `0x15` | Empty | One byte | `1` = 1 mm; `2` = 2 mm |
| MotionSync | `0x12` | Empty | One byte | `0` = off; `1` = on |
| Bhop filter direction | `0x17` | Empty | One byte | `0` off; `1` up; `2` down; `3` both |
| Bhop pass-through window | `0x18` | Empty | One byte in 100 ms units | 100, 500, 1000 or 1500 ms |

Each request is zero padded to 63 bytes. GET begins `[02, 80|command, 00]`; SET begins `[03, 80|command, 01, value]`. Advanced responses must have exactly one value byte, a matching command, a total report length of 63 and consistent header lengths. DPI and polling retain their two-byte response contracts. XPanel's decoder accepts at least one byte; requiring exactly one is a conservative Driverless admission rule pending physical captures.

At first connection, each advanced GET is a bounded optional probe. A missing or malformed reply hides only that capability if `sendReport` has completed successfully. Failed or hanging sends still fail the session. A successful scalar reply establishes that operation's strict readback contract for the session; malformed or absent later replies fail closed. An absent probe is not retried until a new session, so a late notification cannot manufacture an editable capability. Unknown scalar values are retained in the private settings snapshot, remain hidden from editable state, and are checked for preservation when another property changes.

The official MotionSync page says the setting has no effect at 8,000 Hz because the mouse disables it automatically. Driverless therefore hides MotionSync at that rate. The session also removes 8,000 Hz from polling options while the stored MotionSync value is enabled and the current rate is lower, requiring a separately confirmed disable action before switching to 8,000 Hz. The earlier requirement to observe 8,000 Hz in this session still applies. When a device initially reports 8,000 Hz with a stored enabled bit, its current rate stays in the options so shared controls can lower the rate while preserving that bit. These rules avoid claiming an effective enabled MotionSync state at an incompatible rate.

Every scalar edit captures the last published DPI, polling, and established advanced values. A complete preflight GET snapshot must match it before SET; a stale or earlier queued edit rejects without another SET. A no-op reads and verifies the same snapshot without writing. After successful transport completion and the existing local 30 ms notification guard, an independent target GET and a complete final snapshot must match the requested change while preserving every other established value. Only then is state published. Failure ends the session and requires reconnection. There is no SET acknowledgement requirement. Commands have no transaction identifier, so arbitrarily delayed same-command notifications remain a wire-level ambiguity; the guard and repeated GETs do not prove physical transaction correlation.

No sleep control is exposed. The control module's `0x18` timeout command belongs to Bhop (formerly Tournament Scroll), now exposed as a separate pass-through-window group; mapping it to mouse sleep would change a different feature. The alternative PAW LOD `0x19` command, TMR calibration lifecycle, full-profile data and profile switching are also excluded.


## Bhop and firmware admission — 2026-09-09

`settingGroups` publishes `bhopMode` (`mode`) and `bhopPassthrough` (`passthroughMs`); the existing shared command/UI path calls `setSettingGroup`. Each group has one field and performs exactly one SET. The setting filters the first scroll step in the selected direction, then allows subsequent steps within the pass-through window. It is a basic mouse setting, not profile/macro completeness.

The current official Bhop page requires **mouse firmware 8.0.3 or later for ULX**, while exact SLX types bypass this version requirement. Driverless therefore sends payload-free `0x0c` on the existing ULX 4/5 channel before probing Bhop. Its reply must contain a consistent 63-byte frame with a declared payload of 1–60 bytes. The value is a UTF-8 string terminated by NUL or payload end. Only a complete three-part numeric version, optionally with the vendor's hyphenated build suffix, can authorize Bhop. Numeric component comparison correctly orders `8.0.10` after `8.0.3`; the vendor's dot-removal/string comparison is not copied. Unknown/null device types do not inherit the vendor UI's optimistic default.

A missing or malformed first firmware query hides Bhop and preserves existing DPI, polling, LOD and MotionSync. Failed/hanging transport remains terminal. Complete but unrecognized firmware payloads are retained without an invented version. The entire declared firmware payload, including bytes after a NUL, participates in later full-snapshot preservation checks. A firmware downgrade or payload drift between display and write rejects before SET. Established firmware responses are strict on subsequent reads. SLX does not need the firmware query but still needs the existing exact descriptor/PID match and independently established Bhop scalar replies.

Unknown mode values or time-window bytes hide only the corresponding group; each raw scalar remains in the snapshot and must survive unrelated writes. Missing first Bhop responses are not reprobed until a new session. The existing 8 kHz policy is unchanged: Bhop's mouse-firmware query does not establish receiver/radio polling compatibility.

Fable supplied the initial Bhop instruction packet in [model-specific source research](../../research/notes/audit/fable-source-instructions-20260909/model-specific.md). Codex independently traced the firmware getter, decoder, store and UI gate, recorded [four pinned sources and byte spans](../../research/protocol-extraction/finalmouse/bhop-firmware-source-review.json), and implemented/tested the extension. The Fable recommendation to substitute command probing for the firmware requirement was not adopted. No real hardware was used.

## Receiver indicator controls — 2026-09-09

Receiver endpoints publish `receiverLedMode`. The exact `361d:0100` ULX receiver accepts modes off, battery and solid white (`0`, `1`, `2`). The exact `361d:0300/0301` SLX receivers accept off, battery, custom color and TMR-DS status (`0`, `1`, `2`, `4`). Wired `0310/0311` endpoints do not probe or publish receiver controls. Mode uses command `0x14` with one byte for GET and SET. SLX custom RGB uses command `0x36`, with exactly three bytes in red, green, blue order. The RGB group appears only after both the color reply and active custom-color mode have been observed.

Mode and color edits use the same complete preflight and final-snapshot preservation contract as the scalar controls. RGB additionally performs an independent target GET before the final snapshot. Unknown mode values and absent or malformed first color replies stay private and do not become editable. ULX mode `2` is labeled solid white and never exposes RGB because the official family-specific label and page behavior differ from SLX.

The [receiver LED source review](../../research/protocol-extraction/finalmouse/receiver-led-source-review.json) pins the shared sender/dispatcher, family enum and mode labels, LED page behavior, and route-level receiver gate with hashes and byte spans.

## SLX TMR-DS controls — 2026-09-09

TMR controls are limited to the four exact SLX receiver and wired endpoints. Command `0x1f` reads and writes both click modes in right/left wire order; Driverless publishes them as left/right mechanical (`0`) or analog (`1`) fields. Command `0x35` reads right and left thresholds followed by both hysteresis values. Its SET payload contains only the two thresholds, again in right/left order. Command `0x37` reads each side's MSP calibration. Driverless does not write MSP.

Per-side actuation appears only when that side is in analog mode and both its threshold and MSP are valid. The shared UI edits 0.01–0.40 mm in 0.01 mm steps. Conversion uses XPanel's exact MSP-dependent piecewise curve: 0.01–0.30 mm maps from 90 µm to `min(MSP, max(90, MSP−70))`, and 0.30–0.40 mm maps from that split to MSP. Driverless does not use XPanel's temporary 700 µm fallback, default an unknown mode to analog, or claim calibration when no valid readback exists.

Click-mode SET preserves the other side by writing the complete observed pair. Per-side actuation SET preserves the other threshold; the full snapshot also checks both read-only hysteresis values and both MSP values. Every edit requires a matching preflight, independent target GET and matching final snapshot. A stale calibration, ignored write, malformed reply or unrelated TMR drift fails the session without publishing success.

The [TMR family source review](../../research/protocol-extraction/finalmouse/tmr-family-source-review.json) pins the family/PID gates, command codecs, dispatcher, conversion formula, route gate and component behavior with hashes and byte spans. Profiles remain outside this patch because XPanel distributes their state across active/count/mask, names, colors and per-profile records; a later implementation needs a shared record-collection contract and full refresh after switching.

## Source evidence

The original LOD/MotionSync evidence was inspected as inert text from the pinned 2026-09-07 download. The Bhop, receiver LED and TMR sources were downloaded afresh on 2026-09-09; the shared control module retained the same SHA-256. URLs and hashes identify the exact versions; byte offsets below are zero based UTF-8 offsets in those files. The two linked JSON reviews contain the additional node hashes and exact spans for receiver and TMR behavior.

| Official source | Bytes | SHA-256 |
| --- | --- | --- |
| [Do-R1UTi.js](https://xpanel.finalmouse.com/_app/immutable/chunks/Do-R1UTi.js) | 33830 | `5e9ae6ea31c1a47e52ff202a1041cdfbf7a24d8a5db9239610f17b10bdc26ea6` |
| [12.B5ZVtrSU.js](https://xpanel.finalmouse.com/_app/immutable/nodes/12.B5ZVtrSU.js) | 1549 | `f9359d3188b03997ae9937dc82491e86b0d2970b1f9af2cbf1ea0eb238247110` |
| [13.jxY4tEc-.js](https://xpanel.finalmouse.com/_app/immutable/nodes/13.jxY4tEc-.js) | 3185 | `d0612d9226021578aa35768d9134f8cac1843bfc150ce9cb06850b150b1e6fc3` |

| Source location | Fact |
| --- | --- |
| Control module, `hr` at 7222 and `Rr` at 7264 | MotionSync SET/GET command 18 decimal; SET normalizes to 0/1. |
| Control module, `Or` at 7296 and `Lr` at 7338 | LOD SET/GET command 21 decimal; SET carries one byte. |
| Control module, `C` at 12421 | Shared scalar decoder reads the first response byte. |
| Control module, `requestLod` at 19992 and `requestMotionSync` at 20063 | Public session getters invoke these commands. |
| Control module, `setLod` at 21568 and `setMotionSync` at 21637 | Public session setters invoke these commands. |
| Control module, dispatcher cases at 26481 and 26800 | MotionSync and LOD responses publish the decoded scalar. |
| LOD page, `const c` at 874 | UI options map values 1 and 2 to 1 mm and 2 mm. |
| MotionSync page, handler `C` at 2461 | UI passes off/on values to the shared MotionSync wrapper; surrounding page contains the 8 kHz restriction. |

## Validation

`node --test tests/hid-finalmouse.test.mjs` passes 64/64 synthetic tests (2026-09-09). Coverage includes all five endpoints, exact frames, malformed and absent optional probes, hanging transport, unknown-value preservation, strict later reads, incompatible rate gating, consent and invalid inputs, stale and queued edits, no-ops, ignored SET, final target or unrelated drift, cancellation, independent readback without SET replies, and close failure/timeout ownership with retry. The added cases verify CMD12 framing/version ordering, unknown/trailing firmware-byte preservation, ULX/SLX gates, both Bhop commands, receiver-only mode/RGB gates, TMR right/left wire order, MSP conversion, calibration/hysteresis preservation, absent or unknown dependent controls, stale calibration and ignored writes. Targeted ESLint and whole-project TypeScript checks pass. No hardware compatibility or persistence claim follows from these simulated transports.
