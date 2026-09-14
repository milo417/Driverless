# ASUS wired configuration — 2026-09-09

The `asus-wired-config` adapter implements the three wired declarations below. It uses independently written TypeScript codecs and session handling, based on the pinned native protocol sources. No third-party mouse implementation is imported or executed.

| Model | USB VID:PID | DPI stages | DPI range and step | Select active stage |
| --- | --- | --- | --- | --- |
| ASUS ROG Keris | `0b05:195c` | 4 | 100–16000, step 100 | No; source disables this control |
| ASUS ROG Gladius II Origin | `0b05:1877` | 2 | 100–12000, step 100 | Yes |
| ASUS ROG Gladius II Origin PNK LTD | `0b05:18cd` | 2 | 100–12000, step 100 | Yes |

Each model supports editing the reported current DPI and individual stored DPI stages, plus 125/250/500/1000 Hz polling. Existing settings are read before controls appear. An unavailable current-stage value does not become an invented current DPI: the UI receives stored-stage controls instead.

## Sources and boundaries

The main sources are libratbag [`asus.c`](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/asus.c), [`asus.h`](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/asus.h) and [`driver-asus.c`](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/driver-asus.c), together with G-Helper [`AsusMouse.cs`](https://github.com/seerge/g-helper/blob/57f1303953f08c9d21a545f0f28083ad085658ee/app/Peripherals/Mouse/AsusMouse.cs) and its model classes. SHA-256 hashes, exact declaration URLs and the inspected local paths are retained in [`asus-wired-runtime-20260909.json`](../../research/artifacts/asus-wired-runtime-20260909.json).

Both source implementations agree on these models' scalar DPI encoding, `(wire + 1) × 100`. The libratbag declarations select `DOUBLE_DPI`; G-Helper's corresponding classes use 100-unit encoding. Gladius II `1845` and Strix Impact II `18e1` are deliberately omitted: the inspected native implementations disagree on their DPI multiplier. Wireless, Omni, separate-axis and `SETTINGS_V2` layouts are outside this adapter.

G-Helper's model classes and [`WindowsUsbProvider.cs`](https://github.com/seerge/g-helper/blob/57f1303953f08c9d21a545f0f28083ad085658ee/app/AnimeMatrix/Communication/Platform/WindowsUsbProvider.cs) establish the Windows 65-byte buffer with an initial report ID of zero, followed by the 64-byte protocol packet. WebHID therefore uses `sendReport(0, packet64)` and accepts a 64-byte `inputreport.data`; the command byte `12` or `51` is not a WebHID report ID. The native Linux implementation sends those 64 protocol bytes directly.

Keris's [published USB information](https://github.com/seerge/g-helper/issues/2517) identifies the vendor collection as `ff01/1` and its interrupt endpoints as 64 bytes. Gladius's native classes identify interface `MI_02`, without a published usage-page restriction. The browser matcher consequently requires exactly one vendor collection with report-zero input/output of 64 bytes, and additionally checks `ff01/1` for Keris. It does not substitute a product-name match, accept a keyboard collection, or invent Gladius's usage page. Descriptor matching is only eligibility; successful correlated configuration GETs are required at runtime.

## Packet fields

Offsets below refer to the 64 protocol bytes, without a host report-ID prefix.

| Operation | Command and fields |
| --- | --- |
| Read profile | `12 00`; response offset 10 is the current profile, offset 11 the one-based DPI stage (`0` means unavailable); firmware bytes at 4–6 and 13–15 |
| Read settings | `12 04 00`; scalar DPI words start at offset 4, little-endian, 2 bytes per stage |
| Read polling | In the same settings response, little-endian word at `4 + stageCount × 2`; codes 0–3 map to 125/250/500/1000 Hz |
| Set one DPI stage | `51 31 index 00 valueLo valueHi`, with zero-based stage index and encoded DPI `dpi / 100 - 1` |
| Set polling | Same command, field index `stageCount`, polling code at offset 4 |
| Select DPI stage | Gladius only: same command, field index `09`, one-based stage at offset 4; G-Helper explicitly disables this control for Keris |
| Save current profile | `50 03` |

GET responses must match command and query-selector bytes. Write acknowledgements match the two command bytes, consistent with the native response matcher; the adapter does not assume an undocumented echoed value. An `ff aa` error response terminates the operation.

## Session behavior and verification

Reads use profile → settings → profile, then repeat the snapshot. Profile, firmware, current stage and complete settings bytes must agree before publication. Only the current profile is read; connecting never switches profiles. The profile ID also becomes the UI's settings target.

A write first repeats this independent baseline and checks it against what the user saw. It sends one field SET, reads the profile identity to prevent saving a different bank, sends one SAVE, then independently reads and compares the complete configuration. Settings may become visible only after SAVE; an unproven requirement for a pre-SAVE settings GET is not imposed. Neither SET nor SAVE is retried automatically. The operation changes only the selected field and preserves all other settings bytes, including debounce, angle snapping and unknown data. New values are published only after successful readback.

Profile switches, stale queued edits, ignored writes, malformed responses, unrelated reports and readback changes are covered by synthetic fixtures. Reads have bounded retries; hung sends are terminal. Cancellation, disconnect and late-open cleanup use the existing ownership and HID-close contract.

Validation: `node --test tests/hid-asus.test.mjs` passed 13 tests; targeted ESLint and `npm run check:types` passed. No physical HID device was opened, no vendor program was executed, and no deployment occurred. `hardwareVerified` remains false. The source-required SAVE is implemented and the runtime reports `experimental-device`; no local power-cycle persistence test is claimed.
