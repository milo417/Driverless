# Attack Shark X3 Pro Pan1080 offline read component

This component covers only the X3 Pro row with USB `3151:402A`, official
internal ID **1660**, and the `mouse_x3_8k` loader chain. It parses explicit
64-byte read bodies offline. It does not cover `3151:503A` / internal ID 3015,
which loads the separate CH585/RY6608 command family.

The source is the official X3PRO desktop ZIP linked from Attack Shark's driver
page, 108,000,166 bytes, SHA-256
`80d4bd198fbc70b4ea9e3382079c1d990a3385d8f1e1ab4231d08d0022cd9867`.
Static extraction resolves this chain:

`mouse_x3_8k` → `4fe874ad.js` → `a47b73c8.js` → `e433cdfc.js`

The fixed source files and their exact UTF-8 byte spans are recorded in
[`attackshark-pan1080-component.json`](../../research/artifacts/attackshark-pan1080-component.json).
No manufacturer executable or JavaScript was run.

## Explicit body boundary

The official filter declares usage page `FFFF`, usage `2`, interface `2`. The
shared transport defaults omitted report metadata to Feature report ID 0 with a
64-byte report count. Physical descriptor and native/WebHID framing are still
unverified, so these decoders do not normalize raw HID data. They accept an
explicit `Uint8Array` view of exactly 64 bytes and copy it with
`Uint8Array.from`. This also isolates Node `Buffer` subviews, whose `slice()`
would retain an alias. Exact 64-byte subviews are supported; 63-byte and
65-byte inputs are rejected.

## Identity GET

The inherited identity reader sends `8F`, explicitly requires response byte 0
to equal `8F`, and reads a little-endian uint32 ID at offsets 1–4. The decoder
accepts only 1660 and explicitly rejects sibling ID 3015 as CH585/RY6608. This
matches a field in static bytes; it is not physical authentication or hardware
verification.

## DPI GET

`getMouseOption1(profile)` requests command `D4`. Its response reader does not
check a command echo. It reads:

| Body offset | Read behavior |
| ---: | --- |
| 0–1 | Not inspected; retained raw |
| 2 | Current stage; the official reader maps values greater than 8 to zero |
| 3 | Number of DPI records to read |
| 8 + 2n | X DPI, uint16 little-endian |
| 24 + 2n | Y DPI, uint16 little-endian |
| 40 + 3n | RGB color |

The packet layout holds at most eight records. The vendor reader does not guard
larger counts; rejecting values above eight is this component's fail-closed
boundary policy. The static
X3 Pro model declaration says six configured stages; this is returned as
separate metadata and is not substituted for response byte 3. A response count
from zero through eight is decoded as read. Every byte, including uninspected
headers and slots beyond the returned count, remains available in the cloned
`bytes` snapshot.

## Report-rate GET

`getMouseOption0()` requests `D3`; its response reader also does not check a
command echo. It passes response byte 9 through `_decodedReportRate`. The exact
switch maps `08/04/02/01/84/82/81` to
`125/250/500/1000/2000/4000/8000 Hz`. The vendor code defaults an unknown code
to 125 Hz. The offline decoder rejects it instead, preventing malformed or
unknown bytes from becoming a plausible setting. It retains the complete body.

## API and remaining limits

[`attackshark-pan1080-codec.ts`](../../research/protocols/attackshark-pan1080-codec.ts)
exports:

- `decodeAttackSharkPan1080IdentityBody`
- `decodeAttackSharkPan1080DpiBody`
- `decodeAttackSharkPan1080ReportRateBody`
- body-size, family-ID, request-command and static-stage constants

Only the identity response has a source-proven command-byte check. The D3/D4
results expose `requestCommand` to identify the operation that produced the
body; they do not claim response byte 0 echoed that command. No SET encoder,
patch, transport, session, descriptor matcher or registry entry was added.
Receiver routing still requires the shared `F6/F7/FC/FE` sequence. There is no
physical descriptor, capture, acknowledgement, independent readback or
persistence evidence.
