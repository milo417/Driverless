# Teevolution ControlHub experimental configuration stage

Status: source-derived, injected-port implementation; unregistered and not hardware validated. This document covers the completed Fantech / Teevolution lane stage, not all Teevolution mice. The delivery root is `output/reviews/oem-expansion-20260912/pro/fantech-teevolution/`; evidence paths below are relative to it unless stated otherwise.

## Source and model boundaries

The original acquisition manifests are `output/reviews/oem-expansion-20260912/teevolution/SOURCES.json` and its adjacent `HANDOFF.md`. The retained `SOURCE_VERIFICATION.json` checked both assigned manifests and 392 exact local paths before the interruption, with zero recorded mismatches. That number includes different material classes and retained invalid responses; it is not a hardware count. Recovery reused the completed verification instead of re-extracting or rehashing vendor originals.

`TEEVO_MAP_DERIVATION.json` links the saved public source map, SHA-256 `37b7917821d6f86cfd88b025f48397f10a7ce4d1fe6da11505a205f1cd301a7d`, to the already extracted sources. Source index 7, `teevolution-map/7-HIDHandle.js.txt`, has SHA-256 `41f789c208366108f172ea072782f93baca116526bb2cd50589e09c53fd00233`. Its lines 254–298 define the mouse memory addresses. No vendor JavaScript was evaluated.

The BK/WH desktop package is labeled 1.0.0.43 and has CID 14, MIDs 2 and 3. The GN/OR package is labeled 1.1.0.43 and contains MIDs 2, 3, 5 and 6. Its internal `Config.ini` still says `Version=1.0.0.43`; the two version namespaces remain separate. Both extracted application binaries have SHA-256 `48e7db906fa30b99a828febe502f6bf0be16be3852d67cb78a6c0f43bf759bfd`. See `NATIVE_COMPONENT_COMPARISON.json`, `teevolution-terra-0-Config.ini.txt:4-10,28-44,68-81` and `teevolution-terra-1-Config.ini.txt:4-10,28-44,105-118,142-155`.

Both Terra profiles record vendor ID `0x3554`, candidate wired product IDs `0xf5bb/0xf522`, candidate receiver IDs `0xf520/0xf523`, sensor 3950, and the source DPI ceiling 42000. These are source identities accepted by an explicitly injected experimental port. No real endpoint or connection is admitted. Firmware bytes are retained verbatim in the snapshot. A caller's `declaredBatch` is only an annotation and does not establish firmware compatibility. The official Batch 1 V2.17/V2.18 and Batch 2 V2.18/V2.19/V2.21 packages remain separate identity-only evidence. A package color does not establish a firmware batch or a unique MID-to-color mapping.

ARIA remains an older native family with a different `OemDrv.exe`. HELIOS II PRO 1.0.0.4 also remains excluded: its CID/MID and endpoint are different, and its embedded HID DLL hashes differ from Terra. RapidSync 8K manual and pairing-package availability provide component clues only. No configuration driver is claimed for these entries.

## Implemented ordinary configuration boundary

`lib/protocols/teevolution-controlhub-codec.ts` describes a 16-byte report body under report ID 8. The request checksum includes the report ID and totals `0x55` modulo 256. Only identity, online, battery, current-profile identity, firmware identity, and bounded configuration-memory commands are exposed. Configuration chunks are at most ten bytes. Response validation checks report ID, exact body length, command, device status, and memory address/length. At the time of this original stage, an input-checksum or nonce-echo contract had not been established. The [2026-10-21 original-native review](teevolution-info-admission-20261021.md) subsequently proved the input checksum, including report ID 8; the codec now enforces it. A nonce-echo/correlation contract remains unresolved, and this injected implementation remains unregistered.

The implemented snapshot extent is `0x0000..0x1aff`, containing the base configuration, 16 shortcut records and 16 macro records. This extent is a source-derived experimental choice. The saved desktop `native-read-all.asm.txt:1-6` reads the base `0xc0` bytes; full-range access and timing have not been measured on hardware. The newer 3955 and virtual-center regions starting at `0x1b00` remain excluded.

