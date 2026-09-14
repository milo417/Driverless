# G-Wolves HTX Ultra wired experimental writes

Only `33e4:5618` is admitted. The adapter implements actual device reads, DPI changes to any enabled stored stage (both axes), and polling-rate changes. The actual active stage is displayed from its independently read scalar; editing another stage does not select it. It is `experimental-device`, with `hardwareVerified:false` and `identityVerified:false`: this project has performed source review and synthetic tests, not physical-device I/O. No pairing, firmware, reset, macros, stage selection/count, sensor-mode, or arbitrary EEPROM write API is exposed.

## Evidence

The implementation was written independently from protocol facts in the manufacturer's public assets and published packet captures. OpenMouse implementation code was inspected for comparison but not copied or executed. Manufacturer JavaScript was fetched and read as text, not run.

| Source | Evidence |
| --- | --- |
| [Official G-Wolves web driver](https://www.mouse.fit/) | On 2026-09-08, referenced `static/js/index-BvT4fMO1.js` |
| [Official driver bundle](https://www.mouse.fit/static/js/index-BvT4fMO1.js) | 1,828,413 bytes; SHA-256 `1af622fa1fb4d7efdbeb445c9f4dc247565fd8f4842c7b139679bf53065aa7f3` |
| [Official model catalog](https://www.mouse.fit/Config/env-models.json) | SHA-256 `b49278c4f1806ea79226188f1245a458daeac1ea86dc30a635f7d384ef8155d7`; wired `5618` is HTXU, MID `05`, `JM_056_3950` |
| [Original protocol contribution, PR 31](https://github.com/OpenMouse-Project/mouse-protocol/pull/31) | Author reports live official-driver capture and independent hidapitester verification for wired `5618` and receiver `3854` |
| [PR 31 packet-capture notes](https://github.com/user-attachments/files/31278573/PROTOCOL-NOTES.md) | Contains actual 1600/1650 DPI packets and all seven polling encodings |

The attached notes contain a superseded initial hypothesis about Feature report 0. Their later hardware-capture section explicitly corrects this to Output report 8 and Input report 8. The implementation uses that corrected transport. Likewise the early notes label scalar byte `85` uncertain; the actual `00 55` pair is value zero plus its checksum, independently confirmed by the official EEPROM getter. The adapter does not treat 85 as an active stage.

Locations in the official bundle below are zero-based Unicode character positions in the decoded UTF-8 text, not byte offsets. The bundle is pinned by the SHA above.

| Location | Protocol fact |
| --- | --- |
| Around 1,425,245, `get_Crc` / `writeFile` | Checksum target 85; Output report 8, 16 bytes excluding ID |
| Around 1,431,284, `readMouseFlash` | EEPROM read opcode 8, address high/low at bytes 2/3, length byte 4, returned data byte 5 |
| Around 1,442,290, `getDPIStageInfo` | Four-byte PAW3950 stages, X/Y high bits in flags; separate six-byte PAW3955 layout |
| Following that getter, `Set_Device_Eeprom_Array` / `Set_MS_DPIValue_XY` | Write opcode 7; chunks up to 10; XY stage encoding and per-record checksum |
| Around 1,444,476, `getActiveDPI` | Reads `CurrentDPI` address 4 and converts stored zero-based stage to UI one-based stage |
| Around 1,460,744, constructor | PAW3950 path defaults to DPI step 50 and command spacing 20 ms |

## Descriptor and identity boundary

A supported device must have the exact wired VID/PID and one top-level vendor collection on usage page `FF02`, with one Input report 8 and one Output report 8, each exactly 16 payload bytes. Duplicate report IDs on other top-level collections, wrong lengths/directions, or nested collections are rejected. No exact usage value was established in the source evidence, so the usage must be a valid unsigned 16-bit value but is not matched to an invented constant. Nested shapes remain outside the initial reviewed descriptor boundary.

`33e4:3854` is deliberately excluded even though the upstream contribution reports an HTX Ultra paired to it. The current official catalog uses that receiver PID for ten entries, including HTXU PAW3950 (`5618`, MID 05) and HTXU PAW3955 (`5619`, MID 07), Lycan, HTS Plus, Fenrir Pro, HTX Mini, WARG and HTS Plus Pro. PAW3955 uses a different six-byte DPI table. A receiver descriptor cannot identify its paired sensor/model; a reviewed runtime MID/identity query is required before enabling this path. No receiver is added as a working adapter candidate.

## Wire facts

WebHID sends `sendReport(8, payload)` and receives `inputreport` ID 8 with a 16-byte payload. Payload byte 0 is opcode 8 for reads or 7 for writes, byte 1 is zero status/reserved, bytes 2–3 contain the big-endian address, byte 4 is data length, and bytes 5 onward contain data. Byte 15 makes `report ID + all payload bytes` equal `0x55` modulo 256. Reads are restricted to the reviewed 44-byte profile region; writes can only target the polling scalar or one enabled stage's four-byte DPI record. Public stage numbers are one-based and must be inside the independently read count; scalar `setDpi` continues to target the actual active stage.

| Profile field | Address | Representation |
| --- | --- | --- |
| Polling rate | 0 | Value and checksum pair |
| Enabled stage count | 2 | Value and checksum pair; 1–7 admitted, matching official model limit |
| Active stage | 4 | Zero-based value and checksum; must be below count |
| DPI stages | `12 + 4*i` | X low, Y low, flags, checksum |

Every scalar pair sums to `0x55` modulo 256. DPI records also sum to `0x55`. Flags bits 2–3 are the two high X bits and bits 6–7 are the high Y bits; decoded axis DPI is `(encoded + 1) * 50`. Other flag bits represent unreviewed modes/scaling and cause rejection. Both axes are decoded independently; split-axis readings are never collapsed into fabricated Y values. A DPI write sets both axes of the selected record to the requested value, while preserving every byte outside that stage, including the count and active-stage scalar. The same source-reviewed per-record writer supplies inactive-stage edits; no new command or address family is introduced.

The initial write range is 50–26000 by 50. The current official catalog advertises 32000 for the wired model, but the broader range was not needed for the initial upstream capture-backed scope and is not enabled. A current setting outside the reviewed range fails rather than being clamped or replaced with 800 DPI.

Polling codes for 125/250/500/1000/2000/4000/8000 Hz are respectively 8/4/2/1/16/32/64. Every code was documented in the original capture notes and the wired 5618 model catalog advertises all seven rates. The offered rate list is constrained by that model-specific source evidence; it is not a runtime capability discovery. Unknown codes and invalid checksums fail instead of becoming 1000 Hz.

## Transaction behavior

Every read requires explicit experimental-read consent. Writes require per-operation consent and capture the displayed raw profile before entering the serial queue. An edit queued against an old display is rejected if another edit or refresh changes that snapshot.

The session takes two matching fresh 44-byte reads, checks they match the displayed snapshot, prepares the minimal write, and skips a no-op. A write response must have exactly 16 bytes, opcode 7, success status and a valid packet checksum. The published 1650 DPI capture echoes the complete SET packet, but this does not establish a universal echo contract. The official generic SET waiter (`retrySetGetWithDelayCompx`, character 1,426,870) checks only length and opcode, so SET acknowledgement address, data length and data are not required to echo the request. GET replies still require exact requested address and data length. Two subsequent full profile reads must agree and equal the expected profile, including every unrelated byte. State is published only then. The original 20 ms command spacing is retained.

There is one owner per HIDDevice object. Opening, sending and awaiting replies are bounded, including a send promise that hangs after an early reply. Cancellation, unplug, descriptor mutation, invalid replies and timeouts close only the owned handle and reject queued work. Unrelated report IDs, devices and opcodes cannot settle the current request; GET replies also require the requested address/length tuple. SET acknowledgements are status responses, not proof of the changed value.

The protocol has no transaction nonce. A stale reply with an identical command/address cannot be cryptographically distinguished from a new reply. Serial requests, fresh paired snapshots, strict GET address/length validation and readback reduce this ambiguity but do not constitute hardware verification or guarantee persistence across unplug/reboot.

## Tests

`node --test tests/hid-gwolves.test.mjs` covers published packet vectors, strict range/framing/scalar validation, X/Y high bits, all polling codes, descriptor exclusions including the shared receiver, consent, active-stage targeting, unrelated-byte preservation, no-op, stale display/queue protection, echoing and non-echoing acknowledgements, acknowledgement and readback failures, notifications, timeout, unplug, ownership, descriptor mutation and hung sends. The stage extension checks every address in a seven-stage table, shared-control dispatch to inactive stages, preservation of active DPI/count/other bytes, missing or invalid indices, no-op edits, stale active selection, ignored writes and corruption of another stage. All HID devices in the suite are synthetic.
