# Pulsar firmware containers and the original updater — 2026-10-14

Direct REA analysis of Pulsar's original `HIDUsb.dll` establishes the retained firmware container layout and the payload-copy path. An independent parser then validates **all 81 Pulsar source-file identities** in the preceding inventory: **81 valid containers, zero failures, 86 contained images** because five files contain two images. This is substantive container/updater evidence; the selected opaque mouse payload has not been recovered as readable firmware instructions.

## Exact original source chain

The historical acquisition manifest records Pulsar's `https://bbb.pulsar.gg/` as the source for the [Pulsar Hub v1.31 archive](https://bbb-pulsar-cdn-huaadgambje7cub7.a02.azurefd.net/bbbpulsargg-cdn/PulsarHub/Pulsar_v1.31_setup.zip), downloaded on 2026-09-10. This pass rechecked the retained ZIP: 52,541,101 bytes, SHA-256 `14d34512f317039e53b5eb287802061ebb5283dadf897f37c4c032adc7e547d3`. Its exact `Pulsar_v1.31_setup.exe` entry is 53,163,352 bytes, SHA-256 `f15b18c2f3af0bb852db29c0ff085ff5916c646cf762e914b4ecde7f618f69c5`.

The installer was not executed. `innoextract` independently extracted three selected files into a new directory; each is byte-identical to the preceding retained copy: `Sys64/HIDUsb.dll`, `Pulsar-8K-Mouse-87-17-V3.03.bin`, and `Pulsar-8K-Dongle-Merge-3710-5406-V2.25.bin`. REA opened the original x86-64 PE DLL with SHA-256 `4629f26b3d69aef37bdfffe44a0feef51421562e4897495e75dcfa00b014fe9b`, using Ghidra 12.1.2. No firmware ELF wrapper was created for this container analysis. The source archive is a historical verified acquisition, not a current download claim.

## Native paths and independently checked layout

| Original DLL procedure | Observed behavior |
|---|---|
| `0x180016be0` | Reads header size at `+4`. For sizes at most `0x2000`, compares the first LE32 word with `0x55555555 − sum(bytes[8:headerSize])` modulo 32 bits. For larger sizes it skips that computation and compares the first word against zero, so this routine alone does not strictly reject oversized headers. This is a byte-sum check, not a cryptographic authenticity check. |
| `0x180016cf0` | Checks the header, copies its metadata, records chip/endpoint fields, and invokes the packet builder. |
| `0x180017640` | Reads payload size from `+8`, copies payload beginning at fixed file offset `0x2000` into chunks of at most 32 bytes, and advances the encoded address by 32. The payload copy itself applies no decryption or other byte transformation. |
| `0x180016970` (`UsbUpgrade_FileSplit`) | Uses the first image's header `+0x0c` to locate an optional second image, then copies the selected image as `payloadSize + 0x2000` bytes. |
| `0x180015da0` (`UsbUpgrade_Start`) | Parses first and optional second image before creating the update worker. This function was inspected statically and never called. |

The named `ComUsbUpgradeFile` marker begins at file offset 23. Chip labels occur at 87. Both are observed metadata, not independent chip-ID reads. The packet builder and header checker were checked in REA assembly as well as pseudocode; evidence IDs and the complete 13-record bundle are linked from the machine artifact.

The independent parser checks source SHA identities, marker, header bounds and checksum, payload bounds, exact merged-image boundary, terminal next-image value, and exact final file length. All 81 retained identities pass, yielding 86 image records. These remain source-container counts; decoded firmware identities are not added to the inventory. Only the three selected files have the fresh local installer-extraction cross-check described above; the broader 81-file validation does not assert that every other source belongs to this particular installer.

## Why the selected payload is not treated as raw Thumb code

`Pulsar-8K-Mouse-87-17-V3.03.bin` has 90,912 payload bytes after its `0x2000` prefix. Its metadata names `NRF52840`; the payload starts `0be35afe405790c1c9cfde9a1d6709a3` and has byte entropy about **7.99785 bits/byte**. It does not begin with a plausible ordinary ARM vector table. The selected merged receiver's `CH32V305`-labelled first payload is also opaque, with repeated aligned 16-byte blocks. These observations can guide encoding/encryption investigation, but do not establish AES, an exact key, a compression algorithm, or a universal format for every chip label.

The observed updater path copies those bytes into packets unchanged. Recovering their instruction stream therefore requires further evidence about the on-device loader or packaging transformation. No guessed key, automatic unpacker output, or arbitrary processor disassembly is presented as recovered firmware. This report does not establish bootloader authentication, acceptance of modified images, or safe cross-model flashing.

## Reproducibility and limits

- Machine record: [pulsar-firmware-container-20261014.json](../../research/artifacts/pulsar-firmware-container-20261014.json), including all 81 file hashes and 86 bounded image records.
- REA bundle: `.mouselab-local/firmware-mining-round2-20261014/pulsar/rea-hidusb-container.json`.
- Repeatable read-only validator: `.mouselab-local/firmware-mining-round2-20261014/pulsar/analyze_containers.py`.

No physical HID traffic, firmware or vendor-program execution, flashing, pairing, production-code changes, or newly enabled hardware capability occurred. The result is a verified container/host-parser path and an explicitly unresolved firmware decoding boundary.
