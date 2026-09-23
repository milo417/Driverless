# Native mouse driver protocol extraction

This batch statically inspected all **18 previously acquired packages from 13 brands**. It adds **26 reviewed facts, including 17 operation facts in three packages**, with original source hashes, extraction lineage, and hashed byte spans. It does **not** claim that all 18 packages have complete protocols or working adapters.

The concrete reusable result is two mouse protocol families. AJAZZ AJ159 PRO uses a PAN1080 class; the current Attack Shark package contains PAN1080 and CH585 mouse classes. They expose similar UI operations but encode different commands. Even macro headers can differ within a family.

## Deliverables

* [index.json](../../research/protocol-extraction/native/index.json): summary, one coverage entry per original package, reviewed facts and source spans.
* [sources.json](../../research/protocol-extraction/native/sources.json): 1,790 original/derived source records and 48 archive inspection attempts.
* [review-spec.json](../../research/protocol-extraction/native/review-spec.json): reviewed semantic descriptions and deterministic source anchors.
* [native-protocol-extract.py](../../scripts/research/native-protocol-extract.py): offline extraction, generation, verification and optional native disassembly verification.
* [native-protocol-extract.test.py](../../research/tests/native-protocol-extract.test.py): six portable regression tests.

There are 1,699 new extraction records: 1,685 Attack Shark JavaScript chunks, one AJAZZ bundle, one Cooler Master inner installer, four HyperX files, and eight SteelSeries files including two ASAR children. These are extraction records, **not 1,699 protocols**. Most chunks are per-model declarations, UI or assets. Six chunks contain substantial macro/option methods; several are keyboard classes and are excluded from the mouse findings.

Vendor bytes remain in the ignored local directory. No vendor executable, JavaScript module, decryption method, installer, updater or hardware command was executed. There are **zero new runtime adapters and zero newly verified hardware models**.

JSON offsets refer to original UTF-8 or binary file bytes, never JavaScript character positions or prettified output. Fixed binary spans must match their expected SHA-256. The ledger traces source chunks through embedded archives, installers and original vendor downloads.

## Configuration commands recovered

| Family | DPI write/read | Single button write | Actual mouse macro upload |
| --- | --- | --- | --- |
| AJAZZ AJ159 PRO / PAN1080 | 54 / d4 | 50 | 16 |
| Attack Shark PAN1080 | 54 / d4 | 50 | 16 |
| Attack Shark current X3PRO / CH585 | 10 / 90 | 00 | 03 |

Command values are hexadecimal bytes before the transport's report-ID prefix.

Both families encode 64-byte DPI buffers with eight X values as little-endian uint16 at bytes 8–23, eight Y values at 24–39, and RGB triplets at 40–63. Their command number and profile/index handling differ. The visible X3PRO catalog has six stages, while its parser reads eight internal entries.

PAN1080 single-button writes use profile at byte 1, matrix index at byte 2 and the four-byte action at 8–11. CH585 instead uses byte 1 for the matrix index. A generic UI can share action representations; its codecs cannot share these packets.

Both inspected PAN1080 macro uploaders use opcode 16 and 56-byte data chunks, but header byte 3 differs:

* AJAZZ stores the **total used macro length** in that one-byte field.
* Current Attack Shark stores **56** for each chunk.

AJAZZ's actual mouse uploader uses FEA_CMD_SET_MACRO_SIMPLE=22 (16 hex). The same class also declares FEA_CMD_SET_MACRO=11 for other paths. Selecting that constant alone would have produced the wrong mouse command.

The current Attack Shark routine counts nonzero chunks and then sends the first N chunks. An interior all-zero chunk can therefore omit later data. This is a static code-path finding, not a hardware reproduction. A new codec must validate lengths and preserve the last occupied chunk.

AJAZZ option0 writes an entire block containing profile, report rate, debounce, lights, sleep and sensor options. A reusable component needs read/modify/write behavior that preserves fields outside the user's edit.

## Transport and automatic identification

Attack Shark chooses its Feature Report ID from the descriptor, prefixes it for native RPC, and removes that prefix on readback. There is no one hardcoded report ID for all devices.

The shared encoder pads short commands to nine bytes. Bit7 puts 255 minus the low byte of the sum of bytes 0–6 into byte 7; Bit8 does the corresponding calculation over bytes 0–7 into byte 8. USB uses Feature transport, 2.4 GHz delegates to a receiver multiplexer, and Bluetooth uses a separate Output path with a 55 prefix.

Internal model query 8f requires a matching response first byte and reads a little-endian uint32 ID at bytes 1–4. The factory uses that ID to select a class. This supports automatic identification **inside this family**, not safe probing of arbitrary unknown mice.

One X3PRO entry has internal ID 3015 and VID/PID 3151:503a and routes to CommonMSCH585. Another X3PRO entry has ID 1660 and 3151:402a with a different factory name. A commercial model label is insufficient as a protocol key.

AJAZZ's JavaScript constructs concrete commands, but its native RPC normalization and the physical report descriptor remain to be checked for an independent WebHID implementation.

