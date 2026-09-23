# ASUS ROG Gear Link R01 offline read layouts

Targets: P713 Harpe Ace Aim Lab Edition view 6802 version 1.00.06 and P714 Keris II Ace view 6934 version 1.00.04. This research adds no registered device support and no hardware session.

## Pinned evidence

P713 dependency BY--oeMX SHA256: `9934ac8c0726f40108195c8a51bbcf79ac77b15ce926a6064d394cb9c3357edc`.

P714 dependency CEOYheup SHA256: `73b16e87d2faa0b8321b7d27f59bcb85b2b3ca94e9fb6dab47d33071a5a7d5c2`.

The separate method bodies, byte offsets and hashes are in `output/reviews/brand-parallel-20260912/pro/asusrog/DUAL_MODEL_READ_LAYOUT_PROOF.json`. Source-only identity tables explicitly list vendor 2821 and separate USB product IDs 6802/6934, control usage page 65281, event page 65473 and usage 1. Physical interface numbers, report IDs, input report lengths and firmware admission remain unknown.

## Logical read payloads

| Field | Four-byte request/reply prefix | Minimum consumed response bytes |
| --- | --- | --- |
| Device information | `12 00 00 00` | 19 |
| Performance | `12 04 00 00` | 20 |
| Split DPI | `12 04 02 00` | 20 |
| DPI colors | `12 04 03 00` | 16 |

The independent vendor command builders pad USB GET payloads to 64 bytes. A HID report ID is outside these logical bytes and is dynamically selected by the vendor factory. The offline response parser accepts sufficient logical bytes and preserves all trailing data; its 4096-byte maximum is a resource bound, not a device report contract.

Performance words at offsets 4, 6, 8 and 10 use `(LE16 + 1) * 50`. Offset 12 is a polling word: low nibble USB/RF, next nibble booster, top nibble BLE, with bits 8..11 retained as unknown. Codes 0..6 map to 125, 250, 500, 1000, 2000, 4000 and 8000; other codes remain unknown. Parsing a BLE or booster field does not enable either transport. Offset 14 remains a raw button-response value; offset 16 remains a raw snapping value; byte 17 is preserved; offset 18 is signed LE16 angle data.

Split DPI contains four X/Y pairs from offsets 4 through 19 using the same independently confirmed unit. Color triples occupy offsets 4..15. Device information preserves raw firmware words, counts and current DPI fields; only the source's profile-byte-plus-one conversion and version text formatting are applied. Synthetic fixture firmware strings are not supported-device firmware evidence.

## Cache and persistence boundary

Both actual model pages require Companion and pass `useStorageData:true` to the DPI/performance hooks. P713's service getConfig operation returns host file_data. A cached file, JSON success result, transmitted command or matching request echo cannot demonstrate a new device observation or saved state. The direct library's four-byte response matching does not establish a robust transaction nonce or stale-reply boundary.

All decoder results are immutable offline observations with `deviceReadConfirmed:false`, `persistenceConfirmed:false`, and `freshness:"unproven"`. The identity inspector always denies physical access. No write encoder, transport session or SAVE operation is included.

## Version differences

P713 desktop Gear 1.0.3.2 declares 100..36000 DPI while web 1.00.06 declares a 42000 maximum. P714 desktop Gear 1.0.2.0 and web 1.00.04 declare 42000. Desktop split-axis UI flags differ from web flags. P714's VersionList dongle SDK v1.0.0.8 differs from its component config 1.00.09. These observations must remain separate until firmware and package applicability are proved.

## Verification and integration

The single-process test entry `research/tests/hid-asusrog-gearlink-r01.test.mjs` passed 47 synthetic tests. The explicit two-entry TypeScript check passed afterwards. Fixed vectors are independently hand-derived from the two sources. Validation covers logical headers, lengths, byte views, units, unknown fields, immutable observations, source identity rejection and lack of false freshness/persistence claims. It does not cover live HID, physical report descriptors, asynchronous sessions or write persistence.

See the local handoff directory for validation logs, hashes, channel matrices and missing native material. Its `BLOCKED_ACTIONS.json` records an explicit final-coordination diagnostic block. That diagnostic and all inherited stopped operations remain closed. This document does not authorize integration, new acquisition, another family or another run window.
