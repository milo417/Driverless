# Pulsar cMouse configuration adapter — 2026-09-09

The `pulsar-cmouse-config` adapter implements the official Bibimbap cMouse output/input report 8 family. It adds a separate session alongside the existing vMouse feature-report-14 adapter and ATK/VGN EEPROM sessions. No device firmware or vendor executable was run. These results are source review plus synthetic tests, with no physical-device verification.

## Primary sources

| Source | SHA-256 |
| --- | --- |
| [Official cMouse application](https://bbb.pulsar.gg/cMouse/js/app.7df3eacb.js) | `bcd4de344d48a5d6358fcfe05b2533d8a926c9f7ff5ee01b72c267d9042a4c94` |
| [Official cMouse configuration, version 1.3.12](https://bbb.pulsar.gg/cMouse/cfg.json) | `dc85f446e4a3450d741c448ea59bc1eaf5cca61ba5f056924af33644053d9e11` |
| [Official sensor ranges](https://bbb.pulsar.gg/cMouse/sensor.json) | `72c4b019ad255c2ca0f5b66599e43df1798b9299d380dc108eff81245185cdb6` |
| [Official driver-route configuration](https://bbb.pulsar.gg/cfg.json) | `42fc71866ac73c11a6ce9fbe948283105cf53a62cb63c133db56299b074648a7` |

[OpenMouse's Pulsar driver at commit afe443c](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/pulsar/pulsar-hid.ts) was used as a cross-check. Its broad VID match and VID-only DPI format selection are insufficient for the current official sensor configurations; this implementation selects the format from the actual CID/MID reply and the official configuration table.

## Discovery and usable controls

The union of current official cMouse routes and its wired/receiver PID arrays contains 62 distinct USB IDs under VID `3710`. They are candidate endpoints, not 62 verified models. The cMouse configuration has 136 distinct CID/MID identities: 102 X1, 14 PAW3950 and 20 PAW3955. All use CID 87; duplicated MID entries resolve in official configuration order. The browser device name is retained because the configuration does not supply a reliable marketing-name mapping.

Matching requires report 8 input and output roles, without a fixed usage-page, firmware-version or exact descriptor-size restriction. Actual 16-byte replies, identity, online state and stable settings establish runtime capabilities. Transport types 0–5 determine wired/receiver mode and 1/2/4/8 kHz limits. The shared `3554:F517` receiver is excluded from this new branch because its format/routing requires separate treatment alongside existing VGN families.

| Control | Read/write layout |
| --- | --- |
| Polling rate | EEPROM 0, checked value/complement pair |
| Enabled-stage count | EEPROM 2, read only |
| Active stage | EEPROM 4, checked zero-based scalar |
| X1 and 3950 stage DPI | EEPROM 12 + 4 × stage, independent X/Y bytes and mode flags |
| 3955 stage DPI | EEPROM 6912 + 6 × stage, separate 16-bit axes and flags |
| Stage RGB colors | EEPROM 44 + 4 × stage, RGB plus checksum |
| Debounce | EEPROM 169, 0–15 ms when a valid pair is observed |
| Motion Sync | EEPROM 171, checked boolean |
| Angle snapping | EEPROM 175, checked boolean |

Current/stored scalar DPI edits preserve an independently configured Y axis; stages whose X and Y are equal keep both axes coupled. Runtime controls expose each stage's actual axis behavior. The official source provides both scalar and independent-axis setters. X1 ranges are 10–10,000 by 10, 10,050–30,000 by 50, and 30,100–32,000 by 100. PAW3950 ranges are 50–30,000 by 50 and 30,100–32,000 by 100. PAW3955 supports 50–42,000 by 1. A generic 50-step four-byte encoder would produce incorrect values for parts of this family.

## Session behavior and limits

The session acquires and releases device control with command 3, identifies the attached mouse with command 1, reads the profile with command 14, and reads settings with command 8. A status-1 profile reply represents a fixed profile; it does not invent a profile number. Missing/invalid optional controls remain absent while the core controls stay usable when their reads are valid.

Every published configuration is based on two consistent complete snapshots, with identity, profile and receiver address checked around each. An edit captures the displayed snapshot when requested, rereads it before command 7, changes one source-defined field, and reads back the entire retained snapshot. Its ACK is insufficient for success. The adapter preserves the other observed bytes, including disabled DPI records and unknown core bytes. It does not retry writes. Timeout, malformed response, unplug, drift or readback mismatch terminates the session. A late successful open is still closed.

This adapter does not yet expose button assignments, macros, stage-count editing, profile switching, sleep, LOD, sensor performance modes, receiver lighting, pairing, reset or firmware updates. Their absence is an implementation boundary; it is not a claim that the devices lack those features.

Validation: `node --test tests/hid-pulsar-cmouse.test.mjs` exercises independent raw vectors and fake HID transport, all three formats, 62 candidate IDs, 136 configured identities, write/readback preservation, stale/queued edits, offline and changed receiver targets, optional unsupported controls, cancellation, timeout and ownership. The legacy Pulsar and EEPROM16 suites remain unchanged.

## Optional raw battery percentage — 2026-10-03

The existing `3710:3414` endpoint now reads optional battery percentage when its fresh handshake identifies CID 87 / MID 1. Current official configuration names this family X2 CrazyLight Mini; that metadata is not physical model verification. Other admitted cMouse endpoints and handshake identities gain no battery probe or limitation from this addition. Existing transport types 0–5 retain their original admission and rate meaning; there is no new type or firmware prerequisite.

The current [cMouse application](https://bbb.pulsar.gg/cMouse/js/app.6842ab2c.js) (SHA-256 `6d509369a761f3b57c8dd9588c17df45dd524e96062dc1a2809dd55449e69cfd`) and [configuration](https://bbb.pulsar.gg/cMouse/cfg.json) (SHA-256 `2be8ae7c0c0373808e55cf3ea1c1b16c29b7532f1d724d2817eb108136880e17`) establish command 04 on output/input report 8 and raw SOC at reply byte 5. The historical September source pins above remain historical evidence; the retired `app.7df3eacb.js` returned 404 during this new review. Exact literal source spans, offsets and hashes are recorded in `research/protocol-extraction/pulsar/cmouse-battery-source-review.json`. Downloaded source was inspected as inert text.

Connect and explicit refresh obtain stable configuration, issue one sixteen-byte GET `04 00 00 00 00 00 00 00 00 00 00 00 00 00 00 49` while online control is held, compare the complete handshake identity again, validate the receiver address on release, then publish. A distinct validated SOC 0–100 appears as `telemetry.batteryPercent`, including zero. Voltage, charging, the simple reply's count byte and reserved bytes impose no additional acceptance gate. The implementation displays the raw field without the vendor's voltage conversion, persistent storage or smoothing timers.

A full request echo is withheld as ambiguous under a conservative local policy; a genuine all-zero successful reply equal to the request is indistinguishable and is also withheld. Unknown 101–255 or the existing optional unsupported status 1 omits the percentage and adds a power limitation after configuration write eligibility is determined. Refresh replaces telemetry and its power issue; it never reuses a previous percentage. Missing input, corruption, failed/unsettled send, cancellation, disconnect or identity/address change retains the existing terminal behavior and prevents publication.

Battery remains outside configuration snapshots, consistency comparisons and write preservation. Writes and no-op edits make no battery query and clear unsampled battery telemetry when publishing their verified settings. Unsupported battery does not turn otherwise usable settings read-only. No new PID, Bridge route, descriptor relaxation, charging display, voltage estimate or periodic poll is introduced.

Validation uses the existing cMouse fake transport and non-listening `ws: false` Vite SSR helper. Targeted checks cover raw boundaries, exact echo, optional unsupported, recovery/clearing, all established transport types, control/identity/release sequencing, malformed and missing replies, early input with rejecting/hanging sends, retirement and late input, and settings writes without battery I/O. Two non-target complete connect/refresh/write/no-op traces match every prior request and state byte with deterministic handshake challenges. No actual browser, physical HID, native Bridge or firmware validation occurred. The protocol has no nonce, so a delayed prior same-command frame can remain ambiguous.
