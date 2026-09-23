# HATOR R01: local ordinary-configuration evidence

## Status and scope

This lane implements offline parsers and copy-on-write codecs for three assigned software families. No device is registered and no HID transport or experimental device session is exported. Device identity, complete GET reconstruction, independent write/readback, persistence, and disconnect behavior remain unverified. A WebCodex workflow session is an execution identity, not a device protocol session.

Workflow session: `wc_sess_1f8f28e26583400d86729806479d744a`.

Project: `agent:device-d55e0752ba3c4726:driverless-4accce21`.

Evidence directory, abbreviated `E` below:
`output/reviews/brand-parallel-20260912/pro/hator-r01/`.

Frozen input: `output/reviews/brand-parallel-20260912/two-hour-195816/requests/hator-r01/SOURCES.json`, SHA256 `b399814c21f273ded4221c23617a16f7e716b01074e41487db914e496be77c9c`.

The seven x86/x64 main applications and four extracted installers were read and checked during this lane. ZIP CRC and Inno extraction outcomes are inherited from the sealed acquisition record, without repeating extraction. No program from a vendor package was executed. All network-looking strings in the evidence are stored source metadata; this lane made no acquisition requests.

## Package and component boundaries

| Package | Application evidence | Result |
| --- | --- | --- |
| Quasar Ultima MouseHUB 1.0.1.2 | x64 SHA `aa4c043b70cb0d099047816036cc60a34c3b6f7aab5953cba013b97a21bf8d80` | Independent package, configuration and native application evidence |
| Quasar standard MouseHUB 1.0.1.2 | x64 SHA `5f9113164862b91df1d05c81298d2b4545e56bdc1e4c8159a80d7b4ae5047e15` | Different installer and executable; duplicate `[Drive8]` retained |
| Pulsar 3 wireless 1.0.1.0 / 2026.03.25 | x64 SHA `3378b9e34228392d2ed43500e26794754bd4bf7ddb1c1ec52b2e089f612d863e` | Independent VID/PID candidate lists, ranges and rate UI evidence |
| Pulsar 3 wired / 20260416_whql | x86 SHA `cefacff742f8ce7ce6d88a46a595b8fcabe0d2a36cca83cbab39915fecb9550f` | Independent Qt4/QML logical-array and profile-file formats |

The first three packages contain the same 145,408-byte x64 `HIDUsb.dll`, SHA256 `abbc0a8175fe91471ae6e082abacd69137ac725f22079104478e6ff0b7a9e6e1`. Its static analysis is reused only by exact hash. The Quasar x86 DLL and wireless x86 DLL differ. Their implementation equivalence has not been established. Application and installer versions remain separate from fixed file-version resources containing `0.0.0.0`.

`E/STATIC_INVENTORY_0_1.json`, `E/STATIC_INVENTORY_2.json` and `E/STATIC_INVENTORY_3.json` preserve size, hash, imports and exports. `E/OFFICIAL_MODEL_ROWS.json` preserves the local official page's package links and labels. It is distribution evidence, with no claim that a row or directory is a supported device.

## MouseHUB/shared x64 logical image

`research/protocols/hator-r01-hub-codec.ts` consumes an already assembled offline image. The minimum inspected span is `0xbb` bytes. The 65,536-byte upper limit is a defensive parser allocation limit. Neither number asserts a HID report length or a complete GET size.

The evidence is the exact shared DLL above:

| Field | Raw image offset | Layout | Primary source |
| --- | --- | --- | --- |
| Report rate | `0x00` | One value byte followed by checksum | `MouseConfigParser`, RVA `0x7060`, file offset `0x6460` |
| Enabled stage count | `0x02` | One value byte followed by checksum | Same parser |
| Current stage | `0x04` | Zero-based value and checksum | Same parser and application setters |
| DPI storage | `0x0c + 4*i`, eight slots | Three payload bytes and checksum | `ProtocolDataParser` and application DPI conversion |
| DPI color storage | `0x2c + 4*i`, eight slots | RGB payload and checksum | `BufferToDPIColor` |
| Button storage | `0x60 + 4*i`, sixteen slots | Opaque three-byte mapping and checksum | `BufferToKeyFunMap`, RVA `0x7450` |
| Other checked scalars | `0x06`, `0x08`, `0x0a`, then odd offsets `0xa9` through `0xb9` | Opaque value and checksum | `MouseConfigParser`; no sleep meaning assigned |

The record checksum is `(0x55 - sum(payload bytes)) & 0xff`. The native checksum routine is RVA `0xf060`. Its second and third arguments identify a start and an end offset, not a start and a length. Raw byte ranges and disassembly are in `E/MOUSEHUB_CONFIG_PARSER.{json,asm}` and `E/MOUSEHUB_UPDATE_CHECKSUM.{json,asm}`.

