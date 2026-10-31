# SteelSeries Rival 600: source-reviewed information-only session

2026-10-21. This adapter admits **ordinary wired1038:1724**, the exact own normal32-byte control report layout and reported firmware **2.52**. It reads only firmware, the active raw slot and configured polling. Known active1/2 and nominal polling1..4 become read-only telemetry; unknown bytes remain raw and are not replaced with defaults. **No DPI values, enabled-stage count or editing capability are exposed.** Hardware is unverified. Reads require explicit consent.

The connected firmware returns only minor52/major2 (`34 02`). Matching this revision does not authenticate the original image hash, the complete package version2.52.0.0, or every other build reporting2.52. Normal replies have no opcode/selector/index echo or nonce. Active and polling even share the same one-byte shape and values1/2. Repeated matching reads cannot prove physical freshness, atomicity or exclusion of a matching delayed response. Configured nominal Hz is not measured USB frequency. No browser, physical hardware or power-cycle validation is claimed.

## Original sources and own binding

Original root `V`: `.mouselab-local/pipelines/brand-round2-20260908/steelseries`. Stable installer source: [SteelSeries GG118](https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe). `BASE` below is `.mouselab-local/strengthen-goal-20261021`.

| Retained original | SHA256 |
| --- | --- |
| `V/unpacked/apps/engine/firmware/272111396/firmware-rival-600-0x234.bin`,47704B | `d282628874d709b6148b62ae4e3bbf7bf764616f7566a3954edcb1c38be4e80d` |
| Its `version.json`, own rival_6002.52.0.0 | `196e6f95d1c86c1e33512d3161574aecec02a72986e0f4cba933bfe5e61038f7` |
| `V/decrypted-descriptors/rival-600.scm` | `0b1c2c7474fedeaa07a17eac35a248a421493781db70d47c2c54034e3f0511ed` |
| `V/unpacked/apps/engine/deviceSpecifications/rival-600.edevice` | `5ac1a22a05d8ca7d4dd88a5b51df8180de41f053630d517b3936306262fffdd2` |
| Original GG118 ASAR at `BASE/rival-sensei-units/original/resources/app.asar`,116607208B | `0b23b633e49c3b4cf2afb0bac9d12c2d8abb8631bab8b33fbb4d19b24a3ccd66` |

Encrypted `.edevice` was hashed only. Host semantics use own decrypted SCM and statically extracted own original ASAR modules, not vendor-JavaScript execution or another model's mapping. Main-image runtime base0800a000 is established from the own reset/startup data copy and actual descriptor pointers. Other navigation bases are not evidence. Bootloader1725 and all650/700/710/310/other identities remain excluded.

Own device descriptor080142a4 is `120100020000004038102417340201020001`, including raw bcdDevice0234. Own84B configuration binds normal interface0/EP81(32B), mouse interface1/EP82(9B), and keyboard/media interface2/EP83(9B). The complete37B normal descriptor08014300 is:

```text
06c0ff0901a10106c1ff150026ff00750809f09520810209f19520910209f2964202b102c0
```

It is one childless FFC0/1 collection, reportID0, size8 Input32/Output32/Feature578. The runtime requires exactly one exposed root, one report/list and one8-bit item per report; split/same-capacity aliases, sync/protected ancestors, extra roots, duplicate reports and other IDs are rejected. This is a source-derived gate against the exposed project WebHID structure, not raw descriptor attestation. Feature578 qualifies only the descriptor; **no Feature API is called**.

## Minimal normal read contract

Own callback0800e2c4 distinguishes Output type2 from Feature type3. Output is direct opcode dispatch via255 Thumb pointers at0800e358; it is not a high-bit GET convention. Every runtime request is32 bytes, report ID excluded, with command at byte0 and every other byte zero.

| Command | Own entry / source | Complete normal response |
| --- | --- | --- |
| `10 00…` | 0800f794, literal0234; request byte2 must be0 | `34 02` plus30zero |
| `16 00…` | 0800f6ce, active byte atRAM20000102 | raw active byte plus31zero |
| `14 00…` | 0800f506→f256; selector byte1=0 reads liveRAM20003668+17f8 | raw polling byte plus31zero |

Common dispatcher clears32 reply-staging bytes and resets the command-pending flag. The three getters overwrite only their proven payload bytes. Their complete control-flow paths have no helper calls and19 stores each: one staging write, sixteen USB packet halfwords, one TX-count and one endpoint-status write. No configuration field or profile RAM is written. Transport bookkeeping is not described as literally memory-side-effect-free.

Independent source review checked destination arithmetic: reply staging20001bdc..1bfb and pending flag20001a7a precede profile RAM20001e68. Intermediate literals20003008/2000300a are shifted into USB packet descriptor addresses40006010/40006014, not used as direct configuration stores. Endpoint status is40005c04. The selected live polling source matches the main-loop SB profile20003668; nonzero selectors are not sent.

Each connect/read/repeated-connect performs two full rounds:

```text
10 →16 →14 →10 →10 →16 →14 →10
```

Every firmware boundary requires the full32-byte weak revision response. All four complete raw replies are compared between rounds, including unknown active/poll bytes. Firmware or identity/descriptor drift, malformed length/zero tail, unexpected/idle/duplicate own input, timeout, send failure, cancellation or matching unplug is terminal: no retry or cached fallback. Foreign-device input does not answer a pending query. Send completion remains required even if a valid response arrives synchronously. The source-backed getters require no host setup command; none is sent. Software pacing is conservatively10ms before each query, **not a proven original-host minimum**. Physical timing remains unverified.

## Active and nominal polling projection

