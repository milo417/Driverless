# Return14: Scyrox information and Finalmouse consistent reads

This stage retains the existing experimental device admission and all earlier uncommitted work. No vendor program, real HID device, firmware operation, publication or deployment was executed.

## Scyrox S-center 3.1.0

The saved original `scyrox-app.js` has SHA-256 `d560f4865814980807d4e2a58d6340474405c66b75626f572077ea370236532f`. Its processed version has SHA-256 `1f20af1d676ea12efb945edf66ae1f83e391109853fc846172baf4d4a0041988`. Existing implementation and processed methods were read first. Ten selected original functions were then read and compared as semantic syntax trees. Formatting-only punctuation explains the initial token-tree differences; that initial comparison is retained in the evidence.

`Ss`, `Ra`, `Es`, `Cr` and `qg` establish the information requests and decoding. The byte spans and source hashes are in `return14/scyrox/READ_AND_SHORTCUT_SOURCE.json` under the stage output root.

* Opcode 4 has an empty request body. A successful response starts with percentage, charge state and a two-byte voltage field. The adapter displays raw percentages from 0 to 100. Charging is published only for explicit 0/1. Voltage units remain unconfirmed and voltage is not exposed.
* Opcode 18 has an empty request body. Firmware is formatted using a decimal first byte and two-digit hexadecimal second byte, matching the original decoder. Two complete raw replies must agree before displaying a version. This information does not authenticate the device or grant additional capabilities.
* Both use the existing report-8, 16-byte framing and additive checksum. A structurally valid correlated rejection or a reply timeout after a successful send omits the affected information. Bad checksums, transport errors, cancellation and identity changes remain fatal. No information request is automatically retried.

Information is read on connection and explicit refresh, between the two complete configuration passes. This preserves configuration, profile and paired-device checks. Ordinary writes keep their existing independent readback and do not poll battery or firmware. Information retained during a subsequent setting write remains the last explicit read observation.

The existing power and information panels consume the new telemetry; shared UI code is unchanged. An unavailable value removes its old displayed value and reports a limitation. It is never substituted with 0%, a remembered firmware string, or an invented charging state.

The tested matrix is CID62 with 17 existing MIDs, each on representative `3554:F5F6` wired and `3554:F5F4` receiver channels. V8 is named for MIDs1/10/11 and V6 for2/12/13. The other eleven MID branches lack confirmed commercial names. This is 34 simulated conditions, not34 retail models. Other existing PID routes are not newly certified.

Scyrox wheel and release timing remain unimplemented: the complete saved bundle contains their public names only as exports, and no UI invocation or legal timing range was established. The saved native installer/component comparison remains incomplete. The limited corpus navigation found a web bundle and a download-page record; this does not prove that no native material exists elsewhere.

## Finalmouse XPanel

The complete saved control module at `.mouselab-local/driver-downloads-20260910/web/finalmouse/5e9ae6ea31c1a47e.js` is 33,830 bytes with SHA-256 `5e9ae6ea31c1a47e52ff202a1041cdfbf7a24d8a5db9239610f17b10bdc26ea6`. Existing processed reports and the full current session implementation were read before the original transport, framing and response functions. The exact selected spans are recorded in `return14/finalmouse/SNAPSHOT_SOURCE.json`.

The original source has per-command responses without an atomic settings snapshot token. The previous local `readSnapshot` made one pass: DPI could change after its read while later settings were being read. A preflight could then compare an obsolete value, and a post-write pass could publish a value changed during its own remaining GETs.

`readSnapshot` now compares two full `readPass` results before returning. All existing callers use it: connection, explicit reads, setter preflight and final post-write verification. The comparison includes opaque established values, inactive receiver colors, click modes, actuation, calibration values and the raw firmware data already present in the snapshot.

This changes neither command layout nor identity admission. ULX GET03/04 and SLX GET10/11 remain distinct, and existing SET behavior and pacing remain unchanged. Optional first-use probes keep their previous policy. A missing optional control stays absent, while established malformed controls still fail. The SET is still sent exactly once. The existing 8kHz, MotionSync and firmware restrictions are unchanged.

The five tested existing channels are `361D:0100`, `0300`, `0301`, `0310` and `0311`. They establish ULX/SLX protocol candidates and connection conditions, not unique paired retail-model identities. The read-twice check cannot detect every change-then-restoration or distinguish arbitrarily delayed same-command notifications. Full profile data, paired identity and physical persistence remain separate unfinished work.

## Validation

Scyrox adds46 tests; the five-file source/virtual subset passes208/208. Finalmouse adds27 tests; its two-file subset passes95/95. The first Finalmouse post-patch run was93/95 because two exact target-GET counters needed the newly added pass. Only the expected counts changed; synthetic delays and the one-SET assertions were retained.

Actual React mounting passed34 Scyrox information scenarios and5 Finalmouse save/stale-rejection scenarios. These used independent simulated transports and did not validate physical hardware or browser layout.

The complete selected26-file run ended with912 tests,890 passed,22 failed, zero skipped and zero cancelled. All22 failure names match the existing Valkyrie axis/color failures. The earlier25 metadata/MCHOSE/Pulsar failures and Razer tests were not in this selection. Changed-file ESLint exited0. TypeScript exited2 with the existing Endgame unit TS2322 as its only reported error. This is not a passing release or full-project regression.

## Stopped operations and remaining risk

The combined live-shortcut lifecycle test, generic validator and provisional `return14/CURRENT_STATUS.json` creation was explicitly blocked, as was its dedicated stop-record write. No success receipt exists for those creations. The shortcut replacement risk remains uncorrected and its equivalent test/implementation work must not be replayed. Existing Scyrox shortcut writes can leave a shortcut bound while its events are being replaced.

The initial Finalmouse failure-log inspection was also blocked. Its run exit1 is known, but its precise failure distribution was not inspected, and that initial log is excluded from delivery hash reads. Later post-patch test logs were separate permitted results.

All earlier exact stop boundaries continue. This report records subsequent actual delivery, and does not recreate the rejected provisional task/status file or executable validator.