The codec decodes eight DPI/color storage slots and sixteen binding/shortcut/macro storage slots. Storage capacity does not establish the number of physical buttons or all model UI options. The desktop INIs record `DPIMaxGrade=4`; the precise model-facing activation limit must be resolved before runtime admission. The experimental codec's larger storage range must not be advertised as an eight-stage product capability.

| Group | Implemented representation | Remaining boundary |
| --- | --- | --- |
| DPI | Independent X/Y values, checksum, source-specific 50/100-step ranges, current stage and count | Activation/UI constraints and firmware behavior need admission evidence |
| Polling rate | Explicit rate-code mapping and connection-type ceilings | Type 0/1/2/3/4/5 ceilings of 1000/4000/1000/8000/2000/8000 are source limits, not measured endpoint capabilities |
| Sensor settings | LOD, motion sync, angle snap, ripple, sensor mode | Model/UI availability stays unverified; sensor mode also requires a permitted connection and at most 1000 Hz |
| Timing/effects | Raw debounce, sleep, performance-time, DPI-effect brightness/speed codes and enable flags | Raw codes are not silently labeled milliseconds, seconds or percent |
| Bindings | Known four-byte records and explicit parameters | Unknown baseline types and unresolved DPI-lock type 10 remain opaque and unwritable |
| Shortcuts | Checksummed press/reverse-release sequences; preserved trailing bytes | Session writes allow at most three keys based on the saved desktop encoder; codec storage capacity alone is not admission |
| Macros | UTF-8 name of 1–30 bytes; up to 70 events; explicit byte order and checksum | Existing invalid/unknown records are not normalized; no reset/delete or whole-bank replacement |
| Status | Identity, online state and raw battery reply fields | No product-specific voltage conversion, Bluetooth or receiver-lighting claim |

Unedited data is copied from the actual baseline, including unknown fields, macro/name padding, unused slots, and receiver/profile identity. Decorative lighting, receiver RGB, virtual-center functions, newer sensors, pairing, firmware updates, factory reset, identity rewriting and memory outside the selected configuration extent have no session operation.

## Session and failure semantics

`lib/protocols/teevolution-controlhub-session.ts` only accepts an injected `ControlhubPort`. It imports no real HID API and has no registry entry. `quiesce()` must settle abandoned exchanges and discard late reports. The session verifies the frozen descriptor before and after each exchange and keeps the operation busy until the final result is published.

A snapshot requires two matching full reads, bracketed by repeated model, connection, firmware, current-profile and radio-address checks. An edit uses a private immutable-by-copy baseline, requires the actual current snapshot reference, and rereads fresh full state before any write. Each chunk then has an immediate read precondition, a write, an independent readback, and another identity check. Successful ACK or request-value echo alone never completes a mutation. A final pair of full reads must match the entire intended image, including untouched bytes.

On timeout, cancellation, malformed response, identity change, non-persistent ACK, partial write or unrelated-byte drift, the cache becomes stale and the receipt records attempted and independently verified chunks. There is no automatic write retry, rollback, reset or blind repair. A new explicit read is required before further edits. Checks do not create a hardware transaction or prevent an external application changing the device between checks. A future real transport must also prove response correlation; the current injected-port contract is not evidence of that property on USB.

Recovery fixed final-response descriptor changes, cancellation during final decoding reopening a closed session, premature ready-state exposure, and attempted replacement of an opaque DPI-lock binding. The deterministic tests inject these cases through the local simulator without device access.

## Validation and integration

`validation-01` retains the original TypeScript narrowing error and simulator syntax failure. `validation-02` retains its 44-test pass on older input hashes. Three later files had changed before conversation recovery; that older pass does not validate them. `RESUME_BASELINE.json` records the recovered hashes. `validation-03/RESULT.json` records the final explicit three-file TypeScript check and 52 passing synthetic tests, both exit code 0, with all eight declared inputs unchanged during the run.

No browser, unified UI, real HID, operating-system native driver, package installation, firmware, pairing or persistence-across-power-cycle test was performed. See `INTEGRATION_REQUESTS.md` before adding runtime wiring. The next Teevolution task must be independent of the Fantech task and should resolve exact Terra firmware/connection admission plus the missing valid TeevoLink configuration metadata. This document does not authorize any previously stopped target.
