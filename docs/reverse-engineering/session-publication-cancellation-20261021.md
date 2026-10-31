# Session cancellation during state publication, 2026-10-21

Nine newly added or expanded sessions could return a successful state after a synchronous `statechange` subscriber cancelled the session. Device ownership was already closing, but the pending `connect()`, `read()` or write promise still resolved. The session now checks its terminal state immediately after dispatch and rejects the pending operation when cancellation occurred.

The affected sessions are Prime Mini, Prime wired, Prime+, Rival5, Rival3 Gen2, moddoMOUSE, WALLHACK information, Sony INZONE information and Glorious V2Pro information. Rival310, Sensei310 and be quiet information already had this guard and serve as unchanged regression controls. No device command, timing or firmware scope was broadened by this fix.

The regression uses actual registered factories and independent synthetic transports. It covers connect/read for all12 sessions and write/no-op for the six writable sessions, then verifies a later read produces no I/O and the owned handle closes. On the original source snapshot, **30 of36 cases failed** and the six existing guarded cases passed. Both the prepared overlay and final integrated source pass **36/36**, with no skips. The integrated Gen2 and moddo sources additionally contain separately documented button extensions.

```sh
node --test tests/hid-publication-cancel.test.mjs
```

The earlier full-project wave4 result (7,266 application/service tests) predates this fix; it is not presented as validation of these new changes. The [artifact](../../research/artifacts/session-publication-cancellation-20261021.json) records baseline/prepared/integrated hashes and separate logs. No physical HID or vendor code was executed.
