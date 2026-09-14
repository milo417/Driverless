# Razer Viper V4 Pro research

This change adds an experimental read-only WebHID adapter for Viper V4 Pro `1532:00e5` wired and `1532:00e6` receiver. No physical mouse was connected during development. Source review, public capture validation and synthetic tests do not establish hardware verification.

## Downloaded evidence

The official [Synapse Web device list](https://synapse.razer.com/dashboard/AvailableDevices.json) identifies product 229 and dongle 230 as Viper V4 Pro. Its [product manifest](https://synapse.razer.com/products/229/manifest.json) and the publicly delivered dashboard JavaScript were downloaded for static inspection. The dashboard chooses a single HID collection and includes usage page 12 in its device filter. Third-party JavaScript is not included in Driverless.

The manifest also names a Windows driver installer, [PID00beDrv v24.0.0.50](https://app-assets.razer.com/files/synapse/devices/190/1.0.0.0/PID00beDrv_v24.0.0.50_Beta_r20231106.exe). The 1,114,424-byte download matches the manifest SHA-256 `385fe8f960dacb9031af1c707a27f95871a51c72f29740b3730d10edc54aa1d2`. Static inspection identifies a PE32 x86 Nullsoft installer, Razer Inc. version resources, and a PID00be Driver BETA product label. It was never executed. Matching the manifest hash confirms these downloaded bytes; an Authenticode chain was not verified. Compressed driver payloads were not unpacked, so the installer does not establish additional supported USB identities.

[OpenRazer issue 2760](https://github.com/openrazer/openrazer/issues/2760) supplies the wired report descriptor. Its [public capture submission](https://github.com/openrazer/openrazer/issues/2760#issuecomment-4933462400) includes seven device-filtered USBPcap scenarios. Local parsing of the downloaded archive found 695 Razer reports, all with valid checksums. All 14 supplied PCAP and PCAPNG file hashes matched the archive checksum list. The receiver enumeration PCAP independently contains the same 22-byte configuration descriptor. The original captures and installer remain outside the project.

## Exact interface gate

| Field | Required value |
| --- | --- |
| USB VID | `0x1532` |
| USB PID | `0x00e5` or `0x00e6` |
| Top-level collection count | 1 |
| Top-level usage page / usage | `0x000c` / `0x0001` |
| Children / input reports / output reports | Empty |
| Feature report count / report ID | 1 / 0 |
| Feature item count / size / count | 1 / 8 bits / 90 |
| Feature item usage | `0xff000002` |

Descriptor: `05 0c 09 01 a1 01 06 00 ff 09 02 15 00 25 01 75 08 95 5a b1 02 c0`.

The top-level collection is Consumer Control. The feature field has a vendor usage. Matching only a vendor top-level page would miss this interface. Matching all Razer products would permit unreviewed hardware. WebHID selection and report access must remain subject to the browser's permissions and blocklist. No browser restriction is disabled. See the [WebHID specification](https://wicg.github.io/webhid/).

## Implemented protocol facts

All requests use 90-byte Feature report 0. The checksum XORs bytes 2 through 87. Transaction, packet count, protocol, class, command, payload size, reserved byte and checksum are checked on replies. The decoder never strips a guessed report-ID prefix.

| Read | Class / command | Result |
| --- | --- | --- |
| DPI stages | `04/86` | 80-byte table, up to five stages, one-based indices and independent big-endian X/Y values |
| Polling rate | `00/c0` | Codes `40/10/08/04/02/01` map to `125/500/1000/2000/4000/8000` Hz |
| Battery | `07/80` | Byte level scaled from 0..255 to a rounded percentage |
| Charging | `07/84` | Explicit 0 or 1 |

Status 1 causes bounded response polling without resending the request. Status 4 fails immediately because the USB dongle may remain connected while its mouse is offline. A DPI table is read before and after the other values to detect a changed active stage or table. Firmware, profile, pairing, lighting and remapping are not implemented here. No default values or write capabilities are fabricated.

## Implementation and validation

`lib/protocols/razer-codec.ts` encodes only the four reviewed reads and decodes their replies. `lib/protocols/razer-session.ts` handles explicit read consent, exclusive device ownership, serialized snapshots, finite timeouts, cancellation and disconnects. Both settings methods reject without device I/O.

```sh
node --test tests/hid-razer.test.mjs
```

The 18 tests cover captured headers, table layouts, byte order, report length, malformed replies, descriptor rejection, busy and radio-off responses, changing settings, cancellation, pending opens, ownership and timeout cleanup. These tests passed; TypeScript validation passed. They are synthetic tests with a small non-identifying protocol fixture. No real USB access, native pairing, Windows driver installation or hardware readback is claimed.

The separately inspected OpenRazer checkout is pinned to `6820f9da169d354bc7e6e93a0aa8683a6bb75792`; its relevant protocol sources use GPL-2.0-or-later. No GPL implementation was copied. Driverless's new codec was independently written from packet layout facts and the public capture evidence. Download URLs, sizes and hashes are recorded in `research/artifacts/razer.json`.
