# ATK F1 V2 Extreme original firmware — 2026-10-15

The original ATK F1 V2 Extreme V3.00 image contains recoverable radio and application firmware inside nested CBOR envelopes. The application image's original bytes, memory base, entry vector and declared SHA-256 now agree, and direct REA/Ghidra analysis recovers a bounded configuration-event transport. The sensor/settings/storage chain remains unresolved; this result does not enable a mouse control.

## Exact source and product selection

The retained official model catalog `8e805ae9fedc-firmware.json`, JSON pointer `/1/children/7`, identifies **ATK 烈空 F1V2** with `type: mouse`. Its `firmware[1]` names **F1 V2 Extreme**, version `3.00`, and links the [original firmware URL](https://cdn.atk.pro/device/download/mouse/f1v2/ATK-F1-EXTREME_IR_V3.00.bin). The retained source is 213,234 bytes, SHA-256 `ee48db9b6bb3c422073f7038f82bef65e39ac546ac26f198f77c27328c2df43f`. The accompanying historical seed and download log agree on URL, product and byte count; the local filename prefix matches SHA-256 of the complete URL. No fresh network retrieval was performed. The machine artifact contains the authoritative measured source hash and all provenance hashes.

The inventory's three ATK Intel HEX files are **A98 Pro V1.18, A87 Pro V1.19 and A87 Pro V1.32**. The same original catalog explicitly classifies all three as `keyboard` and puts their URLs under `/keyboard/`. Fresh complete record validation passes all lengths, checksums, record shapes, EOF ordering and sparse maps, with zero overlaps. Their populated byte counts are 57,612 / 57,132 / 59,424; their valid sparse gaps are 7,924 / 8,404 / 6,112 bytes. These are excluded from mouse native findings.

## Container and nested images

The prior Pulsar updater-native analysis establishes the shared `ComUsbUpgradeFile` layout: header checksum, header-size field and payload-length field; payload begins at file `0x2000`. Applying those bounds and checksum rules independently to all 90 retained ATK BIN containers passes all 90, comprising 144 bounded image records. That validates the framing, not authenticity, retail compatibility or instruction decoding for every image. The source inventory's earlier exclusion of many files for lack of positive payload evidence is not altered by this report.

The selected F1 V2 Extreme container names `NRF54H20` and contains one 205,042-byte payload. A bounded CBOR decoder consumes the entire payload exactly to EOF, with tag 107 at the outer envelope and nested `#radio` and `#application` envelopes. No decryption, decompression, CRC stripping or gap filling is involved in these two extracted images.

| Component | Original source offset | Original bytes | Declared memory base / extent | Initial SP / reset vector |
| --- | --- | --- | --- | --- |
| Radio | `0x25e3` | 111,524 | `0x0e066000` / `0x40000` | `0x23007060` / `0x0e0749cd` |
| Application | `0x1dc0e` | 91,364 | `0x0e106000` / `0x4a000` | `0x2f0215a0` / `0x0e10b2a1` |

The memory values are structurally decoded from each manifest's `cMEM` component, rather than inferred from a filename. The radio SHA-256 is `761dcd825c7ae9f56e0fb150aa3496ebc40df3f89ab64f04551e92b2560a2c83`; application SHA-256 is `873ff1d65e3e5c8adc33175189a0e5fd7143e60eea11b414164b5cb49ea0c113`. Both match their manifest's payload digest. Each authentication wrapper's digest also matches SHA-256 of the **encoded manifest byte string**, including its three-byte CBOR length header. This establishes internal content consistency; no vendor signature or hardware boot acceptance was verified. Embedded text labels the components `nRF54H20_cpurad` and `nRF54H20_cpuapp`.

## Native application transport

A derived ELF maps the original 91,364 application bytes unchanged at `0x0e106000`, with Thumb entry `0x0e10b2a1` and Cortex-M33 analysis attributes. Ghidra 12.1.2 uses `ARM:LE:32:v8-m`. Both the original and seeded wrappers preserve every payload byte. The seeded wrapper adds six distinct vector entries and seven explicitly identified analyst seeds; these are analysis metadata, not recovered source symbols. RAM and peripherals were not synthesized.

| Procedure | Direct REA finding |
| --- | --- |
| `0x0e1146dc` | Parses a four-byte configuration header. Total length must be 4–120 bytes; declared body length must be 0–116 and fit both the request and allocated event capacity. Copies header bytes to event offsets `0xc,0xb,0xd`, body length to `0x10`, and body to `0x14`. |
| `0x0e107fa4` | Allocates a `config_event`, invokes that parser, attaches a transport sequence, queues the event and changes transport state to 2. Invalid parsing releases the event and returns an error. |
| `0x0e108038 → 0x0e107ea8` | Matches the event's transport sequence, serializes the four-byte header and body, and marks response state 3. The serializer independently bounds the same 116-byte body. |
| `0x0e107f64` | Copies the prepared response into the caller's buffer and changes state 3 to 1. |
| `0x0e108130` | Handles information events; one response contains literal `nrf54h20dk`. That internal board string is not a new retail identity gate. |
| `0x0e108408` | Handles configuration events with explicit `src/dfu.c` assertion provenance. Its buffer and storage activity belongs to firmware update handling, not demonstrated persistent mouse settings. |

The procedure dossiers include assembly, pseudocode, call references and evidence IDs. Some inferred arguments and overlapping globals are unreliable; smaller parser/serializer assembly supports the stated bounds. This event format is not established as ATK/VGN EEPROM16 settings traffic, and no module or operation number is promoted to a mouse setting command.

## Remaining boundary and reproduction

The initial reset disassembly stops at a system-register instruction despite the ARM v8-M attributes. Explicit seeds at observed Thumb prologues recover coherent transport procedures. A failed `0x0e10b2bc` continuation seed falls inside an instruction and is retained as a rejected attempt. It supports no startup behavior claim. The current report proves the manifest-derived mapping and local native transport, not a fully traversed reset path.

A complete dispatch-to-sensor/settings/storage chain still requires locating the mouse-specific event consumer or radio-core routines, following sensor bus transactions and distinguishing configuration persistence from DFU flash operations. No DPI bound, sensor register, flash settings location or persistence guarantee is inferred from this pass.

Machine evidence: [atk-firmware-mining-20261015.json](../../research/artifacts/atk-firmware-mining-20261015.json). Reproduction scripts and raw REA dossiers are retained under `.mouselab-local/firmware-mining-round3-20261015/atk/`. All owned REA sessions closed successfully. No firmware, vendor executable, HID transaction, flashing operation, production change or test change was performed.
