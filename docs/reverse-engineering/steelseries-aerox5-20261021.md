# SteelSeries Aerox 5 ordinary wired: source-reviewed read-only session

2026-10-21. The independent Aerox 5 codec/session implements **ordinary wired `1038:1850` only**, a single exposed `FFC0:0001` collection without children, ID0 Input64/Output64/Feature514 with one8-bit item per report, and the complete reported firmware string **`1.0.1 +local`**. It publishes nominal current DPI, enabled stages, active stage, polling and firmware through read-only telemetry. `hardwareVerified:false`, `writeMode:'read-only'`, and explicit `confirmRead:true` are required. No initialization command, SET, SAVE, Feature, button, lighting, reset, arbitrary-memory or firmware-update request is sent. All20 public configuration writer methods reject.

`+local` is a literal suffix, **not an image hash**. Matching it cannot authenticate the retained image SHA or every build with the same string. Descriptor matching uses the WebHID structure exposed by the existing project types, not raw USB descriptor attestation. Two consistent serialized read rounds cannot prove physical freshness/atomicity or exclude a delayed response whose contents happen to match. No hardware, browser or power-cycle validation is claimed.

## Own original evidence

Original root `V`: `.mouselab-local/pipelines/brand-round2-20260908/steelseries`. Installer source URL: `https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe`.

| Original retained artifact | SHA-256 |
|---|---|
| `V/unpacked/apps/engine/firmware/272111696/firmware-aerox-5-1.0.1.bin`,47104B | `6b18118a0f47067d05c8d46c07d2b486da6a294f6c9791ccc957230410386b97` |
| Its own `version.json`, package1.0.1/aerox_5 | `025f3f5f5f069779fdf8aeb38190aecfabab7ef2f58358f63bf562ce64dd3994` |
| `V/decrypted-descriptors/aerox_5.scm` | `a14ae348d57de5ac16cbfe51a5becf1b8732f93f99872d1b6f847f3a7d69e7e5` |
| `V/unpacked/apps/engine/deviceSpecifications/aerox_5.edevice` | `13ee71bc0dadd660456c4e292600ee83beb37a7e3a02455d639e7e41a3934f55` |
| Same directory `truemove-air.edevice` | `afff9304bfb47f0e43e770f686928b556ac23efbc572c175e5756579e98dc447` |
| Original ASAR116607208B retained at `BASE/rival-sensei-units/original/resources/app.asar` | `0b23b633e49c3b4cf2afb0bac9d12c2d8abb8631bab8b33fbb4d19b24a3ccd66` |

`BASE` is `.mouselab-local/strengthen-goal-20261021`. Native/host proof is retained under `BASE/aerox5-wired-native/`; `verify.py` passes **114 static checks**,31 own native byte spans and180 own host CPI pairs. Source bytes, addresses/file offsets, hashes, complete command table and original ASAR module offsets are embedded in the matching public JSON artifact. Encrypted `.edevice` originals are hashed only; host semantics use own decrypted SCM and statically extracted original ASAR bytes. Original JavaScript/vendor programs/firmware were never imported or executed. No conclusion is borrowed from Aerox 3, Rival 5, rivalcfg or OpenMouse.

Own runtime base is `VA=file+3800`. Vector reset3c59 resolves to file458/VA3c58, whose actual startup initializes SP20001690, copies own initialized data from8344 and clears own BSS. Initializer58a4 binds actual descriptor81e4 and configuration8174. Literal823c and command table824c resolve under this same independently established mapping.

## Own USB descriptor and normal route

Device descriptor81e4/file49e4 is `120100020000004038105018000101020001`: VID1038/PID1850/bcd0100, product string `SteelSeries Aerox 5`. The109B configuration8174 has four interfaces: boot mouse0/EP81, keyboard-media1/EP82, FF00 sync2/EP83 and normal vendor3/EP84. Interface3's report descriptor814c is the complete37B:

```text
06c0ff0901a10106c1ff150026ff00750809f09540810209f19540910209f2960202b102c0
```

This is one FFC0/0001 application collection, no child or report-ID item; each report uses size8, Input/Output count64 and Feature count514. FFC1 is the field usage page, not another collection. The matcher rejects split/1x512/16x32 aliases even when total normal bits match. The native class SET_REPORT handler565c binds interface3 to completion5834, enqueue5dbc and dispatcher5de4. Its normal fixed64B response goes to endpoint4/EP84. PID1851 bootloader, wireless/variant PIDs, FF00 sync, other collection shapes and Feature262 are rejected.

Own hardware CPI-toggle notification47f4..4888 uses endpoint3/EP83. It does not replace normal GET proof and is not subscribed by this session. Unexpected normal input is terminal rather than being carried into a later query.

## Exact read contract

The20-record native table824c uses12B records `[lowID,getThumbPointer,setThumbPointer]`. All normal output requests are64B excluding ID0, padded with zero. Replies echo the full high GET opcode, contain a fixed payload and zero padding. AC does not echo its index; only one request may be pending.

| Query | Request prefix | Own getter | Payload after echo |
|---|---|---|---|
| Full reported firmware | `90 01` | 5d04 | ASCII `1.0.1 +local` (12B), then zero padding |
| Full CPI table | `AD` | 5a00 | count, zero-based active, five raw codes (7B) |
| Independent slot0..4 | `AC index` | 59d0 | enabled iff index<count, raw code (2B) |
| Independent active | `AE` | 5a30 | zero-based active (1B) |
| Polling | `AB` | 58ec | raw selector (1B) |

