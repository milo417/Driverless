# Bloody WorkShop8 R01 ordinary image evidence

## Source boundary

The original is `BloodyWorkShop8_V2026.0723_MUI.exe`, SHA256 `3532a989176b671afd2e73c81a0b2e123276d098dd56f486699b8530f8bfdd45`. The saved download page's 0724 label and the actual 0723 basename remain separate observations. Neither is a mouse firmware version.

Member `program files/BloodyWorkShop8/BloodyWorkShop8.exe` is 23,155,224 bytes, SHA256 `0fe5cf964a220b697b750f9080afa59bcdfd85df5bf466d01131da375ef4ad26`, x86, inner FileVersion/ProductVersion 1.0.0.0. The independent Bloody7 member has a different SHA and is not admitted by this parser. No ES or SG5 source identity is accepted.

All evidence is in `output/reviews/brand-parallel-20260912/pro/bloody/`. `WORKSHOP8_COMPONENTS.json` binds eight selected members to the original archive. `workshop8-outer/INDEX.json` records the complete member path check before extraction. The first unar attempt misidentified the SFX envelope and extracted no files. `STATIC_RECOVERY02.json` preserves that failure. A static carve at verified offset 646144 supplied the RAR5 payload; `workshop8-outer/PAYLOAD_EXTRACTION.json` records exact derived bytes, hash, extraction command and exit 0. No vendor executable was run.

The other listed application helpers, DLLs and action demonstration program were not needed or executed. Firmware, receiver and pairing/update completeness remains unknown. The selected `ini/UsbID.txt` stays opaque binary and is not a VID/PID or model allowlist.

## Independent ordinary call chain

`WORKSHOP8_ORDINARY_SURVEY.json` binds the following addresses and their RTTI to this executable. Each `workshop8-static/*/INDEX.json` stores source SHA, raw offset, VA range and range hash.

| Evidence | Native location | Meaning |
| --- | --- | --- |
| Rate form creation | 0x73c184 | `TtabSensitivityReportRate.FormCreate` |
| Form event binding | 0x73c076 to 0x73c304 | Instance WindowProc; no ES address reused |
| UI capability selection | 0x73e879 onward | Capability word 0x160f778 branches on 500/1000/2000; model mapping unresolved |
| Displayed rate selection | 0x73ec85..0x73ed12 | UI values 125/250/500/1000/2000 |
| Ordinary apply | 0x73f4e8..0x73f5db | Copies selected value into local configuration, then sends message 0x420 |
| Main event binding | 0x44c691 to 0x44c844 | Separate `TtheIOM` instance handler |
| Message table | 0x44cdaa, entry 7 | Message 0x420 goes to 0x4505a9 |
| Image construction | 0x4505a9..0x4507eb | Builds a 256-byte image at object offset 0x847c, then posts 0x419 |
| Save selection | 0x4504f4..0x4505a4 | Selector 0x607d54 chooses 0x43c5c4 or 0x43c8f8 |

The construction path stores count-minus-one at byte 8 and selected slot at byte 10. Five six-byte entries start at byte 12. Their X/Y/extra words result from sensor-specific converter 0x45be74, selected using identifier 0x160e238. The identifier's model, firmware and connection coverage has not been established, so the parser exposes raw words without DPI units.

The polling encoding is independently observed at 0x450750..0x450778: image byte 60 contains LE16 0x11 for 2000 Hz, otherwise 1000 divided by the chosen UI rate. The parser maps only 8/4/2/1/17 to 125/250/500/1000/2000 and preserves all other values as unknown. The code does not turn a UI option into a supported model capability.

## Checksums and missing readback

The normal writer 0x43c5c4 and extended writer 0x43c8f8 independently copy 256 bytes and compute sums of LE16 words 4..127. The weighted sum multiplies each word by its word index. Both sums wrap to 16 bits and occupy bytes 4..7; bytes 0..3 lie outside checksum coverage.

The normal writer calls 0x59f788 for header/checksum information and may return true when marker and checksum fields agree. The extended writer calls 0x59fb70 with count 2 and also compares a cached active-slot value. These are distinct read entry points whose full response association still needs review. The inspected write routines do not establish a complete independent post-write sensitivity GET. A checksum collision test demonstrates why equal sums cannot prove saved bytes.

The state-control helper 0x5a0f2c and the model-dependent selector remain unimplemented. No ordinary write request, memory address, live HID transport or hardware session is exposed.

## New code

`research/protocols/bloody-workshop8-image.ts` is an independent, source-pinned offline parser. It copies all 256 input bytes, preserves unknown data and out-of-range words, freezes metadata, returns copied raw bytes and provides an all-byte diff of two supplied complete images. `hardwareQualified` and `persistenceVerified` always remain false.

Before adding a transport session, establish actual device/firmware/connection identity, descriptor report length, the selector for the two wire formats, a complete fresh image GET and response association. Isolated ordinary key-map semantics and its unknown-action preservation need separate evidence. No macros, rapidfire, complex actions or activation work was performed.
