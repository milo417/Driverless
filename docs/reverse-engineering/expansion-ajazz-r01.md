# AJAZZ R01: source-derived offline experiments

Status: unregistered, synthetic-only. No hardware support is claimed.

Evidence root: `output/reviews/oem-expansion-20260912/pro/ajazz-redragon/`.
`PROTOCOL_EVIDENCE.json` stores exact original UTF-16 offsets, source SHA-256,
method text and derived-text hashes. `SOURCE_VERIFICATION.json` records original
file integrity; `MODEL_FUNCTION_MATRIX.json` retains exact published labels,
batch descriptions, platform routes and incomplete-source rows.

## XC3950

Original source: `.mouselab-local/oem-expansion-20260912/ajazz/raw/8c3cd53ce154-page-994d045fc80373b1.js`.
SHA-256: `50902a77779203764b6cf4f6f8cfcaa78267baa88bdc33c8b1da636e3cf3bfb1`.
The official entry maps AJ159P-3950 and AJ179P-3950 to this platform. Its literal
catalog calls the products AJ159/P630 and AJ179/P179. These aliases do not admit
other AJ159/AJ179 variants. The source mode table explicitly maps 0 to USB,
1 to 2.4G and 2 to Bluetooth. Only mode 0 and mode 1 appear in these two catalog
entries: `248A:5E2E` and `249A:5C2F`, usage `FF01:0010`.

The desktop archive shared by those two published models has SHA-256
`42a69b7703bc87e62e0128710434aac79c83ad16443ec380092ea4b8b5397be0` and contains
`AJAZZ Driver-3950-v1.0.0.1(1).exe`. This is a desktop software version, with no
firmware-version allowlist established. Archive sharing does not establish
desktop/web protocol equivalence.

### Reviewed commands

The vendor native-style arrays contain a report ID followed by 32 payload
bytes. The observed output path strips the first array byte and calls
`sendReport`. This experiment constructs the remaining 32 bytes.

| Block | GET command | Decoded input body | Implemented experiment |
| --- | --- | --- | --- |
| Identity | `10` | ID bytes 4..7, firmware bytes 8..9 | Snapshot binding |
| Keys | `11` | Retained raw | Read only |
| Rate | `12` | Raw code at 4 | Narrow SET `02`, one byte |
| DPI | `13` | Count/active byte at 4 | Read only |
| Colors | `14` | Retained raw | Read only |
| Lighting | `15` | Retained raw | Read only |
| Sensor | `16` | Four known values at 4..7 | Read only |
| Sleep | `17` | Four known values at 4..7 | Narrow SET `07`, four bytes |

Hexadecimal command values are shown above. SET payload byte 2 is 1, byte 3 is
the known body length, body starts at 4, and byte 31 is the sum of bytes 4..30
modulo 256. Accepted rate codes are 1, 2, 4 and 8. Sleep values deliberately
retain raw byte units; this module does not assert minutes, milliseconds or a
firmware-specific supported value range.

`AjazzXcSyntheticSession` reads all eight blocks and then rereads identity. A
write requires its current revision, freezes caller input, obtains another
complete snapshot, rejects changes to known or unparsed configuration bytes,
sends one narrow SET, then obtains a third complete snapshot. It publishes only
actual independently read state. No-op requests still perform fresh reads and
send no SET. There is no automatic retry, rollback or reset.

The synthetic peer context includes fixture connection/profile generation.
Local request counters and reply-kind metadata are test contracts, not wire
fields discovered in the vendor protocol. The source does not establish a
sufficient response-header/checksum/correlation admission rule. The 32-byte
input envelope is a conservative experiment boundary, not a validated device
report descriptor. Headers and the final byte are retained but excluded from
configuration-body equality. Real connection/profile identity and multi-block
snapshot coherence require further evidence. Physical adapter integration is
therefore withheld.

### Withheld writes

Sensor SET declares five bytes while the reviewed GET exposes four fields.
The unaccounted fifth byte is not zeroed by this implementation. DPI SET
duplicates X/Y values and has an asymmetric last stage. Key SET length and GET
triplet count disagree. Lighting GET/SET nibble order differs. Those paths stay
read only. Factory reset, pairing, firmware updates and macro writes are absent.

## YJX

The two reviewed source hashes are:

* l0a91/T520/AJ199 Carbon Fiber Edition:
  `19b731766c6ad7b62752815958c259ebf5be085062f7012ccfd542e7ed31f86a`.
* AJ139 V2 MC:
  `82de1ad9af6c97275558c5460229bf43f054f444426a41dcf2303ec2be17e658`.

GET prefixes differ: `55 0E A5 0B 30 01 01 01` and
`55 0E A5 0B 2F 01 01 00`. The observational decoder retains all 64 bytes and
rejects incomplete data, uninitialized fallback patterns and invalid DPI
identity. It never substitutes vendor defaults or clamps a requested value.
The carbon layout exposes wake/move-light nibbles; the V2 MC layout exposes one
raw wake byte and no proven separate move-light field.

Bulk SET zeroes unparsed regions and disagrees with GET wake/move-light offsets
or nibble order. `yjxWriteAdmission()` always returns false. The AJ139 V2 MC
desktop label explicitly says no backlight, so its platform's generic lighting
setter cannot establish a model feature. This is an observational decoder,
without verified response framing or a physical transport session.

QMK, current YJX/MAX/V3, controlhub, r-z, szslxd, ispark and other desktop
lineages remain separate source families. Their downloaded resources do not
establish configuration support. NACODEX and keyboard-only AJAZZ Hub material
are excluded from mouse admission.

## Verification

The two explicit test files contain 62 passing synthetic tests in aggregate;
three explicit TypeScript entries also pass. Exact commands, exit codes,
logs and ten explicit input hashes are in `ATTEMPT02/RESULTS.json`. Earlier
57-test evidence remains in `ATTEMPT01/`. No browser, hardware or unified UI
acceptance was performed. New registry entries and hardware-verified models: 0.
