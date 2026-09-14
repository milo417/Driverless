# Return12: Valkyrie settings and K-snake snapshot consistency

## Delivered scope

Two existing product session files changed. Existing candidate identities, protocol codecs, shared settings types, registry and runtime admission remain unchanged. The changes consist of K-snake X11 refresh consistency, Valkyrie full-snapshot consistency, and an independently sourced Valkyrie ripple correction setting. No new model admission or hardware validation is claimed.

The current working tree is not release-ready. The selected 15-file run completed with 566 tests: 544 passed and 22 failed. Those 22 failures belong to the unapplied axes/color feature implementation. The earlier 25 metadata/MCHOSE/Pulsar failures were outside this selection and remain unresolved. TypeScript still reports the pre-existing Endgame unit TS2322. The ripple mount script failed its busy-state assertion; a complete UI acceptance result is unavailable.

## K-snake X11

The wired A8A4:2255 and receiver A8A5:2255 sessions formerly captured configuration before reading battery, firmware and button metadata, then published that earlier configuration. A device-side change during those intervening reads could be published as a stale snapshot.

The shared refresh path now reads configuration both before and after metadata. It compares the existing semantic configuration key and publishes the final configuration only if they agree. Differences invalidate the displayed state without sending settings writes. A fresh explicit read can recover; an unreadable final configuration never falls back to the earlier one.

Comparison covers the existing decoded fields: light mode, polling, stage count and active stage, all six stored DPI values, scroll/LOD/sensor/debounce/sleep/high-speed and the two lighting/wake nibbles. It does not claim equality of uninterpreted report bytes or atomic correlation of battery and button metadata. A change that occurs and reverses between observations can remain undetectable.

Ten new regression assertions cover both identities and changes during battery, firmware and button reads, queued writes after a conflicting refresh, and loss of the final read. They failed before the correction and passed after it. The complete K-snake file has 22 passing tests.

This is host-side correctness work on existing semantics. The full original K-snake bundle was hash-checked and statically parsed, but the subsequent method-navigation request stopped. No new K-snake protocol capability was derived from that unfinished analysis.

## Valkyrie complete-driver batch

The top-level batch is the saved Valkyrie Web Hub and its CommonMSCH585 family. The examined existing bindings are VK M5 374A:A321/runtime2914, VK M5 Lite 374A:A318/runtime3090, and VK M5 Pro 374A:A328/runtime3395 or3572. Three commercial model labels and four runtime conditions must remain distinct. All are limited to the existing wired FFFF:0002 Feature0 64-byte interface and successful live identity checks. Receiver, Bluetooth and other OEM clients are outside these changes.

The first pass used the existing implementation report, source manifest, codec and session. The second pass read the complete saved common class and all four small subclass files, the class loader, original DPI page, and bounded ranges in the complete saved main bundle. No vendor module was imported or executed. Full-file hashes establish source identity, not complete semantic review of every member or feature.

Original common-class SHA-256: `75e727d663293b6f86d5dea0b47094e00d0dca2e3e9988dc1874cdb8619e8ca6`.
Original main-bundle SHA-256: `8f7ce688bbc38d767608e44050ffbb25e4498dd3202318714864530b05488d8d`.
The complete source identities and specific reviewed byte ranges are in `output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return12/valkyrie/`.

### Full snapshot correction

Consecutive matching replies for one GET previously established each field separately. DPI could change after its GET and before polling, sensor or final identity reads, yielding a mixed snapshot under an unchanged profile and firmware.

The session now compares two complete snapshots. It preserves all existing identity/profile checks. A missing optional sensor value in either complete read removes that sensor control from the result, while the primary configuration can still succeed. Observed differences in mandatory fields or consistently readable optional values reject the snapshot. This adds reads and latency; it provides no hardware lock or atomicity guarantee.

Eight new failing-before/passing-after assertions cover all four runtime identities and both late polling and late identity phases. A ninth assertion checks optional sensor failure isolation. Existing malformed-data, cancellation, ownership, no-retry, unrelated-byte and identity tests remain in the executed suite.

### Ripple correction

The complete source class defines GET0x93 and SET0x13. GET returns the setting at byte1; SET transmits byte1 as0 or1. Requests use Feature report0 and 64 bytes. Byte7 equals255 minus the low byte of the sum of bytes0..6. The four exact subclasses override their default button matrix, leaving these separate GET/SET methods inherited. This does not authorize any other shared-client model.

The local setting appears only when repeated GETs return the correct command and a strict0/1 value. The source's broad boolean comparison is not used to turn unknown bytes into false. The setting group is `valkyrie-ripple`, on the existing performance page, with an explicit save. No new shared UI implementation is introduced.

SET is sent once after a fresh snapshot matches the displayed state. The session then independently rereads the complete scoped configuration and compares it to the requested result. An ignored SET, unexpected DPI/color change, profile or runtime identity change, or lost readback cannot publish success. Failure does not trigger SET retry, rollback, automatic save commands or a profile switch. The source does not supply a transaction ID; persistence across power cycles remains unverified.

All13 ripple-specific assertions passed in the final selected regression. They include four exact runtime identities, malformed payloads, optional-query failures and five post-write failure modes. The UI script did mount the real shared components and reach its first Save, but failed at the subsequent busy-input assertion before completing its four scenarios. The busy-state fixture modification was stopped. Accordingly the software protocol behavior and UI integration status are recorded separately.

### Unapplied work and remaining driver scope

The axes/color source comparison established distinct axis words and per-stage RGB records, with the vendor page's model-dependent axis availability. The implementation patch did not apply. The24 already-created feature assertions remain,22 currently fail and two negative cases pass; those two passes do not validate the missing capabilities. No new axis/color setter, capability flag or model admission exists in product code.

Profile getter/setter code and eight-layer declarations were observed. An initially captured generic caller belongs to keyboard-layer handling and does not establish the mouse-profile lifecycle. The mouse-specific caller investigation did not complete. Profile switching is unimplemented.

Other incomplete parts of this driver include button and macro lifecycle, receiver/BT routing, broader native-installer comparison, lights and power settings, and real-device verification. No complete OEM batch or corpus completion is claimed. The full1675-model/191-brand, old224-package and all-new-material goal remains open.
