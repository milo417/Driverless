# KO-ONE wired and receiver live configuration validation

2026-09-08 UTC. The user supplied and identified the connected KO-ONE mouse. Receiver validation was followed by wired native and browser checks. Historical receiver details remain below with their original scope.

## Current scope, with source-backed receiver extensions

`373e:006a` uses `koone-wired-config`; `373e:006b` uses `koone-receiver-config`. Both use target 2 and require the observed `ffff:0000` feature report 0, 64-byte interface. Writes require the exact firmware response `01 07 01 0e 00 6a`, profile 1 and valid fresh reads. Historical profile-0 data remains read-only. The firmware trailer narrows this tested response signature; it is not cryptographic device identity.

| Capability | Wired 006A | Receiver 006B |
|---|---|---|
| DPI and polling | Enabled with fresh baseline and readback | Enabled with fresh baseline and readback |
| Edit an individual DPI stage without activating it | Enabled | Enabled; source-backed receiver extension |
| Active stage | 1 through the returned stage count | 1 through the returned stage count; source-backed receiver extension |
| LOD / debounce | 0.7, 1, 2 mm / 0..8 ms | Not exposed |
| Motion Sync / angle snapping | Boolean controls | Not exposed |
| Angle tuning | −30..30°, step 1 | Not exposed |
| Sleep | 1..30 minutes, step 1; disabled sentinels stay read-only | Not exposed |
| Basic mouse button mapping | Five buttons, basic mouse actions only; preserve a left click, non-basic originals disabled | Not exposed |

Receiver inactive-slot editing (2026-09-09) and independent stage selection (2026-09-10) were added from the shared official command paths and synthetic regression tests. These additions did not perform new receiver hardware operations. Their precise evidence and limits are recorded in [receiver DPI stages](koone-receiver-dpi-stages.md); the native captures below retain their original scope.

These are implemented input ranges, not a claim that every value was tested. Wired native evidence covers DPI 1600→1700→1600, rate 1000→500→1000 Hz, inactive stage 1 DPI 400→450→400, stage 3→4→3, LOD and debounce changes with restoration. The extended native run tested Motion Sync false→true→false, angle snapping false→true→false, angle tuning 0→5→0°, and sleep 300→360→300 seconds. Its 8 write frames and 109 checks passed, including restoration of every captured non-battery setting. The later button run read five basic bindings and verified physical button 4 action 4→5→4. Both 64-byte write ACKs exactly echo bytes 1..63 with status A1; all 52 checks passed. This establishes the side-button configuration transition, not every mapping or physical click delivery. Macro, keyboard binding, pairing, firmware, reset and profile-switch capabilities remain unavailable.

The wired browser capture contains 184 successful frames for stage 1 DPI 400→450→400 and LOD 1→0.7→1 mm. This establishes those application paths; it does not establish browser coverage for all newly available controls. Capture uploads were attempted but automatic approval review rejected both attempts. The files remain local; there is no successful server upload in this record. Power-cycle persistence was not tested.

Button evidence: `research/artifacts/koone-wired-buttons-verified-20260908.json` and independent `research/artifacts/koone-wired-buttons-review-20260908.json`. The raw helper candidate metadata is preserved; the review records the source SHA-256, five reads, both complete write/ACK frames and all 52 checks.

| Evidence | Purpose |
|---|---|
| `research/artifacts/koone-wired-read-20260908.json` | Wired target2, exact firmware, profile and baseline |
| `research/artifacts/koone-wired-write-verified-20260908.json` | Native active DPI and rate write/readback/restore |
| `research/artifacts/koone-wired-performance-verified-20260908.json` | Native LOD, debounce and active-stage checks |
| `research/artifacts/koone-wired-inactive-dpi-verified-20260908.json` | Inactive stage edit without changing active stage |
| `research/artifacts/koone-wired-extended-read-20260908.json` | Motion Sync, angle snapping, angle tuning and sleep reads |
| `research/artifacts/koone-wired-extended-verified-20260908.json` | Four extended write/readback/restore cycles, 109 checks |
| `research/artifacts/koone-wired-extended-review-20260908.json` | Manual review, SHA and exact tested transitions |
| `research/artifacts/koone-wired-browser-capture-20260908.json` | 184-frame browser capture |
| `research/artifacts/koone-wired-browser-capture-review-20260908.json` | Browser operation review and SHA |

The native script requires explicit verification flags for writes. `--extended-read` only reads; `--verify-extended` opts into the four fixed transitions and implicitly reads performance settings. Before restoration it rereads firmware, profile and the target; it restores only an original or attempted target value and withholds restoration after a third-party change. Fake-HID test passes do not promote the output to hardware evidence: the real capture has a separate manual review. The source methods, byte spans and parameter encoding are documented in [official driver lessons](koone-driver-lessons.md).

## Earlier receiver validation result (2026-09-08)

Driverless at `http://127.0.0.1:4173/app` successfully read the real mouse, changed and verified its active DPI and polling rate, and restored both settings. The browser test used the application controls through Chrome, in addition to an independent native HID test. No firmware, pairing, reset, macro, button or profile-switch commands were sent. No device information was uploaded to a server.

| Field | Actual device result |
| --- | --- |
| USB receiver | `373e:006b` |
| Configuration collection | `ffff:0000`, feature report ID 0, 64-byte payload |
| OS interface / UI label | interface 2 / interface 3 (one-based UI) |
| Mouse firmware response | `01 07 01 0e 00 6a` |
| Active profile | `1` |
| Settings index | `1` |
| Active stage | raw `3`, third stage, `1600 / 1600 DPI` |
| DPI table | `400, 800, 1600, 3200, 6400` on both axes |
| Polling rate | code `01`, `1000 Hz` |
| Initial battery | `25%`, not charging; decreased during testing |

