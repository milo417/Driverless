# moddoMOUSE native ordinary controls — 2026-10-21

The physical adapter `moddomouse-config` adds ordinary configuration through the original Feature protocol. This report records **6 retained originals and 25 passing static checks**. It does not record hardware acceptance.

Reproduce with `node .mouselab-local/strengthen-goal-20261021/moddo/verify-source.mjs --check`. The script uses Node built-ins to read bytes and match literal text; it never imports, evaluates or executes vendor JavaScript. [Machine-readable evidence](../../research/artifacts/moddomouse-native-controls-20261021.json) includes original URLs, full hashes, half-open byte ranges and per-span hashes.

## Fixed originals

| Original | SHA-256 | Bytes |
| --- | --- | --- |
| `3f923ae93c354a59-main.js` | `3f923ae93c354a592cfa6e02378f5f56515f3e10627df7da8d15445e9118624f` | 69317 |
| `e33ad0c0b37b02b5-deviceProfiles.js` | `e33ad0c0b37b02b500136ec8768756fe0517a61f6488cf77b452e15a5b9b0460` | 3247 |
| `ea8f7e38e434a8e6-templates.js` | `ea8f7e38e434a8e618e84c1c8c8eaae1e6b5140525e7be185d55a6d731fa84ef` | 6388 |
| `31b2bdcd3cbca730-firmware.js` | `31b2bdcd3cbca73077e6d455ffc0dbdd1fccce9084519f42a6881e33f44afe82` | 40188 |
| `02fb71bf74f70af2-keymap.js` | `02fb71bf74f70af2ad0d5325a5f8145c6c67f55afb82746c3c6c92901fb03034` | 12993 |
| `78acaf520e087f7a-55-moddo-hid.rules` | `78acaf520e087f7a25ffedcdb5253c1464afec2ac9e3197f647c052f3953aef3` | 728 |

The acquisition manifest is `output/reviews/oem-expansion-20260912/moddomouse/SOURCES.json`, SHA-256 `5e483064ac8025b3d08222bad2e65bd66f92abcc2f0c3c0045f6b308ee1d2c30`. Six file hashes and sizes match both fixed pins and that manifest.

## Channel and identity

Original `main.js` selects VID `2fe3`, usage page `00ff`, usage `1` or legacy `2`. The udev file supplies USB PID `0001`/`0002` access hints. These PIDs do not establish mouse versus receiver roles; runtime connection remains **unknown**. BLE access rules are not browser configuration evidence.

The Feature payload capacities `2=11`, `3=23`, `10=128`, `13=15` come from original requests/readers/serializers. They are **request-derived constraints, not a captured complete HID descriptor**. Runtime checks those exact used capacities in one top-level vendor collection, rejects duplicate relevant Features and nested/wrong used channels, and allows unrelated reports. GET data includes its numbered report-ID prefix; SET payload excludes it. Offset DataViews are exercised independently.

Feature 3 has receiver version at 0–3, mouse version at 4–7, little-endian receiver/mouse product words at 8/12, board minima at 16/17, big-endian pair ID at 18–21, and extraInfo at 22. Product-word high 16 bits identify category; low bytes identify PCB major/minor. Mouse category must be `a001`; a present receiver must be `a002`. All-zero mouse version means absent. ExtraInfo bit `01` means deep sleep and blocks reads/edits until awake. All 23 identity bytes are retained and compared.

The original identity reader tolerates missing tail fields. Requiring all 23 bytes is a narrower project gate. Mouse major 1 and receiver major 1 when present are a **conservative writer policy**, not evidence that all 1.x firmware/PCB combinations work. The original 1.0.0 gate is specifically for click assignment. Other major versions remain read-only. No default values replace observed bytes.

## Ordinary configuration

| Payload offset | Field | Native encoding and range |
| --- | --- | --- |
| 0–1 | Polling | uint16LE; 125/250/500/1000 Hz |
| 2 | LOD | uint8; 1/2 mm, explicitly labeled in original UI |
| 3–4 / 5–6 | X/Y DPI | uint16LE; 50–26000 in steps of 50 |
| 7 | Axis transform | low bits 1/2/4 invertX/invertY/swapXY; high 5 bits preserved |
| 8–9 | Angle tuning | int16LE; −30..30 degrees in steps of 1 |
| 10 | Deep sleep timeout | preserve raw byte; no writer exposed |

Only Feature 2 receives SET, exactly 11 payload bytes. Scalar DPI preserves split Y and keeps originally equal axes coupled. Independent X/Y and axis-transform groups expose complete supported fields. No click, expansion, acceleration, sleep, pairing, scan, power-off or firmware writer is admitted here. Feature 13 click and Feature 10 expansion images are independently read and preserved. There is no inferred COMMIT packet or persistence claim.

Each accepted snapshot reads `3,2,13,10,3` twice. Before SET, a fresh full snapshot must equal the displayed identity/configuration/click/expansion images. After SET, another independent double snapshot must equal the expected full image. No-op and invalid input send no SET; stale queued edits require refresh. Uncertain SET, timeout and failed readback terminate the physical session without retry. Ownership, close, cancellation and unplug use the shared lifecycle boundary. These transaction rules are project implementation safeguards, not claims that the vendor UI implements atomic comparison.

## Validation and limits

`tests/hid-moddomouse-native.test.mjs` passed **72/72** independent synthetic tests; its helper imports no production codec. Checks cover exact descriptors, numbered offset reads, identity changes, preserved bytes, coupled/split axes, ranges, groups, stale/queued edits, ignored or uncertain SET, readback mismatches, cancellation, unplug and handle ownership. These checks are source-derived fixtures, not captured device replies.

No hardware, vendor-code or firmware execution occurred. Exact observed descriptors and full live identity are still required for a real connection. This evidence establishes neither arbitrary 1.x/board compatibility nor power-cycle persistence, measured polling, BLE support or device-side atomic writes.

## Later mouse-button extension

The [button follow-up](moddomouse-buttons-20261021.md) adds Feature13 edits only for currently known mouse-action rows among the five physical buttons. All other mapping/configuration bytes remain part of independent full snapshots. Keyboard/unknown rows and expansion maps remain outside editing scope; the earlier72-test result above records the original configuration-only stage.
