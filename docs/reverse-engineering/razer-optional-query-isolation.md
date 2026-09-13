# Razer optional-query isolation

The Viper V4 Pro wired `1532:00e5` and receiver `1532:00e6` paths preserve current DPI operation when a correlated optional GET reports status 5. Classic Razer candidates use the same rule for optional polling, battery and charging. This change adds no USB candidates or protocol commands.

## Original evidence and comparison

The processed review is `output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/RAZER_OPTIONAL_PASS1_CONT03_2590.md`. The independent raw pass reread the complete 218,643,392-byte RazerAppEngineSetup-v4.0.821 installer, SHA-256 `8b397e77c507d15663bf80fe71d392b0ead0f239ee8da18e52b1de8089e731c6`, listed all members and extracted the shipped ASAR and native HID module without executing them.

The 92,801,061-byte ASAR has SHA-256 `d465c0f2a9aa031160d6bad01f0f8cb0fc9f623fa2db7da3a6d89cc92e4ca775`. Four complete selected source members matched independent extractions: `protocol25.js` (`96920d083190894de5b276df979bcdd9e50d57a451367c53fa6c9a3ad5db1ad7`), `protocol25Const.js` (`34e84c5d519c127d6f5d723870c8176da23ba426274d854fcffe73ce13bbebc4`), `UsbRzDeviceAction.js` (`bdd1b91f94898e7d89e13584d132155526b7ca477275c9b0037876f42f617816`) and `node-rz-hid/nodehid.js` (`26eab941a2aeb5aacd54e03a3a919c265e14bf389356bb572b32ec1d11543031`). Full paths, offsets, listing, extraction command, hashes and scope are in `pro-work/razer-core-cont03/RAW_CORE_COMPARISON.json` and `SELECTED_SOURCE_INDEX.json`.

The native core's status constants agree with the current codec: busy 1, success 2, failed 3, timeout 4, unsupported 5. The native USB wrapper prepends report ID 0 to its 90-byte configuration payload. These are transport and error facts, not proof that every Razer model implements the same optional command. Per-model V4 command evidence remains in `razer-product229-power-indicators-dpi.md` and its linked source artifact.

Two native behaviors are intentionally not copied. The original helper can classify a command mismatch as unsupported, and its transport has retries. Driverless still rejects mismatched transactions/classes/commands and corrupt reports, and does not replay an uncertain device write.

## Runtime behavior

`razer-session.ts` catches only `RazerUnsupportedRead` after complete framing/checksum/correlation checks. An unsupported optional operation produces a feature-local read issue and no invented zero value. DPI remains available. Unknown polling disables polling writes and the rate-dependent low-power control, leaving independent features usable. Missing tracking components disable the tracking setter while retaining the components that were read.

Two independent configuration reads must agree about values and availability. If a displayed capability disappears or appears during preflight, the write is refused before SET and a normal refresh is required. If a target or preserved optional field becomes unavailable after SET, verification fails, no success state is emitted and no retry is performed. Generic failures, device-absent status, timeouts, corrupt headers and wrong checksums remain errors. The initial classic DPI-table query now also distinguishes an explicit unsupported reply from malformed transport; an interpretable framing layer with an unknown table format remains an optional table.

## Verification and limits

The new targeted V4 regression first failed against the previous implementation, then passed 12/12. A subsequent six-file integration run completed at 2026-09-11T11:10:28Z: 182 tests, 182 passed, zero failures, cancellations or skips, exit code 0. `pro-work/RAZER_INTEGRATED_CONT03_2590.json` pins the tested sources. Its TAP SHA-256 is `fe58844a9a8d424c8803cba8a09db41009dd4a31b0d52d2f912c665699e70b34`.

Tests include wired/receiver paths, missing independent fields, availability changes, recovery, malformed replies, no-write preflight and uncertain post-write verification. This is native-source review plus synthetic integration validation. No physical HID, power-cycle persistence or new browser interaction is claimed. The full corpus and other native mouse/board/macro paths remain incomplete.
