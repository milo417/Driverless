# Attack Shark official driver round 2 — 2026-09-08

The official sources establish **three distinct paths**, not one Attack Shark protocol. No runtime/catalog entries were enabled. The deliverable is a reproducible evidence map and concrete integration boundaries. No vendor executable or JavaScript was executed, and no HID, pairing, reset or firmware command was sent.

## Sources and reproduction

The [official download page](https://attackshark.com/pages/driver-download) links the [Controlhub app](https://controlhub.top/AttackShark/) and [X3PRO desktop ZIP](https://download.attackshark.pro/ATTACKSHARK/X3PRO/ATTACKSHARKX3PRO.zip). The root task downloaded these files into `.mouselab-local/pipelines/brand-round2-20260908/root`; this subtask statically unpacked the desktop archive.

| Source | Bytes | SHA-256 |
| --- | ---: | --- |
| Controlhub `assets/index-BLQzAg-a.js` | 834303 | `e72abd7464a9a268d37145a5c7b72aac5c4bf7584f8cacfe3e12fa586e5b71c5` |
| Controlhub `attackshark-cfg.json` local copy | 57323 | `5fe005f5289ce6e318553b6a8b34ecc67531f8162d6476bd32ec580edadd0734` |
| Controlhub sensor configuration | 19778 | `41f211ceff796ab0b529552e9df2617824fd3c8995862fe92455a64b8d3f7242` |
| X3PRO ZIP | 108000166 | `80d4bd198fbc70b4ea9e3382079c1d990a3385d8f1e1ab4231d08d0022cd9867` |
| Desktop `dist/js/index.90ab6ab4.js` | 2601126 | `be46ddbeafb6f8d69473f20c7c8898006d0fa0da9d9f607db608aa7a344c264a` |

The ZIP contains `Attack Shark_v4_setup_3.2.24_WIN2026088.exe`. Static `7z x` extraction of this NSIS executable produces `$PLUGINSDIR/app-32.7z`; extracting that archive produces a plain Electron `resources/app` directory, **not an ASAR**. Package metadata names Attack Shark Driver v4, version 3.2.24. Extracted files reside under `root/attackshark/`.

Run `python3 scripts/research/extract-attackshark-round2.py` from the repository root. It reads files as bytes/JSON, verifies the pinned Controlhub bundle hash, records source hashes and original UTF-8 **byte** spans, and runs six independent synthetic arithmetic checks. It writes [the source artifact](../../research/artifacts/attackshark-round2.json). Formatted JavaScript character offsets must not be substituted for the recorded byte offsets; the native bundle contains multibyte text.

## Controlhub: report 8, EEPROM blocks, CID 124

The configuration provides VID `0x3554`, wireless mouse PIDs `FB43`, `FB44`, `F517`, `F50D`, `F510`, and wired mouse PIDs `F5F6`, `F515`, `F50E`, `F516`. These are a global mouse filter, **not per-model USB mappings**. Keyboard PIDs in the same configuration are excluded from this analysis.

The bundle's collection gate requires exactly one input and one output report in a collection and output report ID 8. It does not check usage page, usage, input report ID or report item bit lengths. That gate proves the vendor's selection rule, not a complete safe descriptor signature.

All offsets below exclude the HID report ID. The browser sends report ID 8 separately with 16 data bytes:

| Data offset | Meaning |
| --- | --- |
| 0 | Command |
| 1 | Status/reserved, zero in requests |
| 2–3 | EEPROM address, big endian |
| 4 | Data length; mouse route adds zero, keyboard route adds `0x80` |
| 5–14 | Up to 10 bytes of command data |
| 15 | `(0x55 - 8 - sum(bytes[0..14])) & 0xff` |

Relevant command IDs: identity `1`, driver-online `2`, device-online `3`, battery `4`, EEPROM write `7`, EEPROM read `8`, current-profile read `14`, profile select `15`, firmware read `18`. There is no command 16 identity enumeration in this command table. Do not send ATK's enumeration probe to this family.

Identity request command 1 has length 8: four random bytes followed by four zero bytes. The response handler reads CID/MID/type at **data offsets 9/10/11**—equivalently offsets 4/5/6 within the command data that begins at data offset 5. It checks status byte 1 equals zero. The observed JavaScript does not verify the random challenge, response checksum, or complete response length. A future adapter must validate these where justified by captures rather than inheriting the vendor's permissive handler.

Type mapping in the handler: 2 = wired 1 kHz; 3 = wired 8 kHz; 0 = wireless 1 kHz; 1 = wireless 4 kHz; 4 = wireless 2 kHz; 5 = wireless 8 kHz; 6 = charging base. Charging-base and keyboard endpoints must not be treated as mice.

The configuration has CID 124 and 18 expanded MID entries:

| MIDs | Sensor | Configured maximum |
| --- | --- | ---: |
| 1–5, 10–12, 18 | 3950 | 42000 |
| 13–17, 21 | 3955 | 52000 |
| 19, 20, 22 | 3955 | 60000 |

These rows do not contain marketing model names. Download-page links such as F1 Air/V2 Air/RS6/RS3/X11 Ultra/X8-family/G3 Pro/V5/R11 Ultra pointing to the hub do not prove which MID belongs to each product. Do not invent that join.

EEPROM fields include rate at 0, stage count at 2, current stage at 4, LOD at 10, ordinary DPI records at 12, debounce at 169 and motion sync at 171. Scalar writes send a value and complementary byte summing to `0x55`. Block writes split into at most 10-byte pieces. The vendor handler updates its cached EEPROM before full transaction matching; a runtime should not reproduce that ordering.

3950 DPI records are four bytes per stage at `12 + 4*stage`: X low, Y low, packed high/extension bits, checksum. Base DPI is `(scalar+1)*50`; extension bit 0 doubles the value (the general decoder also processes extension bit 1). The configured 3950 ranges use extension `0x00` through 30000, and paired X/Y extension `0x11` above 30000 with 100-DPI steps. A model's configured maximum still constrains this sensor range.

3955 records are six bytes per stage at `6912 + 6*stage`: X low/high, Y low/high, packed extra high/extension bits, checksum. Base DPI is `scalar+1`; the upper range doubles this value above 42000. It is not the ATK Ultra 10-DPI scheme. The checksum on either record makes the record sum `0x55` without adding a report ID.

Synthetic records: 3950 800 DPI = `0f 0f 00 37`; 3950 42000 = `a3 a3 55 ba`; 3955 800 = `1f 03 1f 03 00 11`; 3955 52000 = `8f 65 8f 65 11 5c`. These are arithmetic fixtures derived from static code, not captured device traffic.

Key original Controlhub byte spans: command table `[160546,161311)`, EEPROM layout `[161386,162208)`, collection gate `[168339,168762)`, response handler `[173000,181182)`, checksum `[181563,181643)`, identity request `[182778,183111)`, EEPROM I/O `[197047,197776)`, DPI decode `[200539,202119)`, DPI encode `[208351,210692)`.

## X3PRO: same product name, two implementations

The **official desktop package** supplies the following mapping, including loader and inheritance evidence:

| Internal ID | USB VID:PID | Loader/model | Protocol implementation |
| --- | --- | --- | --- |
| 1660 | `3151:402A` | `mouse_x3_8k` → `4fe874ad.js` | `a47b73c8.js` CommonMs8KPan1080 → `e433cdfc.js` |
| 3015 | `3151:503A` | `mouse_ry6608_qfn48_x3pro_3395_8k` → `39e222d4.js` | `65d74469.js` CommonMSCH585 |

Both catalog rows specify X3PRO, PAW3395, six configured stages and 50–26000 DPI with step 50. Both matching filter rows specify usage page `0xffff`, usage 2, interface 2, report rate 8000. Their omitted report definitions fall back to **Feature Report 0, 64 data bytes** in the shared transport class. This is source-declared report configuration, not a measured descriptor.

The shared identity command is `0x8f`; a response must begin `0x8f`, and internal model ID is uint32 little endian at data offset 1. The command encoder pads short commands to nine bytes and, for Bit7 checksum mode, sets byte 7 to `0xff - (sum(bytes[0..6]) & 0xff)`. Feature transport then pads to 64 bytes.

Command semantics differ materially. The Pan1080 table uses option-parameter-1 get/set `0xd4`/`0x54` and report-rate set `0x04` with profile in byte 1 and rate in byte 2. The CH585 implementation uses DPI get/set `0x90`/`0x10` and report-rate get/set `0x88`/`0x08`, with rate in byte 1. The CH585 DPI layout stores eight X uint16 values from byte 8, eight Y values from byte 24, RGB triples from byte 40, and current slot at byte 2. Its model config exposes six stages; preserving unused stages requires an actual read before mutation.

The desktop shared transport also implements explicit 2.4 GHz routing and readiness: `F6` selects mouse/keyboard, `F7` reads status, `FC` read notification, and `FE` transfer-length notification. It distinguishes USB, Bluetooth and 2.4 GHz connections. A direct feature send/get adapter is not sufficient evidence for the receiver path. No upgrade paths were executed or implemented.

Key original native-index spans: model 1660 `[520703,520937)`, model 3015 `[547016,547304)`, filter rows `[1173166,1173267)` and `[1173475,1173576)`, default report `[1702603,1703054)`, command checksum `[1714118,1714348)`, identity `[1723110,1723328)`. The artifact records source hashes and spans for loader files, inheritance files, protocol tables and CH585 DPI/rate methods.

## Reuse and remaining work

Existing `eeprom16` ATK/VGN sessions must not claim either X3PRO path. Controlhub shares some EEPROM offsets and the `0x55` arithmetic pattern, but requires a distinct identity operation, descriptor gate, type gate, response validation and sensor codec. Reuse may occur through small pure byte/checksum utilities after tests; the existing family enum or live transport should not be broadened on this evidence alone.

Before enabling Controlhub: establish descriptor shape (usage/report IDs/lengths), bind marketing names to CID/MID from authoritative material or device identity, and validate successful/error response matching and readback. Before enabling X3PRO: require internal ID rather than display name, select the correct command family, classify USB versus receiver, and verify the receiver synchronization and response behavior. These are source-specific missing links, not an assumption that the protocols are unknowable.

Pinned public OpenMouse source at commit `3e044d06b6bec9f869cbd1fdfdff32c4fbeb5ca4` was consulted only as a comparison. Its Attack Shark file covers older `1d57`, `25a7` and `373e` families, and does not establish this Controlhub `3554` or X3PRO `3151` mapping. It has no declared license in the checked material; no implementation was copied.
