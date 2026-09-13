# GearHub R02: R2 3016 ordinary-state experiment

## Admission and source identity

This module is unregistered and accepts only an isolated synthetic transport. It does not implement a WebHID adapter or qualify any physical mouse. The retail identity is Attack Shark R2, internal ID 3016, from desktop application 3.1.12. That version selects `mouse_ry6601_qfn48_r2_1k_8k`, through `de895325.js` and `52b201a7.js`, into `CommonMSCH585` in `7af3e54f.js`. The synthetic descriptor is 3151:5043, usage page FFFF, usage 2. It is not a registry matcher.

R2 IDs 1893/3009 remain the separate, inherited Pan1080 experiment. ID 2285 remains quarantined because the upstream M5 Pro label conflicts with the saved iotdriver M5PRO Max label. No R01 implementation or validation file was changed in R02.

Primary desktop archive URL: `https://download.attackshark.pro/ATTACKSHARK/R2/ATTACKSHARKR2.zip`.

Saved application root:

```text
.mouselab-local/oem-expansion-20260912/gearhub/extracted/8d25e91c71714775/app-payload/resources/app/
```

`dist/js/7af3e54f.js` SHA-256 is `69fe1cf109492a9c5015435b0fe1cf7502806caf688a67c0b1c64f0eb5fa5599`. Exact original paths, parent URLs, hashes and UTF-8 byte ranges are in `output/reviews/brand-parallel-20260912/pro/gearhub/SOURCE_AUDIT.json` and `CH585_METHOD_EVIDENCE.json`. Byte ranges are zero-based and end-exclusive.

| Source member | Byte range | Evidence |
|---|---|---|
| main `GT.setFeature` | 751197..751446 | Pads ordinary feature data to 64 bytes |
| main `GT.getFeature` | 751446..751622 | Reads a feature report; original buffer slicing does not honor view offsets |
| main `iA.sendFeature` | 872818..873110 | Report ID 0, checksum over the first seven bytes |
| main `iA.commonMsg` | 874412..874675 | Send followed by read; no wire exchange nonce established |
| main `iA.getCommonDeviceId` | 874675..875292 | ID from response bytes 1..4, little-endian |
| CH585 `_getKeyMatrix` | 2932..3096 | GET 81, profile selector, chunk selector 1; returned matrix is headerless |
| CH585 `getUSBVersion` | 8354..8501 | Firmware value from identity bytes 5..6 |
| CH585 `setDPI` / `getDPI` | 8501..8885 / 8885..9200 | SET 10 and GET 90 with eight physical slot locations |
| CH585 `getAllParams0` | 10776..11297 | GET 9F ordinary parameter fields |
| CH585 FPS setter/getter | 11354..11509 / 11509..11653 | SET 15 and independent GET 95 |
| CH585 countdown setter/getter | 11653..11788 / 11788..11912 | SET 0B and independent GET 8B |

The current qmk 5.0.10 and saved iotdriver programs were also read and hashed. Their exact saved resources are recorded in the source audit. Literal searches for the 3016 identity and exact RY6601 R2 symbol returned no match in these two bundles. This is a bounded source observation, not a statement about every possible runtime resource. Current qmk CH585 extension fields are not imported into desktop 3.1.12 ordinary options.

## Complete ordinary-state snapshot

Each scan performs 33 GET exchanges: identity, options, twelve scalar reads, eight DPI reports, eight key matrices, then identity/options/profile bookends. Two matching scans, 66 GET exchanges in total, are required before publication. The twelve scalar reads include the active profile, debounce, scroll release, both stored sleep timers, rate, lift-off code, angle snap, ripple control, motion sync, FPS code and countdown code.

The stored Bluetooth and wireless sleep timer fields can be examined through the synthetic direct channel. This does not create Bluetooth or receiver transport support. A snapshot includes all ordinary reports in scope, not macro contents, independent light storage, firmware memory or a complete dump of every device feature.

Aggregate and independent scalar values must agree. Identity must be exactly 3016. Firmware must equal the caller's explicit synthetic pin. The fixture uses the invented value 1234 hexadecimal; no real firmware release or compatible firmware range is inferred. Unrecognized rate codes remain unrecognized. All eight DPI slot locations and all opaque keymap bytes are retained. The DPI count byte remains uninterpreted for read-only snapshots.

