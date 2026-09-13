# Valkyrie M5 wired configuration runtime

Implemented on 2026-09-09 from the current official vendor source. This is an independently written TypeScript codec/session, using the project's public `MouseSession` interface and `createHidCloser`. No vendor JavaScript was executed or imported, and no physical HID device was opened for this work.

## Scope and source

| USB VID:PID | Runtime identity | Model | DPI range | Wired polling |
| --- | --- | --- | --- | --- |
| `374a:a321` | 2914 | Valkyrie VK M5 | 50–26000, step 50 | 125–8000 Hz |
| `374a:a318` | 3090 | Valkyrie VK M5 Lite | 50–24000, step 50 | 125–1000 Hz |
| `374a:a328` | 3395 or 3572 | Valkyrie VK M5 Pro | 50–42000, step 50 | 125–8000 Hz |

The USB matcher requires one real usage `ffff/2` collection with a 64-byte feature report 0. Runtime discovery then reads `8f` and validates the returned model ID against the USB declaration. The two Pro revisions share one PID and are distinguished in `settingsTarget` and `protocolVersion`. Firmware is read from the same reply and is not gated by a version allowlist. Receiver, Bluetooth, EVO, Super, Ultra and MAX IDs are outside this implementation.

Sources are the official [model/transport application](https://vkhub.valkyrie.com.cn/js/index.a72343d0.js), [model loader](https://vkhub.valkyrie.com.cn/js/0e6106a9.js), [CommonMSCH585 protocol](https://vkhub.valkyrie.com.cn/js/54f33508.js), and [DPI UI](https://vkhub.valkyrie.com.cn/js/66507183.js). The exact per-model subclasses and source hashes are recorded in [the preceding source investigation](./eloshapes-next-protocol-leads-20260909.md) and `research/artifacts/valkyrie-m5-runtime-20260909.json`.

## Implemented behavior

- Read the active profile, current DPI, all eight raw X/Y/RGB stage records, and polling rate.
- Edit an existing enabled DPI stage or select one as active. A scalar edit updates both axes when the existing values are equal; if they differ, it updates X while preserving Y. `dpi.axes` and per-stage `stageAxes` describe this behavior.
- Preserve disabled stages, the other active stages, all RGB records, and the raw seventh/eighth slot payload. No default table is synthesized.
- Set wired polling to a declared model-supported value.
- On M5 and Pro, expose lift-off distance, angle snapping and motion sync only after their individual GETs return stable valid readings. Optional unsupported sensor commands do not manufacture defaults or prevent basic DPI/polling reads. Lite does not expose these sensor controls.
- Publish firmware and live profile/DPI telemetry. Battery telemetry, profile switching, RGB edits, stage enabling/disabling, button mapping and macros are not implemented in this scope.

The official UI addresses stages with zero-based indices and considers X=0 disabled. It truncates the common eight-slot GET representation to the model's six declared slots before calling the vendor SET, which sends count=6. GET byte 3 is not assumed to be a readable stage count. The local writer follows the proven count=6 construction only when slots 7 and 8 both have X=Y=0; any nonzero X/Y value there disables DPI and active-stage writes while retaining scalar controls. An all-zero visible RGB table also disables DPI writes, matching the source setter's prerequisite. Disabled stages are not enabled as a side effect of editing.

## Transaction and validation

Every command uses feature report 0 with a 64-byte body. Request byte 7 is the complement of the sum of bytes 0–6. The default command delays are 10 ms before send and before GET reception, with 100 ms settling after SET, matching the source timing.

GET requests are serialized. Each requires two consecutive matching meaningful results within four attempts. Reply length and command are checked, along with the decoded body constraints. The code does not invent a nonce, response checksum, profile echo, GET stage-count field, or firmware whitelist. Unused reply header bytes are not replayed into writes and are not confused with configuration. Query comparison covers the entire eight-slot DPI payload and actual active stage; setters build the proven command header independently.

Each configuration snapshot is bracketed by repeated runtime-identity and active-profile reads. A write also compares a fresh snapshot with the one the user saw. Stale or already queued edits require refresh; changed identity is terminal. A SET is sent once, followed by settling and a fresh complete snapshot. Success requires the expected active stage, all eight X/Y/RGB records, profile, identity, polling rate and available sensor fields. Transport success alone cannot publish a successful change, and a failed or ignored SET is not automatically retried.

Ownership, cancellation, unplug, hung feature I/O, late open completion and close cleanup use bounded operations and the shared HID closer. The adapter is marked `experimental-device` after a successful handshake; this does not claim physical validation or proven persistence across a power cycle.

## Validation

`node --test tests/hid-valkyrie.test.mjs`: **13/13 passed**. The independent synthetic `Device` implements packet behavior without the production codec. Fixtures cover both Pro IDs, all three USB ranges, linked/split axes, disabled stages, nonzero slots 7/8, malformed/stale replies, optional missing sensor reads, ignored SETs, unrelated post-write changes, profile/identity changes, queue freshness, consent, ownership, unplug, cancellation and hung/late operations.

Targeted ESLint and `npm run check:types` passed. These checks establish code behavior against constructed reports; they do not establish hardware compatibility. Shared registry, metadata, browser harness and catalog integration are performed separately by the coordinating task.
