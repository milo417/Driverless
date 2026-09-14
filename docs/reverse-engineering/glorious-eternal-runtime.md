# Glorious Model O Eternal stored profiles

The `glorious-eternal-config` adapter reads and edits individual DPI stages and polling in explicitly selected stored profiles 1–3. It implements the official CORE 2.1.21.4 Model O Eternal path for `3794:a000`. All runtime verification is synthetic; `hardwareVerified` remains false. No physical HID or manufacturer program was executed.

## Source and transport

[CORE source facts](glorious-core-round2.md) establish the identity, separate configuration channels, selector formula, 123-byte record, DPI mapping and polling codes. [Native framing analysis](glorious-framing-component.md) establishes that the Windows receive wrapper removes report ID 4. The source constants at `out/main/index.js:6671–6672` set the minimum and maximum profile count to three; Model O Eternal uses these constants at lines 19901–19902. The source SHA256 is `9de8428785a7a0aee5aa965a782d41c891152411cb47051fa386ac802149bb75` as recorded in the framing manifest.

The matcher requires both of these collections on one WebHID object, or on interfaces returned together by one physical-device chooser action:

| Collection | Feature ID | Payload size excluding ID |
| --- | ---: | ---: |
| `ff01:0001` | 4 | 519 |
| `ff00:0001` | 5 | 5 |

Conflicting/duplicate feature IDs, missing channels, wrong sizes and wrong identities are rejected. The session never combines two separately enumerated devices using a name or VID/PID match. Separate interface objects returned together by one chooser action are routed through the shared Feature group.

Reading stored profile `p` sends Feature 5 payload `[16*p+1,0,0,0,0]`, waits 30 ms and receives Feature 4, then waits 20 ms. Exact 519-byte payloads or 520-byte native buffers with leading ID 4 are accepted. The record occupies payload bytes 7–129 inclusive. The session requires valid polling and stage fields and the two leading record constants `100,24` used by the official performance writer. These constants restrict the supported record shape; they are not firmware identifiers or response status codes.

The source does not establish response-header status or selector-echo semantics. The session retains those bytes without interpreting them and requires two complete, identical 519-byte replies for each snapshot. There is no invented ACK/status check. Repeated reads cannot prove hardware freshness or independently authenticate which stored profile the device returned.

## Visible profile target

Connection starts by reading stored profile 1. The shared settings UI exposes **Stored profile to edit**, with options 1–3, and explains that DPI/polling belong to that selected stored profile. Applying that selector only reads the chosen record. It does not send CORE's separate active-profile switching command.

The adapter publishes `dpiStageControls`, the selected record's polling rate and the profile selector. It does not publish active-profile telemetry, current hardware DPI or an active-stage control. The required common `setDpi` method rejects and directs callers to an explicit stored stage. The profile's recorded stage/count/disabled mask remain preserved.

## Writes and preservation

The adapter permits DPI 50–10,000 by 50 and 10,100–12,000 by 100, using the complete 220-value list in the shared control contract. Polling choices are 125/250/500/1,000 Hz. Each edit patches one byte only in a copied 123-byte record.

Before writing, a fresh pair of GETs must match the displayed full reply and selected target profile. Feature 4 SET uses the source-defined zero-initialized 519-byte payload: selector at byte 0, length 123 at byte 2 and the complete preserved record at byte 7. Unlike the vendor's 120-byte copy, all 123 record bytes are retained, including debounce and the final reserved bytes. Unused outbound header/padding stay zero as in the official builder; unknown receive header/padding are never replayed as commands.

After a successful SET transport and 100 ms settling interval, the session issues two new profile-selection GET sequences. Both full replies must equal the expected response with exactly the chosen field changed, including opaque response header/padding. The session publishes success only after these independent reads. Unexpected changing opaque bytes therefore reject rather than being silently ignored. No-op edits still refresh the baseline without SET.

The serialized session copies displayed state and caller input before queuing, rejects stale or changed-target edits, and closes on readback mismatch, failed/hanging transport, cancellation or unplug. It does not retry writes or attempt a guessed rollback. Close ownership remains reserved through pending or failed close operations.

## Verification and limits

`tests/hid-glorious.test.mjs` covers exact descriptors, paired-channel admission, both receive framing forms, subviews, all record-byte preservation, explicit-profile routing, no active-profile claims, input validation, no-ops, stale/queued edits, ignored writes, unrelated-byte drift, transport failures, cancellation, unplug and close ownership. The fake device implements independently specified source packet layouts; these are not hardware captures.

The older research reports remain historical evidence. This implementation resolves profile targeting with a visible stored-profile selector and endpoint association using one physical-device chooser result. It does not claim a newly discovered active-profile command or header/status protocol. Firmware variation, actual browser descriptor exposure, cross-profile selector behavior and power-cycle persistence still need physical validation. No other Glorious identity inherits this path merely by brand or shared MCU.

## Split browser interfaces

The connection panel can combine the data/query interfaces returned by one `requestDevice()` chooser action. Chromium groups that result by a single physical device identifier. Feature 4 routes to the data interface and Feature 5 to the query interface; opening, rollback, closing and unplug from either original interface are handled together. The restored `getDevices()` list is never grouped by matching names or VID/PID. See `hid-feature-group.ts` and the split-interface session tests.

Chromium source: [`HidChooserController::Select`](https://chromium.googlesource.com/chromium/src/+/0c382c678b8fd1e58d390fa5713b81be9851c569/chrome/browser/ui/hid/hid_chooser_controller.cc) requires one selected row and returns the interfaces grouped by its physical-device ID. The same member objects reuse one configuration wrapper, preserving pending-close cleanup when the device is selected again.
