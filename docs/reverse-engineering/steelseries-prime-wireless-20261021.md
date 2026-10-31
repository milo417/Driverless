# SteelSeries Prime Wireless: ordinary USB read-only session

2026-10-21. This implementation admits only the mouse itself at **1038:1842**, connected through its own USB control interface. Adapter ID: `steelseries-prime-wireless`. Receiver1840, boot1843, wireless forwarding and all writes remain excluded. The device model is named Prime Wireless; this adapter's connection is **wired**. Hardware/browser acceptance has not been performed.

The session exposes read-only nominal DPI and polling telemetry only when the actual returned fields are understood. It does not publish writable DPI/table/polling capabilities or an enabled-stage count. All20 public configuration methods reject without I/O. Reads require explicit consent before open/query. Unknown data is retained rather than replaced with defaults.

## Original-source qualification

The separate [original native report](steelseries-prime-wireless-native-20261021.md) and [source artifact](../../research/artifacts/steelseries-prime-wireless-native-20261021.json) retain the full package map, byte spans, callback/descriptor bindings, own host unit pairs and source-verifier results. This implementation report does not replace that evidence or infer a protocol from wired Prime, Mini or another SteelSeries mouse.

Own original mouse firmware `272111682/firmware-prime-wireless-mouse-1.1.7.bin` is159744B, SHA256 `e4eb77a2ddc207a68691e17f670febe52b5da6aa37c89dadfceda505ce89964a`. Stable original source: [GG118 installer](https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe). Application base1c000 and relocated-library file delta7ff438 are bound by actual package startup/memcpy bytes. The complete firmware file hash is a retained analysis pin, **not** a live identity response or runtime authentication.

Source checks are separate from implementation checks: original132 checks/51 spans/13 pins, independent normal transport44 checks/15 spans, normal descriptor binding71 checks/26 spans/five own report trees, and33 pure-copy/history witnesses. Counts include mechanical pointer/bounds checks. None executes the firmware/vendor program or accesses hardware.

## Own exposed control interface and request limits

The actual native GET_DESCRIPTOR graph binds normal class284b0, interface3/endpoint84 to report header2847c and37B blob28488. The exposed match requires exactly one root, usagePageFFC0/usage1, no child collections, report ID0, and exactly one8-bit item in each report:

| Report | Count | Payload |
| --- | --- | --- |
| Input |64|64B|
| Output |64|64B|
| Feature |512|512B|

Wrong VID/PID, extra roots/children, missing/duplicate reports, alternative segment shapes or IDs are rejected. This exact exposed-root fingerprint separates own mouse/keyboard/consumer/sync interfaces. It is not proof of the full dynamic USB configuration stream, raw-descriptor attestation or physical interface number. No Feature API is called despite the descriptor's advertised capacity.

Every request uses `sendReport(0,payload64)`. Native ingress strips its SDK-internal report-ID prefix; the64-byte real payload must not contain a second ID. Only these requests are available:

| Request prefix | Meaningful reply body at byte0 | Body bytes |
| --- | --- | --- |
| `90 00` | ASCII `1.1.7` plus NUL, no echo |6|
| `90 01` | ASCII `85efc2dabc03db0292911f605ebcf07323ac4871` plus NUL, no echo |41|
| `AB` | `[AB,pollRaw]` |2|
| `AD` | `[AD,countRaw,activeRaw,all5 stored raw codes]` |8|
| `AC 00..04` | `[AC,countRaw>index ?1:0,stored raw code]`; no index echo |3|
| `AE` | `[AE,activeRaw]` |2|

All unused request bytes are zero. E1 is an own native no-reply stub and unavailable. There is no setup, mode, memory, arbitrary descriptor request, SET, SAVE, reset, firmware update, receiver tunnel or retry path.

## Complete meaningful body, opaque historical tail

