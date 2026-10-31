# ATK F1 V2 Extreme radio settings path — 2026-10-16

Direct REA/Ghidra analysis of the original radio image now connects an internal configuration packet to active-profile records, sensor register programming, and deferred storage requests. The earlier application-core findings were primarily information/DFU transport; the mouse settings logic is in the radio image. No product support or settings write was enabled from this research.

## Original image and analysis inputs

This continues [the original CBOR/container analysis](atk-firmware-mining-20261015.md). The same official F1 V2 Extreme V3.00 source is 213,234 bytes, SHA-256 `ee48db9b6bb3c422073f7038f82bef65e39ac546ac26f198f77c27328c2df43f`. Its `#radio` byte string is the unchanged original source span `0x25e3..0x1d987`: 111,524 bytes, SHA-256 `761dcd825c7ae9f56e0fb150aa3496ebc40df3f89ab64f04551e92b2560a2c83`. Its payload hash matches the original nested manifest; the manifest specifies base `0x0e066000`. Original vectors are stack `0x23007060`, reset `0x0e0749cd`.

Both derived ELFs preserve all radio bytes at ELF file offset `0x1000`. Ghidra 12.1.2 uses `ARM:LE:32:v8-m` with Cortex-M33 analysis attributes. The final wrapper has ten distinct original-vector seeds plus four explicit analyst seeds: a correctly aligned continuation after the reset's MSPLIM/PSPLIM instructions, the observed main prologue, the IPC initializer, and its original callback pointer. These are analysis metadata, not recovered source names. No RAM/peripheral image was fabricated. The first pass's missing-function queries are preserved as failed attempts.

## Internal packet to profile and sensor

`0x0e06b758` registers endpoint name `wireless_radio_ipc`, with receive callback `0x0e06b6d4`. Callback case 8 copies 17 bytes into pending buffer `0x230040fe` and sets a pending flag. It does not itself check a supplied receive length. The radio polling dispatcher `0x0e0727b0` copies this packet, requires marker 8, checks its checksum, and dispatches the command byte.

| Packet byte | Native interpretation |
| --- | --- |
| 0 | Marker `08` |
| 1 | Command; `07` writes settings cache, `08` reads settings cache |
| 2 | Reply status |
| 3–4 | Big-endian logical address |
| 5 | Data count; read/write handlers accept 1–10 |
| 6–15 | Up to ten data bytes |
| 16 | `(0x55 − sum(bytes 0..15)) & 0xff` |

`0x0e07b11c/0x0e07b136` establish that all 17 bytes sum to `0x55` modulo 256. This is an application-to-radio IPC format. A physical HID report number, descriptor, and complete outer USB bridge remain unproven.

The concrete write path is:

| Procedure | Native behavior |
| --- | --- |
| `0x0e072404` | Command 7 converts the address from big endian, adds the current profile's logical base, stages the 1–10 bytes through `0x0e067938`, then invokes record validation/change processing. |
| `0x0e072edc → 0x0e072a80` | Walks original record-size metadata for the configuration region. Complete short records are checked for the same sum-to-`0x55` property, then copied into the corresponding profile RAM. A bad record checksum restores bytes from the original default table and stages those defaults back into the cache. |
| `0x0e072d08` | Compares profile values and the active four-byte stage record with shadow state. A changed active stage or active stage record calls `0x0e0688f0`; other configuration fields can call the broader sensor application `0x0e0689ec`. |
| `0x0e0688f0` | Reads active stage at profile offset 4 and its record base at `uint8_t(12 + 4 × stage)`; decodes independent X/Y values, writes X to `0x48/0x49`, Y to `0x4a/0x4b`, then writes `0x47=1`. Sensor-ready flag `0x23003c2a` gates this operation. |
| `0x0e07aa6a → 0x0e069a7c` | Toggles the sensor-select helpers, transfers `registerAddress | 0x80` followed by the value, waits for the peripheral completion flag and returns the received byte. This directly links the register writes to the bus transfer. |

