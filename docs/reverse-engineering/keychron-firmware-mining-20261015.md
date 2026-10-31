# Keychron original KFW container and M6 firmware boundary

The original Keychron Firmware Updater 1.02 establishes the saved KFW v1 container layout, its reversible nibble transformation, both CRC checks, and the exact original payload bytes used by the updater. The selected M6 payload remains opaque; this round does not recover its native setting dispatch, sensor driver, or storage layout.

The machine-readable record is [keychron-firmware-mining-20261015.json](../../research/artifacts/keychron-firmware-mining-20261015.json). Local evidence is under `.mouselab-local/firmware-mining-round3-20261015/keychron/`. No vendor application or firmware was executed. No HID, flashing, production code, or test edits were performed. The owned REA/Ghidra session closed successfully.

## Exact originals and provenance

The saved [official Keychron flash page](https://www.keychron.com/pages/how-to-flash-the-firmware-and-factory-reset-the-keychron-wireless-mice) links the selected file as **M6 1K (PixArt 3395) firmware (Telink 8273)**. It also links the original Windows Keychron Firmware Updater. The page snapshot SHA-256 is `011d7de74b3195c916cddb4c1128ef48473843feddbb4706d06690e50b9715d7`; exact UTF-8 byte spans and their hashes are in the record. These are vendor labels, not a physical silicon check.

Fresh retrievals on 2026-10-15 returned HTTP 200 and matched the retained originals byte for byte:

| Original | Bytes | SHA-256 |
| --- | ---: | --- |
| `keychron_m6_fw0.1.7_2504021714.kfw` | 107,675 | `b954a8333b36fbb6e8c2ea2dd3d58c08919995d4fdac8abb6ce650609549c74d` |
| `Keychron_Bt_Firmware_Upgrade_v1.02.exe` | 2,230,272 | `432480917a0f746c3c1ce7910d62b98ea239a22e17f40a1e6307cde1fb923f4a` |

The updater's historical page URL contains `https:///cdn.shopify.com/...`; the fresh request normalizes that malformed scheme separator to `https://cdn.shopify.com/...`. The exact fresh URLs and retained response headers are recorded. Acquisition-manifest filename associations alone were not used as the provenance conclusion.

## Container recovered from native updater code

Direct installed REA used Ghidra 12.1.2 on the original x86 PE. At `0x401be0`, the loader reads the source file, checks a nibble-decoded `kfw` marker and version 1, calls `0x401d90`, copies the returned body slice, and compares its CRC. At `0x401d90`, a `ROL AL,4` loop transforms every file byte temporarily; six tag/length/value fields follow the four-byte magic/version prefix. A second loop reverses the complete transformation before the body is copied. Thus the emitted body is the **original on-disk slice**, not the nibble-rotated body.

For this M6 file, the decoded header is 43 bytes:

| Tag | Value offset | Length | Decoded value | Observed use |
| --- | ---: | ---: | --- | --- |
| 1 | 6 | 6 | `KCH_M6` | model string |
| 2 | 14 | 5 | `0.1.7` | firmware version string |
| 3 | 21 | 4 | `0x9a466ecc` | CRC accumulator of original body |
| 4 | 27 | 4 | `0` | update metadata word; exact address semantics unproven |
| 5 | 33 | 4 | `107632` | original body length |
| 6 | 39 | 4 | `0x690d2b06` | CRC accumulator of decoded header bytes `[0,37)` |

Numeric words are little endian. Values are preceded by one-byte tag and one-byte length. The CRC routine at `0x406a50` uses reflected polynomial `0xedb88320`, initial state `0xffffffff`, and **no final XOR**. Consequently its result equals `zlib.crc32(bytes) ^ 0xffffffff`. Header CRC, body CRC, and exact `headerBytes + bodyBytes == fileBytes` all match independently. Tag 3 is a checksum, not a build timestamp.

The extracted M6 body is source bytes `[43,107675)`, 107,632 bytes, SHA-256 `259c3094d016adcb5bffd017fff40fc721303d11640b5ebe4edcbf1571635e5e`. It is retained as `m6-original-payload.bin`. The parser was independently applied to the 19 saved `.kfw` originals in this acquisition directory: every sample matched KFW v1, its header CRC, its body CRC, and its length. This is coverage of those exact saved files, not every Keychron firmware format or model.

## Original transfer path and remaining native blocker

The load branch at `0x409950` selects `.kfw`, calls the container loader, stores the returned body pointer and length, and retains its parsed metadata. The state machine at `0x409080` advances through compatibility, bootloader/protocol negotiation, update mode, data transfer, and CRC checking. Its data state passes `bodyPointer + offset` in chunks of at most 16 bytes to `0x407810`.

`0x407810` copies those bytes into a command beginning `0x64`, with protocol-dependent control bytes, and calls `0x407a70`. The latter adds report framing, sequence, and a 16-bit byte sum, copies the command bytes into the report, and calls Windows `WriteFile`. This inspected route carries the original payload bytes; it does not decode them into a plain native image before transmission. These are static call and data-flow observations, not a live update trace.

The original body has approximately 7.998 bits/byte entropy and no recovered native mapping. That does not prove a particular cipher, key, compression scheme, signature format, or MCU instruction set. The official page's Telink 8273 label also prevents treating a guessed Cortex-M vector interpretation as native proof. Further work needs the corresponding bootloader/image decoder or an independently justified Telink image format before sensor, storage, and settings dispatch can be attributed. No native firmware REA import was fabricated to bypass this boundary.

## Evidence and validation

The record retains 12 native function dossiers, each with its REA evidence ID, original PE SHA, dossier SHA, complete function-body ranges, and original source bytes/hashes. Six Ghidra source mappings were independently checked against the PE section table. Core evidence IDs are:

| Function | Evidence ID |
| --- | --- |
| `0x401be0` file/body loader | `ev_da666eea6561879330d6858a4a7cdf24d6dac80acac2b76961ce1615ac7c9665` |
| `0x401d90` nibble/TLV parser | `ev_f2a4f9ea4c0a68dc601c1fccfa090a3087d7f9d7ee38713a17e9d1404823be0b` |
| `0x406a50` raw CRC32 | `ev_40eb3ba7f29639eb9cbc00db6dde1ae048eddbebba32cdd86b9c751b1ff3f628` |
| `0x407810` original chunk copy | `ev_dcb0f70eddc17c47d2fb8cd3fd7ad2ec071f130493d43e033d0efc522743446c` |
| `0x407a70` report/WriteFile path | `ev_1cd0bc2532620a664f341e52d38b21b09c886fe7f751483f7d2811f8b0944acd` |

`build_report.py` validates the originals against fresh downloads, all 19 container checks, all stored native results, and all six mappings while building the artifact. Ghidra's register-based recovered signatures contain decompiler artifacts; arguments omitted from pseudocode were checked in the assembly, including `ECX`/`EDX` pointer and length inputs. REA reports Ghidra 12.1.2 as accepted but bridge-verified against 12.1.4; this provider limitation is preserved in the raw dossiers and record.
