# Keychron M6 button controls — 2026-10-21

The original retained Launcher establishes live per-button GET and targeted SET for the exact M6 definition. Driverless now exposes its eleven mouse/scroll buttons with mouse actions, DPI cycle/next/previous, disabled and device-default actions. Scope remains **`3434:d060` wired** and **`3434:d029` FFC1 receiver identifying exactly one active `3434:d060` child**. No hardware acceptance or persistence is claimed.

[Machine-readable evidence](../../research/artifacts/keychron-m6-controls-20261021.json) contains original source hashes, ten exact UTF-8 byte spans, protocol details and limitations. Baseline copies of the pre-change codec/session/tests, the repeatable static evidence builder and test log are under `.mouselab-local/strengthen-goal-20261021/keychron/`. Original vendor JavaScript was read as text; no vendor program, firmware or HID operation ran.

## Original source and branch boundary

Primary Launcher is `.mouselab-local/official-web-full-20260909/keychron-m6-nape/1156d960dc55.js`, 5,654,315 bytes, SHA-256 `1156d960dc55e42b475615a0e48ab40b1f7f56b21fe06edac94140121f1715d8`, originally retrieved as `main.66f2309431d82464.js`. The exact M6 definition is retained `73239614f3c3.json`, SHA-256 `73239614f3c3c8429f889440f1e4d0924dd69104a069daa1e680bc4702d330f0`, from `static/device/875876448/json/v3.json`. A retained October 11 Launcher and fresh OpenMouse code were comparison leads; the original source supplied the implemented contract.

The exact model JSON declares the eleven native indices: left `0`, right `2`, middle `1`, forward `4`, back `3`, tilt left `9`, tilt right `8`, side scroll right `10`, side scroll left `11`, scroll up `14`, scroll down `13`. Public button IDs are native index plus one. No other model's layout is substituted.

The original Launcher chooses `8k` for its FFC1 mouse channel unless the model JSON overrides the protocol. This M6 JSON has no override. Previous analysis found a `kc_lite` versus default `8k` discrepancy in system-setting setters. **Button reads and writes do not have that discrepancy**: their dispatchers use the same default implementations for both `8k` and `kc_lite`, while explicitly separating `1k`, `4k`, and `8k_nordic`. This independently establishes the button route without extending either sensor or debounce assumptions.

Debounce remains deferred. The subsequent [status repair](keychron-m6-status-repair-20261021.md) resolves the exact M6 default `8k` branch, and the [debounce follow-up](keychron-m6-debounce-evidence-20261021.md) verifies its B5/20-byte `43` packets. What remains unknown is the complete effect on global GET06 byte 17 and per-button bytes 30–39. This button change adds no debounce SET or inferred support from another model.

## Live button contract

All payloads exclude the WebHID report ID.

| Operation | Report | Payload and reply |
|---|---|---|
| GET one button | B3 Output, 63 bytes | `62 index` then zeros; B4 Input, 63 bytes, echoed `62 index`, type at byte 3 and data at byte 4 onward |
| SET one button | B3 Output, 63 bytes | `52 index 00 type data...`; requires B4 reply `e4 00 52` |

The GET parser retains all 63 returned bytes. Header byte 2 has no established semantic interpretation and remains preserved in comparisons. Every peer button's complete reply remains part of the snapshot, including unknown types, macro/keyboard records, extra data and reserved bytes. Unknown assignments are labeled as unrecognized rather than decoded into a guessed action.

Original enum module `75994` gives mouse type `1` and 24-bit big-endian masks: left `010000`, right `020000`, middle `040000`, back `080000`, forward `100000`, scroll up `000200`, scroll down `00fe00`, scroll left `0000fe`, scroll right `000002`. DPI type `5` carries low-to-high value `1=cycle`, `2=next`, `3=previous`; the second byte is zero for these values. Type `9` disables. Type `0` restores the device's default function and is displayed as **Device default**, without synthesizing its numeric stored assignment.

An explicit left-click binding, or original physical left index 0 with an unmodified device-default record, counts as a known usable left click. Replacing the last known left click is rejected before I/O. If no known left-click assignment is readable, only recovery to an explicit left-click action is offered.

## Preservation and failures

Each complete snapshot includes the original full B4 status except identified battery/charging telemetry at byte 19, complete receiver slots when applicable, and all eleven full button replies. Two equal snapshots are required for publication and for preflight. Receiver identity brackets the entire status/button read. A queued edit retains its invocation-time snapshot; external status, identity or peer-button drift rejects it before SET.

The targeted SET changes one native button only. A command-specific zero-status ACK is necessary, then two complete independent GET snapshots must equal both the target and all preserved fields. ACK, echoed command, or successful `sendReport` cannot stand in for readback. No SET is automatically repeated. Same-action edits check freshness and issue no SET.

Optional button-read timeout or wrong reply length hides button controls alone; existing DPI, polling, sleep and sensor controls remain usable. Explicit refresh retries optional reads. Transport rejection and cancellation remain terminal. Once a button SET has been sent, unavailable or mismatching readback invalidates the displayed snapshot and requires refresh; no optimistic state is published. Physical persistence across a power cycle remains unknown.

## Validation

`node --test tests/hid-keychron*.test.mjs` passes **142/142** tests, including 23 new button tests and the 119 existing Keychron tests. The independent new device oracle imports no production codec. Tests cover exact model indices, literal mouse/DPI packet vectors, wired and identified receiver paths, source-default observations, unknown record preservation, complete pre/post GET windows, last-left protection, stale display and queued edits, ignored SET, peer/status drift, bad ACK, transport failure, cancellation, optional-field isolation and receiver identity changes. Existing tests were updated to distinguish new button GETs from their original status/transport assertions.

Targeted ESLint and TypeScript checks pass. These are source-derived synthetic results, not hardware captures or measured device behavior. At this original stage, macros, keyboard/media remapping, debounce, profile changes and other models were outside the expansion.

The later [single-key keyboard extension](keychron-m6-keyboard-20261021.md) adds107 source-qualified keys with modifierMask0 through the same full transaction. Multi-key/modifier records remain opaque, and the last-left protection applies to the shared parameterized control.