## Corrections to the previous assumptions

The R11 replay contains profile `0` and raw active stage `2`. Those saved bytes remain untouched and the historical replay remains read-only. They cannot be used as an invariant for every physical session.

The current receiver returns profile `1` and active stage `3`. The manufacturer panel at `https://panel.crdrako.com/` displayed its third, 1600-DPI stage selected, independently confirming the interpretation. The original SDK returns the raw active stage and uses the returned profile for settings. The new receiver adapter uses one-based stages for this observed profile-1 context, retaining the earlier profile-0 decoding only for compatibility. This does not establish a universal relationship between profile and indexing for unobserved firmware.

At this earlier receiver checkpoint, routing selected `koone-session.ts` only for the receiver. Subsequent wired validation added `373e:006a` to that dedicated session and corrected its shared target metadata from 0 to 2. Other CompX models retain read-only adapters. Writes require firmware bytes exactly `01 07 01 0e 00 6a` and profile `1`, plus a complete valid readback. The trailing bytes are only part of the tested response signature, not a cryptographic identity or proof of an arbitrary RF peer.

## Validated writes

All offsets below exclude the separately supplied HID report ID. Native hidapi returns a 65-byte envelope including report ID 0; the stored capture strips that prefix. WebHID directly returns the 64-byte payload.

- DPI table: `[00 00 02 1a 01 01 01 count ...BE16 X/Y pairs...]`, padded to 64 bytes. Preserve every inactive stage and replace X/Y only in the active stage. No active-stage switching command is necessary. A1 ACK matched the transmitted frame except for the status byte. Independently query the complete table after writing.
- Polling rate: `[00 00 02 02 01 00 01 rateCode ...]`. Tested codes `01` (1000 Hz) and `02` (500 Hz). This receiver returned `[a1 00 02 02 00 7f 01 01 ...zeroes]`, a distinct reconfiguration notification. It is not treated as proof of success: a fresh rate query must confirm the value. Unexpected responses terminate the session without retrying the write.
- Both the native tool and the browser completed `1600 → 1700 → 1600 DPI` and `1000 → 500 → 1000 Hz`. The original profile, active stage and remaining DPI table were preserved.

The UI distinguishes these device configuration writes from HID++ volatile changes. It does not promise automatic rollback or loss of settings on page close. Power-cycle persistence was not tested.

Before every write, the adapter takes a fresh snapshot and rejects stale edits if the profile, stage, table, rate or firmware differ from the displayed state. After a write it checks the whole settings snapshot, not only the requested value. Concurrent third-party driver activity cannot be excluded by WebHID; close other configuration tools while configuring the mouse.

The DPI range (50–30000, step 50) and polling choices come from the model protocol sources; testing did not sweep every possible value. Sources are the author's local `TD013_KO-ONE_8K/01_panel/app/src/device/td013/{frameBuilder.ts,codec.ts,adapter.ts}` and `01_panel/hid-sdk/src/HidProtocol.ts`, whose provenance was recorded in the earlier [audit](koone-protocol-audit.md).

## Artifacts and checks

- `research/artifacts/koone-live-write-verified-20260908.json`: complete native request/response capture and successful restoration checks.
- `research/artifacts/koone-live-20260908.json`: initial attempt, including the unexpected polling notification. DPI restoration succeeded; the following capture confirmed polling restoration.
- `research/artifacts/koone-live-restoration-20260908.json`: independent original-setting readback after that first attempt.
- `scripts/research/koone-live-check.py`: explicitly scoped hardware check, read-only unless a write verification flag is supplied. Write modes require a reviewed starting configuration and use guarded `finally` restoration. It is a debugging script, not run on application startup.
- `tests/hid-koone.test.mjs`: captured-byte encoding, current/legacy reads, write/readback preservation, stale edits, invalid values, mismatched firmware, ownership and failure behavior.

Only DPI and polling were migrated at this earlier receiver checkpoint. The later wired extension above adds specific performance settings; basic button mapping was subsequently added for wired only. Macro and lighting controls remain outside the adapter, and extra wired settings are not enabled for the receiver.

At this receiver checkpoint, 81 tests passed across `hid-koone`, `hid-compx`, `hid-runtime` and `hardware-session-ui`; TypeScript and targeted ESLint checks passed. This is a historical test count, not the later wired suite total. The existing test harness reported a sandbox-blocked optional Vite HMR port, but test assertions and process exit succeeded. The new test harness disables HMR.

Reconnect was also exercised in Chrome after reloading the page. Restoring previously authorized devices now prefers a matched configuration interface over a generic input interface; the KO-ONE selected interface 3 automatically. Selecting the preferred interface does not send hardware commands or bypass browser authorization.

During the final reconnect check, the rate read back as 500 Hz again. The user reported operating the receiver during that interval; the exact cause is not established. Independent native reading confirmed 500 Hz, excluding stale webpage display. The original 1000 Hz was restored again and confirmed immediately, after five seconds, and after reopening the native handle (`koone-live-polling-restore-hold-20260908.json`). Reopening a handle is not a power-cycle persistence test. No claim about power-cycle persistence is made.

Verified capture SHA-256: `be1739a800d35bac0a7cfbab68eb4c4993ab9b2c42a105ec718029cf956d2058`.
