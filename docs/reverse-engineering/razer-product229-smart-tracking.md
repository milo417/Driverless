# Razer Viper V4 Smart Tracking source review — 2026-09-09

**Historical native-only review.** A later independent [Web product 229 review](razer-product229-web-smart-height.md) supplies the missing callable getter and now supports height-only edits while already in known Smart Tracking mode. Asymmetric cutoff and mode transitions remain unavailable.

**Native graph conclusion at the time: not ready for runtime writes.** The current product-229 source establishes the actual calibration engine, sensor/class IDs, UI ranges and ordered setters. It does not establish an independent readback of the current lift mode and height, which is required to validate the coupled setting.

This is a **Codex independent static review**, not a Fable result. The new native Fable request failed before reviewing any source with API 429. No vendor code or real HID was executed, and no Razer production file was changed. [Machine evidence](../../research/protocol-extraction/razer/product229-smart-tracking-source-review.json) records four original source hashes and UTF-8 byte spans.

## Actual product route

The live [product-229 middleware](https://apps.razer.com/synapse/products/229/mw/) selects `calibrationInterfaces / orca5PlusCalibrationEngine`. Its runtime loads chunk 9318/module 69318; the engine constructor explicitly uses `SURFACE_CALIBRATION_CLASS_ID = 0` and `CALIBRATION_SENSOR_ID.Avago_Proximity_sensor = 4`. These values are traced through the actual selected class, not inferred from the separate `{proximityClassId:0,pixartSensorId:4}` defaults.

The existing Driverless Viper V4 candidates are physical USB `1532:00e5/00e6` with their reviewed descriptor and captured-v4 framing. The native package route IDs alone did not establish physical identity; the later Web device object explicitly ties decimal vendor5426/product229/dongle230 to physical1532:00e5/00e6. Product 229's dependency manifest points at a PID00BE package labeled DeathAdder; that inconsistency must not broaden or rename the physical matcher.

| Original source | Bytes | SHA-256 |
| --- | ---: | --- |
| [Middleware entry](https://apps.razer.com/synapse/products/229/mw/main.24850cff313f320ff46e.js) | 169483 | `f6275eb65c76033cbbe36e50eef73bd8cb390714ebc2f4b5cfcb7cc76cd86b05` |
| [Selected calibration engine](https://apps.razer.com/synapse/products/229/mw/9318.b9cd11bc9a92d890ce50.js) | 4573 | `1e38b328bfe33f2aba88fe1cef21029a765ed6c13344ee59d9441016111d3e04` |
| [Shared Protocol 25 and enums](https://apps.razer.com/synapse/products/229/mw/6259.141ba832625a163d2a51.js) | 2327798 | `e9371f69bd9b0e86f1323c453e09be4c69924198bff8d5a999740ba558a119ba` |
| [Product UI](https://apps.razer.com/synapse/products/229/ui/static/js/main.cf16b04c.js) | 5706106 | `8ab5e369f1e7c8c3b6cbf345205fdb329258443c0f4992b2ce62aed1f82ea5a4` |

## Established writes and ranges

Commands below use Protocol 25's 90-byte body, payload length at byte 5, class at byte 6, command at byte 7, payload from byte 8, and XOR of bytes 2–87 at byte 88. The native bridge separately adds report ID 0. Correlated successful SET status is not independent readback.

| Mode | Ordered setters, class/command in hex | UI range |
| --- | --- | --- |
| Smart Tracking | `0B/03 [0,4,1]`, then `0B/0B [0,4,1,trackingDistance-1]` | Tracking 1–3, step 1, displayed Low/Medium/High |
| Asymmetric cutoff | `0B/03 [0,4,1]`, then `0B/0B [0,4,4,0]`, then `0B/05 [0,4,liftOff-1,landing-1,0,0,0,0,0,0]` | Lift 2–26; landing 1–25; integers with landing < lift |

The UI adjusts the counterpart when a new value would violate landing < lift. These are source UI levels; the inspected source does not establish that the 26-level scale represents millimeters. The default 2/13/12 values come from local state, not a hardware GET.

## Readback gap

The shared class implements `getProximitySensorState` (`0B/83`, declared length 3) and `getProximitySensorConfiguration` (`0B/85`, declared length 10). They can return the state and eight opaque configuration bytes after the class/sensor fields. The configuration helper also reads index 10 as `parm8` despite the ten-byte declared length; that does not prove an eleventh response byte.

There is **no implemented or invoked `getProximitySensorLiftSetting`** in the inspected current product graph. The literal header `[4,11,139]` appears only as an unused construction in a comma expression before the SET header. It does not establish a working GET, returned mode/height layout or hardware support. `0B/89` returns calibration-control type/stage, while `0B/8A` reports whether the mouse is currently lifted; neither is a substitute for the current cutoff mode and height.

The selected engine uses SET status only. The UI reads Redux/local storage and sends the full smartTracking object through the middleware channel. No mapping from configuration GET's opaque bytes to the missing mode/height is present. Switching modes also affects sensor enablement and configuration bytes; retention of inactive-mode data and six configuration tail bytes has not been established.

## Concrete next implementation packet

Before exposing a setting group, obtain an official getter implementation or authorized capture of an independent current lift-setting GET on `00e5/00e6`, including class/sensor echo, exact length, mode and height. Then obtain before/after reads of state, all configuration bytes and lift settings across a mode change to determine which values are coupled and which must be preserved.

After that evidence is available, the target files are `razer-codec.ts`, `razer-session.ts` and `hid-razer.test.mjs`. Use one semantic setting group populated entirely from device reads. Capture the invocation snapshot, reread every coupled field, apply only the proven ordered writes, and independently read the target and full resulting state before publishing. Unknown/missing fields must hide the group. Tests must cover checksum/status/transaction/echo and length failures, unknown-byte preservation, stale/queued edits, ignored SET, ACK-only success and mode-change preservation. Do not fabricate the missing GET from the SET command's high-bit convention or add blind rollback writes.
