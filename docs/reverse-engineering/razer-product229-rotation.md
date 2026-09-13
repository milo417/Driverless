# Razer Viper V4 rotation

Status: source reviewed and synthetic tested; not hardware verified. Scope remains the exact existing `1532:00e5` and `1532:00e6` Consumer Control Feature 0 / 90-byte adapter.

The native product229 UI exposes an independent enabled switch and an integer angle from −44° through 44°. The setting group is `rotation`, with `enabled` (0/1) and `degrees` fields. Disabling rotation retains its selected angle.

## Firmware identity and source gate

Native product229 selects ordinary `rzDevice25` with `isDualLinkDevice:false`. The middleware firmware loader separately reads the receiver's `getDockExtendedFirmwareVersion()` and stores `currentDockFWVersion`, then reads `getExtendedFirmwareVersion()` and stores `currentFWVersion`. The rotation UI uses the latter. No receiver firmware value substitutes for the mouse firmware.

These are different commands:

| Meaning | Class / command | Declared size | Version fields |
| --- | --- | --- | --- |
| Mouse extended firmware | `00/87` | 4 | major, minor, internal, reserved |
| Dock extended firmware | `00/93` | 4 | major, minor, internal, reserved |

Only `00/87` is added to this adapter. Its successful response must still declare **4** bytes. The selected Protocol25 implementation also caches the first **80** bytes of its raw response data, independently of those four effective fields. Driverless preserves and compares that exact frame region (bytes 8–87, excluding checksum and trailer); it does not send an 80-byte firmware query.

The UI calls `U5(currentFWVersion, "0.0.18.8")`. This comparator is strict: the threshold itself is disabled. When the first three components match, the source compares the fourth components as strings. Driverless retains that narrower behavior: `0.0.18.9` is allowed, `0.0.18.8` and `0.0.18.10` are not, and `0.0.19.0` is allowed. It additionally withholds rotation if any version component is 255. This avoids silently broadening the official gate.

A correlated, checksum-valid unsupported response (status 5, including a zero-length unsupported payload) hides rotation while allowing existing V4 controls to load. Malformed success replies and communication failures remain errors. Old/unknown firmware does not trigger the rotation GET.

## Wire operation and preservation

Rotation GET is class `0b`, command `94`, length 3, payload `[1,0,0]`. Rotation SET is class `0b`, command `14`, length 3, payload `[1,enabled,degrees & 255]`. Profile selector 1 is fixed. The source maps raw 212–255 to −44 through −1. Unknown state or angle bytes remain in snapshots but do not expose an editable control.

Each settings batch reads mouse firmware before and after its other GETs. Repeated snapshots, write preflight and full independent postwrite readback preserve complete firmware IC data, DPI rows and active stage, polling, smart tracking and its opaque configuration, sleep, threshold and receiver indicators. Caller drafts are copied before queueing; unsupported or stale state produces no SET. A successful ACK alone cannot publish success.

The source manifest with URLs, byte offsets and hashes is [razer-rotation-firmware-source-20260909.json](../../research/artifacts/razer-rotation-firmware-source-20260909.json). It records the original native UI, native middleware entry/chunk and Web Protocol25 evidence. Only passive source inspection was used. No vendor code, firmware installation or device pairing was executed.
