# OpenMouse model differences — 2026-09-09

Historical classification from the 2026-09-09 snapshot. Current source versions and counts are maintained in [openmouse-current.md](openmouse-current.md); the labels below are not current device/model support totals.

The follow-up comparison accounts for every one of our **170 named model/family labels**: **115 share basic configuration implementations**, **33 have only partial or revision-dependent overlap**, and **22 have additional configuration paths here**. The shared group is **67.6%** of the 170 labels. The earlier 50-shared and 20-additional figures were conservative bounds before the full label set was classified.

These are source-level classifications under compatible HID descriptors and firmware, not real-device validation or a count of distinct retail SKUs. Generic receiver, ATK shared-identity, and unnamed Pulsar cMouse labels are excluded. The separate 371 USB identifiers must not be interpreted as 371 mice. The 170-label denominator also does not include extra mouse families discovered dynamically behind Logitech receivers.

“Shared basic configuration” means corresponding DPI and polling setting paths with compatible encoding; polling readout suffices where our own adapter also exposes it as read-only, as with Corsair NIGHTSWORD. This does not mean identical support for every control, connection, or revision. Of the 115 shared labels, 33 rely on compatibility with the upstream ATK generic fallback. The ATK routes additionally require the upstream accepted `ff02:2` interface: an `ff04:2`-only enumeration is not established as usable there.

## Complete classification of the 170 labels

| Group | Shared basic configuration | Partial or revision-dependent | Additional configuration here |
| --- | ---: | ---: | ---: |
| ATK / related named EEPROM models | 35 | 27 | 0 |
| Razer | 41 | 0 | 0 |
| WLMOUSE | 10 | 0 | 0 |
| Logitech | 9 | 0 | 0 |
| MCHOSE | 4 | 6 | 9 |
| LAMZU | 2 | 0 | 9 |
| Other named models | 14 | 0 | 4 |
| **Total** | **115** | **33** | **22** |

The 33 partial entries are not included in 115. ATK contributes 19 labels whose ordinary step-50 DPI codec is not selected by upstream's generic fallback, and 8 labels covering mixed sensor revisions. MCHOSE contributes L7 Pro+, L7 Ultra+, A7X Ultra, A7 Ultra(RE), K7 Ultra, and AX5 V2: upstream has a generic DPI path, but its unrecognized-product polling list is empty. Partial overlap does not promise that the full browser UI can successfully configure these models.

## 22 additional configuration paths

| Group | Named entries | Count | Source-level difference |
| --- | --- | ---: | --- |
| LAMZU | Atlantis Mini; Atlantis OG Champion; Maya; MayaX V2; PARO; TACHI; Tachi Lite; THORN; THORN V2 | 9 | The upstream Lamzu matcher requires an entry in its product map. Its Lamzu models are Maya X and INCA 8K. Shared VID `373e` endpoints may enter the generic Attack Shark branch, but that branch exposes no usable DPI/polling configuration. |
| MCHOSE | M7; M7 Pro; M7 Ultra; L7; L7 Pro; L7 Ultra; A7; A7 Pro; A7 Ultra | 9 | These original models and their listed common receivers enumerate under `5253`; the upstream MCHOSE matcher accepts only `3837`. AX5 V2 is deliberately not included because it also has a newer `3837` version. |
| Pulsar | eS Xlite | 1 | Its `9604`/`5602` vMouse endpoints use feature report 14 on `ff05`. Upstream legacy input/output report 8, exact Pro report 0, and the four XS1 feature-report-0 products do not provide that configuration path. |
| Glorious | Model O Eternal | 1 | `3794:a000` and its feature-report-4/5 protocol are absent from the upstream Classic product map. The newer upstream Glorious driver uses VID `093a`; Classic uses feature report 0. |
| Finalmouse | SLX | 1 | Its `0300`/`0301`/`0310`/`0311` endpoints are excluded by the upstream Finalmouse matcher, which accepts the ULX `0100` endpoint. |
| G-Wolves | HTX Ultra 8K | 1 | The upstream table names its `5608`/`5617` IDs, but the driver requires input/output-report-8 EEPROM transport. Our corresponding path uses the different feature-report-0 CompX protocol. A matching name or PID alone does not establish this configuration path. |