Firmware selector0 returns only five characters `1.0.1` and is deliberately unavailable through this codec. Selector1 copies the full literal from823c. Reply parsing requires the full string, normal echo, exact64B and zero padding; it does not accept a bare version, alternate suffix or appended nonzero bytes. This is still a reported-string check, not live image authentication.

Each connect/read/repeated-connect executes exactly two rounds of:

```text
90 01 → AD → AC 00 → AC 01 → AC 02 → AC 03 → AC 04 → AE → AB → 90 01
```

The table validates count1..5 and active<count; independent enable/raw for **all five slots**, including disabled slots, and AE must agree. Both rounds compare count/active, every raw slot and polling. No cached successful connect bypasses fresh reads. Malformed framing, identity/descriptor change, firmware change, timeout, unexpected input or transport failure terminates the session. A well-formed but inconsistent snapshot publishes nothing and clears the cached raw snapshot; an explicit read can recover after the device settles.

The SCM specifies500ms initialization settling and200ms after deployment. This read-only implementation waits500ms after open, sends no initialization/deployment command, and uses **10ms conservative software pacing** before each GET. The own endpoint's bInterval is1ms. The10ms choice is not a proven original-host minimum or an assertion that another family's30ms delay applies; actual physical timing is unverified.

## Nominal DPI and partial unknown values

Original ASAR `render/166.js` maps `./aerox_5/configuration`→80317. That **own** configuration module imports8249 and routes actual `set_all_resolution` through its `deviceToFrontend/frontendToDevice`. The own settings template binds `multiCPI` to `user_cpi`. The separate device map in render/157.js resolves own model→46077, implemented in render/412.js. The exact byte offsets/hashes are retained in the JSON artifact.

Converter8249 contains180 unique explicit `(raw,CPI)` pairs,100..18000 by100. Examples: raw0→100,2→200,11→1000,35→3000,119→10000,214→18000. Raw1 is unknown. Native table/slot SET copy unchanged raw; active sensor apply3d90 forwards it to sensor register4e through6e4a. The runtime uses the entire original dictionary, not linear raw arithmetic or another model's range. Original UI's unknown→100 fallback is not used.

Enabled known slots become `telemetry.dpiStages`; the current known slot becomes `dpiX/dpiY` even if a peer is unknown. If any enabled slot is unknown, the incomplete stage table is omitted and a DPI limitation is shown; known current DPI remains independently available. Disabled raw bytes stay in the complete cloned snapshot and do not invalidate enabled telemetry. Active stage is public one-based. Raw polling1/2/3/4 maps to nominal1000/500/250/125; unknown0/5..255 is retained raw with a limitation and no default Hz. These are configured nominal values, not measured motion or host frequency. The permanent source limitation explains `+local` identity and unverified hardware.

No writable DPI/polling/active/stage-table/button capability object is published. All20 MouseSession configuration methods explicitly reject without I/O, before/after connection and after cancellation. Raw snapshot/state/event payloads are cloned so subscribers cannot change cached intent/state.

## Deferred writes and preservation scope

Own native2D validates count1..5/active<count, copies all five raw codes and applies sensor;2B validates1..4. AA/5964 returns **55B** (45 physical-record bytes +10 wheel bytes), with corresponding2A setter599c. Source RAM: physical180..1ac, wheels1ad..1b6, polling1b7, codes1b8..1bc, active1bd, count1be. The mapping is not read or exposed by this minimal core session; its existence does not qualify public button editing.

Generic SET ACK is `lowOpcode 00` plus62zero regardless of domain rejection. SAVE11/5c18 calls3f1c indices0,1,2. Helper3e1c erases/writes/compares512B pages f000/f200/f400; CRC windows303B atRAM2000004c,64B at2000017f and38B at200001c3 precede their CRCs. The logical64B index1 contains schema1 + mapping55 + poll1 + codes5 + active1 + count1. Other lighting/sequence, make/break and page-tail bytes exceed the observed core snapshot. Thus a live GET match cannot certify every saved field or persistence. No SET/ACK/SAVE machinery or button/preservation-only query was included in the production session.

## Validation and integration exports

Exports: `AEROX5` from `steelseries-aerox5-codec.ts`; `matchSteelSeriesAerox5Adapter`, `createSteelSeriesAerox5Session`, and `Aerox5ReadOnlySession.getRawSnapshot()` from `steelseries-aerox5-session.ts`. Adapter ID is `steelseries-aerox5`. Shared registry/metadata/harness integration is parent-owned.

Dedicated tests use a literal original-native-derived synthetic fixture with no production codec import. They verify the exact20-query cycle, all180 CPI pairs plus unknown complement, all normal echo/padding positions, selector1 firmware, all five raw slots, count/active and independent mismatches, fresh head/tail firmware changes, partial telemetry, every writer's zero-I/O rejection, serialization, synchronous subscriber cancellation, unplug/timeout, late open and ownership/close retry. Synthetic success is not a hardware capture or browser E2E result. Final check counts, hashes and logs are recorded in the matching JSON artifact.

Final dedicated result: **72/72 tests passed,0 skipped**, five-file ESLint0 errors/0 warnings, and `npm run check:types` passed with0 diagnostics after the parallel Sensei Ten typed-array issue was corrected by its owner. The114-check original-source verifier was rerun unchanged and passed. No full suite was run for this bounded implementation.
