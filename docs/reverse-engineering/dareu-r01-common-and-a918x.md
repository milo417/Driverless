# Dareu R01: common logical buttons and A918 desktop read requests

## Delivery boundary

This is a partial, experimental, unregistered delivery. It contains a common logical button codec, a synthetic-only read session, and an independent A918 desktop 3.0 outgoing read-request codec. No hardware transport, matcher, device registration, firmware compatibility range, persistent write, or input-report admission is supplied.

The working project is `agent:device-d55e0752ba3c4726:driverless-4accce21`; the independently created workflow session is `wc_sess_75208a2af5f84946a326a45cb43c5fa4`. All paths below are relative to `/Users/milo/Projects/Repos/Driverless` unless stated otherwise. The delivery directory is `output/reviews/brand-parallel-20260912/pro/dareu/`.

## Source accounting

The acquisition entry is `output/reviews/brand-acquisition-20260912/dareu/SOURCES.json`, whose observed SHA256 matches `cac02a3a3457349e33bd8b0eed4378c4d17cc99daa2b2d8d6b37e6b103cacac3`. The existing acquisition handoff reports 11 desktop settings packages and one All-in-one web application. Its 168 PID entries and 165 acquired model JSON files are inventory facts: 61 mouse definitions, 82 keyboard definitions, and 22 receiver definitions. They do not establish device support. None of these aggregate counts was reproduced as a new general original-file verification in this session.

The original acquisition tree stayed read-only. No new network acquisition was made. A general source-inventory and web method-derivation request was refused; its exact targets and component operations stay closed. Per-method web byte/UTF-16 offsets were consequently not produced. The three web files below had already been successfully read in full before that refusal. Their line-1 observations and exact symbol names are the available web evidence.

## Common web evidence

All three files are under `.mouselab-local/brand-acquisition-20260912/dareu/web/` and contain minified source on line 1.

| Saved file | SHA256 | Official URL |
| --- | --- | --- |
| `driver-allinone__js__mouse.js-q473` | `a765c4cf9124c0d56a8e85ee439ff3c251b0fba787529411ea4586d36afc8c34` | `https://driver.dareu.com/allinone/js/mouse.js?v=1.3.24` |
| `driver-allinone__js__device.js-q473` | `9391808ff8f041e7f937e5722b98952fb23dbfdac097fb61a15df6dfb156f242` | `https://driver.dareu.com/allinone/js/device.js?v=1.3.24` |
| `driver-allinone__js__queue.js-q473` | `ebbfd5343df90d6778d314ececf68c3943d971c2ac39cb07772afb2f34764d8c` | `https://driver.dareu.com/allinone/js/queue.js?v=1.3.24` |

`MOUSE_BUTTON_ITEM_DATA` supplies five-byte logical argument arrays. The ordinary mouse-button values are left 1, right 2, middle 3, backward 4, and forward 5. `DeviceBase.GetFunctionText` agrees with these values for `FUNCTION_INDEX.MouseButton = 1`. A zero function and zero argument array describe the disabled logical form. Other functions and nonzero tail bytes remain opaque in the new codec.

The wheel definitions conflict: `mouse.js` assigns 255 to scroll-up, while `DeviceBase.GetFunctionText` presents 255 as down. No wheel direction codec or wheel editing is implemented.

The observed common call relationship is:

`MouseBase.GetKeysFunction` → the actual defined key list → `GetButtonAssign(ProfileId, keyId, 0, response)` and layer 1 → response fields `FunctionId` and `FunctonData` → local key arrays.

The misspelling `FunctonData` is preserved at the logical API boundary. `MouseBase.SetButtonAssign` copies requested function/data into local arrays after a successful lower-level result. That cache update cannot establish a device save. The standalone queue has enqueue/dequeue operations and supplies no wire response identifier.

`DeviceBase.CreateHidDevice` distinguishes Type 0 mice, Type 1 keyboards, and Type 2 receivers, and routes by `FwType` as well. The observed common constructors include separate Tg and Jm branches. Those branch names, constructor report defaults, and directory labels do not establish interchangeable protocols. The underlying saved Tg/Jm method extraction is part of the refused web derivation and is not resumed here.

## Common implementation

`research/protocols/dareu-common-codec.ts` validates and copies dense five-byte logical records. It recognizes canonical ordinary mouse assignments and disabled records, preserves opaque records byte-for-byte, freezes returned state, and allows a pure-memory preview that changes only an already canonical mouse-button code. It creates no HID report.

