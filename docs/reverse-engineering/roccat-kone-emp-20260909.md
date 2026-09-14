# ROCCAT Kone EMP configuration adapter — 2026-09-09

`roccat-kone-emp-config` implements the wired **ROCCAT Kone EMP, USB `1e7d:2e24`**. It reads the active onboard profile and exposes its current DPI, five stored DPI slots when enabled, active slot and 125/250/500/1000 Hz polling rate. It can change those settings. This is source-reviewed, synthetic-tested support; physical WebHID operation and persistence after reconnect have not been verified.

The Kone Pure, Kone XTD and newer Turtle Beach products are not admitted by this adapter. Their names or common vendor ID do not establish the EMP report layout.

## Source and implementation

The protocol facts come from the pinned libratbag commit [`b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21`](https://github.com/libratbag/libratbag/tree/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21):

| Source | Facts used | SHA-256 |
| --- | --- | --- |
| [`driver-roccat-kone-emp.c`](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/driver-roccat-kone-emp.c) | Report structures at 63–130; checksum at 330–373; readiness and profile reads at 378–440; read-bank selection at 484–508; DPI/rate writes at 531–570; settings SET at 700–714; DPI/rate decode at 855–893; settings GET at 929–954 | `a9c1f67d964d5b8eb0030c542324eb0013b04e2d4a4109cc3800985a59c13b20` |
| [`roccat-kone-emp.device`](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/data/devices/roccat-kone-emp.device) | Exact model, VID/PID and driver association | `23cd75461d4ac900cbd547d4591023bed481d8aebcc60c74a057127355de4680` |
| [`libratbag-hidraw.c`](https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/src/libratbag-hidraw.c) | `ratbag_hidraw_raw_request` keeps the numbered report ID at native-buffer byte 0 for GET and SET | — |

The TypeScript codec and session were independently written from these wire facts. No third-party driver code or vendor executable was copied or executed. Implementation lives in [roccat-candidates.ts](../../lib/protocols/roccat-candidates.ts), [roccat-codec.ts](../../lib/protocols/roccat-codec.ts), and [roccat-session.ts](../../lib/protocols/roccat-session.ts).

## Feature reports and discovery

The matcher requires the exact EMP USB identity and unique, visible vendor-defined feature reports with these capacities. It rejects protected ancestors, duplicate command reports, missing size information, malformed descriptor trees and wrong sizes. It does not infer compatibility from the product string or firmware version.

| Report ID | Native buffer bytes, including ID | WebHID payload capacity | Purpose |
| --- | --- | --- | --- |
| 4 | 3 | 2 | Select a settings read bank; poll ready status |
| 5 | 3 | 2 | Read the active profile |
| 6 | 41 | 40 | Read/write a complete EMP settings report |

The native source does not specify a precise WebHID usage page/usage pair or establish that every operating system exposes these reports to a browser. The adapter therefore checks the visible vendor collection and report capacities, then validates actual replies. A device whose browser hides these channels is not matched. Descriptor matching alone never establishes settings capabilities.

WebHID SET sends the numbered report ID separately. GET normalization accepts either the exact native-length report with its matching ID or the exact payload length with the ID omitted. Different lengths and a wrong prefixed ID are rejected. All subsequent offsets below include the report ID; normalization supplies it before checksumming. Both forms, including a DataView with a nonzero byte offset, are covered by tests.

GET 5 returns `[5, 3, profile]`, where profile is 0–4. To select settings for reading, SET 4 sends payload `[profile, 0x80]`; this selects a read bank and does **not** switch the active profile. GET 4 returns its status in native byte 1: `1` ready, `2` rejected, `3` busy; `0` is also retried. The adapter waits between reads and stops after ten attempts. It never writes Feature 5.

## Settings layout

| Native offset | Meaning | Handling |
| --- | --- | --- |
| 0 | Report ID `6` | Required |
| 1 | EMP size/magic `0x29` | Required; excludes the XTD/Pure layouts |
| 2 | Profile 0–4 | Must match the selected and active profile |
| 3–5 | X/Y link and sensitivity fields | Preserved byte-for-byte |
| 6 | Five-bit enabled DPI mask | Must contain the active stage; preserved |
| 7–11 | Five X DPI values | DPI = `(byte + 1) × 100` |
| 12–16 | Five Y DPI values | Same encoding |
| 17 | Active DPI index 0–4 | Must select an enabled stage |
| 18 | Polling-rate index 0–3 | 125, 250, 500, 1000 Hz |
| 19–38 | Lighting state, effects and four color records | Preserved byte-for-byte |
| 39–40 | Little-endian sum16 | Sum of bytes 0–38, including ID `6` |

Enabled stages must be in the documented EMP range, 100–12,000 DPI in steps of 100. Disabled slots may contain uninterpreted bytes; their original contents are retained and they cannot be selected or edited. The implementation does not change the enabled mask or stage count.

For a DPI edit, equal X/Y values continue together. When a stage already has different X/Y values, the edit changes X and preserves Y; runtime `stageAxes` tells the UI which behavior applies. No interpretation or change of the link/sensitivity fields is required. Stage numbers shown to the user are one-based.

## Read and write behavior

A snapshot reads the current profile, selects that profile's settings bank, waits for ready, reads and validates all 41 settings bytes, then reads the current profile again. The complete sequence is repeated and both snapshots must match. A profile switch, checksum error or changing report prevents publication of mixed state.

An edit retains the displayed bytes when the action is invoked. Before writing, it obtains another complete snapshot and requires an exact match with that baseline, including lighting, disabled slots, sensitivity and profile. A stable external change blocks the write and requires explicit refresh. Queued actions also retain their original baseline and cannot overwrite an earlier action's result silently.

The patch changes only the requested field and checksum, with the coupled-X/Y behavior described above. It sends **one Feature 6 settings SET** and waits for ready. It then independently selects and GETs the settings again using the full repeated snapshot sequence. Success requires the entire resulting report to equal the expected patched report. Ready status alone is insufficient. Ignored SETs, an unrelated changed byte or a different profile after the write terminate the session without publishing success or retrying the settings SET.

The adapter does not read or write button mappings, macros, firmware, lighting controls or profile switching. Existing lighting bytes remain part of the integrity and stale-state checks because they share the settings report. Native settings are written directly, so the write mode is `experimental-device`; no power-cycle persistence claim is made.

## Validation

[hid-roccat.test.mjs](../../tests/hid-roccat.test.mjs) contains 16 passing synthetic test groups covering independent native-layout fixtures; exact descriptor admission; prefix/offset handling; checksum, profile and range failures; all rate codes and DPI boundaries; enabled-stage restrictions; preservation of unrelated bytes and profiles; independent Y; readback after one settings SET; ignored/rejected writes; profile and settings races; stale queued actions; cancellation, unplug, timeout, late open and close retry/ownership.

Validation commands completed successfully:

- `node --test tests/hid-roccat.test.mjs`
- `npx eslint lib/protocols/roccat-candidates.ts lib/protocols/roccat-codec.ts lib/protocols/roccat-session.ts tests/hid-roccat.test.mjs`
- `npm run check:types`

These checks establish software behavior against source-derived protocol fixtures. They do not establish physical mouse operation, browser descriptor availability on every host, or persistence after reconnect.
