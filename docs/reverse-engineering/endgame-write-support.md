# Endgame Gear experimental configuration

Current extension: [Return 05 model and sensor-tuning expansion](endgame-return05-expansion.md) adds XM2 8K 3367:1966, OP1 8K v2 3367:1978, Purple Frost 3367:1976 and two v2 sensor-tuning groups. The original two-model evidence below remains a historical baseline, including its then-current scope restrictions. Runtime support, current test receipts and remaining limitations are separated in the extension report.

The adapter supports explicit enabled DPI stage edits, polling writes, MotionSync and source-derived LOD for two exact wired identities: `3367:1964` (OP1 8k) and `3367:1980` (XM2 8k v2). OP1 exposes 1/2 mm LOD. XM2 exposes 0.7–1.7 mm in ordinary mode and 1/2 mm in Glass Mode, plus the official Force max Sensor FPS toggle. Evidence is static review of the manufacturer's Windows native executables and synthetic protocol/session tests. There is no physical-device verification, no runtime firmware identity proof, and no claim that other Endgame models share this implementation. Both remain `experimental-device`, `hardwareVerified:false`, `identityVerified:false`.

No firmware updates, pairing, resets, button macros, glass-mode edits, stage-count changes, or active-stage switching are exposed. The response has four stored X/Y stage pairs and an enabled count; a running-stage field was not established. Accordingly there is no `dpi.current` or invented `activeStage`. Each enabled stage has its own control, and editing it explicitly sets both X and Y to the chosen value. All four actual X/Y pairs remain visible in telemetry.

## Original evidence and reproducibility

The original programs were inspected statically, not executed. Manufacturer binaries are local research inputs and are not redistributed. Addresses below are virtual addresses at preferred image base `0x400000`. The XM2 LOD tables and exact address-level findings are also recorded in [the focused source review](../../research/protocol-extraction/endgame/xm2-v2-lod-source-review.json).

