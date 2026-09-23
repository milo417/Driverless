# Bloody Esports R01: ordinary sensitivity evidence

## Scope

This record applies only to the saved BloodyEsports V2026.0525_MUI package. Its archive SHA256 is `7f91cfb752fde9a63ba2235aade5e8b987adcad584f961526148014f2bb6dec6`. The selected member `program files/BloodyEsport/BloodyEsports.exe` has SHA256 `27b50cd17b9e35be686b2539f456e53abb88b48613dcb37eae1267460e50d471`, is x86, and reports inner software version 1.0.0.0. These versions do not identify mouse firmware.

The source directory is `output/reviews/brand-parallel-20260912/pro/bloody/`. `ES_COMPONENTS.json` records the original member names, extraction command, CRC, size and hashes. `ES_TEXT_INDEX.json` records the raw UTF-16 line offsets of the English UI data. `ES_NATIVE_SURVEY.json` and `es-static/*/INDEX.json` bind navigation to the original executable. Virtual addresses below assume image base 0x400000. Code raw offsets in this section are VA minus 0x400a00.

There is no shared registration, live HID adapter, firmware operation or configuration-write API. The new parser is offline and read-only. A caller-supplied source tag limits accidental family reuse; that tag does not authenticate an image or a device.

## UI to image

The published `TtabMouseSensitivity.FormCreate` method is at VA 0x5aaa08. Its instance WindowProc assignment at 0x5aa546 points to 0x5aadbc. An earlier VMT-slot hypothesis failed and is preserved in `FAILURES_AND_LIMITS.json`.

The ordinary apply routine at 0x5b3698 reads five UI slots, stores the cached X/Y values separately, calls the local configuration function 0x45f27c, and sends message 0x420 through the hidden `TtheIOM` form. Local configuration writes and UI messages provide no device persistence proof.

`TtheIOM` has VMT 0x119edf8 and a distinct WindowProc assignment at 0x429269 to 0x429474. The message table at 0x4299ce dispatches 0x420 to 0x42d2b3. This branch creates a 256-byte sensitivity image at object offset 0x847c, then posts message 0x419.

| Image byte offset | Observed source operation | Parser exposure |
| --- | --- | --- |
| 0..3 | Two stored header words; marker handling differs between paths | Raw words only |
| 4..5 | Sum of LE16 words 4..127, modulo 65536 | Stored and computed sum |
| 6..7 | Sum of each LE16 word times its word index, modulo 65536 | Stored and computed weighted sum |
| 8..9 | Cached stage count minus one, stored at 0x42d2e2 | Raw count and derived count |
| 10..11 | Selected matching stage, initialized at 0x42d2e9 | Raw selected word |
| 12..41 | First five observed six-byte stage entries, three LE16 words each | Raw X/Y/extra words, unresolved units |
| 42..59 | No new semantic claim | Preserved in full raw image |
| 60..61 | Polling encoding at 0x42d470..0x42d49f | Known source formula values only |
| 62..255 | Mixed additional data and unknown/reserved fields | Preserved in full raw image |

The polling branch writes 0x11 for 2000 Hz and otherwise divides 1000 by the UI polling value. The parser maps only the five observed UI values: 8 to 125, 4 to 250, 2 to 500, 1 to 1000 and 0x11 to 2000. An unknown word remains unknown. This mapping establishes no model's supported rates.

DPI conversion is sensor-dependent. The ordinary image branch calls 0x439314, which selects different functions according to an identifier held at 0x12c28e0. The five stage words are not exposed as DPI. The identifier's connection to each ES model and its firmware has not been established.

## Transfer and response boundaries

The native HID wrappers 0x1150b8c and 0x1150cf4 open a path, query HIDP_CAPS, and pass its FeatureReportByteLength to HidD_SetFeature and HidD_GetFeature. A 72-byte local allocation does not prove a 72-byte device report.

The generic read helper 0x518cac sends a request with an eight-byte header, receives a feature report, compares all eight header bytes, and copies response data from offset 8. This helper's checks must not be generalized to the separate command-0x2f readers.

Message 0x419 selects ordinary image writers 0x4169c8 or 0x416cfc through 0x53d058. Both operate on 256-byte images and the two checksum values. The first path uses word-addressed operations and the second uses a separate extended request layout. The model/connection condition selecting the paths is unresolved.

The first checksum reader 0x51a618 constructs `[07,2f,00,addressHi,addressLo,00,00,00]`, then copies eight response bytes from offset 8. The extended reader 0x51aa00 constructs report 7 / command 0x2f, places a dword count at offset 24 and a dword address at offset 28, and copies `count * 4` response bytes from offset 32. Its count is bounded above by two. Both source readers check the returned command only. They do not prove returned address association or a complete fresh sensitivity image.

The observed write routines return success on checksum agreement or after successful component operations. No independent full post-write GET was found in the inspected ordinary routines. Equal native checksums can occur for different images. The tests include such a collision and the parser always reports `persistenceVerified: false`.

## Implementation and next gates

`research/protocols/bloody-esports-image.ts` preserves the complete input, rejects incomplete images and foreign source scopes, exposes copied raw bytes, freezes decoded metadata and compares every byte when asked to diff two supplied images. It neither changes an image nor sends a request.

Transport/session work remains blocked on source evidence for the exact model, firmware and connection identity; descriptor report length; the selector for the two request layouts; a complete fresh sensitivity GET; and trustworthy response association. Further work must establish these before baseline rereads or post-write persistence checks can be implemented. No default memory address or sensor conversion is inferred.

Wireless 8KM-Esport / SG5, Wireless M-Esport, WorkShop8 and Bloody7 remain separate families. Their byte layouts are not inherited from this parser. The SG5-compatible static extraction request is recorded in `ACQUISITION_REQUESTS.md`.

## Ordinary single-key boundary

The selected `KeySet/English/KeyCodes/KeyCodes.txt` maps image indexes to bitmap filenames. `Region_kernel4_SeriesES5/ES7/ES8/ES9.txt` supplies UI regions and image indexes. Neither file establishes wire key codes, firmware coverage or device identity.

The bounded KeySet call sites 0x5979fb and 0x597e8c send message 0x418 through 0x418e04. The receiving branch at 0x42ce9c tests a larger configuration vector and selects 0x4155e4 or 0x4160e0 via 0x53d058. Those entries lead into bulk configuration compilation. An isolated ordinary-key transaction, its complete GET and preservation of other action entries have not been proven. No key encoder, bulk action compiler or macro support was implemented.

The separate KeySet message 0x405 at 0x5a2c85 reaches 0x42e90f, calls information reader 0x51b904 and checks byte 17 of its returned information structure. That UI gate is not a complete key-map GET. Its broader meaning is unresolved and no gate was bypassed. `es-static/keyset-message-sites/INDEX.json` and `es-static/keyset-save-boundary/INDEX.json` retain the source byte ranges.
