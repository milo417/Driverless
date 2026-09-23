# Attack Shark X3 Pro CH585 offline component

This component is limited to the X3 Pro row identified by USB `3151:503A` and
official internal ID **3015**. It decodes already-normalized 64-byte Feature
report bodies without opening a device or constructing a transport request. It
does not cover the other X3 Pro row, `3151:402A` / internal ID **1660**, whose
Pan1080 command family is different.

The evidence source is the official X3PRO desktop package linked from Attack
Shark's driver page. The downloaded ZIP is 108,000,166 bytes with SHA-256
`80d4bd198fbc70b4ea9e3382079c1d990a3385d8f1e1ab4231d08d0022cd9867`.
Static NSIS and 7z extraction produced the Electron source under
`.mouselab-local/pipelines/brand-round2-20260908/root/attackshark/app`. No
manufacturer program or JavaScript was executed.

## Normalization boundary

The official model filter declares usage page `FFFF`, usage `2`, interface `2`.
When report metadata is omitted, the shared class defaults to Feature report ID
`0` and a report count of 64. Its WebHID wrapper calls
`receiveFeatureReport(reportId)`, constructs a `Uint8Array` from the returned
`DataView.buffer`, and removes a leading byte only when the configured report ID
is nonzero. It does not honor a nonzero `DataView.byteOffset`. The native bridge
also returns data through a separate wrapper whose exact report-ID
normalization has not been independently measured.

Accordingly, the public decoders accept an explicit `Uint8Array` view with:

- byte length 64;
- no separately prepended HID report-ID byte.

An exact 64-byte subview is valid. The decoder copies it with
`Uint8Array.from`, including when the input is a Node `Buffer` whose `slice()`
would remain an alias. Later mutation of the backing buffer therefore does not
affect the decoded snapshot. Raw-HID normalization remains the caller's
responsibility. There is deliberately no function that guesses whether a
64/65-byte response contains a report ID.

## Decoded bodies

`8F` is the shared identity command. The official reader requires `8F` at body
offset 0 and reads a little-endian uint32 internal ID at offsets 1–4. The
component accepts only 3015. It rejects 1660 with an explicit Pan1080-family
error and rejects every other ID. This is a static identity-field match, not a
claim that a physical device was authenticated or tested.

The CH585 DPI GET request command is `90`. Its response reader uses the
following offsets within the normalized body:

| Offset | Meaning |
| ---: | --- |
| 0 | Not inspected by the GET reader; retained raw |
| 1 | Uninterpreted header byte; retained raw |
| 2 | Current DPI stage, zero based |
| 3 | Uninterpreted header byte; retained raw |
| 8–23 | Eight X DPI uint16 little-endian values |
| 24–39 | Eight Y DPI uint16 little-endian values |
| 40–63 | Eight RGB triples |

The GET implementation reads only offset 2 and the three eight-slot arrays. It
does not check response byte 0 or read offsets 1 and 3. The SET implementation
writes a profile argument at offset 1 and an input-array length at offset 3,
but that does not establish those meanings in a GET response. The decoder
returns all three bytes under
`uninterpretedHeader` and never uses them as authorization or bounds.

Separately, the official static model row exposes six DPI stages even though
the command format has capacity for eight. The decoder returns all eight slots,
marks slots 6 and 7 unconfigured from that static declaration, and retains them
byte for byte. The optional patch permits only static slots 0–5. DPI values are
raw uint16 values on decode; changed values are restricted to the model row's
50–26,000 range in steps of 50.

The CH585 report-rate GET request command is `88`; its reader does not check
response byte 0, and the response code is at offset 1.
The official mappings are `08/04/02/01/84/82/81` for
`125/250/500/1000/2000/4000/8000 Hz`. Unknown values fail closed.
The exact `_decodedReportRate` switch is recorded as UTF-8 byte span
`[2197,2379)` of `65d74469.js`, SHA-256
`b7747f6e916ac169d27f26bc0ff8894769bbd560aaf141e23760c7662da34166`.
The vendor reader returns `undefined` for an unknown code; throwing instead is
this component's stricter fail-closed policy.

## API and limits

[`attackshark-codec.ts`](../../research/protocols/attackshark-codec.ts) exports:

- `decodeAttackSharkCh585IdentityBody`
- `decodeAttackSharkCh585DpiBody`
- `patchAttackSharkCh585DpiBody`
- `decodeAttackSharkCh585ReportRateBody`
- command, size, family-ID and configured-stage constants

The patch function copies its input and changes only the selected configured
stage's X, Y or color bytes, retaining response byte 0 and every other header
byte. Its output remains a research body. It is not a
CH585 SET packet, acknowledgement, readback, or safe hardware write.

There is no transport, session, descriptor matcher or registry entry. Receiver
operation remains blocked by the official `F6/F7/FC/FE` routing and readiness
sequence, and the source-declared descriptor still needs a real descriptor or
capture before runtime use. Synthetic tests cover the two X3 Pro families,
all documented rate codes, complete eight-slot parsing, byte preservation,
input immutability, wrong commands and IDs, unused stages, lengths and exact
subviews. The machine-readable evidence is in
[`attackshark-component.json`](../../research/artifacts/attackshark-component.json).
