# SteelSeries 310 nominal CPI and polling units — 2026-10-21

2026-10-21. Static original-source research only. No product code, registry, metadata or tests changed; no original JS, vendor app or firmware executed and no physical HID used.

The retained GG118 original UI closes the previously missing full nominal CPI conversion. For ordinary Rival 310 `1038:1720` and Sensei 310 `1038:1722`, raw **0..119** means **100 + 100 × raw CPI**, from **100 through 12000**, step **100**. Their original nominal polling labels are **selector1=1000, 2=500, 3=250, 4=125 Hz**. This supports future source-qualified read-only telemetry, subject to existing identity/readback gates. It does not admit any settings writes or prove measured physical accuracy/rate.

## Original host chain

The original installer retained at `.mouselab-local/pipelines/brand-round2-20260908/steelseries/SteelSeriesGG118.0.0Setup.exe` is 430,429,552 bytes, SHA-256 `a7c2865262a8f3237212d5edf2e4a7152127a82b56488805580ed6f759c97e53`. Original source: [SteelSeries GG 118](https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe).

This task statically extracted only `resources/app.asar` using 7-Zip, then parsed its header/data as bytes. ASAR is 116,607,208 bytes, SHA-256 `0b23b633e49c3b4cf2afb0bac9d12c2d8abb8631bab8b33fbb4d19b24a3ccd66`. No JS module was imported or evaluated.

Exact UTF-8 **byte offsets**, end-exclusive, within original ASAR entry `render/166.js` (SHA-256 `67d376d40e1d6bd9c2bbc3db6d5053c4d87e6555d1a496b4107ebbb231a79edd`):

| Module | Entry bytes | Original role |
|---|---|---|
| 86117 | 1186251..1186450 | `./rival_310/configuration`, imports 98871 and calls its decorate |
| 88576 | 1221541..1221743 | `./sensei_310/configuration`, independently imports 98871 and calls its decorate |
| 98871 | 1375263..1379582 | Explicit `./base_rival_310/configuration`; both slot model objects set scale100, rawmin0, rawmax119, offset100 |
| 27271 | 397764..402715 | Shared CPI binding; consumes these exact parameter names and applies the formula |

Module98871 constructs both `cpiLevel1` and `cpiLevel2` from `settings().resolution_N.resolution` plus the separate driver `raw_cpi.levelN` observable. Its slot model has `resolution_scale_factor:100,min_resolution:0,max_resolution:119,min_value_resolution_offset:100`. It supplies **no** `dcpi_supported` or DCPI observable.

Binding27271 defaults DCPI support to false, calculates minimum `g+d*u` and maximum `g+c*u`, and initializes displayed CPI with `g+s()*u`. On an edited display value it calculates raw `n=(i-g)/u`, rounds non-integer levels, updates native `s(n)`, and updates the driver raw CPI with `g+round(n)*u`. With this model's values, the complete 120-value mapping is therefore `(raw+1)*100`. The optional doubled-DCPI branch belongs to other model parameters and is inactive here. No interpolation or new branch above12000 is established.

This is a reachable model path, not an isolated shared constant. Original `render/templates/rival_310/settings.html` and `render/templates/sensei_310/settings.html` pass `cpiLevel1` and `cpiLevel2` to template `cpi`. Original `render/deviceConfig.html` has the template's `data-bind="cpi: cpiModel"` at byte99954. The device loader map independently maps Rival310→78181 and Sensei310→19802 in render/157.js; both use base device36203, which imports binding module27271. Module and template hashes/absolute ASAR offsets are in `units-evidence.json`.

Module98871's own polling observable uses `case4→125; case3→250; case2→500; default→1000`. The default is a UI fallback, **not** qualification of selector0 or5..255. Original `rival-310.scm` polling struct explicitly allows only1,2,3,4. `sensei-310.scm` explicitly includes `rival-310` and supports reported revision1.36.x. Native setters independently bound1..4. Future telemetry should require1..4 and keep every other selector raw/unknown.

## Independent native confirmation

Both original MCU images are 24,576 bytes, runtime base `08002000`. Each image is independently hashed; no firmware-family inference substitutes for a model's own bytes.