For example, the MayaX V2 receiver `373e:0016` may be recognized by upstream Attack Shark's generic `373e` branch. That branch sets `settingsReady` to false and returns no DPI or polling options. Recognition therefore does not remove the configuration difference.

## Shared implementation details

The 115 shared entries comprise:

- Razer: all 41 of our named model labels have corresponding upstream source implementations. Their 64 USB identifiers occur in the main product map or the dedicated Viper, Viper Mini, Cobra, and Viper V4 drivers.
- MCHOSE: A7 V2 Pro, Pro+, Ultra, and Ultra+ — 4.
- LAMZU: Maya X and INCA 8K — 2.
- Corsair NIGHTSWORD RGB, CRDRAKO KO-ONE, and K-snake X11 — 3.
- WLMOUSE — 10; Logitech — 9.
- Zaunkoenig M2K and M3K — 2; Endgame Gear OP1 8k and XM2 8k v2 — 2; Keychron M6 and Nape Pro — 2.
- Finalmouse ULX, Ninjutso Sora V2, VGN Dragonfly F2 Master, G-Wolves HTX Ultra wired, and SteelSeries Rival 3 — 5.
- ATK / related named EEPROM models — 35: 34 whose mapped identities all use the compatible PAW3950Ultra encoding, plus Dragonfly F1 PRO through the upstream legacy Pulsar flat-50 route.

These are **source implementations**, not a claim that all 115 are browser-tested or usable on every firmware. The Razer check additionally verified reachable driver routes: 63 of our 64 Razer USB candidates can reach a corresponding driver under an accepted descriptor. Viper Ultimate's `007b` receiver is blocked by `nativeOnly`, while its `007a` wired endpoint keeps the model in the shared group.

## At least 10 additional SteelSeries models upstream

OpenMouse registers drivers for Aerox 3, Rival 3 Wireless, Aerox 5, Aerox 5 Wireless, Rival 650, Aerox 9 Wireless, Rival 310, Prime+, Prime Mini Wireless, and Sensei Ten. Our current SteelSeries adapter covers Rival 3 only.

Other upstream brands and driver families also differ, but they are unnecessary to establish this lower bound.

## Counting limits and sources

The public Supported-page count cannot be subtracted from 170. The two lists treat regional aliases, firmware variants, color editions, shared receivers, and generic protocol discovery differently. OpenMouse's ATK and WLMOUSE drivers can cover names absent from explicit product tables, so a missing name alone is insufficient evidence of an exclusive implementation. Entries labeled Driver Needed are not counted as implemented merely because they appear on a public list.

This review used the local snapshot of `OpenMouse-Project/mouse-protocol` at commit `afe443cbdd1f85fc629b998a4b06141078b91077` and the current local `ADAPTER_CANDIDATES`. It did not execute vendor code, access HID hardware, or modify runtime code.

Relevant upstream sources:

- [Driver registry](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/registry.ts), [Lamzu products](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/lamzu/index.ts), [Attack Shark fallback](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/attackshark/hid.ts).
- [MCHOSE matcher](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/mchose/hid.ts), [Pulsar protocol](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/pulsar/index.ts), [Glorious product maps](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/vendors.ts).
- [Razer product map](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/razer/devices.ts).
- [ATK product identities](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/atk/products.ts), [ATK codec selection](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/atk/index.ts), [ATK runtime fallback](https://github.com/OpenMouse-Project/mouse-protocol/blob/afe443cbdd1f85fc629b998a4b06141078b91077/src/drivers/atk/hid.ts).

Machine-readable findings, endpoint details, and scope limits: [comparison artifact](../../research/artifacts/openmouse-model-differences-20260909.json).
