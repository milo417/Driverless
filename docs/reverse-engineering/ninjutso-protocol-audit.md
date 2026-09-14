# Ninjutso NinjaForce Sora V2 protocol audit

Reviewed on 2026-09-07 against the downloaded official [NinjaForce application](https://www.ninjaforce.co/). This work establishes an **offline inspection codec**, not a runtime adapter. It adds no HID matcher, session or registry entry. `hardwareVerified`, `runtimeEligible` and `correlationVerified` remain false on every result. Settings writes, pairing and firmware changes are absent from the codec.

The [evidence artifact](../../research/artifacts/ninjutso-protocol-audit.json) records 11 original-file SHA-256 hashes and 27 UTF-8 byte anchors. Source files remain private acquisition material under `.mouselab-local/pipelines/eloshapes-20260907/web/`; they are not redistributed with this code. Every recorded hash and byte anchor was checked against the original bytes. Three official route modules were fetched again and matched the original acquisition hashes. No manufacturer script, installer or firmware was imported or executed, and no HID device was opened.

## Identity and the missing admission evidence

The [device-store module](https://www.ninjaforce.co/_nuxt/DnKJfvde.js) gives these Sora V2 candidates. The [home module](https://www.ninjaforce.co/_nuxt/CwUwSHOT.js) selects the Sora V2 path by a product-name substring, then takes a device with any feature report. These are source classifications, not captured descriptors or verified retail identities.

| VID | PIDs | Source classification |
| --- | --- | --- |
| `1915` | `AE11`, `AE12`, `AE13` | Sora V2 mouse, black / white / pink |
| `1915` | `AE14`, `AE15`, `AE16` | Same color sequence, with the `d8k3950` variant flag |
| `1915` | `AE1C`, `AE8C`, `AE8A` | Receivers; the latter two are in the 8K receiver list |

For a receiver, opcode `0x28` queries the attached mouse PID; the caller uses it to choose color and the sensor-variant flag. That query returns a PID only. It is not a unique identity or proof that the attached mouse belongs to the expected family. The official caller does not impose a strict attached-PID allowlist.

The configuration report length is selected by the exact string `Ninjutso Sora V2 8K`, rather than solely by VID/PID. Other source paths also examine an `8K` name suffix for the initial mouse PIDs. A PID therefore does not establish the correct report length. This does not by itself prove that every PID exists with both descriptor variants.

The combined chooser also contains `093A:E020/E010/EA01/EB01/EB02`. Those devices enter a separate `pixart` implementation using feature report 6 with a 15-byte payload. Its command numbers and response offsets must not be reused for Sora V2.

No `usagePage`, collection `usage`, `reportSize`, `reportCount` or bootloader identity was found in the 34 downloaded global NinjaForce JavaScript assets. The source accepts any collection with feature reports. Without the actual descriptor tree, Driverless cannot establish a unique unprotected vendor channel, distinguish duplicate report IDs, or authorize a configuration interface. There is no runtime matcher in this delivery.

## Source-derived read vectors

Offsets in the request table refer to the payload passed to `sendFeatureReport`; the report ID is a separate API argument. Requests are zero padded. Payload byte 0 is the opcode, byte 3 is 1 for these reads, and byte 5 is the profile for the configuration request. Byte 6 is operation-specific; it must not be generalized into a universal target selector.

| Query | Feature report / payload bytes | Opcode | Other request bytes | Source response observation |
| --- | --- | --- | --- | --- |
| Current profile | `5` / `31` | `0D` | byte 6 = `16` hex | raw byte 9, profiles 0–2 |
| Battery / link | `5` / `31` | `15` | byte 6 = `04` | battery at raw 9, charging at raw 10, online at raw 12 |
| Attached mouse PID | `5` / `31` | `28` | byte 6 = `02` | LE16 at raw 9–10; zero is treated as unpaired |
| Firmware | `5` / `31` | `09` | byte 6 = `00` or `04` | LE32 hex version at raw 9–12 |
| Configuration | `4` / `73` or `703` | `26` | byte 5 = profile 0–2 | configuration body begins at raw byte 9 |

For firmware, selector `04` reads the connected USB endpoint: the wired mouse or the receiver itself. Selector `00` is used for the mouse behind a receiver. The [layout module](https://www.ninjaforce.co/_nuxt/BLpTb2ES.js) checks response byte 1 for opcode `09` and raw byte 12 for `AE` before one retry. The four-byte value is rendered in reverse byte order; `05 01 01 AE` becomes `ae010105`. The minimum strings are `ae010105` and `ae110102`, but the official comparison only considers their trailing 16 bits. This is a UI version gate, not firmware-image validation.

The [control helper](https://www.ninjaforce.co/_nuxt/BiYPX5p0.js) and [configuration initializer](https://www.ninjaforce.co/_nuxt/C1GOt8qE.js) establish these request builders. They do not compute a request checksum. Control replies are consumed at offsets consistent with a 32-byte view including report ID 5. Configuration replies are consumed as 74 or 704 raw bytes including report ID 4. Those are source-implied conventions, not captured hardware reports; the offline inspectors require exactly that representation.

The UI has three profiles with wire indices 0, 1 and 2. Profile zero is valid even though the official getter repeats the query once when it sees zero. DPI stage selection is also zero based.

## Configuration fields and checksum

The [configuration initializer](https://www.ninjaforce.co/_nuxt/C1GOt8qE.js) obtains `body = raw.slice(9)` and uses the following fields. All raw offsets include the report-ID position.

| Field | Body offset | Raw offset | Interpretation |
| --- | --- | --- | --- |
| Battery | 7 | 16 | Percentage byte |
| Charging | 8 | 17 | Value 1 means charging in the source branch that uses it |
| Full-charge value | 9 | 18 | Preserved as raw; exact meaning unestablished |
| Online | 10 | 19 | Raw link value |
| DPI stage count | 11 | 20 | Up to four stages |
| DPI table | 12–19 | 21–28 | Four LE16 words; DPI = `(word + 1) * 50` |
| Active DPI stage | 20 | 29 | Zero-based table index |
| System mode | 21 | 30 | Raw mode, source boolean compares to 1 |
| LOD | 22 | 31 | Variant-dependent enum |
| Motion Sync | 23 | 32 | Raw value, source boolean compares to 1 |
| Polling code | 24 | 33 | Codes 0/1/2/3 map to 1000/2000/4000/8000 Hz |
| Button delay | 25 | 34 | Raw enum |
| Angle, variant only | 26 | 35 | Read only for `d8k3950`; omitted from codec observations |

The [performance UI](https://www.ninjaforce.co/_nuxt/wgi1tQam.js) establishes the polling map. Above 1K, the ordinary branch permits receiver `AE8C` and the `d8k3950` branch permits `AE8A`. The configuration initializer uses the polling byte only for those two receiver PIDs and otherwise supplies code 0. The offline codec exposes `pollingRateFromCodeHz` as a byte interpretation only; it does not declare a connected device's actual rate or supported options.

The source UI caps editable DPI at 26,000 or 30,000 depending on variant. The offline codec reproduces the LE16 formula without claiming those limits as capabilities. It returns enabled table entries only and rejects an invalid stage count or an active index outside that count.

The source checksum is particularly important:

| Raw frame length | Bytes summed, inclusive | Uncovered gap byte | Stored LE16 checksum |
| --- | --- | --- | --- |
| 74 | 0–70 | 71 | 72–73 |
| 704 | 0–700 | 701 | 702–703 |

The report ID is included in the sum. The JavaScript sum is **not reduced modulo 65,536** before comparison. It is unknown whether the gap is deliberately reserved or is an off-by-one error, and whether real firmware wraps large sums. The offline codec reproduces exactly this source comparison and exposes the uncovered byte. It does not silently repair the algorithm.

A matching sum is insufficient for a runtime reply: the configuration reader never validates report length, command echo, profile echo, page, target, status or a transaction identifier. A stale valid frame can pass. The offline result therefore always has `correlationVerified: false`, even if its checksum and telemetry parse successfully. A test explicitly demonstrates that a recomputed frame with an unknown header still has no verified correlation.

The source also has several inconsistencies that are not carried into an operational adapter:

- The attached-PID helper makes a second query after a zero PID but discards that response and returns values extracted from the first one.
- The configuration initializer forces charging to true except for PIDs `AE1C` and `AE8C`; the inspector exposes the actual raw charging byte instead.
- Button-map selection tests a ref object instead of its value, so its shifted branch is always taken. Macro-state offsets overlap part of the shifted button region. Button and macro decoding are omitted.
- Firmware performs one retry after invalid markers but does not reject a still-invalid second response. The offline firmware inspector rejects invalid markers.
- Several other control getters do not establish a response-command check at all. The control inspector records their raw headers without claiming correlation.

## Pairing is research only

The official [SnappyFire product page](https://ninjutso.com/products/snappyfire-8k-receiver) describes firmware preparation and a Sora V2 wired connection before entering NinjaForce Settings. The [settings module](https://www.ninjaforce.co/_nuxt/DZfmsZpk.js) disables the pairing action on receivers, so this flow starts from the wired mouse.

The control helper sends feature report 5 with 31 payload bytes, beginning `29 00 00 01`, then zeros. The UI asks the user to turn the mouse on, unplug its cable, attach the receiver within the displayed 30-second window, and determine success from its light and working pointer. It suppresses disconnect handling and runs a countdown. There is no protocol success poll, matched receiver readback, or proven cancellation command in this flow. The close action clears UI device state and navigates home; it is not evidence of cancelling RF pairing.

Existing-binding overwrite behavior, partial-failure recovery and power-loss handling are unestablished. The codec does not accept pairing, reset, write, update or arbitrary-opcode requests. Recorded pairing bytes are protocol research and were never transmitted.

## Offline codec and verification

Files introduced:

- `lib/protocols/ninjutso-codec.ts`: inert read-vector builder; control/configuration inspectors; no browser, HID or session API.
- `tests/hid-ninjutso.test.mjs`: 11 synthetic tests based on independent vectors, not executed manufacturer code.
- `research/artifacts/ninjutso-protocol-audit.json`: original artifact hashes, source byte locators, packet facts, limitations and next evidence required.

Run `node --test tests/hid-ninjutso.test.mjs`. All 11 tests pass. They cover both report sizes, zero-based profiles, firmware markers, DataView boundaries, uncovered checksum bytes, non-modular checksum behavior, missing response correlation, corrupt lengths/IDs, invalid stages and rate codes, and rejection of writes or guessed request arguments. The percentage and charging-byte checks are conservative offline contracts; any undocumented sentinel fails instead of being guessed.

Recheck the 11 original-file hashes, their acquisition-manifest entries, the 27 exact UTF-8 byte anchors, all evidence references, and the false research-only flags from the repository root:

```sh
python3 -B scripts/research/verify-ninjutso-audit.py \
  --web .mouselab-local/pipelines/eloshapes-20260907/web
```

`--web` may point to another copy of the same acquisition directory. The verifier only reads the audit, manifest and source bytes. It executes no manufacturer JavaScript, accesses no HID device and writes no bytecode cache. It validates the recorded evidence and flags; it does not turn those flags into hardware verification.

The codec is deliberately not imported by registry, runtime or UI. These tests demonstrate literal source-derived behavior, not compatibility with a physical device. No new supported-device count should be assigned from this audit.

## Minimum evidence before a runtime session

1. Export the descriptor for one exact candidate, including VID/PID/product name, complete collection tree, usage page/usage, feature report IDs and bit sizes. Exclude serial numbers. This must establish a unique unprotected configuration channel and its precise report lengths.
2. Record the official application's read-only initialization on that same device and firmware: the complete sent payloads and returned DataViews, including byte offsets and lengths. Keep pairing, reset and firmware update untouched.
3. For a receiver, record the attached mouse PID, online status and both firmware targets before and after configuration reading. Also record sleeping/offline/unpaired behavior without starting pairing.
4. Compare read-only captures from existing user-selected profiles to establish response profile/command/page semantics and checksum coverage. Do not send an unreviewed profile-selection command merely to create fixtures.
5. Only then add a descriptor-gated, serialized session with bounded I/O and tests for wrong command/profile/target, attachment changes, timeout, cancellation and disconnect. Pairing requires a separate review after its overwrite and recovery semantics are known.
