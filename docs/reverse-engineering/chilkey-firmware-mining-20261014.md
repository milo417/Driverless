# Chilkey Glacier LW firmware mining — 2026-10-14

Static inspection of locally retained official firmware. No firmware execution, device communication, HID access, flashing, or production-code changes occurred. This report distinguishes byte observations, provider-derived control flow, and unresolved semantics.

## Source identity and the corrected family

`WJ007` is **Chilkey Glacier LW 8K** and `WJ006` is **Chilkey Glacier LW 8K L**. They are not WLmouse firmware. The captured provenance record is `.mouselab-local/mainstream-drivers-20260911/gap-a/seeds-finalpages-fw.json`: each of its eight Chilkey entries records the exact `https://glacierlw.chilkey.com/Config/fwfiles/WJ00x/...hex` URL, `https://glacierlw.chilkey.com/Config/env-models.json` parent, source field, and the complete selected model record. Acquisition is also recorded in `acquire-finalpages-fw.log`; duplicate `/static/hex/` copies are in `acquire-web-final.log`. These are historical local captures, not a fresh network availability check.

| Model | Wired VID:PID | 8K receiver VID:PID | Bootloader identities | Config facts |
|---|---|---|---|---|
| WJ007 Glacier LW 8K | `373E:0030` | `373E:0031` | `373E:B030`, `373E:B031` | New protocol, sensor model command, 26,000 DPI, six DPI stages, LOD `1;2`, DPIXY disabled |
| WJ006 Glacier LW 8K L | `373E:0044` | `373E:0045` | `373E:B044`, `373E:B045` | Same listed capability fields |

Both model records reference **two mouse images and two receiver images**, split into AT405 + 840 and AT405 + 820. That is source-package topology; the precise physical wiring remains unknown.

## Original SHA-256 and address maps

Every original HEX record has a valid length and checksum, an EOF record, zero conflicting overlaps, and zero holes between minimum and maximum populated addresses. No gap filling or guessed relocation was used. End addresses are exclusive.

| Model / image | Decoded bytes | Runtime span | Initial SP / reset vector | Original HEX SHA-256 |
|---|---:|---|---|---|
| WJ007 Mouse_AT405 | 23,020 | `0x8006000–0x800b9ec` | `0x20003188` / `0x80062c1` | `9054e093a98b632085557d6f2299db6a4d2961fd0387283ce232166873225f58` |
| WJ007 Mouse_840 | 155,124 | `0x27000–0x4cdf4` | `0x2000eb68` / `0x274a5` | `594d12715c03b62be47e1485108c9d2d71895d6c0cd2b387bfaec7cb4427cb6e` |
| WJ007 Dongle_AT405 | 26,224 | `0x8006000–0x800c670` | `0x200033c0` / `0x80062c1` | `8e3077843bd759f1edc396b23024080fcc6170deb085254ca1c6fab3c60c75ed` |
| WJ007 Dongle_820 | 27,208 | `0x7000–0xda48` | `0x20003f80` / `0x73dd` | `61642ac916f454e8651c87f02346113cca3e7154303e0f496bc5e373aa5700d1` |
| WJ006 Mouse_AT405 | 23,020 | `0x8006000–0x800b9ec` | `0x20003188` / `0x80062c1` | `795c636f42365a6aa85f271a945e11449177a8eec84a093656e5d9031a76621a` |
| WJ006 Mouse_840 | 155,512 | `0x27000–0x4cf78` | `0x2000ecb8` / `0x274a5` | `f8ee63547dd5ce88ee45a7e8a3798d7819f130566ad359c3650199c6c8ef9b56` |
| WJ006 Dongle_AT405 | 26,228 | `0x8006000–0x800c674` | `0x200033c0` / `0x80062c1` | `c48e7a4250ba60ec0f613672c3703832efd4950dbefaa9c600ca2eac7605cd48` |
| WJ006 Dongle_820 | 27,208 | `0x7000–0xda48` | `0x20003f80` / `0x73dd` | `7a15ac42fb170ab99bb722356d2ffb9668c3ba2595cff54ee95a62017055559e` |

The stack addresses, odd in-range reset/handler vectors, and successful Thumb analysis establish ARM Cortex-M style executable images. Exact chip variants are not proven by the filename labels. The 840 image contains Chilkey/Glacier USB descriptors and Bluetooth peer-manager strings; the 820 image retains Nordic `app_usbd` / `nrfx_usbd` source paths. Original HEX files and decoded images are separate identities. Their hashes and exact normalization are in the machine-readable artifact.

## New cross-model findings

The AT405 **mouse** images contain 23,020 bytes each and differ in only **seven bytes**, in five runs:

| Runtime location | WJ006 → WJ007 | Interpretation |
|---|---|---|
| `0x08007e29–0x08007e2a` | `20 4c` → `00 00` | Product string suffix ` L` removed |
| `0x08008382` | `44` → `30` | Immediate PID byte in command `0x81` version response |
| `0x0800b7b8` | `44` → `30` | Embedded identity block |
| `0x0800b7be–0x0800b7bf` | `00 0c` → `05 00` | Version `0.0.0.12` → `0.0.5.0` |
| `0x0800b95d` | `44` → `30` | Descriptor/identity data |