Native GET16 reads a raw byte. Own main CPI toggle selects1/2, while SET06 can store an arbitrary byte; therefore only observed1/2 are published as `telemetry.activeStage`. Unknown active bytes are preserved in the snapshot with a limitation and no default. This is an active slot label, not a DPI value or an enabled-stage count. No `activeDpiStage` edit capability is published.

Own ASAR `./rival_600/configuration→67771→83485` supplies nominal polling labels4→125,3→250,2→500, otherwise1000. Own SCM settings bound valid codes to1/2/3/4, and own native SET04 independently checks1..4 before storing exactly the selected GET14 offset17f8. That known set qualifies code1→1000; **the original UI's default for unknown codes is not copied**. Unknown0/5..255 have no nominal rate. No writable `pollingRate` object is published.

`getRawSnapshot()` clones the last validated observation (`firmware`, `firmwareTail`, `active`, `polling`, `activeRaw`, `pollingRaw`) without fresh I/O. It rejects after session termination. Raw/state/event payloads are independently cloned. The shared owned HID closer retains reservations across late opens/pending or failed closes; losing sessions cannot close another owner's handle. Publisher checks run after final asynchronous reads and again after synchronous subscribers.

## Why DPI reads are prohibited

Own GET13 at0800fb74 looks up a requested/current sensor PID among25 six-byte profile records. A missing PID reaches08010188 and stores into the **selected profile**: PID at1745+6×index, default halfword2000 at1746+6×index and zero at1749+6×index, leaving other record bytes unchanged. These are configuration-RAM mutations; a later SAVE can persist them. GET12 independently materializes missing PID33/42 records through its summary path. A default-created numerical reply is not independent evidence of pre-read user settings.

GET13 validates stage1/2 only after lookup/allocation returns. Even an invalid stage parameter can materialize a record before the ordinary response emitter. A dummy invalid-stage query, guessed/current sensor PID, or substituting GET12 does not avoid this blocker. No invariant or separately qualified pre-read guarantees all records exist. GET1b is a raw global word, not a count/table; GET60 and all Feature operations remain unqualified and unavailable. This adapter never sends12/13/60/1b, initialization, SET, SAVE, mode/reset, buttons, lighting, macro, memory or firmware-update commands.

Own original CPI host parameters do establish120 nominal pairs100..12000, but **they are not used by this session**: source units cannot cure a mutating getter. The adapter intentionally has no DPI converter, `dpiX/Y`, `dpiStages`, enabled count, DPI control/table or other writable capability. All20 public MouseSession configuration methods reject without I/O.

## Validation and integration

Exports: `RIVAL600`, `rival600Read`, `rival600Decode`, `rival600SameSnapshot`, `rival600NominalPolling`; factory/matcher `createSteelSeriesRival600Session` / `matchSteelSeriesRival600Adapter`; `Rival600ReadOnlySession.getRawSnapshot()`. Adapter ID `steelseries-rival600`. Registry/metadata/harness/generated integration is parent-owned and is not evidence of hardware compatibility.

Original verifier:106 checks (104 static +2 source-derived arithmetic witnesses),31 native spans. Independent review rechecked each proposed getter's complete branch/store closure, own host polling bindings and GET12/13 configuration writes; the evidence artifact retains source hashes, raw byte spans and exact scope. The source-only review and implementation evidence are separate under `BASE/rival600-independent/` and `BASE/rival600-implementation/`.

Dedicated synthetic tests use a literal independent32-byte peer with no production codec import and an enforced10/16/14-only allowlist. They cover descriptors/consent, all zero-padding positions and DataView offsets, four firmware boundaries, complete unknown raw preservation, no DPI/count inference, fresh serialized cycles, all20 writers, send completion/duplicate/idle input, terminal/queued failure, publication/microtask cancellation, selected unplug, ownership/late-open and failed/pending close retry. Synthetic success is not real WebHID/browser or physical acceptance.

```text
node --test tests/hid-steelseries-rival600-codec.test.mjs tests/hid-steelseries-rival600-session.test.mjs
npx eslint lib/protocols/steelseries-rival600-codec.ts lib/protocols/steelseries-rival600-session.ts tests/helpers/steelseries-rival600-device.mjs tests/hid-steelseries-rival600-codec.test.mjs tests/hid-steelseries-rival600-session.test.mjs
npm run check:types
```

Final scoped results: **56/56 tests, zero failures/skips; ESLint zero errors/warnings; TypeScript check passed.** Exact hashes are recorded in the matching JSON artifact. No real hardware I/O, vendor/firmware execution, flashing, browser, deployment or commit was performed.

## Parent integration

Registered as `steelseries-rival600`. The metadata advertises only read-firmware/read-polling; active slot is read-only telemetry. Parent verified all seven release hashes, passed 84/84 registry/catalog/research/runtime checks, TypeScript and shared ESLint (zero errors/warnings). Five actual registered-session → React SSR/mounted jsdom cases passed with known/unknown active and polling combinations, zero writable controls, zero apply calls and zero Feature I/O. Each connection used exactly eight permitted normal requests. [UI evidence](../../research/artifacts/steelseries-rival600-ui-20261021.json). These targeted checks postdate whole-suite wave6; no browser or hardware run is claimed.

## Independent runtime review

A second analyst found no new blocking defect in the final runtime and shared registration. The parent reproduced all 30 review checks and nine new literal-peer lifecycle/descriptor/ownership scenarios. One deliberate scalar swap is a negative control for the documented no-echo ambiguity, not a hardware observation or newly fixed defect. The dedicated 56 tests also passed in the independent review. [Review evidence](../../research/artifacts/steelseries-rival600-independent-20261021.json) pins the reviewed document revision before this appendix; implementation and shared source hashes were unchanged.