Each physical normal reply is exactly64 bytes. Native8193bc copies only the meaningful length to persistent scratch20006008. The normal USB callback forces64 bytes without clearing the remainder. A firmware build can remain in the tail of a later short poll/table/version response. Initial unwritten bytes may be arbitrary.

The parser requires exact64-byte transport length, expected normal report ID, exact firmware/build body including NUL, and own AB/AD/AC/AE opcode echo. **It never requires zero padding or entire64-byte equality.** Raw64 frames, including their opaque tails, are cloned and retained separately from field interpretation. Only the exact6/41/2/8/3/2-byte bodies participate in consistency. No tail metadata or meaning is invented.

Every connect/read/repeated owned connect executes two serialized rounds, each12 requests:

```text
90/0 →90/1 →AB →AD →AC/0 →AC/1 →AC/2 →AC/3 →AC/4 →AE →90/0 →90/1
```

All eight firmware responses across the two rounds must match their complete known logical version/build bodies. Each AC raw code must equal AD's corresponding stored byte, including disabled slots; its enable flag must equal `Number(countRaw>index)`. AE must equal AD's raw active index. All12 like-kind logical bodies are compared between the two rounds. Inconsistency is terminal, with no cached fallback or automatic retry.

Own mouse SCM declares200ms initial sleep. This session waits200ms after the first successful owned open; subsequent owned reads do not reopen or repeat this initial delay. It also uses conservative10ms software spacing before each query. These choices do not establish physical timing requirements or create freshness.

## Unknown-safe nominal telemetry

The own ASAR configuration97514 binds converter18752, and its exact180 pairs agree with the own included `truemove-air` source. Nominal100..18000 in100 steps has non-linear raw codes; e.g.0→100,2→200,119→10000,214→18000. Raw1 is unknown. The private dictionary is copied from this model's original evidence and tested against a separately retained literal pair list; no linear transform of raw or original-UI fallback to100 is used.

- Count1..5 permits table interpretation. Only if **every enabled raw code is known** does telemetry include the complete enabled `dpiStages`. No partial table silently drops an unknown slot.
- Active raw is zero-based. Only with valid count and `activeRaw<countRaw` does telemetry include1-based `activeStage`. If that active code alone is known, `dpiX/dpiY` may be shown even when another enabled code prevents the full table.
- Invalid count0/255 suppresses table, current DPI and active-stage telemetry, while preserving raw count/active/all5 slots. Invalid active255 suppresses active/current but does not invalidate an otherwise known table. These unknowns do not fail the entire read.
- Disabled and unknown stored slot bytes always remain in the raw snapshot. They receive no default or unsupported meaning.
- Own poll0/1/2/3 means nominal1000/500/250/125Hz. Unknown polling is retained with no default rate. It does not use the wired family's1..4 mapping.

`telemetry.firmware` reports1.1.7 only after both exact version and build-label gates pass. DPI and rate are nominal configuration units, not sensor measurements or measured USB frequency. There is no top-level editable DPI, table, active-stage or polling capability.

## Lifecycle and association limits

The session uses an exclusive owner reservation and shared owned HID closer. It checks identity/descriptor before I/O and publication, serializes reads, closes late opens only for their owner, retains reservations across pending/failed close, and rejects external open handles. Cancel, timeout, selected unplug, malformed/idle/duplicate own input and send failures end the session; queued work cannot retry or publish after termination. A valid synchronous reply cannot mask rejected or hanging send completion. Foreign-device events cannot answer pending requests. State/event/return/raw snapshots are independently cloned.

The raw accessor `getRawSnapshot()` returns the last validated **second round's12 complete raw frames**, countRaw, activeRaw, all5 `stageRaw` and pollingRaw, without fresh I/O. It rejects after termination. The first round is used for logical comparison and is not presented as a separately retained hardware trace.

