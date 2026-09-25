# Incott reply correlation and wired polling boundary — 2026-09-22

This note records the evidence used to tighten the existing Incott WebHID session. It does not expand device registration or claim that every Incott-family device has the same physical limits.

## Evidence reconciliation

The local static analysis of Incott GamingMouse 1.4.0.3 (`GamingMouse.exe` SHA-256 `9188e95717df25ccbd0ea1628be35ac9743a9c1686e84bff35a3ce030d5adb60`) established the GET82 request, CPI and RGB fields, but correctly reported that the executable alone did not prove the meaning of reply bytes 1 and 7. The local official-setter fixture likewise proves the polling-rate wire indexes, but it is a recording transport and says nothing about which link can apply each rate.

Newer hardware evidence in the read-only OpenMouse source comparison at fixed commit [`001ade5b7ea4ebe615bac44cc21c3ab455ba40f7`](https://github.com/OpenMouse-Project/mouse-protocol/tree/001ade5b7ea4ebe615bac44cc21c3ab455ba40f7) closes the GET82 correlation gap. [`docs/incott-testing.md` lines 1261–1293](https://github.com/OpenMouse-Project/mouse-protocol/blob/001ade5b7ea4ebe615bac44cc21c3ab455ba40f7/docs/incott-testing.md#L1261-L1293), “Independent X/Y DPI,” records a deliberately split X/Y hardware test and the following reply fields:

| Frame | Body fields after report ID 9 |
| --- | --- |
| GET82 request | `82 stage axis 00 00 00 00 00` |
| GET82 reply | `82 stage cpiLo cpiHi R G B axis` |

The same evidence explains why the axis echo matters: X and Y requests for one stage share the command and stage, while the device exposes a latched response buffer. Matching only `0x82`, or even `0x82 + stage`, can accept the previous axis reply. The upstream implementation documents the same offsets in [`src/incott/index.ts` lines 1139–1162](https://github.com/OpenMouse-Project/mouse-protocol/blob/001ade5b7ea4ebe615bac44cc21c3ab455ba40f7/src/incott/index.ts#L1139-L1162), and its transport notes in [`src/drivers/incott/hid.ts` lines 196–210](https://github.com/OpenMouse-Project/mouse-protocol/blob/001ade5b7ea4ebe615bac44cc21c3ab455ba40f7/src/drivers/incott/hid.ts#L196-L210) describe draining the shared latch before sending a query.

The state-query selectors remain grounded in the local vendor/native analysis: online uses `8e 01`, profile uses `86 09`, and their replies echo those selectors in body byte 1. GET83 and GET81 use body byte 1 as returned data, so they must remain command-only matches. Treating their response values as sub-command echoes would reject valid stage counts and polling indexes.

## Independent session policy

The Driverless implementation uses the wire facts above without copying the upstream transaction implementation:

1. Normalize only an exact eight-byte WebHID body or an exact report-ID-9-prefixed nine-byte frame.
2. Correlate every reply to the request command. Additionally match GET82 stage at body byte 1 and axis at body byte 7; match the online/profile selector at body byte 1.
3. Before each query, read once to drain the previously latched frame. Then send the query exactly once and perform at most three reply reads. A mismatched frame advances the bounded read loop; it never causes a resend.
4. Keep every drain, send and receive inside the existing session timeout/cancellation boundary. A `NotSupportedError` from the pre-send drain alone is tolerated so the commanded read can determine actual availability. A `NotSupportedError` from that reply read becomes an unavailable result: optional reads record their existing feature issue, while a mandatory read still fails the session. Every other drain/reply transport error propagates and ends the session instead of being converted into an ordinary mismatch.
5. SET packets are still sent once and verified by a fresh stable read. A failed SET is surfaced directly; it is not retried.

This preserves the existing close, cancellation and uncertain-write behavior while preventing a stale X reply from being decoded as Y, or a stale stage reply from being assigned to another stage.

## Polling-rate boundary

Local original materials establish the rate mapping `[1000, 500, 250, 125, 8000, 4000, 2000]` and setter bytes, but do not prove link eligibility. The newer hardware note in [`docs/incott-testing.md` lines 165–175](https://github.com/OpenMouse-Project/mouse-protocol/blob/001ade5b7ea4ebe615bac44cc21c3ab455ba40f7/docs/incott-testing.md#L165-L175), “The polling-rate ceiling depends on the connection,” reports that the tested wired path reaches only 1000 Hz and that 2000/4000/8000 Hz are wireless-only.

Driverless therefore admits only `[1000, 500, 250, 125]` for its current `093A:622C` wired path and rejects higher writes before I/O. A receiver path also remains capped at 1000 unless GET8F identifies the 8K receiver. This is a conservative UI and write-admission boundary for the currently registered paths. It is not a claim that all hardware sold under every Incott model name has an intrinsic 1K wired ceiling.

## Regression coverage

`tests/hid-incott-codec.test.mjs` covers exact framing plus command, selector, stage and axis correlation. `tests/hid-incott-session.test.mjs` covers pre-send drain ordering, stale stage/axis recovery without retransmission, the three-read mismatch bound, transport timeout/close behavior, failed-SET propagation, and wired/non-8K high-rate rejection.

The focused verification command is:

```text
node --test tests/hid-incott-codec.test.mjs tests/hid-incott-session.test.mjs
```
