# Darmoshark wired configuration adapter — 2026-09-09

The `darmoshark-config` adapter implements the official `dms` and `dms_v2`
configuration paths for 16 exact wired USB identities. Admission requires an
official filter entry, a separate public product record identifying a
Darmoshark mouse, its configuration JSON, and a matching vendor collection.
Features become available only after the device returns a valid configuration.

This is static source analysis and synthetic device validation. No vendor
JavaScript was imported or executed, no real HID device was opened, and no
firmware, bootloader, pairing, macro, or factory-reset command was sent.
The adapter remains `hardwareVerified: false` / `experimental-device`.

## Sources and identity

The official [Darmoshark application](https://www.darmoshark.cc/#/) loads
[main.c13d27c0c38ce98a.js](https://www.darmoshark.cc/main.c13d27c0c38ce98a.js),
SHA-256 `6eb9d758a036cac87f1e2f3bd8e433af828e1062d7e1dc1ace2d5125eb91ee2b`.
The application itself selects `launcher.keychron.com` as its public product
and configuration service. The evidence below is from those application-defined
GET routes, not inferred from a shared vendor ID.

| USB VID:PID | Model | Configuration ID | DPI maximum |
| --- | --- | --- | --- |
| 1915:072d | M3 Pro | 420808493 | 30,000 |
| 1915:073c | M3XS Pro | 420808508 | 30,000 |
| 1915:0736 | M3XS | 420808502 | 30,000 |
| 1915:073a | M3 Pro Max | 420808506 | 30,000 |
| 1915:0740 | M3S Max | 420808512 | 30,000 |
| 1915:073e | M3 Micro Pro | 420808510 | 30,000 |
| 1915:0733 | M2 | 420808499 | 30,000 |
| 1915:073f | M2 Pro | 420808511 | 30,000 |
| 1915:073d | M5 Pro | 420808509 | 30,000 |
| 1915:0749 | M5 Air | 420808521 | 30,000 |
| 1915:0737 | M5 | 420808503 | 30,000 |
| 1915:0722 | M3S Pro | 420808482 | 30,000 |
| 1915:0744 | N7 | 420808516 | 30,000 |
| 1915:0745 | N7 Max | 420808517 | 30,000 |
| 1915:0735 | N5 | 420808501 | 30,000 |
| 1915:0738 | M3 Micro | 420808504 | 26,000 |

For each configuration ID `id`, the independent sources are
`https://launcher.keychron.com/vapi/v2/product/{id}` and
`https://launcher.keychron.com/static/device/{id}/json/v3.json`.
For example, [M3 Pro product record](https://launcher.keychron.com/vapi/v2/product/420808493)
contains VID `0x1915`, PID `0x072d`, category type `1` (mouse), and brand
`www.darmoshark.cc`; its [configuration definition](https://launcher.keychron.com/static/device/420808493/json/v3.json)
supplies DPI bounds, rate choices, LOD levels and the performance-mode capability.
All 16 records and their SHA-256 digests are retained in the adjacent
[source manifest](darmoshark-config-20260909-sources.json).

The source `productFirmware` table is separate. Its `productID` values, such as
`0x0711` for M3 Pro, are internal firmware identities and are excluded from USB
admission. Receiver IDs, forwarded receiver commands, the unrelated B3/B5
controller, and other products that happen to share VID `1915` are excluded.

## Source anchors

Offsets below are UTF-8 byte offsets in the unmodified main bundle.

| Anchor | Byte offset | Fact |
| --- | ---: | --- |
| `deviceFilters` | 777024 | Exact picker VID/PID declarations |
| `productFirmware` | 778387 | Separate firmware ID translation table |
| `createByMouse` | 834262 | `ff0a:0001` configuration dispatch and protocol probe |
| `dms` controller registration | 629676 | Legacy 64-byte configuration controller |
| `dms.getBaseInfo` | 633168 | Entire sensor/configuration record decoding |
| `dms.setDpi` | 638350 | Combined configuration write, including DPI, sensor, rate and timing fields |
| `dms_v2` controller registration | 643982 | New split sensor/system controller |
| `dms_v2.getSensorParams` | 650989 | Sensor GET layout |
| `dms_v2.getSystemParams` | 652084 | System GET layout |
| `dms_v2.setSensorParams` | 654207 | Sensor SET layout |
| `dms_v2.setSystemParams` | 655814 | System SET layout |

[DPI page chunk](https://www.darmoshark.cc/475.99a4c1e9f092f747.js), SHA-256
`c5383cbf1e19a7f98015aba304f03dc2a3534488b1c049a2e10407df06130be2`,
confirms five stages, independent X/Y, 50-DPI slider steps, the profile's active
stage, rate list order and truncation to the device-reported rate count.
[Sensor page chunk](https://www.darmoshark.cc/589.0581abc1e2cf1dd9.js), SHA-256
`99cd101426d86fbf949e4ea7cdaabbc6c136641e4cb33eb4ac49005ad9c54fe0`,
confirms LOD level IDs, angle range -30..30, boolean meanings, performance modes,
quick response, debounce 0..255, and sleep presets 60/300/600/1200/1500/1800/2100/2400 seconds.

## Transport and handshake

The same top-level collection must declare usage page `0xff0a`, usage `1`,
Input Report `0` and Output Report `0`. Declared payload sizes must be exactly
64 bytes. Missing report-item size metadata is accepted only as a descriptor
candidate; every actual response must still be exactly 64 bytes. Duplicate or
split matching collections and different report roles are rejected.

All implemented packets use `sendReport(0, payload64)`. Bytes 0 and 3 identify
command/subcommand. Outgoing byte 63 is `(0xa1 - sum(bytes[0..62])) & 255`.
The source does not define an input checksum check, an ACK status convention,
or a zero requirement for input byte 1 on these paths. The adapter does not
invent those checks. It correlates device, report ID, command, subcommand and
length, waits for send completion and the reply, then validates independent GETs.

Probe/read power: `[01, 00, 81, 01, ...]`. The official dispatch discriminator
is response bytes 6/7 equal to `15 19` for `dms_v2`. In that branch bytes 8/9
must also equal the exact selected USB PID, following `createByDangle`'s identity
extraction. In legacy `dms`, model admission rests on the independently confirmed
USB tuple; its power response does not carry the same model identity fields.

| Read | Command | Byte 2 | Subcommand |
| --- | ---: | ---: | ---: |
| Power / active profile | 1 | 0x81 | 1 |
| Sensor / legacy combined config | 4 | 0x81 | 1 |
| V2 system config | 4 | 0x83 | 3 |
| Firmware version | 0 | 0x81 | 0 |

Legacy power uses charge state at 5, battery at 6, profile at 7 and rate count at
10. V2 uses charge at 10, battery at 11, profile at 12 and rate count at 5.
Profiles are 0..4. Battery is 0..100. Rate count is 1..6. Firmware is formatted
from byte 9 and the high/low nibbles of byte 8, as in `getVersion`.
Charge flags are retained for validation but are not guessed into a charging
boolean.

## Configuration layouts

Offsets below refer to the original 64-byte packet, before any `slice(4)`.

| Field | Legacy `dms` | `dms_v2` |
| --- | --- | --- |
| Angle snapping | sensor byte 4 bit 0 | sensor 4 |
| Ripple suppression | sensor byte 4 bit 4 | sensor 5 |
| Motion sync | sensor byte 4 bit 5 | sensor 6 |
| Game/full-speed mode | sensor byte 4 bit 6 | sensor 7 |
| High-performance/max-speed mode | sensor byte 4 bit 1 | sensor 8 |
| Lift-down and glass mode | no exposed setter | preserved sensor 9/10 |
| LOD level | sensor 43 | sensor 11 |
| Signed angle | sensor 44 | sensor 12 |
| Zero-based active stage | sensor 7 | sensor 13 |
| Enabled contiguous mask | sensor 6 | sensor 14 |
| Five LE16 X/Y stage pairs | sensor 8..27 | sensor 15..34 |
| Five RGB triples | not exposed | sensor 43..57 |
| Polling code | sensor 5 | system 8 |
| Main sleep LE16 seconds | sensor 52..53 | system 4..5 |
| Alternate/BLE sleep LE16 seconds | sensor 50..51 | system 6..7 |
| Debounce | sensor 54 | system 9 |
| Quick response | not exposed | system 10 |
| Wheel reversal | sensor byte 4 bit 7 | system 14 |

Contiguous masks are 1/3/7/15/31. The advertised rates are
125/500/1000/2000/4000/8000 Hz and their codes are 0/2/3/4/5/6. The source does
not advertise 250 Hz for these definitions. Actual choices are truncated to
the device's reported rate count.

V2 `getSensorParams` slices off four header bytes, then reads X/Y at relative
offset 11 and RGB at relative offset 39. These are exactly absolute offsets
15 and 43 used by `setSensorParams`, not a shifted write layout.

## Writes and preservation

Every write starts from a fresh, stable read that matches the snapshot visible
when the edit was requested. A read brackets the full configuration with power
reads to confirm profile, protocol and rate capability; two full reads must
agree. Battery changes are allowed without authorizing changed configuration.
Snapshot comparisons include all preserved configuration bytes 4..62, including
disabled stages and unknown fields.

Legacy changes use the source-defined combined configuration SET
`[04,00,b5,02,...]`; the adapter copies the raw record and changes only the
requested field, rather than rebuilding neighboring settings from defaults.
V2 sensor SET uses `[04,00,bc,02,...]` and system SET uses `[04,00,90,04,...]`.
The raw records, including their unknown bytes, are preserved. Header bytes are
set to the source SET header and the outgoing checksum is regenerated.

A correlated SET reply is followed by the source's save command
`[0a,00,81,01,...]`, its reply, then two independent complete GET snapshots.
The full expected configuration must match before success is published or the
next record is written. Timeouts, ignored writes/saves, unexpected neighboring
changes and profile switches end the session. No write or save is retried.

4/8 kHz requires game or high-performance mode in the official UI. If neither
is active, selecting that rate also enables game mode. With V2, the sensor mode
change is saved and verified before the system rate change. Disabling both
modes at 4/8 kHz is rejected; an existing high-performance mode is preserved.

DPI scalar edits retain separate Y where X and Y differed. Linked X/Y values
stay linked. Whole-table edits accept 1..5 X/Y pairs and preserve unused stored
pairs; reducing the table clamps the active index as the official UI does.
Changing debounce preserves distinct sleep values. Changing the sleep preset
updates both source-defined sleep fields. Unrecognized sleep presets remain
visible only as seconds in telemetry until an implemented preset is selected.

## Validation and boundaries

`tests/hid-darmoshark.test.mjs` uses independently authored device behavior and
literal packet layouts. It covers both protocol variants for every declared
PID, bounds and descriptor gates, separate axes, table resizing, rate codes and
capabilities, sensor/power fields, V2 RGB, preserved bytes, stale queued edits,
readback mismatch, absent ACK, ignored save, wrong report/device/route, timeout,
unplug, late open, ownership and confirmation. TypeScript and local ESLint are
also checked. These tests establish software behavior, not actual firmware
compatibility or USB descriptor observations.

No button/macro, lighting-mode, profile-switch, lift-down, glass-mode, wake
source, radio-power, pairing, firmware-update, or reset controls are exposed.
Those bytes are preserved where they belong to a configuration record.
