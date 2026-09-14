# Arbiter Studio R01: Akitsu Web HUB 1.0.2.0

## Qualification

This implementation is `offline-source-derived-unregistered`. It has no HID transport, browser execution, adapter registration, UI integration, persistence operation, or device admission. Hardware tests: 0. The supplied local web source establishes request layouts and selected parser offsets; real device behavior remains unqualified.

The allocated family contains `TD006` (Akitsu Small 3395) and `Akitsu_M_3950` (Akitsu Medium 3950). Both use the same `lm` mouse helper. `TD006_3950` is recorded as an excluded declaration and is rejected by the model API. Shared project code was left unchanged.

The detailed evidence and validation records are in `output/reviews/brand-parallel-20260912/pro/arbiterstudio-r01/`. `SOURCE_EVIDENCE.json` and `UI_EVIDENCE.json` identify exact original SHA256 values, UTF16 ranges, byte ranges and source text. These ranges refer to the frozen original files, not formatted copies.

## Inputs

| Original | Bytes | SHA256 |
| :--- | ---: | :--- |
| `web-assets/index-b6684ca8.js` | 1694594 | `8165b52f3092e2e11f4b5f0cfba32416a5735d24eb38f04b70efbbd31228ad2d` |
| `web-tree/static/js/index-055117d9.js` | 474314 | `c031112f4d7b99b4b36bbe69e388999e6bdf05ee5fce8ea636e4dcec93794114` |
| `web-tree/Config/env-models.json` | 11264 | `3195a928fb2d538be1dcceea30ed846ad84e6d94658d2a4d5b1c743c4b3c58fe` |

These paths are relative to `.mouselab-local/brand-acquisition-20260912/two-hour-195816/arbiterstudio/`. The frozen manifest SHA is `59ff7e4a8382fbf2bf13dda260251362211f8c53ff5f275d83faad8d421fe964`. This run rechecked the manifest and the three analysis inputs. Other acquisition records retain their sealed verification time of `2026-09-12T20:22:12.040747+00:00`; this run does not claim to have rechecked all 25 assets or either EXE.

## Model differences

| Declaration | Small / TD006 | Medium / Akitsu_M_3950 |
| :--- | :--- | :--- |
| VID | `373E` | `373E` |
| Wired / wireless PID | `0009` / `000A` | `0066` / `0067` |
| Maximum DPI | 26000 | 30000 |
| UI stage limit | 5 | 5 |
| LOD | 1, 2 mm | 0.7, 1, 2 mm |
| Extra remappable physical controls | LOD 35, polling 28 | None declared |
| 20K FPS tracking switch | Not declared | Declared |
| Independent X/Y switch | Disabled by declaration | Disabled by declaration |
| Wired rates | 500, 1000 Hz | 500, 1000 Hz |
| Wireless rates | 500, 1000, 2000, 4000, 8000 Hz | Same |

The Small detail page overrides `isNewProtocol` with `Number(version.replaceAll(".", "")) >= 90`. This is a literal UI algorithm, not a semantic-version comparison. Both model JSON records say `IsNewProtocol: "1"`, so a declaration alone cannot resolve Small's active layout. The codec requires an explicit `protocol: "new" | "legacy"`; Medium's legacy selection is rejected.

The UI disables Small Motion Sync at the 8000 Hz code. Planning a Small Motion Sync enable requires an explicit observed polling rate and rejects 8000 Hz. The value is still an offline caller input and does not authenticate a device.

## Transport envelope and uncertainty

The ordinary helper allocates 64 bytes and calls `sendFeatureReport(0, data)`, followed by `receiveFeatureReport(0)`. Selection code looks for an input report with ID 4 and a feature item count of 64. This does not prove a safe endpoint binding, actual descriptor shape, receiver pairing, or device identity.

The helper uses response offsets minus `hidIndex`, which can be 0 or 1. The offline decoder requires both that index and an explicit expected length of 64 or 65. These lengths are framing hypotheses for supplied offline views, not hardware-certified formats. `Uint8Array` and `DataView` offsets and lengths are honored. Neighboring bytes in a backing buffer cannot leak into the decoded frame.

Status is read at `1 - hidIndex`. `0xA1` passes the source's ordinary success check. The vendor retry routine also returns for status `0x02`, without establishing its meaning. This implementation rejects `0x02` as `AMBIGUOUS_STATUS`, rejects every other non-`0xA1` value, and preserves the raw response in the error. It does not copy the vendor's swallowed send errors or automatic replay behavior.

Scalar response echo/correlation is not established by the source checks. Parsers explicitly return `correlation: "not-proven"`. The DPI parser additionally verifies the source's `0x81` response-opcode check. The replay token only correlates offline API calls; it does not prove wire transaction correlation.

## Implemented ordinary fields

Scalar requests use device byte 2, a length field at byte 3, group at byte 4, opcode at byte 5, and the new-layout profile at byte 6. New scalar values start at byte 7; legacy values normally start at byte 6. GET opcodes have bit 7 set. The fixed 64-byte packet length is independent of byte 3.