Firmware replies have no opcode/selector echo. AC has an opcode echo but no slot index. An identical delayed/duplicated compatible old reply or two equal slot responses may be indistinguishable from the requested response. Two logically equal rounds and firmware bookends therefore do **not** prove physical freshness, an atomic snapshot or full-image authentication. Source-confirmed AD/AB notifications use a separate native sync class/interface4/EP85; that bounded fact is not proof of the absence of every possible normal asynchronous source or a browser grouping guarantee.

The dedicated tests deliberately accept a matching historical snapshot as a negative control for this limitation. It is not a newly fixed defect, hardware observation or promise of stale-response prevention. Version/build strings are exposed literals, not a calculated authentication digest.

## Validation and integration

Exports: `PRIME_WIRELESS`, `PRIME_WIRELESS_SEQUENCE`, own read/decode/snapshot/nominal helpers, `createSteelSeriesPrimeWirelessSession` and `matchSteelSeriesPrimeWirelessAdapter`. Adapter ID `steelseries-prime-wireless`; raw extension `PrimeWirelessReadOnlySession.getRawSnapshot()`.

Synthetic tests use a literal independent persistent64-byte peer with arbitrary initial history and no production codec imports. They cover all180 own unit pairs, all meaningful firmware/NUL bytes and tails, exact descriptor/body/echo/length boundaries, lawful first/second-frame differences, unknown count/active/CPI/poll downgrades, disabled-slot cross-checks, all20 writer methods, consent, serialized fresh cycles, raw cloning, late open/ownership/failed/pending close, send completion, final cancellation and honest matching-stale ambiguity. No real HID/browser acceptance is claimed.

```text
node --test tests/hid-steelseries-prime-wireless-codec.test.mjs tests/hid-steelseries-prime-wireless-session.test.mjs
npx eslint lib/protocols/steelseries-prime-wireless-codec.ts lib/protocols/steelseries-prime-wireless-session.ts tests/helpers/steelseries-prime-wireless-device.mjs tests/hid-steelseries-prime-wireless-codec.test.mjs tests/hid-steelseries-prime-wireless-session.test.mjs
npm run check:types
```

Final scoped results: **72/72 tests, zero failures/skips; ESLint zero errors/warnings; TypeScript passed.** All180 exact source pairs also match the runtime dictionary and independent fixture. File hashes are recorded in the [implementation artifact](../../research/artifacts/steelseries-prime-wireless-20261021.json). Registry/metadata/harness/shared UI integration is parent-owned. Source evidence remains separate from implementation logs under `BASE/prime-wireless-implementation/`. No full E2E, hardware I/O, firmware/vendor execution or emulator, flashing, deployment or commit occurred.

## Parent integration and independent review

Registered as `steelseries-prime-wireless`, own mouse USB `1038:1842` only. The parent verified all seven implementation release hashes. 70 registry/catalog/coverage/runtime tests, eight research-harness tests, TypeScript and shared ESLint (zero errors/warnings) passed. Eleven actual registered runtime → actual React SSR/mounted jsdom scenes passed, covering source-valid changing tails and known/unknown count/active/current/other/disabled DPI codes/polling. Each connection issued exactly24 permitted normal queries, zero Feature calls and zero UI apply calls. [UI evidence](../../research/artifacts/steelseries-prime-wireless-ui-20261021.json).

An independent analyst reproduced72 dedicated tests and added24 adversarial cases using an independent literal wire peer. The parent reproduced all24 and13 release/source/log checks. No actionable blocker was found. Review covered exact descriptor and version/build gates, all five slots, opaque-tail comparison, unknown telemetry, all20 writer refusals, send failure after a valid reply, synchronous cancellation during publication, queued reads and late-open ownership. [Independent evidence](../../research/artifacts/steelseries-prime-wireless-independent-20261021.json). Review hashes pin the pre-append report/artifact; this explanatory append is later. Production/helper/test files remain identical. These checks postdate full verification wave6 and are synthetic, not hardware or browser acceptance; matching delayed logical replies remain indistinguishable.
