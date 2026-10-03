# Finalmouse XPanel static protocol review

Historical introduction scope is recorded below. Optional battery percentage readback added on 2026-10-03 is documented in the next section. Current experimental writes are documented in the [DPI/polling review](finalmouse-razer-write-support.md) and [LOD/MotionSync review](finalmouse-advanced-controls.md).

## Optional battery percentage (2026-10-03)

The existing five candidates now issue one payload-free battery-status GET (`0x26`, `02 A6 00` plus zero padding) when publishing a fresh connection, explicit refresh, no-op edit or verified successful edit. It uses the existing ULX 4/5 and SLX 1/2 control channels. Settings preflight and verification do not query battery or compare SOC. The command is read-only and cannot enter a setting encoder.

Current official [control source](https://xpanel.finalmouse.com/_app/immutable/chunks/idjvmUDg.js), [family constants](https://xpanel.finalmouse.com/_app/immutable/chunks/YNk7IF1T.js), [connection manager](https://xpanel.finalmouse.com/_app/immutable/chunks/ByjTDMi_.js) and [battery display source](https://xpanel.finalmouse.com/_app/immutable/chunks/DQiw7AMr.js) establish the shared family route and SOC behavior. Source hashes and limits are recorded in `research/protocol-extraction/finalmouse/battery-source-review.json`. The retired `Do-R1UTi.js` URL returned HTML during this review and was excluded from battery evidence. No vendor script was executed.

A usable reply must match the existing input report and command, contain exactly 63 bytes, declare 3–60 payload bytes and have a coherent first length byte. SOC 0–100 is published as `telemetry.batteryPercent`, including zero; 101–255 is unknown and resolves without a percentage. Voltage and extra bytes do not affect SOC. Missing, malformed, wrong-channel or echoed GET replies are ignored until the existing bounded query expires after a successful send; fresh state then omits battery and a later publication probes again. No prior percentage is reused. An unsupported firmware can add the existing default 1800 ms timeout to each publication.

Battery remains optional after a prior valid sample. Transport rejection, an unsettled send at deadline, cancellation, disconnect or identity/ownership loss retains the existing terminal behavior and publishes no new state. A terminal battery failure after a SET rejects that write with its existing `mayHaveChanged` flag. Established firmware/settings checks remain strict. Battery is excluded from settings snapshots, preservation and equality; no voltage estimate, charging flag, periodic poll, new identity or Bridge admission is added.

All validation is synthetic: codec boundaries and malformed frames, all five channel mappings, exact requests and existing settings sequences, unavailable/recovery publication, changing SOC during edits, send rejection/hang with early valid/unknown replies, retirement and late input. Run the three existing Finalmouse test files with the non-listening `ws: false` Vite SSR helper. These checks establish no physical firmware compatibility, hardware readback, browser rendering or Bridge support. Without a transaction ID, a delayed prior same-command notification can remain ambiguous.

Reviewed on 2026-09-07. The official [XPanel application](https://xpanel.finalmouse.com/) and its referenced same-origin JavaScript modules were downloaded as inert files. No downloaded script, installer or firmware was executed. There was no account login or physical mouse attached.

The download contained 95 HTML/JavaScript assets, totaling 1,232,338 bytes. Relevant asset hashes and URLs are in `research/artifacts/finalmouse.json`. The manufacturer JavaScript is excluded from this repository. The implementation uses independently written code and protocol facts derived from the downloaded assets.

## Transport and device identity

The mouse configuration path uses `navigator.hid`, `HIDDevice.sendReport()` and the `inputreport` event. It does not use HID feature reports. No `navigator.usb` reference was found in the downloaded module graph. The firmware module additionally contains Web Serial access, Nordic DFU and an HID MCU manager transport, so configuration and firmware recovery require separate handling. See the [connection manager](https://xpanel.finalmouse.com/_app/immutable/chunks/B8wiu7R1.js), [control protocol](https://xpanel.finalmouse.com/_app/immutable/chunks/Do-R1UTi.js) and [firmware module](https://xpanel.finalmouse.com/_app/immutable/chunks/DW2CroSM.js).

The exact USB values below come from the [constant module](https://xpanel.finalmouse.com/_app/immutable/chunks/ZBMmZATE.js) and their classification in the connection manager. Every row remains a protocol candidate. A receiver ID does not establish the retail mouse attached to it.

| VID | PID | Official application classification | Collection evidence | Driverless scope |
| --- | --- | --- | --- | --- |
| `0x361D` | `0x0100` | ULX dongle | Official chooser specifies VID/PID only | Experimental control reads |
| `0x361D` | `0x0300` | SLX dongle | `usagePage=0xFF00` | Experimental control reads |
| `0x361D` | `0x0301` | SLX dongle | `usagePage=0xFF00` | Experimental control reads |
| `0x361D` | `0x0310` | SLX mouse | `usagePage=0xFF00` | Experimental wired control reads |
| `0x361D` | `0x0311` | SLX mouse | `usagePage=0xFF00` | Experimental wired control reads |

The bundle does not establish an exact collection usage value for the mouse configuration channel. Driverless therefore requires a unique vendor collection containing both the expected input and output report IDs with exactly 63 bytes in each direction. SLX requires page `0xFF00`; ULX additionally requires a vendor page of `0xFF00` or above, which is stricter than the official chooser. Duplicate report IDs, split channels, protected collection parents and incomplete shapes are rejected.

This is a conservative admission rule, not proof of physical compatibility. Driverless has no captured HID descriptor or physical readback for these models. A device whose actual descriptor differs remains unsupported until reviewed.

## Control framing

The command encoder allocates 63 bytes and sends the report ID separately. The first three payload bytes describe the command. Remaining bytes are zero padded.

| Field | Meaning |
| --- | --- |
| Output payload byte 0 | `2 + commandPayloadLength` |
| Output payload byte 1 | `0x80 OR commandId` |
| Output payload byte 2 | Command payload length |
| Output payload byte 3 onward | Command payload |
| Input payload byte 1 | Response command, interpreted with `AND 0x7F` |
| Input payload byte 2 | Response payload length |
| Input payload byte 3 onward | Response data |

The official dispatcher validates the available response length and masks the command's upper bit. The new adapter additionally requires a 63-byte input report, a two-byte result and a consistent first length byte. Those extra checks are conservative and have only synthetic test coverage. An actual firmware variant that uses another header convention will fail closed instead of producing a guessed value.

| Family and purpose | Output report | Input report | Included in adapter |
| --- | --- | --- | --- |
| ULX control | `0x04` | `0x05` | Yes |
| ULX dongle USB firmware query | `0x02` | `0x03` | No |
| SLX control | `0x01` | `0x02` | Yes |

The SLX control report mapping is applied in the official sender. The input report constants are used by its response subscriptions. The general official settings dispatcher is more permissive about report IDs; Driverless requires the precise candidate channel above.

## Read queries implemented

The adapter emits only the following two query operations. Both carry an empty command payload. It never sends an arbitrary command or an arbitrary byte buffer supplied by the caller.

| Property | ULX command | SLX command | Result |
| --- | --- | --- | --- |
| DPI | `0x03` | `0x10` | Unsigned 16-bit little-endian value |
| Polling rate | `0x04` | `0x11` | Unsigned 16-bit little-endian Hz |

For example, an SLX DPI read begins `02 90 00` followed by 60 zero bytes, sent with report ID `0x01`. The official ULX dispatcher normalizes legacy response commands `0x03` and `0x04` into its shared DPI/polling event types. Driverless correlates the original family-specific command numbers directly.

Returned state has `writeMode: read-only`, `identityVerified: false` and `hardwareVerified: false`. Its telemetry contains only `dpiX`, `dpiY` and `pollingRateHz`; X and Y reflect the protocol's single DPI value. There are no fabricated firmware versions, battery readings, supported DPI ranges, defaults or editable polling options. Unknown or zero values are rejected.

The source also contains commands for firmware strings, voltage, link state, TMR switches and profiles. This adapter does not probe them. Some command IDs support both empty-payload reads and payload-bearing writes, which makes a narrowly defined query encoder essential.

## Wireless pairing findings

The downloaded [pairing page](https://xpanel.finalmouse.com/_app/immutable/nodes/15.CqNdzww1.js) handles SLX dongle and SLX wired mouse as two distinct device slots. It generates or accepts one 32-bit key and offers separate actions for each side. The UI reads each side's current state, writes a shared key to each connected endpoint, handles the result, and issues a reboot when the device requests one.

The protocol facts in the control module are:

| Command | Meaning | Payload/result facts |
| --- | --- | --- |
| `0x28` | Read pairing state | Empty request; result is at least 9 bytes, containing status, a 32-bit key and a 32-bit system address |
| `0x29` | Set pairing | Four-byte ASCII marker followed by a 32-bit little-endian key |
| `0x2A` | Clear pairing | A different four-byte ASCII marker |

The result reports a status byte and a reboot-required flag. The page recognizes success, incorrect marker, wrong length and storage error. These facts establish a model-specific SLX pairing flow in the public client; they do not establish ULX pairing support or prove RF compatibility for an arbitrary mouse and dongle.

Pairing writes, key reads, resets, firmware changes and OTP provisioning are absent from the Driverless adapter. The current browser connects to the reviewed control interface and reads settings. A production SLX pairing implementation still needs two-device matching, explicit confirmation for both endpoints, re-enumeration handling and physical verification that both endpoints recover after a partial write or disconnect. The official pairing page remains the practical reference.

## Firmware and excluded interfaces

The firmware module separates ordinary control identities from other modes. It includes an ULX mouse HID update identity `0x361D:0x0102`, a serial DFU identity `0x361D:0x0111`, and dongle update filters `0x361D:0x0101` plus `0x1FC9:0x0022`. XPanel also contains Centerpiece keyboard identities `0x361D:0x0200` and `0x361D:0x0202`. None are admitted by the mouse adapter.

The firmware bundle references public ULX 8.0.3 packages on a Vercel Blob host. These links were observed in the official source and recorded as discovered, not downloaded or validated. The firmware module includes signed-image and downgrade failure handling. Driverless does not bypass that handling or transplant firmware between devices.

## Implementation and validation

- `lib/protocols/finalmouse-codec.ts`: fixed read allowlist, framing and strict value decoding.
- `lib/protocols/finalmouse-session.ts`: exact USB and descriptor matching, consent gate, ownership, bounded I/O, correlation, cancellation and serialized reads.
- `tests/hid-finalmouse.test.mjs`: 20 synthetic tests, all passing when introduced.

Run `node --test tests/hid-finalmouse.test.mjs`. Tests cover both families, malformed descriptors and packets, separate firmware channels, wrong command/device notifications, early responses, failed or hanging sends, disconnects, identity changes, cancelled pending opens and another session's ownership. Tests do not substitute for a real mouse or receiver. The official application modules were examined as text and were never used as executable fixtures.
