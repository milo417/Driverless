# Endgame Gear and Glorious static driver analysis

Observed on 2026-09-07. The machine-readable evidence is in `research/artifacts/endgame-glorious.json`.

A [follow-up IL audit](glorious-protocol-audit.md) verifies exact packet and status branches, including caller-specific `a0` acceptance and an unchecked pairing-state return.

Four official downloads completed: three Endgame packages and the Glorious pairing utility. Archive extraction, Windows PE inspection, native disassembly and managed IL inspection produced the findings below. No downloaded manufacturer executable was run, and no HID command was sent. Manufacturer executables, configuration files and disassembled code are excluded from the project distribution.

## Downloads and provenance

| Package | Official source | Bytes | Result |
| --- | --- | ---: | --- |
| OP1 8k Configuration Tool V1.12 | [OP1 8k downloads](https://endgamegear.com/pages/op1-8k-downloads) | 2,146,304 | Downloaded, native PE32 inspected |
| XM2we Configuration Software v1.0 | [XM2we downloads](https://endgamegear.com/pages/xm2we-downloads) | 1,976,291 | Downloaded, Inno Setup identified, installed payload not extracted |
| XM2 8k v2 Configuration Tool v1.07 ZIP | [XM2 8k v2 downloads](https://endgamegear.com/pages/xm2-8k-v2-downloads) | 822,211 | Downloaded, native PE32 extracted and inspected |
| Glorious Pairing Utility ZIP | [Glorious software](https://www.gloriousgaming.com/pages/software) | 2,932,708 | Downloaded, SFX extracted, .NET IL inspected |
| Glorious CORE 2.1.20 ZIP | [Glorious software](https://www.gloriousgaming.com/pages/software) | 392,641,082 advertised | Stopped at the 180 MB research cap; no complete artifact or hash |

The JSON records exact download URLs, SHA-256 hashes and nested artifact hashes. A matching hash identifies these samples; it does not establish software safety. Glorious executables contain certificate tables, but their certificate chains were not verified. The inspected Endgame native configuration executables have no embedded certificate table.

The Endgame download paths have moved to `/pages/*-downloads`. Old `/downloads` links returned HTTP 404 during this investigation. [Endgame's official GitHub releases](https://github.com/EndgameGear/OP1-8k/releases) provide an additional first-party provenance source for the OP1 version family.

## Endgame: concrete USB matching evidence

The native configuration tools use Windows HID APIs and export hidapi entry points. Calls to `HidD_GetAttributes` and `HidP_GetCaps` are followed by explicit vendor, product and collection comparisons.

| Exact model and inspected application | VID | PID | Usage page | Usage |
| --- | --- | --- | --- | --- |
| OP1 8k, Configuration Tool V1.12 | `3367` | `1964` | `ff01` | `0002` |
| XM2 8k v2, Configuration Tool v1.07 | `3367` | `1980` | `ff01` | `0002` |

These are hexadecimal IDs. The first row applies to the original OP1 8k. The second explicitly applies to XM2 8k v2. Other generations and wireless versions require separate evidence.

For reproducibility, the OP1 application's preferred image base is `0x400000`. Its VID comparison occurs at virtual address `0x4041bb`, a caller supplies PID `0x1964` at `0x4117cd`, and the usage-page comparison begins at `0x40421d`. The XM2 application's corresponding addresses are `0x403738`, `0x41308c` and `0x403777`. These addresses refer only to the exact hashed binaries in the manifest.

Both applications import `HidD_SetFeature` and `HidD_GetFeature`. The original OP1 tool also has a single-byte read path using a 64-byte native buffer beginning with report ID `0xa1`. The response meaning remains unresolved, so Driverless must not label that byte as battery, firmware or DPI. Native buffer lengths include the report-ID prefix and cannot be copied unchanged into WebHID calls.

This establishes good targets for future descriptor capture. It does not yet establish a complete read adapter. No Endgame runtime adapter, flashing command or pairing command is enabled by this investigation.

## Glorious: pairing utility contents

The downloaded ZIP contains `GloriousPairingUtilityV3.0.0.7.exe`. This is a 7z SFX archive with its embedded archive beginning at byte offset 128,716. Static extraction yields `Config.ini` and `GloriousPairingUtility.exe`, version 3.0.0.7. The inner application is a .NET assembly with an embedded Costura-compressed HidSharp library.

The INI provides the following model pairings. All listed devices use VID `258a`.

| Model | Mouse PID | Receiver PID |
| --- | --- | --- |
| Model O Wireless | `2011` | `2022` |
| Model O- Wireless | `2013` | `2024` |
| Model D Wireless | `2012` | `2023` |
| Model D- Wireless | `2014` | `2025` |
| Model O PRO Wireless | `2015` | `2027` |
| Model D PRO Wireless | `2017` | `2029` |
| Series One PRO Wireless | `2018` | `2031` |
| Model O2 PRO 1K Wireless | `2019` | `2033` |
| Model O2 PRO 4K8K Wireless | `201b` | `2035` |
| Model D2 PRO 1K Wireless | `201a` | `2034` |
| Model D2 PRO 4K8K Wireless | `201c` | `2036` |

Four additional receiver groups appear in the same file:

| Golden receiver PID | Models listed by this utility |
| --- | --- |
| `2026` | Model O/O-/D/D- Wireless |
| `2032` | Model O PRO, Model D PRO, Series One PRO |
| `2037` | Model O2 PRO 1K, Model D2 PRO 1K |
| `2038` | Model O2 PRO 4K8K, Model D2 PRO 4K8K |

These are utility configuration entries. They must remain research evidence until physical receiver descriptors and behavior are verified. The separate [legacy software page](https://www.gloriousgaming.com/pages/legacy-software) is relevant to original wired Model O/D devices, which must not inherit the wireless pairing protocol.

## Glorious: reconstructed command boundaries

Recognizable methods survived obfuscation: `GetRFAddress`, `SetPairStatus`, `GetPairStatus` and the HidSharp transport wrapper. Some dead IL contains deliberately invalid tokens; only reachable method paths were used to interpret the protocol. No assembly methods or string-decryption methods were executed.

The utility filters candidate HID interfaces to a **65-byte maximum native Feature Report length**. Its command buffer begins with a zero report-ID byte. WebHID is therefore expected to use report ID zero with 64 payload bytes, subject to descriptor verification. The exact collection usage page remains unknown.

The following offsets use the **native Windows buffer**, including its report-ID prefix. Unassigned bytes begin at zero. Subtract one from positive offsets when describing a WebHID payload; do not subtract from the report ID itself.

| Method | Native request fields | Response | Effect |
| --- | --- | --- | --- |
| Read RF address | `[4]=04`, `[6]=8a` | Four address bytes at `[7..10]` | Query; keep device addresses local |
| Set pairing state | `[3]=01`, `[4]=01`, `[6]=0c`, `[7]=state` | No readback in this method | Changes receiver pairing state |
| Read pairing state | `[3]=01`, `[4]=00`, `[6]=8c` | State at `[7]` | Query using SetFeature followed by GetFeature |
| Copy RF address | `[4]=04`, `[6]=0a`, address at `[7..10]` | Caller checks status | Changes the paired identity |

The query transport waits 200 ms between SetFeature and GetFeature. Its ordinary success check expects native response byte `[1]=a1`. The pairing calls disable the optional checksum branch in the common transport wrapper. No packet replay was performed.

The scan flow calls SetPairStatus with zero, waits 500 ms, calls it with one, then polls every 500 ms. State two takes the success branch and state three takes the failure branch. A 30-tick countdown terminates the scan. The utility resets pairing state when the operation finishes or times out. Model indices 9 and 11 select this branch, but their exact model mapping has not been completely resolved.

A separate flow copies the connected mouse's four-byte RF address into a matched receiver. Golden receiver handling additionally changes receiver identity and waits for USB re-enumeration. That is a material state change with model-specific behavior. The partial protocol is retained as evidence and is not exposed as a general pairing button.

## Integration priorities

1. Use the exact IDs to route consented reports into a research queue. Preserve wired mouse and receiver roles separately.
2. Obtain one real descriptor and capture from each Endgame generation and each Glorious receiver group. Confirm report IDs, lengths, collection usage and response semantics.
3. Add strict read-only query adapters first, with synthetic fixtures derived from documented fields and explicit hardware-unverified status.
4. Implement pairing only after validating start, cancel, timeout, success, wrong-model rejection and receiver re-enumeration. RF addresses stay local; only a redacted feature result belongs in support records.

This work adds two Endgame USB identities and eleven Glorious mouse/receiver pairs as traceable research evidence. It adds no claimed hardware support and enables no new device writes.
