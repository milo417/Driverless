# Redragon R01: regional packages and unbound HUBX experiment

Status: unregistered; no physical mouse admission.

Evidence root: `output/reviews/oem-expansion-20260912/pro/ajazz-redragon/`.
Package metadata, complete/incomplete sources and exact model labels are in
`PACKAGE_FAMILY_MATRIX.json`, `MODEL_FUNCTION_MATRIX.json` and `SOURCE_INDEX.json`.
International software listings, regional catalogs, combo mouse packages,
M995 Wired/Pro and HUBX remain separate. Download counts are not support counts.

## Desktop evidence

Static Inno extraction selected only `app/Config.ini`. No executable or DLL
was executed. Exact commands, return codes, source hashes and decoded text are
in `native-static/RESULTS.json`, `native-static/CONFIG_EVIDENCE.json` and
`NATIVE_MODEL_EVIDENCE.json`.

| Package | Software version | Decoded sensor label | Decoded component labels |
| --- | --- | --- | --- |
| M814RGB-PRO / M814W shared package | 1.0.0.4 | 3104 | CX52850P, CX52650N, CH32V305 |
| M816-STD | 1.0.0.43 | 3311 | CX52850E, BK2481 |

The M814 configuration carries MID 7, six DPI grades and a different range
table from M816 MID 26. Both use the title `Mouse Drive Beta.exe`, which is
insufficient to merge their protocol families. The base64-decoded VID/PID text
still contains a manufacturer prefix. Its suffix interpretation has not been
traced through executable code and is not registered as a runtime filter.
These are source configuration defaults and labels, not live device state.
Firmware versions and complete GET/SET behavior remain unknown for these
desktop packages.

## HUBX source and boundary

Original app: `.mouselab-local/oem-expansion-20260912/redragon/raw/e52929bc59db-app-CR8GoXnr.js`.
SHA-256: `6f65c7900714631a0d8af469644cc4cb1edaa0cf171e732481ac2606e7b8a4b0`.
`PROTOCOL_EVIDENCE.json` preserves original method ranges and hashes.

The static `ca` product catalog contains 25 entries and zero mouse entries.
This is evidence about that literal catalog, not proof that every remote HUBX
configuration has been found. No desktop model has been mapped to the reviewed
sensor class, report descriptor, firmware, connection mode or report ID.

### Reviewed 55-byte sensor class

Class `va` has distinct GET and SET methods plus a store decoder. `ppt` builds
GET `[34,33,0,1]`; `gpt` builds SET `[35,34,0,1,0,55,0]`; `O9` builds identity
GET `[2,1,0,1]`. These arrays use decimal values. SET checksum byte 0 is the sum
of the remaining packet bytes modulo 256. GET strips seven leading bytes and
one trailing byte. The experimental 63-byte envelope follows those operations
and the 55-byte SET length; no mouse descriptor proves that length yet.

The preserved body is 55 bytes: sensor info at 0, raw rate at 1, DPI identity at
2, LOD at 3, flags at 4, unknown byte 5, seven raw DPI slots at 6..19, optional
lighting and unknown areas at 20..33, and 21 color bytes at 34..54.

`planHubxSensor` copies the entire body and permits only rate code 0..5, LOD
1/2, and the reviewed masks for angle snapping (1), ripple control (16), motion
sync (32) and high-speed mode (64). Unknown flag bit 7, other flags, DPI slots,
colors and unparsed regions survive unchanged. The received identity body is
retained and conservatively compared without inventing volatile-field rules.

`RedragonHubxSyntheticSession` reads identity, sensor and identity again,
freezes the patch, compares a fresh prewrite snapshot, sends one SET and then
reads identity/sensor/identity independently. An ACK never confirms state.
Failures clear the snapshot. Timeouts quarantine the session and prevent late
responses from publishing success or triggering automatic write retries.

The module deliberately has no HID adapter, VID/PID matcher or report ID.
Request correlation and context are synthetic host metadata. The body copy
strategy and response framing need real source-level round-trip evidence
before integration; passing memory-peer tests cannot provide that evidence.

### Excluded PIX feature-report class

The separate `ti` class has empty getters for LOD, line correction, DPI,
ripple, motion sync, rate, current DPI and sleep. Its corresponding store
`fetch()` returns true without I/O. Those paths do not establish independent
readback. The feature-report family's command layout is not merged with `va`,
and its setters were not implemented. Factory reset, firmware and pairing
operations are outside this lane.

## Validation and next evidence

Aggregate lane validation: 62/62 synthetic tests and explicit TypeScript checks
passed with exit 0 in `ATTEMPT02/RESULTS.json`; ten explicit test inputs match
their pre-run hashes. Unknown-byte preservation, failed/lost writes, wrong
replies, state invalidation, close, timeouts and recovery have positive and
negative coverage. There is no physical or unified UI acceptance.

The next desktop task can statically trace the selected M814/M816 installers'
configuration loader, transport calls and independent GET paths while retaining
their separate MID, chip and software boundaries. The next HUBX task must
establish a mouse descriptor/model binding and response correlation before any
registry or UI integration. Existing exact historical stops stay binding.
