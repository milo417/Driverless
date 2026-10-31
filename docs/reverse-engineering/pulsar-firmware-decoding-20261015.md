# Pulsar CX52660 firmware CRC framing and readable Thumb code — 2026-10-15

Two retained Pulsar receiver firmware images can now be read as native ARM Thumb code after removing **two interleaved framing bytes per 32 data bytes**. This is a concrete advance beyond the preceding container-only analysis. It does not decode the Nordic or CH32 payloads, recover an encryption key, or establish the receiver's physical chip identity.

## Original bytes and acquisition chain

The source is the historical Pulsar Hub v1.31 archive acquired from Pulsar's `https://bbb.pulsar.gg/` on 2026-09-10: [original archive URL](https://bbb-pulsar-cdn-huaadgambje7cub7.a02.azurefd.net/bbbpulsargg-cdn/PulsarHub/Pulsar_v1.31_setup.zip). The retained 52,541,101-byte ZIP has SHA-256 `14d34512f317039e53b5eb287802061ebb5283dadf897f37c4c032adc7e547d3`; its 53,163,352-byte installer has SHA-256 `f15b18c2f3af0bb852db29c0ff085ff5916c646cf762e914b4ecde7f618f69c5`. This pass statically extracted the following two files again with `innoextract`. Both are byte-identical to the retained original copies. No installer or firmware was executed.

| Original Sys64/bin file | Container bytes | Original SHA-256 |
|---|---:|---|
| `Pulsar-8K-Dongle-Merge-3710-5501-V2.07.bin` | 211,584 | `a13cc21fa977b3d269bd8cb9ab28f4e8d6e539c95ac797ed118ad14e87852a48` |
| `Pulsar-8K-Dongle-Merge-3710-5502-V2.08.bin` | 226,944 | `5151e480fb4b894292669d2da5cdf4baad88412a936dcce20f378eed4a9600b2` |

Both contain one image despite “Merge” in their filenames. Their container metadata names `CX52660`, places the payload at file offset `0x2000`, and supplies initial write address `0x7000`. The [preceding original-HIDUsb.dll analysis](pulsar-firmware-container-20261014.md) proves that the host copies the payload unchanged into update packets. The retained 64-bit `HIDUsb.dll` is also byte-identical across Hub 1.31, 1.32, and 1.32 rev2; those copies supply no distinct decoding implementation.

## Independently verified framing

Ordinary records consist of 32 data bytes and a big-endian CRC-16/CMS: polynomial `0x8005`, initial value `0xffff`, no reflection and no final XOR. A block of 32 `ff` bytes yields `000c`. The payload begins partway through a record: 22 data bytes precede the first two CRC bytes at payload offsets `+22,+23`; subsequent checksum slots repeat every 34 bytes. This agrees with `0x7000 mod 34 = 10`.

A separate Python implementation recomputes every complete record in each payload:

| Image | CRC-valid complete records | Metadata-shaped CRC exceptions | Entirely erased records | Unexplained mismatches | Deinterleaved bytes |
|---|---:|---:|---:|---:|---:|
| 5501 V2.07 | 5,974 | 2 | 5 | 0 | 191,428 |
| 5502 V2.08 | 6,431 | 2 | 0 | 0 | 205,884 |

The two exceptions in each image contain `53535353` and `42424242` markers in otherwise matching metadata-shaped records. They **do not pass the ordinary CRC formula**; their exact bytes, offsets, computed CRCs and stored words are preserved in the artifact. Their meaning and acceptance rules are unresolved. Initial and terminal partial records cannot receive a complete CRC check. The deinterleaver removes only the established framing positions and retains the corresponding 32-byte data portions, including metadata. This is not a claim that every original record has passed validation.

The upstream [ltchiptool BekenBinary implementation](https://github.com/libretiny-eu/ltchiptool/blob/ea6900ec52c0328d0317147a58b0c51ccf807893/ltchiptool/soc/bk72xx/util/binary.py) independently uses this same 32+2 CRC-16/CMS format. Its fetched source and CRC implementation are retained with immutable commit and hashes. The implementation here is independent, and reconstructing each source payload by reinserting its saved framing bytes reproduces the original payload exactly; a one-bit data change fails its CRC negative control. This corroborates the framing; it does not establish that the Pulsar `CX52660` label is a particular Beken part.

## Native code evidence

Removing the framing bytes joins split diagnostic strings into intact strings such as `hci_le_rx_test_v1_cmd_handler`, `hci_le_test_end_cmd_handler,opcode:%x`, `write sr error! cpu_reset!!!`, and `sr = 0x%x, val=0x%x` in both images. The original payloads already contain the underlying instruction bytes; the operation is CRC deinterleaving, not cipher decryption.

For native analysis, a derived ELF maps the deinterleaved 5501 data at `0x0200696a`, using physical-to-data conversion `floor(address / 34) × 32 + address % 34` and an analyst-selected `0x02000000` alias. The alias is corroborated by embedded code pointers; it is not a hardware address read. No RAM or peripheral segments are invented. The wrapper adds ARM Thumb analysis attributes and explicit analyst entry annotations; it preserves the decoded byte sequence exactly and is not a flashable firmware image.

REA/Ghidra 12.1.2 reads a coherent startup sequence at `0x02007900`: it clears `0x18000` bytes starting at `0x28000000`, calls initialization routines, sets SP to `0x28008000` via the literal at `0x02007930`, and branches through literal `0x02022451`. Native assembly and pseudocode are retained. The initializer at `0x02007de4` copies data from `0x02025300` into `0x28000000..0x28000150`. The observed indirect target at `0x02022450` then calls another embedded Thumb pointer, `0x02025b01`; native code at `0x02025b00` writes `0x28002900` to `0xe000ed08` and calls additional initialization routines. These named entries are analyst annotations, not recovered vendor symbols. The first query for the indirect target returned “no procedure exists”; a separate derived wrapper seeds that observed literal target as an analyst annotation so the indirect branch can be inspected without claiming automatic discovery.

The decoded 5501 SHA-256 is `2a5905c65a26f745bd0fafcc5f8a354c370165279ff95c13c6875bf06b635f47`; the decoded 5502 SHA-256 is `19e2971d54cfbf862fa6b457851c285baad0d1fb9d95df6c28e6f6067617f6e1`.

## Reproduction and remaining boundary

Machine artifact: [pulsar-firmware-decoding-20261015.json](../../research/artifacts/pulsar-firmware-decoding-20261015.json). Local evidence and the repeatable `decode_crc.py` live under `.mouselab-local/firmware-mining-round3-20261015/pulsar/`. Every native function record is linked with its hash; source containers, source payloads, fresh extractions, decoded images, wrappers and external corroboration have separate identities.

This establishes two readable receiver image identities and a repeatable transform. It does not establish modified-image acceptance, bootloader authentication, safe flashing, a transport implementation for Driverless, or decoding of the opaque Nordic/CH32 images. No target execution, HID traffic, flashing, pairing or production-code changes occurred.