## Correlation and report representation

The transport must declare `synthetic-per-exchange` correlation and desktop 3.1.12. Each reply carries a unique host token, per-lease sequence, connection epoch, operation kind and profile. Missing, stale, cross-profile, cross-family or cross-version metadata is rejected. These fields are synthetic host metadata; they are not appended to vendor commands and are not a discovered hardware correlation mechanism.

For headerless key matrices the raw bytes alone cannot establish origin or profile. A bridge attaching fresh metadata to stale bytes could defeat that check. Therefore the experimental transport contract is not sufficient to enable physical devices. Hardware correlation remains an explicit integration blocker.

Normalization accepts either exactly 64 payload bytes or an explicitly declared 65-byte synthetic representation whose first byte is report ID zero. There is no length-based auto-detection. Both Uint8Array/Buffer and DataView offsets are honored and copied. SharedArrayBuffer-backed reports are rejected. Prefix normalization tests do not qualify native SDK or physical HID framing.

## Narrow ordinary configuration

Eleven individual settings have source setter/getter pairs: debounce, scroll release, stored wireless sleep, stored Bluetooth sleep, direct rate, lift-off code, angle snap, ripple, motion sync, FPS and countdown. Rates are limited to 125/250/500/1000 Hz on this direct-channel experiment. Other numeric checks enforce only the source field width. Hardware-safe semantic ranges and units still require qualification.

A DPI edit changes X, Y or RGB of one existing declared slot, preserving the other axis, inactive slots, unknown bytes and profile identity. It is accepted only when the current response matches the conservative six-slot/count/index conditions. An unresolved count keeps that feature read-only without blocking scalar settings. The five ordinary mouse buttons can be remapped on the freshly observed active profile, while preserving an ordinary left-button mapping. The source's individual button setter has no profile byte, so no inactive-profile button write is exposed.

Every mutation compares a new complete 66-read capture with the private baseline, emits at most one SET, waits through the synthetic transport's settle boundary, then independently captures and compares another complete 66-read state. An ACK, fulfilled send promise or requested value never substitutes for GET confirmation. Unknown bytes and untouched reports are included in comparison. Per-profile rate table side effects are not presumed; any unmodeled difference fails verification.

No profile switch, broad SET-all-options, macro write, separate lighting write, pairing, reset, erase or firmware command is implemented. A device can change profile between the final pre-write check and SET; the implementation detects resulting readback differences but cannot offer an atomic hardware compare-and-swap guarantee.

## Concurrency and recovery

Instances and aliased handles sharing one lease key serialize complete transactions. Revision increments before attempted writes reject stale cross-instance snapshots, including an ABA sequence that returns the bytes to their earlier values. A snapshot from another instance is never accepted merely because its numeric revision matches. Public arrays and caller patches are separated from the private baseline.

Ordinary failures invalidate the local snapshot and enter `uncertain`; recovery is read-only refresh. A deadline or in-flight cancellation closes that connection epoch for all participating aliases. Late promises are tracked until they settle; a replacement epoch cannot issue traffic while old work is draining. Observed epoch rollover retires the earlier epoch, preventing its later reuse. No automatic write retry or rollback is performed.

Lease identity and epoch lifecycle are the synthetic provider's responsibility. This module cannot discover aliases between unrelated hardware handles or stop a non-cooperative native process. Such guarantees remain outside this experiment.

## Validation and native follow-up

`R02_TEST_01.json` records 93 passing CH585 tests. Following epoch and test-isolation review, `R02_TEST_02.json` records 100 passing tests and four explicit TypeScript entries with exit code zero. Both records retain their own input hashes and logs. R01's cross-brand 56-test script was not rerun.

GearHub's saved M5 native package received a separate static loader analysis. The first linear decode stopped early and found no candidate reference; that result is retained and is not absence evidence. The second skip-data pass found 21 loader/configuration candidate references in Mouse.exe, including hiddriver_1/2/8k loading and GetProcAddress bindings. It does not prove the full configuration-loading or indirect transport call graph. ID 2285 remains quarantined and no native M5 codec/session was added.

All tests are synthetic CLI tests. Hardware validation, UI validation, production registration and support increments are zero.