The stage record contains X low byte, Y low byte, packed flags/high bits, and a record checksum. X high bits are flag bits 2–3; Y high bits are 6–7. For either axis, let `n = lowByte + 256 × highBits`. With extension flag clear, the programmed 16-bit register value is `n`; with X flag bit 1 or Y flag bit 5 set, it is `5 × n + 1004`. Flag bits 0 and 4 also update runtime state. This proves the native packed encoding, not physical CPI calibration or a supported maximum DPI.

## Profiles and button-stage path

`0x0e0734bc` explicitly selects four profile structures. Profile indices 0–3 use RAM `0x230044ff`, `0x2300441c`, `0x23004339`, `0x23004256` and logical storage bases `0`, `0x2000`, `0x4000`, `0x6000`. Current profile is at `0x230045f4`; `0x23000410` points to its configuration. Profile offset 2 contains enabled stage count and offset 4 contains active stage. All four original default structures have four enabled stages and active index 2. This pass does not establish stage-index admission or a universal maximum stage count. The sensor routine truncates the computed record base to eight bits: stage 61 wraps to offset 0. The nominal four-byte record layout therefore must not be read as proof that arbitrary stage bytes select valid stage records.

Command `0x0f`, handled by `0x0e07259c`, accepts one byte below four, flushes the old profile cache, selects/loads the new profile, writes the selected-profile record, and runs change detection. Command `0x09` invokes the multi-profile factory-default restoration routine `0x0e073268`; it is not a generic save command.

The button-action dispatcher `0x0e06a288` interprets twelve four-byte action entries starting at profile offset `0x60`. Action type 2 has cycle/increment/decrement variants. On an enabled action it changes profile offset 4, wraps against count at offset 2 for cycling, calls `0x0e0688f0`, then `0x0e073570`. The latter stages two bytes at profile-relative offset 4: active index and `(0x55 − index) & 0xff`. This independently connects an on-device button action to both sensor application and settings storage staging. The action numbers are internal button-map semantics, not additional USB command IDs.

## Deferred storage and status limits

`0x0e067938` removes the profile base and copies into the 8 KiB cache at `0x23001bd5` only when count is nonzero and `offset + count < 0x2000`. It marks dirty bit 0 and, when the range extends beyond `0x1000`, bit 1 at `0x23004601`. The helper returns 1 even when its bounds prevent copying. A success status therefore does not prove that arbitrary submitted bytes were accepted, retained after record normalization, or persisted.

`0x0e067abc` decrements a deferred counter and calls `0x0e067a10` when it reaches zero. The flush uses the selected profile's logical base and submits dirty 4 KiB chunks through `0x0e07a98e`. Profile-change and reset paths also invoke flush routines. Native `0x0e07a98e` obtains storage area ID 6, requests erase of `0x1000` bytes through `0x0e07c648`, then write through `0x0e07c61e`. Those wrappers add the area's base and call backend function pointers after bounds checks.

The caller ignores get/erase/write return values and clears the corresponding dirty bits afterward. The concrete backend address and successful retention across power loss remain unresolved. The native evidence supports staged cache changes and storage requests, without a durable-write acknowledgment.

## Evidence and scope

[Machine evidence](../../research/artifacts/atk-mouse-settings-20261016.json) records the original source/CBOR hash chain, unchanged wrappers, all 55 REA records and evidence IDs, rejected queries, packet fields and profile constants. Raw dossiers and reproduction inputs are under `.mouselab-local/firmware-mining-round4-20261016/atk/`. Decompiled globals and arguments require caution; original assembly supports the packet offsets, packed resolution arithmetic and storage calls. Hardware timing, physical identity, CPI accuracy and durability were not tested.

All owned REA sessions returned `CLOSED` and their PTYs exited. No firmware/vendor program was executed; no HID traffic, flashing, production edit or test edit occurred.