The native parser installs fallback values before checking some records. This implementation returns raw bytes, validity and issues instead. A bad rate checksum yields an undefined interpreted rate. An unknown but checksummed enum remains visible as an unknown value. A patch refuses to overwrite a target with an invalid source checksum; unrelated invalid records and all reserved bytes remain unchanged.

The read/write call paths and native queued-command evidence are retained in `E/MOUSEHUB_SENSOR_SETTERS.{json,asm}`. Queueing success is insufficient evidence for a hardware acknowledgement or independent readback. No queued command is sent by this implementation.

### Report-rate mapping

The native mappings are `125→8`, `250→4`, `500→2`, `1000→1`, `2000→16`, `4000→32`, `8000→64`. `E/HUB_RATE_DERIVATION.json` traces each package's Qt method name and method index through its jump table to the handler's immediate value. The wireless `SensorRateB` class contains only six rate methods, ending at 4000 Hz. Availability by physical model, firmware and connection has not been established.

### Limited typed DPI conversion

The typed helper supports the verified paired-axis, linear 50-DPI 3950 path only. It requires a range-mode byte of zero, with values from 50 to 30000 in steps of 50. Its source is the Ultima x64 application, helper RVA `0x12660`, with the linear arithmetic near RVA `0x12b03`, plus the DPI record read path. See `E/MOUSEHUB_DPI_RATE_DETAILS.{json,asm}`.

For `n = dpi / 50 - 1`, the three bytes are `[n & 255, n & 255, (n >> 8) * 0x44]`. Examples derived independently from this arithmetic are 400 DPI `07 07 00`, 12850 DPI `00 00 44`, and 30000 DPI `57 57 88`.

The caller must establish the sensor/range mode from evidence. This helper performs no model matching. It must not be selected merely because the shared DLL hash matches. The 3311 piecewise path, mixed 3395/3950 range modes and independent X/Y operation remain opaque. The generic three-byte record functions preserve those representations without interpreting them.

## Package resource parser

`research/protocols/hator-r01-hub-catalog.ts` parses the supplied INI resources, retaining the full lossless document and all repeated sections. Source hashes in its package constants are provenance labels. The function does not hash caller input or authenticate a device; the caller must verify input provenance.

VID and each connection-labelled PID list stay independent. The parser does not create an unproven VID/PID cross-product. `MID`, `CID`, interface and device-number configuration strings remain resource evidence. Wireless PID overlap with USB PID values is retained.

Important resource discrepancies:

* Standard Quasar declares ten resources, repeats `[Drive8]` for MID `18` and `23`, and lacks `[Drive10]`. Both occurrences survive, with explicit warnings.
* Wireless resources declare seven keys while retaining six default `KeyParam` rows. This mismatch is preserved.
* Six enabled-stage limits coexist with eight stored DPI entries. Storage count and active-stage count are separate concepts.
* Wireless `1.ini` and `Config.ini` have different hashes and remain separate fixtures.

Unknown entries and suffixes such as the `Ctrl+A` label are preserved. These strings are never evaluated as commands.

## Pulsar 3 wired logical arrays

`research/protocols/hator-r01-wired-codec.ts` parses the arguments constructed by the current embedded QML before native transport wrapping. It deliberately has no API for treating these arrays as complete HID frames.

`E/WIRED_QRC_INDEX.json` maps every inspected resource to its executable offset, packed hash, compression flags, and extracted hash. QRC registration instructions are recorded in `E/WIRED_QRC_ENTRY.json`. Only static decompression and text analysis were used.

Primary source: `E/WIRED_QRC_0_6_modules_qml_main.qml`, SHA256 `470043cf6e0ea760b8519ad8ba561a90237c5a8f31a4ada5c7975be96d5866ab`.

| Logical field | Offset | Evidence |
| --- | --- | --- |
| P0 rate | `P0[0]` | `o_saveData0`, lines 261–285; codes 8,4,2,1 |
| P0 active stage | `P0[1]` | Same QML function, zero-based UI value |
| Other P0 fields | `P0[2..6]` | Preserved lighting/opaque bytes; logical length seven |
| LOD raw value | `P1[3]` | `o_saveData1`, lines 289–335; exposed without broad enum claims |
| Enabled stage count | `P1[4]` | Same QML function |
| X DPI words | `P1[9 + 2*i]` | Eight little-endian UInt16 values |
| Y DPI words | `P1[25 + 2*i]` | QML duplicates X values into the paired axis |
| Color triplets | `P1[88 + 3*i]` | Eight raw RGB triplets |
| Button quadruples | `P1[128 + 4*i]` | Sixteen opaque four-byte records |

