# WALLHACK M-001 information runtime — 2026-10-21

A separate read-only factory now reads the M-001's actual basic identity and complete mouse/receiver/NXP firmware tuple through normal WebHID Output/Input reports. It is limited to **`3879:1110`, `ff1c:0092`, report 4, and firmware tuple `57/40/53`**. It is registered as a separate information-only adapter after coordinating review. The original injected research session and its configuration-writing paths are unchanged.

[Machine-readable evidence](../../research/artifacts/wallhack-info-20261021.json) includes thirteen exact original UTF-8 source spans and hashes. The repeatable static evidence builder and targeted test log are under `.mouselab-local/strengthen-goal-20261021/wallhack/`. No vendor JavaScript, native firmware or physical HID was executed.

## Original evidence and admission limits

Primary source is the retained official `https://terminal.wallhack.com/assets/index-CoWlRbk1.js`, local `.mouselab-local/oem-expansion-20260912/wallhack/web/75fd0ef8964b-index-CoWlRbk1.js`, 1,409,996 bytes, SHA-256 `9e35366bfa2c0649d2699982cf2945c9c0f3b71ac0b967cd53e6b1e3b2d795ee`. Earlier [R01 analysis](expansion-wallhack-r01.md) and [R02 macro research](wallhack-m001-macros-r02.md) were navigation aids; this pass rehashed and sliced the original bundle without evaluating it.

Original selector `O9` explicitly supplies VID `3879`, PID `1110`, usage page `ff1c`, usage `92`. The ordinary mouse port sends report 4, pads requests to 63 payload bytes and receives `inputreport` report 4. Report 3 separately carries motion/rank events; it cannot satisfy a report-4 transaction.

**No raw USB/HID descriptor was retained or captured.** The new matcher therefore uses a conservative source-derived compatibility gate: exactly one `ff1c:92` control collection containing an unambiguous report-4 Input and Output pair, each totaling 63 bytes. Feature-only, duplicate, protected-parent, malformed and adjacent identities are rejected before I/O. Other source-consistent report-3 events may coexist. This gate is not presented as a recovered native descriptor, and compatibility with a physical descriptor remains unobserved. Connection remains `unknown`; the selector alone does not prove cable versus receiver operation.

The original version manifest associates release 1.16.0 with mouse Nordic 57, receiver Nordic 40 and receiver NXP 53. The new runtime admits only this complete tuple. Earlier versions, another matrix layout, keyboard/demo PIDs and neighboring products remain outside scope. The two retained leading basic-info bytes, matrix size, VID and PID come from actual GET responses, not a caller-supplied model or the original demo transport. The opaque device-type byte is never substituted with the demo value.

## Safe direct reads

| Operation | Output payload | Response interpretation |
|---|---|---|
| Actual basic identity | 63 bytes starting `00 00 a3` | First 30 bytes after the seven-byte header; magic `aa 55`; matrix size at payload 5; VID/PID at payload 21/23, little-endian |
| Full firmware tuple | 63 bytes starting `00 00 bc` | First six bytes after the header, three big-endian uint16 values |

The report ID is supplied separately as `sendReport(4, payload63)`; no report-ID byte is inserted into the payload. The source's normal header has two leading zero bytes, command at byte 2, length/address fields, status at byte 6 and payload at byte 7. The runtime requires exact 63-byte report data, matching command, zero prefix and zero status. The original A3/BC parsers use the meaningful payload fields without establishing general semantics for their remaining header/padding bytes; unused data is not reinterpreted as identity.

Original direct methods route `readBasicInfo()` and `readVersion()` through the ordinary serialized read queue, pending reply and `sendReport(4, ...)`. They do **not** enter FAST_BEGIN. FAST_BEGIN A1, payload writes and FAST_END A2 belong to a separate writer. The new runtime constructs only A3 and BC. Configuration, macro, pairing, reset and fast-mode commands are absent from its request path.

The original full UI/store is deliberately not reused: its combined configuration handler can force ripple control off, and its store performs a speed-reporting change during connection. Reading the original code as text does not reproduce those behaviors. This adapter uses its own bounded Output/inputreport transport for the two safe direct queries.

## Publication and cleanup

A read performs `A3, BC, A3, BC`. Both complete 30-byte basic images and six-byte version images must match before publication. Signature, actual VID/PID, matrix size 8 and every component of the reviewed version tuple are checked. Unknown basic fields and sequence bytes remain part of the equality check. Report-3 events and foreign-device events cannot satisfy a pending report-4 request.

The published firmware string is derived from the actual returned components: `mouse=57; receiver=40; NXP=53`. It retains `hardwareVerified:false`, `identityVerified:false`, source-reviewed synthetic evidence and `writeMode:read-only`. Protocol checks are not cryptographic authentication or physical hardware acceptance.

No DPI, polling, battery, charging or active-profile value is invented. Original function-area offsets distinguish receiver polling at 10 from USB polling at 11. DPI at 77 is a stored custom value that physical rank and dynamic modes can override. Those GETs alone cannot establish a current value while the connection is unknown, so they are not queried or projected as current telemetry. DPI/polling methods reject without I/O.

The queue owns one actual HID handle, installs its listener before traffic, requires both successful send completion and a correlated response, and bounds open/send/reply operations. Timeout, cancellation, descriptor drift, malformed/unsolicited report-4 response, transport error or unplug invalidate the session and stop queued requests. A late open is closed before ownership releases. Failed or pending closes retain their reservation and remain retryable through the shared `createHidCloser` implementation. No automatic query or transaction retry is added.

## Validation

`node --test tests/hid-wallhack-info.test.mjs` passes **31/31** tests. The independent device fixture imports no production codec and accepts only literal A3/BC read frames. Coverage includes exact selector/report boundaries, protected ancestors, malformed descriptors, real identity and full-tuple gates, unknown device-type preservation, full-image drift, nonzero status, wrong command, short/prefixed reports, synchronous reply plus hanging send, cancellation, report-3 isolation, ownership, late open and failed/pending close cleanup. Targeted ESLint and TypeScript checks pass.

These are source-derived synthetic tests, not hardware captures. Native dispatch, actual descriptors, timing, OS/browser behavior, atomic identity reads, connection classification and power-cycle persistence remain unverified. Existing research configuration writers and their interrupted-fast-mode recovery limitations remain unregistered and unchanged.