| Fact | Rival 310 | Sensei 310 |
|---|---|---|
| Firmware directory | 272111392 | 272111394 |
| MCU SHA256 | `f4f73e1807700e4071c388501e8923fb8e4303d632fceebc21056f8c8bf4a4ca` | `78a8b9a844b05a8ac3cffbe234679104905a01651864bc50ed46d9a411c7d91d` |
| GETD3 slot raw | `08002b70`, state+553/554 | `08002b70`, state+55d/55e |
| GET92 summary | `0800351a`, writes raw byte then literal zero for each slot | `08003522`, writes raw byte then literal zero for each slot |
| SET53 storage | `08004b90..4bb4`, copies request raw byte to selected slot | `08004bf0..4c14`, copies request raw byte to selected slot |
| Active slot sensor apply | `08004b2a..4b58` | `08004b8a..4bb8` |
| GETD4 / SET54 | `08002b4c` / `08002b5c`, state+555 | `08002b4c` / `08002b5c`, state+55f |
| Poll countdown init | `0800605a..607a`, state+dee | `080060ba..60da`, state+e04 |
| Poll countdown reload | `08006848..6862` | `08006858..6872` |
| Tick equality gate | `08006374..638a` | `08006392..63a8` |
| Decrement / zero send gate | `080065fc..6614` | `08006618..6630` |
| SysTick vector / increment handler | vector57a5→`080057a4..57b8` | vector5805→`08005804..5818` |
| SysTick reload setup | `08002178..21bc`, source clock /1000 -1 | `08002178..21bc`, source clock /1000 -1 |

The slot handler selects one of two stored **bytes**. SET53 writes its byte directly to storage; if active, it invokes the sensor apply function. The latter writes the unchanged byte to sensor register0f via the original SPI writer (Rival4a7a, Sensei4ada). There is no MCU arithmetic transform between this stored value and register0f. The retained host supplies the physical-unit meaning, not an assumed sensor-register datasheet or family similarity. GET92's zero high bytes are literal padding, not a hidden high-resolution/DCPI word.

Both native SET54 handlers accept1..4. The countdown is `1 << (selector-1)`, i.e.1,2,4,8; the main loop decrements it on changed time ticks, gates sending until zero and reloads it. The SysTick handler increments state+42c; setup divides its source clock by1000 before enabling the tick. This corroborates the original UI's nominal1/2/4/8ms labels. It is not a claim that a physical host receives packets at exactly those rates. Idle motion suppression, endpoint readiness and host scheduling can reduce observed packets.

The two retained secondary sensor SROM files `secondary-firmware-{rival,sensei}-310-1.17-B108.bin` are independently hashed and happen to be byte-identical:4094 bytes, SHA-256 `5ed8294c32dac12b2a5afe916c23fdd3627571cf6152347a9336cb965b2ee50a`. This does not authenticate actual connected SROM contents or establish physical calibration. No SROM execution/disassembly or undocumented sensor-unit inference was used.

## Qualification boundaries

A future source-limited read-only observation can convert each validated raw slot in0..119 to nominal CPI, and selectors1..4 to nominal polling Hz. Unknown raw120..255 must remain unconverted, not extrapolate to25600. Unknown selector0/5..255 must remain unconverted, not adopt the original UI fallback. Existing independent summary/slot/active checks, both full rounds and firmware checks before/after should remain.

GET90 still returns only `24 01`, i.e.1.36, in both source images. It cannot attest the retained image hash, package suffixes, secondary SROM hash or every possible build reporting1.36. This research does not remove that prior identity limitation. It proves the original host's intended nominal configuration semantics over the supported domain, not the exact physical displacement/count response of every device, nor safety/readback/save semantics for writes.

Native asynchronous CPI-toggle notifications are present separately (Rival65c8..65f8 uses `aa55f0` payload on endpoint81). Their existence does not add a transaction echo to these GET replies; strict no-echo isolation and terminal unexpected-input behavior must remain. This task does not propose changing notification handling or transport scope.

## Reproduction

```text
/opt/homebrew/bin/7z x -y '-o.mouselab-local/strengthen-goal-20261021/rival-sensei-units/original' .mouselab-local/pipelines/brand-round2-20260908/steelseries/SteelSeriesGG118.0.0Setup.exe resources/app.asar
/Users/milo/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3 .mouselab-local/strengthen-goal-20261021/rival-sensei-units/verify_units.py
```

Result: **57 static checks passed**,20 native byte spans,7 exact host module anchors,120 nominal CPI values and4 polling labels. Standard Python can run the verifier without Capstone; bundled Python with Capstone5.0.6 additionally emits readable native assembly. The original module bytes are extracted as data, never imported or evaluated. `units-evidence.json` includes all source hashes, entry and ASAR byte offsets, span hashes/hex and qualification limits. `rival-units-disassembly.txt` and `sensei-units-disassembly.txt` retain readable snippets. No REA session was opened.

The [machine-readable source proof](../../research/artifacts/steelseries-310-units-20261021.json) records these original-byte results. Runtime updates and their checks are recorded separately in the per-model implementation reports.
