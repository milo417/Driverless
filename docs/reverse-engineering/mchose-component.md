# MCHOSE A7 V2 Pro offline decode component

The MCHOSE work has advanced from a prose field map to an exercised, pure parser. `lib/protocols/mchose-codec.ts` decodes only the already-decoded bodies associated with M HUB GET06 and GET67. It performs no HID I/O, does not remove XOR or command/report framing, and grants no runtime eligibility.

## Rechecked source evidence

The official raw bundle remains 7,739,072 bytes with SHA-256 `ec61056f775349abd7e650466836c714d026d36ef314ef6b70b0de5d563e70b7`. Fixed-string searches against that exact raw file locate:

| Evidence | Raw byte offset | Pretty source |
|---|---:|---:|
| GET06 request `Uat` | 1,429,674 | 57709 |
| GET06 parser `Fat` | 1,429,713 | 57710 |
| GET67 request `Rat` | 1,429,900 | 57711 |
| GET67 parser `Zat` | 1,429,939 | 57712–57735 |
| little-endian bit offset expression | 522,027 | 24414 |

`Fat` consumes 11 bytes: two little-endian 16-bit values, one little-endian 32-bit value, one byte of 3/1/4-bit fields, and two bytes. `Zat` consumes 63 bytes. The parser generator uses `o` as the shift for little-endian bitfields, beginning at zero, so the first declared four-bit value occupies the low nibble. This applies to the two index bytes and each packed button metadata byte.

The structured artifact also records three independently hashable spans from the raw file. Their `start` and `end` values are zero-based, half-open UTF-8 byte offsets: GET06 schema `[1429713,1429899)`, GET67 schema `[1429939,1431413)`, and the complete `generateBit` method `[520986,522348)`.

## Component contract

The module exports `decodeIdentity(view: DataView)` and `decodeSettings(view: DataView)`, plus `MCHOSE_IDENTITY_BODY_BYTES` (11) and `MCHOSE_SETTINGS_BODY_BYTES` (63). Both functions require an exact-length `DataView`, honor its `byteOffset`, and clone the accepted bytes before parsing.

The identity result retains the complete raw body and connection byte alongside its split fields. The settings result retains the complete raw body, both original index bytes, all six X and Y DPI slots, all six raw four-byte button records, the five reserved bytes, inactive connection indices, and every other parsed field. Nested byte arrays are independent clones. The parser does not validate a model tuple or interpret firmware identity.

The synthetic-only tests exercise little-endian reads, low-nibble-first extraction, distinct X and Y tables, unused slots and reserved bytes, exact-size rejection, nonzero-offset subviews, and mutation isolation. `node --test tests/hid-mchose.test.mjs` passes all four tests; the repository TypeScript check also passes.

## Remaining gates

This component is an offline research primitive, not a device driver. Runtime work still requires the exact HID descriptor and response framing, a causally associated E5/GET trace, exact A7 V2 Pro GET06 identity expectations, and verified preservation semantics for setters. No setter, transport, session, matcher, registry, or catalog entry was added.