The final button loop writes through index 191. Therefore P1's logical length is 192, even though the earlier zero-initialization loop runs only through index 190. Tests independently assert the final byte and both DPI-axis offsets.

The codec requires existing complete logical arrays, preserves all unmodified bytes, and rejects malformed sizes or unresolved primary state before mutation. It does not reproduce vendor zeroing of unmodeled fields. UInt16 DPI bounds are representation limits; physical model and UI bounds must be applied separately by a future evidence-gated integration.

Native transport evidence contains 9-byte feature I/O as well as longer data operations. `devConfig.ini`'s `reportLength=64` cannot stand in for all report sizes. In addition, the old method named `hid553_01H_SetReportRate` constructs synchronization command `0x80` and ignores the nominal rate argument. Those legacy method names are not used to manufacture a live protocol. See `E/WIRED_ORDINARY_METHOD_MAP.json`, `E/WIRED_HID_CALLS.json` and `E/WIRED_ORDINARY_NATIVE.{json,asm}`.

## Wired local profile files

`research/protocols/hator-r01-wired-profile.ts` handles the supplied `.bin` files as text INI. File `mouse/reportRate` is an index: 0→125, 1→250, 2→500, 3→1000 Hz. The corresponding logical wire values are 8,4,2,1. These spaces are not interchangeable.

`mouse/dpiCount` is the available stage limit. `mouse/currentDpiCount` is the number of enabled stages, as shown by `DpiSetting.qml` lines 20–38 and 363–364. It is not an active-stage index. Eight DPI storage values remain intact when the enabled count changes.

The host and firmware button matrices are distinct 16-by-4 arrays in the source defaults. They are parsed separately. Translating host mappings to firmware mappings is unfinished, so the profile editor does not expose a button mutation. Local profile changes are returned as strings and do not trigger disk writes, profile import, device selection, or persistence.

The current `devConfig.ini` lists candidate PIDs `3909`, `3910`, `3920` under VID `379A`. Older `apConfig.bin` templates additionally contain `04D9:8008` and `379A:3910`. The 3909 template names sensor 3395, while identical 3910/3920 templates name 3327. `E/WIRED_TEMPLATE_COMPARISON.json` records the different hashes. Directory names do not resolve these identity conflicts.

## Failure and preservation contract

All mutation APIs return independent buffers or strings and leave caller inputs untouched even when a later requested change fails. Duplicate changes to the same target fail. Unknown change kinds and extra keys fail. Numeric inputs require safe integer ranges; sparse arrays, floating-point values, string-coerced enums, missing fields, short records and oversized inputs are rejected.

The INI layer preserves BOM, comments, line endings, opaque lines, unknown sections and unused records. Updates require a unique existing section and key, reject newline injection, and never silently select one duplicate.

`HatorFormatError.code` distinguishes `TYPE`, `LENGTH`, `RANGE`, `NUMBER`, `STEP`, `ENUM`, `MODE`, `CHECKSUM`, `STATE`, `FIELD`, `MISSING`, `AMBIGUOUS`, `BASE64`, `IDENTITY`, `FAMILY` and `SYNTAX` as applicable. These errors describe offline data handling. HID error-response decoding, timeouts, cancellation, disconnects and failed persistent writes are not implemented because there is no transport session in this lane.

## Validation and remaining work

The final five-file strict TypeScript check passed with exit 0. The three targeted test files ran once after their construction: 68 passed, comprising 16 source assertions and 52 synthetic/source-derived tests, with zero hardware tests, failures, skipped tests or cancellations. Source assertions inspect bytes, hashes, metadata and stored QML text without executing vendor logic. Synthetic vectors come from independent Python arithmetic and fixed source-derived expectations.

Exact argv, environment versions, start/end times, input hashes, output and exit codes are in `E/VALIDATION_types_2.json` and `E/VALIDATION_tests_1.json` with their paired stdout/stderr logs. The initial TypeScript failure is retained in `E/VALIDATION_types_1.json`. Node was `v22.19.0`, TypeScript `5.9.3`. Passing unchanged checks were not repeated.

Before any device integration, root needs evidence for exact SKU/MID/VID/PID and collection binding, complete GET framing and response validation, native P0/P1 wrapping, independent readback after writes, save semantics and real disconnect/error behavior. Mouse sleep semantics remain unidentified. Keyboard SyncHUB, firmware, pairing, installation, services, anti-recoil and other brand families remain outside this work. Root-only proposals are in `E/INTEGRATION_REQUESTS.md`; missing-source requests are in `E/ACQUISITION_REQUESTS.md`.