`research/protocols/dareu-common-session.ts` accepts only a transport explicitly marked `synthetic-only`. Its identity tuple, object-tag request correlation, local revision, connection epoch, host timeout, and host freshness limit belong to the synthetic contract. None is presented as an observed wire field or firmware compatibility test.

A capture reads the complete explicitly selected logical button table twice. Each round brackets all selected keys and both layers with identity and active-profile reads. Both images must match. Snapshot identity is private to the owning session; copied, cross-instance, expired, and superseded snapshots are rejected. A remap preview first repeats the complete read and baseline comparison. The returned snapshot retains the stored old value, while the separate preview contains the proposed memory value. `write()` always fails locally.

Unknown bytes in unrelated selected rows participate in the complete comparison. Concurrent reads fail with `BUSY`. Timeout or closure prevents publication, retains a pending-read count until the outstanding promise settles, and prevents exact transport-object reuse. Late responses cannot advance the closed session. These protections cover a synthetic explicit table, with no claim to cover every physical device setting or unobserved changes between probes.

## Independent A918X desktop source chain

The official acquired package URL is `https://dareu.com/cdn/shop/files/DAREU_A918X_driver_Setup_v3.0.rar?v=413452759396944690`, linked from the saved desktop driver acquisition. The saved original is `.mouselab-local/brand-acquisition-20260912/dareu/desktop/DAREU_A918X_driver_Setup_v3.0.rar`. Its manifest SHA256 is `14ee3d721821be3cc3333236bf065fae771bf5d5ecacaf45fe37f22c758df26d`; a new outer-file rehash was not performed.

This independent archive was listed and its single regular member was selected after path validation. The member was streamed into the fixed `desktop-a918x/` delivery directory. Inno Setup listing and selective static extraction then produced only the three requested application components. No original executable or DLL was run, installed, imported, or evaluated.

| Archive member or extracted component | Bytes | SHA256 | Observed software version |
| --- | ---: | --- | --- |
| `A918_Setup_v3.0.exe` | 1593907 | `5d567724d2840265ebaebdc2d1e682c5dc64be8bee0486b07f145f0407582665` | Installer/member label 3.0 |
| `app/OemDrv.exe` | 2125312 | `134ece80de052b9f8afa6a4c504adcd80e077f1fa46aa6b7402bf7052b5c650e` | PE FileVersion/ProductVersion 3,0,0,0 |
| `app/Lowerdev.dll` | 57856 | `7c90f4476766512e22fff6df35197f5ec5b1f52233bdaa4683fbae8dcc33250d` | PE FileVersion/ProductVersion 1,8,0,0 |
| `app/Cfg.ini` | 2094 | `be223767d8e5f15311f4c7ef4238e5360985cadf2d42821acc8601227a616bda` | Configuration file |

The extracted component paths are `desktop-a918x/components/app/…`. `OUTER_RESULT.json`, `INNO_LIST_RESULT.json`, `EXTRACT_RESULT.json`, and `COMPONENT_SURFACE.json` retain the actual commands, cwd, exits, member selection, hashes, exports, imports, and version observations.

The outer package says A918X; its installer, title, and body say A918. `Cfg.ini` contains `VID=0x260D`, `PID=0`, `PID2=0x1023`, sensor alternatives 3335/3325, and `Appdir=JM01`. These are configuration and label observations. The A918/A918X binding, actual firmware range, receiver role, and model compatibility remain unresolved. The desktop four-byte key defaults are kept separate from the web common five-byte logical arguments. The `JM01` directory label does not establish equivalence to the web Jm family.

## Native ordinary read evidence

Static PE parsing and x86 disassembly used only the extracted A918 application components. `OemDrv.exe` has image base `0x400000`; `Lowerdev.dll` has image base `0x10000000`. The JSON range records store exact original component hashes, original file offsets, RVA bounds, derived text paths, and derived hashes.