| Field | Group | SET / GET opcode | Conversion |
| :--- | ---: | :--- | :--- |
| Polling | 1 | `00` / `80` | 500:2, 1000:1, 2000:32, 4000:64, 8000:128 |
| Debounce | 0 | `08` / `88` | Integer milliseconds, 0 through 15 |
| Sleep | 0 | `07` / `87` | Big-endian seconds; UI minutes 1 through 30 |
| LOD | 1 | `08` / `88` | 1 or 2; 0.7 becomes `87` hex |
| Angle Snap | 1 | `04` / `84` | Boolean 0 or 1 |
| Motion Sync | 1 | `09` / `89` | Boolean, Small 8K restriction retained |
| Ripple Control | 1 | `0A` / `8A` | Boolean 0 or 1 |
| Medium 20K FPS | 1 | `13` / `93` | Boolean 0 or 1 |

Polling GET also recognizes source alias 16 as code 1. Sleep disable emits `FFFF`; parsing preserves all three UI-recognized disable values `0000`, `FF00`, and `FFFF`. Unrecognized scalar values retain their integer wire value and raw frame with `known: false`. They are not normalized into a default.

The legacy LOD source writes both bytes 6 and 7 for the two allocated Small LOD values. The offline encoder reproduces those assignments without extending them to undeclared fractional legacy values.

### DPI image and active stage

`getDPIStageInfo(profile, 6)` requests six transport slots. The response contains a count at `8 - hidIndex` and paired big-endian X/Y words from `9 - hidIndex`. A count of six can be parsed with a warning, while write planning is limited to the model's five-stage declaration. Values outside the UI range and distinct stored X/Y words are retained and reported.

`makeAkitsuDpiWriteTemplate` creates the known SET header, copies the six-slot image into the 24-byte source payload region, and returns the entire source response separately. Unmapped response fields stay in `sourceReply`; they are not assumed to have outbound meaning. This preservation policy differs from the vendor helper's zero-fill of inactive payload positions, so the template remains offline-only.

`patchAkitsuDpiWriteTemplate` changes exactly one slot's four bytes, writes equal X and Y values, and leaves every other byte in the supplied outbound template unchanged. It enforces 50-unit increments, model maxima, profile/header consistency, and stage bounds. It never enables independent X/Y writes.

Active-stage GET and SET request encoding is implemented. SET requires an explicit observed count. Changing the stage count is not implemented: the source performs multiple dependent transactions, adjusts the active stage, reads the image, and inserts defaults. No complete transaction or persistence guarantee has been established here.

### Buttons

The physical button set follows the actual UI reader: 1, 2, 3, 4, 5, plus Small-only 35 and 28. Generic helper enum values such as DPI physical code 20 do not expand this set.

Implemented actions are disable, ordinary mouse/scroll action, the literal double-click sequence, and profile/polling/LOD cycling. Unknown actions remain opaque. Keyboard actions, macros, pairing actions and arbitrary type injection are not accepted by the writer.

Button response type and first payload byte follow the UI's offsets `10 - hidIndex` and `12 - hidIndex`. The intervening payload length is independently derived from the request layout and response shift; this specific response field is not hardware-verified. Its bounds are checked, and every parsed result labels the inference. Full device captures or a stronger source check are required before transport integration.

Write planning requires a complete, unique offline baseline for every declared physical control. At least one known single left-click assignment must remain after the planned change. Unknown actions cannot satisfy that guard. No other baseline frame is modified.

### Other read-only pieces

Profile number, ordinary VID/PID words, and six RGB DPI color slots have source-backed request construction and parsing. VID/PID results are declaration candidates only and always return `deviceAdmission: false`. Color bytes do not establish hardware lighting support. Profile changes and color writes are not implemented.

## Offline replay

`AkitsuOfflineReplaySession` has no transport parameter, device handle, or write method. `beginRead` creates a request and a local token; the caller supplies a frame to `acceptReply`. Only one read may be pending. Stale tokens, malformed frames, error statuses, deadline expiration, backwards time, read failure and disconnect are handled explicitly. Terminal failure and disconnect clear the pending read and cannot silently restart it.

No asynchronous timer, service, page, device or background worker is created. A missing offline frame can be ended with `failRead` or `disconnect`; there is no automatic retry.

## Validation and integration boundary

On Node v22.19.0, both directed test suites passed once, 39 tests each. The source suite comprises 7 static provenance/declaration checks, 27 independently derived request vectors, and 5 source-derived parser/template checks. The other suite contains 39 synthetic boundary and replay checks. All dynamic byte inputs are synthetic; hardware coverage remains 0.

The explicit three-file TypeScript check passed with exit code 0. `validation-source-01.json`, `validation-synthetic-01.json`, and `validation-types-01.json` preserve actual commands, times, exit codes, log hashes, and unchanged input hashes. Passed tests were not repeated.

Root should keep this family unregistered until endpoint identity, framing, full GET coverage, response correlation, button response length, safe dependent operations, write/readback equality, and persistent save semantics have separate evidence. No shared registry, UI, runtime, type declaration or dependency was modified.
