# Razer Viper V4 Smart Tracking height — Web product 229

The current Web product 229 bundle establishes an independent lift-setting getter and decoder. Driverless now exposes Low, Medium and High tracking distance for the existing exact `1532:00e5/00e6` Viper V4 endpoints, only when device reads already report sensor enabled (`1`), Universal Lift Cutoff (`1`) and a known height (`0..2`). This is source reviewed and synthetic tested; it has not been verified on physical hardware.

[Machine evidence](../../research/protocol-extraction/razer/product229-web-smart-height.json) contains official URLs, complete SHA-256 hashes, UTF-8 byte spans and span hashes. The successful Fable continuation identified the Web getter; Codex independently refetched the files, traced the selected engine and getter, and implemented and tested the narrow path. No vendor code or HID device was executed during this work.

## Exact product and getter proof

The [official Web main bundle](https://synapse.razer.com/products/229/static/js/main.a022140a.js), SHA-256 `d55c374d7798686faa23823b75a7236cc386acb0810b67afec90216ae8f2a6ea`, contains module 5315's device object: decimal vendor ID 5426, product ID 229, dongle ID 230, and name Razer Viper V4 Pro. Those IDs directly equal `1532:00e5/00e6`. The same configuration selects `orca5PlusCalibrationEngine`.

Module 66593 loads chunk 8953/module 88953. The [selected engine](https://synapse.razer.com/products/229/static/js/8953.e2e93df3.chunk.js), SHA-256 `184c9bedf4828696d150850ac5c75f22a7399079afb2686f5886d27917cdda33`, explicitly chooses surface class 0 and proximity sensor 4. Its smart-tracking method converts UI tracking distance to wire height by subtracting one and selects Universal Lift Cutoff mode 1. Low/Medium/High levels 1–3 are also established by the native product UI whose hash and range spans are retained in the machine evidence. No millimeter unit is inferred.

Unlike the earlier native-only graph, Web Protocol25 has a callable `getProximitySensorLiftSetting`, uses the exported `lv` header, decodes mode and height, and is invoked by the actual calibration hydration routine. This closes the [earlier getter gap](razer-product229-smart-tracking.md) for the Web path.

| Operation | Length / class / command | Payload |
| --- | --- | --- |
| Sensor-state GET | `3 / 0B / 83` | Class 0, sensor 4; reply byte 2 is state |
| Lift-setting GET | `4 / 0B / 8B` | Class 0, sensor 4; reply bytes 2/3 are mode/height |
| Configuration GET | `10 / 0B / 85` | Class 0, sensor 4; eight opaque bytes retained |
| Smart-height SET | `4 / 0B / 0B` | `[0, 4, 1, level - 1]` |

## Runtime behavior and preservation

The existing strict Consumer collection/report-0 descriptor gate remains required. Only `captured-v4` and the two existing physical IDs receive calibration reads. Other Razer families receive no new calibration commands.

The session reads state, lift settings and the complete ten-byte configuration twice. Unknown state/mode/height values remain in raw telemetry and hide the Smart Tracking group. Unsupported, malformed, mismatched or incomplete GET replies fail the read instead of synthesizing defaults.

The semantic group is `smartTracking`, with the sole numeric field `height` in 1–3. The invocation captures a displayed configuration snapshot and the requested scalar before entering the command queue. Fresh preflight reads compare all DPI stages, active stage, polling rate, sensor state, lift mode, lift height and every opaque configuration byte. Stale values reject before any mutation and require an explicit refresh.

Applying height sends exactly one lift-setting SET with mode fixed at 1. It does not enable the sensor, switch modes or rewrite configuration. Independent GETs must then prove the requested height and preservation of all other configuration before a new state is published. Ordinary DPI and polling writes likewise preserve the calibration snapshot. Busy replies are polled without resending the SET. Timeout, cancellation, radio failure, malformed response or mismatched readback prevents success publication and ends the session; no automatic rollback writes occur.

## Remaining boundaries

Asymmetric cutoff and mode transitions remain unavailable. The Web hydration routine uses configuration `parm1/parm2`, while its setter writes the two values starting at data bytes 2/3 (`parm0/parm1`). The ten-byte configuration decoder also names index 10, beyond the declared payload, as another parameter. Those discrepancies do not authorize an inferred offset mapping or extra response byte.

Synthetic tests cover exact request vectors; both physical endpoints and all three levels; unknown prerequisites; opaque configuration preservation; invalid caller inputs; queued and externally stale changes; ignored SET; state/mode/configuration/DPI/polling readback changes; selector, length, status, command and checksum errors; cancellation; and exclusion of other models. Existing family DPI/polling, busy, close and ownership tests remain passing.