## Native, .NET and ASAR inspection

SteelSeries GG was unpacked beyond the earlier large-file segment scan. Selected files include Engine, HIDDLL/SSEdevice, managed DeviceIO assemblies and app.asar. ASAR header/child bounds were checked; package metadata and the device-configuration entry script were extracted.

Two x86-64 HIDDLL call chains were resolved through export stubs, wrappers and import thunks:

| Export VA | Wrapper VA | Import thunk VA | Imported API |
| --- | --- | --- | --- |
| HT_SetFeature at 620023d0 | 620013b0 | 62152cf2 | HidD_SetFeature |
| HT_GetFeature at 620023e0 | 620013e0 | 62152cf8 | HidD_GetFeature |

These are actual native call chains, not just string hits. They establish a Feature transport wrapper but no fixed report ID or mouse-specific opcode. The optional check reconstructs each chain from PE exports, x86-64 instructions and the import table.

HyperX NGENUITY 3 contains a managed app and a separate native communication hub. Metadata exposes SetDPISettingsToServer; the hub exports HIDAPI Feature functions. The app method listing completed, while Mono aborted inspecting NGENUITY.Common.dll. These remain **structural findings**, not mouse packet definitions. Managed dependency resolution and service-side command construction remain work.

Two Glorious RF operation summaries recheck the existing IL audit's packet/status spans against current bytes. They retain evidenceOrigin=prior-il-audit-reverified and are not presented as newly decompiled methods. The pairing utility does not provide ordinary DPI/button/macro configuration; no pairing operation is enabled.

## Complete package coverage

| Package | Result | Remaining work |
| --- | --- | --- |
| AJAZZ AJ159 PRO | Mouse route, DPI, option0, buttons and macros | Native normalization, descriptor and physical readback |
| Attack Shark X3 PRO | CH585/PAN1080 routes and operations | Per-device adapter and physical captures |
| Cooler Master MasterPlus 1.9.6 | 366 MB inner installer extracted | Installed device module still packed |
| Endgame OP1 8k 1.12 | Original hash reconfirms prior native identity audit | Complete settings-command paths |
| Endgame XM2 8k v2 1.07 | Inner hash reconfirms prior native identity audit | Generation-specific settings protocol |
| Glorious Model O 1.0.9 | ZIP and inner installer inspected | Legacy wired installed payload still packed |
| Glorious Pairing Utility | Existing IL packet spans rehashed | Physical pairing validation; ordinary settings absent |
| HyperX NGENUITY 3 | Managed/native service boundary | Device command construction |
| LAMZU Nordic 1.6.0.43 | Original installer inspected | Installed payload still packed |
| Logitech G HUB | Bootstrapper/resource container inspected | Device modules absent from bootstrapper |
| Pulsar Fusion 1.0.5.4 | Inner installer inspected | Installed payload still packed |
| Pulsar Hub 1.32 | Inno installer inspected | Installed payload still packed; separate from Fusion |
| Redragon M995 PRO | RAR5 and inner installer inspected | Installed payload still packed |
| Redragon M995 wired | RAR5 and inner installer inspected | Installed payload still packed; separate from PRO |
| SteelSeries GG 118 | Native Feature chains, DeviceIO and ASAR | Mouse command construction |
| SteelSeries Kinzu 1.0.10 | Legacy setup launcher inspected | Installed payload still packed |
| Waizowl OGM | Inner installer inspected | Installed payload still packed |
| Zaopin Wireless Mouse | Original installer inspected | Installed payload still packed |

“Packed” means this bounded extraction did not recover the installed configuration executable. It does not mean the protocol is impossible to recover. Containers, USB strings, sensor names and sibling models do not grant runtime support.

## Reproduction and validation

Run from the repository root with Python 3, installed 7z and the original acquisition directory:

    python3 scripts/research/native-protocol-extract.py --extract
    python3 scripts/research/native-protocol-extract.py
    python3 scripts/research/native-protocol-extract.py --verify
    python3 research/tests/native-protocol-extract.test.py

The first command reuses verified cached children and extracts missing selected members. The second regenerates JSON from hashed local sources. Neither downloads or runs vendor programs. The verifier checks all source hashes, parent hashes, carved/ASAR byte ranges and reviewed evidence spans.

The six portable tests use synthetic inputs and committed metadata, without vendor downloads. They cover traversal/option injection, malformed/duplicate/link archive entries, UTF-8 coordinates, ASAR bounds, complete coverage and incompatible protocol variants.

The additional native semantic check requires the installed pefile and capstone Python modules:

    python3 scripts/research/native-protocol-extract.py --native-check

Extraction streams 7z members to content-addressed files. Archive names never become destination paths. Caps are 384 MiB per member, 1,400 MiB across selected records, 20,000 listing entries and 60 seconds per streaming extraction. ASAR headers, child ranges, duplicate keys, links and traversal are checked. Firmware/update payloads are excluded from selection.

Validation completed: six tests pass; full source/span verification passes; both native Feature call chains pass the semantic check.
