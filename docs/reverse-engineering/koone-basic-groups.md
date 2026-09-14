# KO-ONE source-defined basic groups

This note records four KO-ONE controls recovered from CRDRAKO's official web panel and implemented for the already verified wired configuration channel. The source was captured on 2026-09-09 from [panel.crdrako.com](https://panel.crdrako.com/):

- SDK bundle `static/js/index-fc0939af.js`, SHA-256 `0a01ddd146dcdbaad9cc4aa1dbe1b4f73487a306108500e6c91d8b2103c2db0f`
- UI bundle `static/js/index-473cc18d.js`, SHA-256 `f635560f42de8e3cd44f671cab6e61b06e51288fde4138f6a41d9740870fb831`

All frames below are 64-byte feature reports padded with zeroes. Bytes are hexadecimal. The profile byte is fixed to `01` because the Driverless write gate admits only profile 1.

## DPI stage colors

The SDK's `GetDPIStageColors` and `SetDPIStageColors` methods use page 2, a declared payload length of 19, and six RGB triples. The getter waits 100 ms after sending its request.

```text
GET  00 00 02 13 02 81 01
RSP  a1 00 02 13 02 81 01 r1 g1 b1 ... r6 g6 b6
SET  00 00 02 13 02 01 01 r1 g1 b1 ... r6 g6 b6
```

Driverless publishes all six colors. A stage edit starts from the last complete raw reply and writes all six triples, changing only the requested triple. Stage numbers outside 1–6 and RGB components outside 0–255 are rejected before I/O.

## Ripple control

The SDK methods `getRippleControl` and `setRippleControl` use page 1 with one boolean value after the profile. The getter and setter both wait the driver's common delay. The UI reads and renders this toggle without a model capability flag.

```text
GET  00 00 02 02 01 8a 01
RSP  a1 00 02 02 01 8a 01 vv       vv = 00 or 01
SET  00 00 02 02 01 0a 01 vv
```

The byte construction is anchored at offsets 1,362,452 and 1,362,794 in the pinned SDK bundle. The pinned UI calls `getRippleControl(profileSelectValue)` during its unconditional settings read and `setRippleControl(profileSelectValue, value)` from the Ripple Control toggle.

## Competitive mode

The SDK names this setting `FixedFPSState`; the UI presents it as Competitive Mode. Its value is a single boolean byte after the profile.

```text
GET  00 00 02 02 01 93 01
RSP  a1 00 02 02 01 93 01 vv       vv = 00 or 01
SET  00 00 02 02 01 13 01 vv
```

The UI also observes an input report beginning `04 0d` to refresh its state. Driverless does not accept that notification as write confirmation. It performs a new full snapshot and requires the GET value to match.

## High-precision wheel scroll

The SDK's `getScrollHP` and `setScrollHP` methods couple the roller direction and the big-endian 16-bit time window. Driverless therefore requires and writes both fields together.

```text
GET  00 00 02 04 00 99 01
RSP  a1 00 02 04 00 99 01 rr wh wl
SET  00 00 02 04 00 19 01 rr wh wl
```

The UI defines roller values `0` (off), `2` (up), `3` (down), and `1` (both). Its time options are 100, 200, 300, 400, 500, and 1000 ms. Although the UI disables the time selector when the roller is off, it still sends both fields.

## Scope and verification policy

These controls are exposed only for USB `373e:006a` on the wired route, target 2, with firmware payload `01 07 01 0e 00 6a`, active profile 1, and a valid previously read DPI table. The `373e:006b` receiver remains outside this source-only scope.

An `a1` reply must have the expected target, declared length, page, command, and profile before a capability is published. Busy status `a0` is retried. Other status bytes and unknown values are retained in `telemetry.kooneSettings`, while only the affected control is omitted. Existing DPI and polling controls remain available.

The official setters return opaque `a1` acknowledgements. Driverless accepts that status only as permission to verify: after every write it reads a complete snapshot and compares all tracked settings with the expected state. A stale pre-write snapshot stops before any SET, and a changed unrelated field makes the write fail readback.