| Evidence anchor | Observed relationship |
| --- | --- |
| OemDrv VA `0x440740`, bindings at `0x440761` through `0x4407af` | Loads `Lowerdev.dll`; resolves `OpenHidDevice`, `SetFeature`, `GetFeature`, `GetInputReport`, and `GetVersionNumber` into distinct object slots. |
| Lowerdev VA `0x100014f0` and thunk `0x10001682` | `SetFeature` forwards to IAT `0x1000b020`, `HidD_SetFeature`. |
| Lowerdev VA `0x10001510` and thunk `0x10001688` | `GetFeature` forwards to IAT `0x1000b024`, `HidD_GetFeature`. The existence of this export does not prove the application uses it for configuration responses. |
| OemDrv VA `0x440300` and `0x440310` | Descriptor-filter callbacks compare a report byte length to `0x11`. |
| OemDrv VA `0x441170`, request construction at `0x4411fa` through `0x441207` | ReadEEPROM segment request: command 8, zero reserved byte, high address byte, low address byte, requested count, then zero request data. |
| OemDrv VA `0x4410d0`, cap at `0x4410f5` through `0x4410fc` | The higher-level reader segments operations into at most ten bytes. This is an observed caller cap, with no inferred storage geometry. |
| OemDrv VA `0x441720` | Adds report ID 8 to the request, calculates a checksum, and sends 17 native bytes through the dynamically resolved `SetFeature` slot. |
| OemDrv VA `0x440890` through `0x4408d7` | Request checksum is `0x55 - sum(native bytes 0..15)`, reduced to one byte and stored in native byte 16. |
| OemDrv VA `0x440170`, read at `0x4401e2` | Uses `ReadFile` on the separate input handle with a 17-byte buffer. Byte 0 is prefilled with 9. An actual incoming report-ID contract remains unverified. |
| OemDrv VA `0x43fed0` | Command `0x0a` receives separate event handling; other 16-byte payloads are copied into the response queue. No input checksum validation was established in this reviewed path. |
| OemDrv VA `0x440060`, comparison at `0x440108` | Dequeues and compares the command byte. No address, length, connection-epoch, or request-nonce comparison was established. |
| OemDrv VA `0x441227` through `0x441284` | Read retries inspect command/status. A sent request whose response attempts fail can fall through the exhausted loop into copying data and selecting return value 1. This is a static control-flow observation; the vendor program was never executed. |

The authoritative static derivations are `TRANSPORT_SURFACE.json`, `ORDINARY_WINDOWS.json`, `EXCHANGE_WINDOW.json`, `SEND_QUEUE_RANGES.json`, `READ_HANDLER_RANGES.json`, and `EEPROM_READ_CALLERS.json`. Some broad context windows start or end inside an instruction. Their edge garbage is not evidence. In particular, the old queue window starts at `0x440000` inside an instruction; the separately derived `input-frame-handler.asm.txt` starts at the actual `0x43fed0` entry. The initial `config-read-candidate.asm.txt` edge at `0x441100` is also not a function entry; the reviewed reader entry is `0x441170`.

## A918 outgoing request codec

`research/protocols/dareu-a918x-read-codec.ts` builds and parses only source-backed outgoing read command 8, report 8, with a native length of 17. The report-ID-excluded payload is provided as a detached immutable 16-byte view. The address uses high byte first, requested length is 1 through 10, and the final byte satisfies a native-frame sum of `0x55` modulo 256. Address wrap is rejected as a host safeguard.

The parser rejects other reports, command 7 and every other unsupported command, malformed bytes/length, checksum mismatch, and unexplained nonzero reserved request data. It never normalizes an unexplained variant into a supported one. There is no write constructor, incoming response decoder, EEPROM image assembler, or hardware session. The admission function always throws `NOT_ADMITTED`.

The three fixture requests are synthetic calculations from the source, including observed caller addresses `0x4c`/one byte and `0x54`/ten bytes. Their feature meanings remain unknown. The `0x1234` case exercises encoding only. No fixture is a device capture, and numeric address acceptance does not authorize reading a physical device or identify a supported storage region.

## Validation and remaining gaps

`RUN01/RESULT.json` records 89 passed common logical/synthetic tests and a successful serial TypeScript check of the two common entries. `A918X_RUN01/RESULT.json` records 46 passed outgoing request tests and a successful serial TypeScript check of the A918 codec. The sets ran once each. Exact commands, cwd, UTC times, exits, full TAP stdout/stderr, input snapshots, and before/after input hashes are retained beside each result. There were no failed, skipped, or cancelled tests. No vendor file was executed by either test set.

The 135 passing tests include synthetic identity, malformed logical data, opaque byte preservation, external changes, cross-instance snapshots, concurrency, timeout, late completion, close, ACK/echo envelope rejection, and the actual implemented outgoing A918 report/length/command/checksum boundaries. Incoming native reports, post-SET ACK loss, persistent readback mismatch, firmware compatibility, real HID, browser/UI, and physical mice have zero validation count.

DPI units, polling-rate representation, ordinary complete configuration images, native button layouts, and independently correlated device response semantics remain open. Default DPI arrays in the INI and nominal software versions cannot close those gaps. Shared integration and all write paths remain closed.
