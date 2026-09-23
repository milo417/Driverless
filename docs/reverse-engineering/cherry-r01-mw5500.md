# CHERRY R01 offline mouse configuration analysis

The implementation consists of `research/protocols/cherry-r01-mw5500-codec.ts` and `research/protocols/cherry-r01-mw5500-images.ts`. Both are standalone and unregistered. They do not access HID or establish a hardware session.

The evidence root is `output/reviews/brand-parallel-20260912/pro/cherry-r01/`. Read `HANDOFF.md`, `SOURCE_EVIDENCE.json`, `MW5500_PROTOCOL_EVIDENCE.md`, `MODEL_FEATURE_MATRIX.json`, `BLOCKED_ACTIONS.json` and the two validation records before considering integration.

## Contracts

Settings return a nine-byte logical frame and a separate eight-byte WebHID payload candidate with report ID zero. Read builders retain the source's 65-byte logical allocation while exposing the eight bytes actually retained by its transport wrapper. Neither representation is automatically transmitted.

DPI, rate, LOD, response and sleep values are encoded source fields. The codec's width or raw-enum acceptance does not establish a device's supported physical range, connection mode, or firmware behavior. Six DPI slots and seven parsed key records reflect the observed reader/configuration extent.

Sensor and calling-mode changes require a prior raw byte and preserve fields outside the requested patch. Parsers retain the full input image, preserve unknown enum values, respect DataView byte offsets, and reject incorrect lengths. Images must already be normalized to exactly 64 bytes. They are not authenticated HID responses.

There is no device selector, ACK decoder, retry, timeout, disconnect handler, complete GET session, save command, or write/readback claim. Error-like setting frames remain opaque observations. Source transport paths that swallow send failures are not adopted.

## Verification status

The directed test file is `research/tests/hid-cherry-r01-mw5500.test.mjs`. Its 31 passing cases include 18 source-derived expectations and 13 synthetic boundary cases. All inputs are synthetic; there are zero hardware tests. The fixture records independently calculated bytes and source ranges. A strict TypeScript check was run only for the two new modules.

Utility 3.11.2 and Legacy Utility 1.1.2 remain separate incomplete implementation families. Current release-note associations do not qualify hardware. The Legacy family remains limited to MC 9620 FPS. CHERRY and CHERRY Xtrfy share one analysis lane for the identical current Utility original.