The 820 **receiver** images contain 27,208 bytes each and differ in only **three bytes**: PID `45`→`31` at `0x0000b31a`, and version `00 0c`→`05 00` at `0x0000d878–0x0000d879`. The receiver PID difference is the immediate operand of Thumb `movs r0,#0x45` / `movs r0,#0x31` at `0x0000b31a`; all remaining bytes outside the version fields are identical. AT405 mouse changes include the PID immediate but leave the remaining program bytes unchanged. In contrast, primary 840 and receiver AT405 builds differ broadly (139,303 and 17,329 differing common-address bytes respectively); absolute-address or behavioral equivalence must not be transferred to those images.

## Direct REA / Ghidra evidence

REA rejects bare Intel HEX/raw images for native admission, so two transparent ELF32 ARM **analysis containers** were created with the shared `wrap_arm_firmware.py` helper. Each embeds the decoded source bytes unchanged at file offset `0x1000`, maps them at their original runtime base, and names only observed vector entries. These ELF files are not vendor firmware or flashing inputs. RAM/peripheral regions are not fabricated. REA used Ghidra 12.1.2, with default analysis: 255 procedures in mouse AT405 and 1,265 in mouse 840. Counts include analysis-derived function boundaries, not recovered source functions. Raw logs are under `.mouselab-local/firmware-mining-20261014/inventory/chilkey-rea-*.json`.

AT405 dispatcher `0x080082e0` reads command byte `0x2000293d`. Command `0x81` writes version `00 00 05 00`, then `00 30`, into `0x2000293e–0x20002943`, and reports length six. Command `0x82` writes `01 02 03 04 05 06`; unknown command handling writes status `0xa3`. The inbound USB entry path to this routine has not been established in this pass.

The 840 image provides a deeper, connected path:

1. Reset vector `0x000274a5` enters analyzed code at `0x000274a4`; it reaches main loop `0x000367dc`.
2. The main loop calls dispatcher `0x0003df24`. Its frame base is SRAM `0x20007240`; group is byte 4, opcode byte 5, payload starts at byte 6. Groups `0..5` select distinct handlers. Initial status `0xa0` becomes success `0xa1` if the handler leaves it unchanged; default handling sets `0xa3`.
3. Group 1 calls settings handler `0x0003e048`. Setter opcode `0x09` normalizes payload byte 1 to a Boolean at `0x2000553e + (profile-1)*0x10a`; getter `0x89` returns that same stored byte. A zero profile is rejected with `0xa2`.
4. If the selected profile matches current profile index `0x20005438`, setter `0x09` calls `0x00044c38(value, 0)`. The routine queues callback `0x00044ce4`; queue helper `0x00045608` has eight callback slots. The main loop reaches queue executor `0x000456cc`.
5. Callback `0x00044ce4` applies the Boolean when `0x200050e3` is zero: bank select `0x7f=0x0d`, register `0x48=0xdc/0xdd` for selector 1 or `0xfc/0xfd` for selector 2, then bank `0x7f=0`. Writer `0x000474c8` emits `(register | 0x80), value` via a two-byte transfer.
6. Setter paths invoke `0x00040430(8)`, setting dirty flag bit 0 and deferral counter 300. Main-loop persistence routine `0x0003cd30` computes a checksum over `0x325` bytes, then writes a `0x327`-byte profile block to flash address `0x000ec000`. Other branches separately persist a `0x2e`-byte block at `0x000eb000` and a `0x857`-byte block at `0x0008c000`.

This establishes **a firmware-controlled Boolean reaching a sensor register and deferred profile persistence**. Calling it MotionSync is a plausible shared-family protocol hypothesis, not a proven exact Chilkey UI label. Selector-to-sensor-model mapping, physical behavior, bus wiring, and successful live application remain unverified. The bit written is register `0x48` bit 0 on bank `0x0d`; the complete register values differ between selectors.

Group 1 also has concrete setters/getters `0x08/0x88`, `0x0a/0x8a`, `0x0b/0x8b`, `0x0d/0x8d`, and selector query `0x8f`. The low-opcode computed-jump table for setters `0..6` remains unresolved in the Ghidra pseudocode. The report does not infer their behavior from nearby blocks.

## Limits and continuation

No hardware support claim follows from this pass. Complete report framing, receive path validation, acknowledgment timing, exact sensor identities, bootloader authentication, and image compatibility remain open. The WJ006 840 build was not independently decompiled; its large byte differences prohibit copying WJ007 addresses. Next useful work is to recover the exact retained official Chilkey SDK/UI association for the settings opcodes, then inspect the receive callback and the low-opcode jump table. No patched firmware was created.

Machine-readable evidence: `research/artifacts/chilkey-firmware-mining-20261014.json`. Inventory: `research/artifacts/firmware-inventory-20261014.json`.