| Artifact | Source | SHA-256 |
| --- | --- | --- |
| OP1 8k Configuration Tool V1.12.exe | [Official executable](https://img.endgamegear.com/downloads/Endgame_Gear_OP1_8k_Configuration_Tool_V1.12.exe), [download page](https://endgamegear.com/pages/op1-8k-downloads) | `128478d3df9fba11971972aa8beeb8a80592dc31da04546feca6138737127069` |
| XM2 8k v2 Configuration Tool v1.07.zip | [Official archive](https://img.endgamegear.com/downloads/Endgame_Gear_XM2_8k_v2_Configuration_Tool_v1.07.zip), [download page](https://endgamegear.com/pages/xm2-8k-v2-downloads) | `2d15d5861abc9d67d8383ee57055765ff1925eb9121faca063feb4e6f9ca2320` |
| Extracted XM2 8k v2 Configuration Tool v1.07.exe | Executable inside the archive above | `57b6f1d00eef03b82cf0df1034dac94db2e4e4dd4f4752d15e5a43a9c53f9195` |

Tools: radare2/rabin2 6.1.6, PE metadata inspection, and Capstone disassembly; critical function boundaries were cross-checked in radare2. Both are PE32 native applications, not managed assemblies. The upstream OpenMouse project was used only to cross-check protocol facts; implementation was independently written from the official native flow and no upstream implementation was copied.

## Feature transport

The native APIs include the report ID as their first byte. The WebHID send calls below separate that ID from their payload. OP1 transport is `0x4042d0`/`0x4043a0` (`HidD_SetFeature`/`HidD_GetFeature`, imports `0x5751d4`/`0x5751d0`); XM2 v2 equivalents are `0x403850`/`0x403920`.

| Operation | Native transfer | WebHID payload |
| --- | --- | --- |
| Request configuration | 64 bytes, starts `A1 12` | ID `A1`, 63 bytes, byte 0 `12`, rest zero |
| Receive configuration | 1041 bytes, ID `A0`; status at native byte 1 | ID `A0`, 1040 payload bytes; ready status `01` at payload byte 0 |
| Store configuration | 1041 bytes, starts `A0 11`; 1024-byte body at native offset 16 | ID `A0`, 1040 bytes; opcode `11`, body at offset 15, zero padding |
| Receive store status | 64 bytes, ID `A1`; status at native byte 1 | ID `A1`, 63 payload bytes; status `01` |

OP1 read function `0x404590` builds the request at `0x4045e9`, sends at `0x40461f`, waits 80 ms, receives at `0x404669`, checks status at `0x404672`, and copies 1024 bytes from native offset 16 at `0x40467b–0x404690`. XM2 v2 independently follows the same flow at `0x403b20`, request `0x403b8a`, send `0x403b91`, receive `0x403bdb`, status `0x403be4`, copy `0x403bed–0x403c02`.

OP1 store `0x404bd0` uses packer `0x404d20`, builds the frame at `0x404c68–0x404c93`, and reads A1 status at `0x404cdc`. Caller `0x41248a` initializes a 300 ms store delay and `0x412673` invokes the store. XM2 v2 store `0x404180` uses packer `0x4042d0`, builds at `0x404218`, sends `0x404243`, receives status `0x40428c`; caller `0x413ec1` initializes 300 ms and `0x413f1f` invokes the store. Get wrappers retry busy status `03` with 100 ms waits, up to ten attempts. Other statuses fail. No CRC or response opcode echo was established.

The adapter requires a unique top-level `FF01:0002` channel containing feature IDs A0/A1 of precisely 1040/63 payload bytes, plus the exact VID/PID. These sizes are conservatively inferred from the native transfers, not a captured physical descriptor. A device advertising another shape is rejected; successful physical compatibility remains unverified. The native XM2 selection compares VID at `0x403738`, PID at caller `0x41308c`, and usage/page at `0x403777`.

[WebHID receiveFeatureReport](https://wicg.github.io/webhid/#dom-hiddevice-receivefeaturereport) permits a returned buffer to include the report ID on some operating systems. Decoder accepts only the exact payload length or exactly one additional leading byte equal to the requested ID. It does not guess from status-byte values or accept arbitrary truncation/padding.

## Configuration offsets and controls

All offsets here address the 1024-byte body, not its native header.

| Field | Offset | Interpretation |
| --- | --- | --- |
| Poll divider | 5 | Actual rate `8000 / divider` |
| OP1 LOD | 9 | Codes 1/2 mean 1/2 mm; other codes remain uninterpreted |
| XM2 v2 LOD | 9 | With Glass Mode byte 111 = 0, ordinal 0–10 means 0.7–1.7 mm; with byte 111 = 1, codes 1/2 mean 1/2 mm |
| Motion Sync | 12 | Writable only for current values 0/1; other nonzero values conservatively exclude OP1 8 kHz |
| Enabled stage count | 14 | 1–4 |
| Stage i, zero-based | `35 + 5*i` | split flag, X uint16LE, Y uint16LE |
| XM2 v2 Glass Mode | 111 | Nonzero special mode |
| XM2 v2 Force max Sensor FPS | 113 | Strict 0/1 boolean; other values remain uninterpreted |

OP1 packer stage accesses are at `0x404df7–0x404e80`. Its UI sets enabled count from index plus one at `0x40c25b`; it derives each split flag from X != Y at `0x4125dd`, `0x41260a`, `0x412637`, `0x412664`. XM2 v2 packer `0x4042d0–0x4045dc` independently confirms the same offsets. Its glass-mode mapping is at `0x4045c1–0x4045c5`.

OP1 DPI accepts 50–26000 in increments of 50 (input clamp/round at `0x40dfxx–0x40e0xx`, slider multiplication at `0x40bd3a`, generic range bounds `0x4027ad–0x4027c8`). Its reviewed menu offers 1000/2000/4000/8000 Hz, divider 8/4/2/1 (`0x40f798–0x40f7b3`). Its native 8 kHz path clears Motion Sync (`0x412132–0x412147`). This adapter instead requires Motion Sync already off before an 8 kHz write, preserving that unrelated setting.

XM2 v2 DPI is 10–10000 by 10 and 10050–30000 by 50, confirmed by numeric input helper `0x40e430–0x40e48a` and slider `0x40c320`. Its state includes the exact 1400 allowed values. Its polling menu `0x4115e2–0x41162a` offers 125/250/500/1000/2000/4000/8000 Hz. Motion Sync is preserved at all rates. Polling writes are conservatively disabled in Glass Mode because behavior of that special mode has not been fully reviewed; this is a scope guard, not a verified firmware limitation. DPI stage edits still preserve the glass-mode byte.

### LOD and MotionSync evidence

These additions were independently checked against the same exact executable hashes above using static Capstone 5.0.6 and radare2 6.1.6 disassembly. No binary, firmware or vendor application was executed.

OP1's unpacker reads body byte 9 (`0x5d0ba9`) into configuration structure offset `0x25` at `0x4046f1–0x4046f8`; its packer copies that member back to body byte 9 at `0x404d41–0x404d45`. The LOD combo is resource control `0x400` (dialog binding `0x40b5ac–0x40b5b9`). Its initialization resource includes `1mm`/`2mm` at `0x5ecd36`/`0x5ecd42`; `0x40de75–0x40de96` removes the extra first option when the combo has more than two entries. The selector handler `0x40e340–0x40e397` writes code 1 for index 0 and code 2 for index 1 into the corresponding member at `0x5d0fc5`. The apply path independently repeats that mapping at `0x4124c9–0x4124f7`. Only already-known codes 1/2 expose LOD; special codes such as `0xa7` are preserved and do not enable it.

OP1 MotionSync's checkbox getter produces a strict 0/1 at `0x40f736–0x40f74e`, stored at `0x5d0fc8` (structure offset `0x28`). The unpacker reads body byte 12 at `0x40470f–0x404716`; the packer writes it at `0x404d56–0x404d5a`. Its toggle handler `0x4103d0–0x410475` changes that boolean and excludes 8 kHz from the polling selector when enabled. The adapter hides MotionSync at OP1 8 kHz; changing the polling rate first makes the control available. Enabling it at a lower rate removes 8 kHz from the offered polling choices. No unrelated polling byte is silently changed.

XM2 v2 independently uses body byte 12: unpacker `0x403c8f–0x403c96` maps it to structure offset `0x2a`, packer `0x404306–0x40430a` maps it back. The `Motion Sync` dialog control has ID `0x404` at `0x59dbc4–0x59dbe2`; its checkbox binding to UI member `0x12c` is `0x4118dc–0x4118e9`. The toggle handler `0x411e30–0x411e4a` stores strict 0/1 into `0x57f23a`, the same configuration member. This control remains available at 8 kHz, but is conservatively hidden in Glass Mode. Both models hide MotionSync for raw values other than 0/1 while preserving those bytes during unrelated writes.

XM2 v2's packer copies configuration member `+0x27` to body byte 9 at `0x4042f1–0x4042f5`, and member `+0x2b` to Glass Mode byte 111 at `0x4045c1–0x4045c5`. The dialog tests that Glass Mode member at `0x40eed6`. When it equals 1, the menu contains 1.0/2.0 mm and maps its two indices to stored codes 1/2 at `0x40ec62–0x40ec80`. When it equals 0, the menu contains 0.7 through 1.7 mm at `0x40ef4a–0x40f031`; selection uses ordinals 0–10 at `0x40f033–0x40f0ee`, and the apply path independently writes those ordinals into member `+0x27` at `0x40ec82–0x40ecbe`. A separate selector handler at `0x40fa90–0x40fb34` produces sensor-specific values such as `c2`, `c4`, and `c6`; those are not substituted for the full configuration body's independently established ordinal mapping.

The adapter therefore decodes and writes LOD only when Glass Mode byte 111 is exactly 0 or 1 and byte 9 is a member of that mode's table. Unknown mode or LOD bytes remain hidden and are preserved during unrelated writes. A mode change between display and mutation is rejected by the existing complete-body preflight. LOD writes change only byte 9, retain byte 111 and all other 1023 bytes, and require two complete post-write snapshots to match.

### Force max Sensor FPS evidence

The XM2 v2 full-configuration unpacker copies body byte 113 to structure member `+0x2d` at `0x40415f–0x404166`; packer `0x4045cf–0x4045d3` copies that member back to body byte 113. The dialog resource contains the exact label `Force max Sensor fps` at `0x59dc4c`. Binding function `0x4118c0` binds resource control `0x408` to UI member `+0x300` at `0x411948–0x411955`. Its MFC command-map record at `0x558240–0x55825b` maps the control's click command to handler `0x411ff0`. That handler reads checkbox state from UI handle `+0x320`, normalizes it with `setne`, and writes strict 0/1 to configuration member `0x57f23d` at `0x411ff0–0x412011`. Initialization independently checks whether that same member equals 1 before setting the checkbox at `0x411c1a–0x411c35`.

The adapter exposes this setting only for exact XM2 v2 PID `0x1980` when body byte 113 is already 0 or 1. It changes that byte alone through the existing full A0 configuration transaction, preserves the other 1023 bytes, and requires two independent post-store snapshots to equal the expected body. Unknown values stay hidden and survive unrelated writes. The focused address record is [Force max Sensor FPS source review](../../research/protocol-extraction/endgame/xm2-v2-force-max-sensor-fps-source-review.json).

The advanced setters use the same full-snapshot transaction described below. They change only byte 9, 12 or 113, validate against the displayed capability before I/O, revalidate against fresh reads, and publish only after independent full readback. Tests cover source-derived vectors, exact identities, unknown values, no-ops, invalid input, missing consent, special-mode guards, stale and queued changes, ignored stores, unrelated drift and cancellation.

## Transaction guarantees and validation

Reads require explicit experimental-read consent. Writes require explicit per-operation consent. Every mutation captures a clone of the displayed configuration before queueing, rechecks the published baseline inside the queue, performs two matching fresh configuration reads, requires the entire body to match that invocation-time snapshot, clones the entire body, changes only the requested field(s), stores once, waits for status, then performs two fresh matching reads and compares all 1024 body bytes with the expected result. State is published only after the full comparison succeeds. An unchanged target is a no-op with no store command. External changes or an earlier queued refresh/write replacing the display reject before storing and require a refresh through reconnection. An unstable read, failed status, timeout, disconnect, cancellation, descriptor change, or mismatch closes the owned session and prevents queued traffic. Invalid polling choices already excluded by the displayed Motion Sync or Glass Mode constraints reject before enqueueing with no I/O, leaving the session usable; those constraints are checked again on the fresh configuration. Per-device ownership excludes competing sessions; operations are serialized. Native transfer delays are retained and can be interrupted by cancellation.

`node --test tests/hid-endgame.test.mjs` covers exact descriptor gating, strict framing, body preservation, explicit stage controls, range boundaries, per-model polling limits, consent, store/status/readback order, unstable reads, failed status, mismatches, timeout, unplug, ownership and cancellation. All fixtures are synthetic. Hardware verification must separately establish descriptor compatibility, actual setting application, unplug persistence and firmware-specific behavior before changing the evidence level.
