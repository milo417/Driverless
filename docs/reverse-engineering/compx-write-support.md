# LAMZU / WLMOUSE DPI and polling configuration

2026-09-08. Driverless now implements the official new-protocol page setters for the 29 LAMZU USB candidates across 11 classic Aurora models and twenty WLMOUSE wired / dedicated 8K candidates. These use `compx-page-config`, expose shared DPI, polling, stage, LOD, debounce, Motion Sync, angle snapping, angle tuning and sleep controls in the runtime state, and retain `hardwareVerified:false` and `identityVerified:false`. A successful matching read enables `experimental-device` controls; writes require explicit confirmation and independent readback. This is implemented and simulated support, not a new physical-device verification claim.

## Sources acquired for this implementation

Six official files were downloaded again at **17:09:53–17:09:55 UTC**. All six match the earlier acquired bytes. The fresh files and retrieval manifest are in `.mouselab-local/protocol-extraction-20260908/compx-write-refresh/`; no vendor JavaScript or installer was executed. The old acquisition run was not modified.

| ID | Official source | SHA-256 |
|---|---|---|
| L | [Aurora protocol bundle](https://www.lamzu.net/static/js/index-93e057a1.js) | `5d8b1b793c0f734ae82a1f1d1045ec875bb11e0f4dd18353e4e501294df3ac21` |
| LU | [Aurora settings UI](https://www.lamzu.net/static/js/index-bcd8cc15.js) | `72374adedeee4f50795a59a4157540894a99f04f0c3485a1323a88fdc24b5577` |
| LM | [Aurora model declarations](https://www.lamzu.net/Config/env-models.json) | `4ff9fafef545256077b21506f80f50510b48be7f237ab25b08e4410ace2f31ad` |
| W | [WLMOUSE protocol bundle](https://gm.wlmouse.gg/static/js/index-BhCidSvN.js) | `6b1d32de072bb9edd20f564330ccf501d56593379cbbf71334f111723c21a315` |
| WU | [WLMOUSE settings UI](https://gm.wlmouse.gg/static/js/index-1Ml30T8K.js) | `6dc1f6ef35df574b23e7ce07634440419b38d75b18430d5ea7d6ffb163cd4c8a` |
| WM | [WLMOUSE model declarations](https://gm.wlmouse.gg/Config/env-models.json) | `e2bb98a9108b0a1a2cbbb6e52a1422ef108d93f5d53fb0621937811b0a9b196f` |

[The independent evidence record](../../research/artifacts/compx-write-support.json) contains retrieval URLs, hashes, 82 byte-range locators and the selected 21 model rows. Offsets are zero-based UTF-8 byte offsets in these exact files. New runtime code was written from these protocol facts, without copying the vendor implementation or an unlicensed upstream driver. The earlier [read-only audit](lamzu-wlmouse-protocol-audit.md) remains a historical checkpoint.

## Candidate and transport scope

The shared data source is [`compx-candidates.ts`](../../lib/protocols/compx-candidates.ts). Every setting command uses **target 2**, profile **1–3**, minimum DPI **50**, step **50**. Model/transport limits come from the official declarations and UI; they are not measured sensor capabilities. Unknown profiles, out-of-range table values, excessive returned stage counts or a rate outside the declared transport list keep the configuration read-only.

| LAMZU model | USB identity | Connection | DPI maximum / stages | Polling options (Hz) |
|---|---|---|---|---|
| Maya X | `373e:001c` | Wired | 30000 / 5 | 125, 250, 500, 1000 |
| Maya X | `373e:001d` | 1K receiver | 30000 / 5 | 125, 250, 500, 1000 |
| Maya X | `373e:001e` | 8K receiver | 30000 / 5 | 500, 1000, 2000, 4000, 8000 |
| INCA 8K | `37b0:0009` | Wired | 30000 / 5 | 125, 250, 500, 1000 |
| INCA 8K | `37b0:0010` | 8K receiver | 30000 / 5 | 500, 1000, 2000, 4000, 8000 |

The complete classic Aurora runtime mapping follows. Unless shown otherwise the VID is `37b0`. Wired and 1K rates are 125/250/500/1000 Hz; 8K rates are 500/1000/2000/4000/8000 Hz. All use maximum 30000 DPI (26000 when the device reports sensor 3395), five stages, profile 1–3 and the same DPI/table and polling session methods.

| Model | Wired PID | 1K PID | 8K PID |
|---|---|---|---|
| Maya X | `373e:001c` | `373e:001d` | `373e:001e` |
| TACHI | `0005` | `000b` | `000c` |
| INCA 8K | `0009` | `000f` | `0010` |
| Maya | `0011` | `0013` | `0015` |
| PARO | `0007` | `000d` | `000e` |
| THORN | `0017` | `0019` | `001b` |
| THORN V2 | `0021` | — | `0023` |
| Tachi Lite | `001c` | — | `001e` |
| MayaX V2 | `001f` | — | `373e:0016` |
| Atlantis OG Champion | `0025` | — | `0027` |
| Atlantis Mini | `0028` | `002b` | `002a` |

These identities are transcribed from LM rows 1–9, 11 and 12. The pinned L bundle chooses the common `dm` page helper for these models and the separate `Fde` EEPROM helper for VID `3554` (C037, byte range `[1652236,1652366)`). Its model resolver compares both wired PID and VID (C038, `[1648645,1649035)`). Existing C002–C005 establish the common setters. The runtime records each receiver's expected mouse VID/PID directly, including MayaX V2's cross-VID receiver, without searching by display name. Controls publish `dpi.axes:'xy'` so the shared UI can describe linked axes without brand-specific dispatch.

This extension excludes generic Aurora receivers `37b0:0001`/`0003` and the `00ff` placeholder, even though THORN V2 lists `0003` as its 1K PID. The source also uses that identity for other models. Newer 54H20/LM20 variants require sensor-dependent DPI capability queries: LU C040 `[815322,815752)` changes the 3955 step to 1 and its maximum to 40000 or 50000. Those variants and VID `3554` Atlantis are not admitted by the fixed classic page configuration.

All following WLMOUSE identities use VID `36a7` and at most six returned DPI stages. Dedicated receiver options are 125, 250, 500, 1000, 2000, 4000 and 8000 Hz. Wired options stop at 1000 Hz except BEAST G, whose model declaration also includes 2000, 4000 and 8000 Hz.

| WLMOUSE model | Wired PID | Dedicated 8K PID | DPI maximum |
|---|---|---|---|
| BEAST MIAO | `a867` | `a866` | 30000 |
| STRIDER | `a873` | `a872` | 30000 |
| YING | `a875` | `a874` | 30000 |
| SWORD X | `a879` | `a878` | 30000 |
| BEAST MINI | `a886` | `a885` | 26000 |
| BEAST MINI PRO | `a869` | `a868` | 30000 |
| BEAST MAX | `a881` | `a880` | 30000 |
| BEAST X | `a884` | `a883` | 26000 |
| BEAST X PRO | `a871` | `a870` | 30000 |
| BEAST G | `a861` | `a860` | 30000 |

Shared 1K identities `36a7:a882` and `373e:0065`, shared HUAN receiver `a863`, HUAN / HUAN M's special DPI path, unlisted USB IDs and bootloaders are excluded. The old `3554` 16-byte EEPROM dialect is not part of this adapter. KO-ONE keeps its own registry priority and its already validated runtime; direct legacy `compx-session` access to KO-ONE remains read-only.

Matching still requires a unique 64-byte vendor Feature report 0 outside any protected generic mouse/keyboard ancestor. INCA and legacy KO-ONE additionally retain their existing `ffff:0000` requirement. The WLMOUSE source specifies feature-report selection, not a captured full descriptor; the structural vendor-channel match is therefore not labeled hardware verified.

## Wire facts and independent implementation

All frames are 64 bytes excluding the WebHID report ID. The report ID passed to `sendFeatureReport` and `receiveFeatureReport` is 0. Requests start with two zero bytes; unused bytes remain zero.

| Operation | Request prefix / payload | Source byte ranges |
|---|---|---|
| Write polling | `00 00 02 02 01 00 pp cc` + zero padding | L `[1407026,1407316)`, W `[1534482,1534772)` |
| Write DPI table | `00 00 02 1a 01 01 pp nn` + `nn` X/Y BE16 pairs + zeros | L `[1418250,1418553)`, W `[1544616,1544942)` |
| Select active stage | `00 00 02 02 01 02 pp ss` + zero padding; `ss` is the 1-based stage | L C041 `[1418869,1419147)`, W C042 `[1545258,1545581)` |
| Edit a stage | Read existing table, replace X/Y of one 1-based stage, retain count and all other returned values | L `[1419411,1420122)`, W `[1546582,1547293)` |
| Receiver mouse identity | `00 00 01 06 00 8b 02` + zeros; response payload bytes 2–3 VID, 4–5 PID | L `[1427532,1427905)`, W `[1555420,1556065)` |

`pp` is the freshly read current profile, `nn` the returned stage count, and `cc` the rate code. The DPI setter's declared length is **26 even when fewer than six stages are present**. Unused encoded slots are zero, as in the official setter; no claim is made about undisclosed values beyond the returned count. Driverless's scalar DPI control sets **both X and Y of the current stage**. It preserves every other returned X/Y pair, count and active-stage selection.

Rate codes are `125→08`, `250→04`, `500→02`, `1000→01`, `2000→20`, `4000→40`, `8000→80` (codes in hex). LU `[748017,748368)` is the new-protocol rate mapping, distinct from the neighboring old-dialect function. WU `[516166,516528)` maps the same codes. Read code `10` hex is normalized to 1000 Hz by the official getters; it is not sent as a new 1000 Hz setting.

The profile selectors at LU byte 738173 and WU byte 476233 expose 1, 2 and 3. Settings use that returned profile directly; no profile-switch command is added. Reads preserve the original KO-ONE R11 profile/index dialect separately.

## Shared stage controls

Every admitted classic LAMZU and WLMOUSE endpoint now exposes the same two methods: `setDpiStage(stage,value)` and `setActiveDpiStage(stage)`. The state supplies `dpi.editableStages` and `activeDpiStage` from the actual returned table count. The universal UI consumes these capabilities; there is no model-specific control component.

Editing an inactive stage changes only that stage's X/Y pair, retains every other pair and the returned count, and leaves the active stage unchanged. Selecting a stage sends only the profile/stage frame above and leaves the full table unchanged; the resulting current X/Y values come from the independently read selected stage. Stages are 1-based and must exist in the latest returned table (at most five LAMZU or six WLMOUSE). These operations do not change the number of stages or switch profiles.

Missing consent, invalid stage/value or unavailable configuration sends no command. Both controls reuse companion identity checking, the fresh full configuration comparison, write envelope validation, independent full readback and post-write receiver identity checking. Ignored writes, changes to a different field, and queued consent for an outdated table cannot publish success.

## Shared advanced controls

The same session now exposes `setLiftOffDistance`, `setDebounce`, `setMotionSync`, `setAngleSnapping`, `setAngleTuning` and `setSleepTimeout` across the 49 classic USB endpoints. Capabilities come from validated reads and model/sensor limits; the existing universal UI renders them without a brand-specific component.

| Control | GET page / command / length | SET page / command / length | Parameters after header | Evidence |
|---|---|---|---|---|
| LAMZU LOD | `01 / 88 / 02` | `01 / 08 / 02` | Profile, encoded LOD | C043–C044 |
| WLMOUSE LOD | `01 / 88 / 03` | `01 / 08 / 03` | Profile, encoded LOD, mode | C056–C057, C074–C075 |
| Debounce | `00 / 88 / 02` | `00 / 08 / 02` | Profile, milliseconds | C045–C046, C058–C059, C069–C070 |
| Motion Sync | `01 / 89 / 02` | `01 / 09 / 02` | Profile, boolean 0/1 | C047–C048, C060–C061 |
| Angle snapping | `01 / 84 / 02` | `01 / 04 / 02` | Profile, boolean 0/1 | C049–C050, C062–C063 |
| Angle tuning | `01 / 94 / 02` | `01 / 14 / 02` | Profile, signed int8 degrees | C051–C052, C064–C065, C071–C072 |
| Sleep | `00 / 87 / 03` | `00 / 07 / 03` | Profile, BE16 seconds | C053–C054, C066–C067, C076–C082 |

Page/command/length values above are hexadecimal; all commands target 2. GET requests put the profile at byte 6 and zero-fill arguments. GET responses must echo the requested profile and have exactly the declared setting payload length. Boolean replies accept only 0 and 1. Sleep and debounce are **page 0**, unlike the page 1 DPI and sensor setters.

LOD encoding is `01=1 mm`, `02=2 mm`, `87=0.7 mm`. WLMOUSE BEAST X/MINI expose only 1 and 2 mm, as their official model rows declare. Other admitted WLMOUSE models declare 0.7, 1 and 2 mm. Its classic UI sends mode 0; an observed nonzero mode is retained in the full snapshot and disables only LOD writes. Other settings preserve that mode. HUAN's modes 3/11 and fine-step LOD remain excluded.

LAMZU's source performs `sensor-model` GET (`target 2 / page 1 / command 8f / length 1`, no profile). Sensor 1 means 3395 and restricts LOD to 1/2 mm and DPI to 26000; sensor 2 means 3950 and permits 0.7/1/2 mm. Sensor 0 keeps the model declaration. Other sensor IDs do not expose the classic LOD setter. Sensor identity remains part of the full settings comparison, so a changed sensor response invalidates a pending edit. C055 and C073 locate these rules.

Both UI sources set debounce to 0–15 ms and angle tuning to −30–30° in integer steps. Unknown returned values preserve their raw setting in snapshots and omit that control. Motion Sync and angle snapping expose booleans.

Sleep uses seconds on the wire and minutes in the shared runtime contract. LAMZU's exact choices are **10 seconds, 30 seconds, 1, 5, 10 and 30 minutes**; its capability carries the discrete minute values `[1/6, 0.5, 1, 5, 10, 30]`. WLMOUSE offers 1–30 minutes and an explicit off choice. Its source disables using `ffff` and enables using 60 seconds. Returned `0000`, `ff00` and `ffff` mean off; their original raw value survives unrelated writes and an unchanged off request. A new off request uses `ffff`. LAMZU recognizes these sentinels but its reviewed UI does not establish a disable/enable workflow, so an off LAMZU snapshot displays off without offering sleep writes. Other controls remain available. A non-listed enabled duration also leaves only sleep unavailable.

Every full snapshot now includes these six settings and LAMZU sensor identity. After reading them, the session reads profile, the complete DPI table, active stage and polling rate again and rejects the snapshot if those bookends differ. Every setter—including DPI and polling—compares the resulting snapshot before and after the write, along with firmware. A receiver identity read is repeated immediately before submission as well as before preflight and after readback. These sequential reads detect changes that cross the compared observations; the protocol does not provide an atomic snapshot or transaction. No automatic retry or restoration follows an ambiguous write.

## Write verification and failure behavior

1. Missing confirmation, missing readable configuration or an invalid requested value sends no command.
2. For receiver writes, query the associated mouse VID/PID and require the model's declared wired identity. Both VID and PID must match the candidate's explicit companion mouse declaration. Aurora's historical alias `37b0:001c` → `373e:001c` (L byte 1652762) is rejected because the same pinned model declarations assign `37b0:001c` to Tachi Lite. No PID-only or receiver-USB fallback is allowed.
3. Take a fresh full snapshot. After its advanced-setting reads, GET profile, the complete returned DPI table, active stage and rate again and reject differing bookends. Then compare the snapshot's full firmware payload, profile, table, active stage, rate and advanced settings with the displayed snapshot. Battery and charging may change naturally. These sequential GETs detect observed drift but do not make the device read atomic.
4. Send exactly one setting command. Require an exact 64-byte response and status A1 at byte 0. Treat every other response byte as opaque. The pinned LAMZU `retrySetGet` anchor is at raw UTF-8 byte 1429914 and the WLMOUSE anchor is at byte 1557356; both helpers branch only on the status byte (A1 or the vendor's alternate `02` terminal value), rather than correlating the response with the request. `SetDPIStageColors` (L byte 1421874, W byte 1549023) and `setRippleControl` (L byte 1416582, W byte 1542948) call that helper and do not inspect returned header or payload bytes. Driverless accepts only A1 as success; the 64-byte requirement comes from the admitted Feature-report transport shape. No reserved, target, length, page, command or payload echo contract is established.
5. Independently take the same full, bookended snapshot again. For receivers, recheck the associated mouse identity. Report success only if the full configuration equals the expected single-setting change. A successful transport/ACK alone never updates the UI as a successful write.

A0 permits at most eight GET attempts without resending. A2, A3, unknown statuses, malformed replies, timeout, unplug and cancellation terminate the session. An ambiguous result does not trigger a retry or automatic restore: the device may already have applied the setting, so the error asks for reconnection and a fresh read. Queued writes cannot reuse confirmation for settings changed by a preceding write. Disconnect resolves only after a pending open has settled, the HID handle is closed and ownership is released. A rejected or timed-out close retains ownership and the same underlying pending close is reused by a later explicit disconnect rather than duplicated. A late open still triggers that single cleanup attempt. The runtime therefore must keep the failed session reference available and surface the close error until cleanup succeeds; no automatic unbounded retry is performed.

Source delays are retained separately from I/O timeouts: LAMZU common delay 15 ms, WLMOUSE 30 ms, firmware 100 / 200 ms respectively, battery and table reads 100 ms, with a common delay after table and active-stage reads. Cancellation interrupts those waits.

## Validation

Targeted `node --test` coverage checks status-only opaque A1 acceptance, exact 64-byte framing, A0 GET polling, rejection of all other statuses, one-SET behavior, independent full GET success, and ignored-write failure. The wider suite also covers the existing read-only/R11 regressions, exact new frames, all 49 candidate identities, transport limits, changes to other stages/profile/firmware, mid-snapshot inactive-stage drift, rejected and timed-out close ownership, pending-open cleanup, cancellation/timeout, queued writes, and receiver identity changes. Every one of the 49 candidates connects through the shared session and applies all ten shared controls in independent synthetic device storage: DPI, polling, stage edits, stage selection and the six advanced settings. The stage test uses each model's full declared stage count and rotates through profiles 1–3, verifies inactive edits preserve the active stage, and verifies selection preserves asymmetric X/Y values. Tests also reject cross-VID companion identities and the Maya X / Tachi Lite alias collision. Synthetic devices implement storage changes independently from the runtime codec. Advanced tests cover exact page-0/page-1 frames, LOD mode preservation, sensor limits, sleep units and sentinels, boolean rejection, stale invocation, unrelated mutations and ignored writes. No LAMZU or WLMOUSE hardware was accessed for these tests, and power-cycle persistence remains unmeasured.

The new code must be routed before generic read-only fallbacks using `compx-page-config`; the separate KO-ONE routes remain first. Catalog integration consumes `COMPX_CONFIG_CANDIDATES` and marks these entries experimental with `hardwareVerified:false`.
