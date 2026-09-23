# Fnatic R01: CLUTCH Gen1 and FLICK Gen1

## Scope and delivery state

The delivered modules are offline codecs, image parsers, a CPI image editor and an offline callback assembler. They contain no device transport, device registration or UI integration. Both families remain explicitly unregistered. No mouse was accessed and no vendor binary or script was executed.

The reviewed Windows applications are CLUTCH Settings 2.0.0.2 and FLICK Settings 1.0.0.40. The CLUTCH application version does not identify a CLUTCH2 mouse. BOLT, OP2, Sony INZONE and LAMZU MAYA are outside this implementation.

Project: `agent:device-d55e0752ba3c4726:driverless-4accce21`.

Actual workflow session: `wc_sess_42d3edf134e74b61898fd948508be280`.

Evidence directory: `output/reviews/brand-parallel-20260912/pro/fnatic-r01/`, abbreviated `evidence-root` below. All cited addresses are native image virtual addresses, with executable image base `0x400000`. `SOURCE_EVIDENCE.json` records exact source paths, SHA256, file offsets, byte windows and corresponding disassembly files.

## Source identity

The source manifest is `output/reviews/brand-parallel-20260912/two-hour-195816/requests/fnatic-r01/SOURCES.json`, SHA256 `e7ab296b7e79ceef2c82636293bb4a5b0e4a04277347699caae980376c508b62`.

The acquisition team's `STATIC_EXTRACTION.json`, SHA256 `115136a7adedea7b573978cb8f0e0ea8b4e463f20c7d5cbfac568ad4f76e1ecc`, was reused. All 117 extracted files were checked against its recorded sizes and hashes. No installer was unpacked again. See `EXTRACTED_INTEGRITY.json` and `evidence-01.stdout.log`.

| Component | CLUTCH Gen1 | FLICK Gen1 |
| :-- | :-- | :-- |
| Settings version, verified in PE resources | 2.0.0.2 | 1.0.0.40 |
| Settings executable SHA256 | `5cf813b3ed52f10d7389dcb22c984bbe648c03757aad37206be3b2ff3427e6a1` | `452b81d7c20e43485cd60612254c407a40cc3483207570a21fc9b1059891a593` |
| Installer SHA256 | `1c136a1bb2bb8d47c75fce115ac5546bce9a0d459e20a2da04f654f86d91ca4b` | `328d22fe3902c8dbec1560f963f56ae49ae408177a6c94f0ef397bda40d523aa` |
| HidDevice.dll SHA256 | `4c2f7557ac8808a7e794e04ea043998bcd77609835742eb1de42ce3152306c3b` | `b4ffb1f31c7f953344a457609a6e9798825131b8e9acfe5d9351e5316705ec5c` |
| DLL version resource | 1.0.8.28 | No version resource extracted |
| Candidate VID/PID constants | `04d9:a11c` | `04d9:a0f9` |
| Assignment UI labels | 1 through 7, U, D | 1 through 6, U, D |

Version resources are retained in `VERSION_RESOURCES.json`. Both applications are native PE32 programs, with a HID DLL and JSON skin resources. The DLL files have different hashes and must retain separate identities even where relevant code bytes agree.

The candidate IDs come from the arguments preceding `HidDevice_SetCaptureDevice`: CLUTCH `0x430fce` and `0x430fd4`; FLICK `0x4040ee` and `0x4040f4`. The surrounding structure also contains usage-like constants. Its full matching semantics and an actual device descriptor have not been established. These IDs do not create an allowlist.

The desktop path is Windows HID. FLICK also contains a USB-port connection error string at file offset 2120080. No real connection, report descriptor or firmware compatibility range was checked.

## Desktop and web coverage

The saved `basicsettingschilddialog.json`, `buttonassignmentchilddialog.json`, `maindialog.json` and other skin resources were read as data. Their settings include three CPI stages, X/Y controls, three profile selectors, four polling-rate choices, button assignments and color/macro controls. UI presence alone does not establish the corresponding protocol.

Four already-saved HTML records were inspected, including duplicate acquisitions of the legacy download page. Script tags and inline JavaScript were inventoried without execution. The legacy page links the two settings installers, two firmware ZIPs and two manuals. No Gen1 device API was found in the inspected inline JavaScript. External JavaScript bodies were not present in this batch and were not fetched. Browser-based Gen1 configuration remains unverified.

`WEB_AND_COMPONENT_COVERAGE.json` retains this distinction. `WEB_CLASSIFICATION_CORRECTION.json` records removal of two Flickr social links from an initially overbroad FLICK filename match. Those social links have no configuration significance.

The two legacy firmware ZIPs are inventory entries only. Their contents, KBHook.dll and bundled runtime components do not contribute to settings-protocol success claims. No installer, updater, firmware or keyboard hook was run.

## Native control request format

CLUTCH `0x48127c` and FLICK `0x403f7c` initialize the native feature-buffer size to nine bytes. Both corresponding instruction sequences are `c7460809000000`. The SetFeature and GetFeature wrappers pass the buffer and length into Windows HID APIs.

| Byte | Meaning established by the request builders |
| :-- | :-- |
| 0 | Native feature report ID, zero |
| 1 | Opcode |
| 2 | Profile index plus one, where the request takes a profile |
| 3 | CPI stage plus one, polling interval code, or profile-write length |
| 4 through 7 | Zero in new known requests; retained when inspecting existing bytes |
| 8 | `(255 - sum(bytes 0 through 7)) & 255` |

These are Windows native feature-buffer bytes. A future transport must independently establish HID report framing and API payload rules. The offline write plan cannot be passed blindly to a browser transport.

| Operation | Opcode | Additional byte 3 |
| :-- | :-- | :-- |
| Query current profile | `82` | Zero |
| Set current profile | `02` | Zero |
| Query CPI stage | `84` | Zero |
| Set CPI stage | `04` | Stage index plus one |
| Query report rate | `83` | Zero |
| Set report rate | `03` | 125 Hz: 8; 250 Hz: 4; 500 Hz: 2; 1000 Hz: 1 |
| Query profile image | `8c` | Zero |
| Begin profile-image write | `0c` | `80`, hexadecimal for 128 bytes |

The application uses zero-based profile and stage indices internally, converted to wire values 1 through 3. The delivered codec rejects out-of-range and fractional values. It does not copy the native program's silent clamping or unknown-rate fallback.

Example independently derived request bytes:

```text
Query profile image, profile index 0: 00 8c 01 00 00 00 00 00 72
Set CPI stage 1, profile index 2:     00 04 03 02 00 00 00 00 f6
Set 125 Hz, profile index 1:          00 03 02 08 00 00 00 00 f2
Begin profile write, profile index 2:00 0c 03 80 00 00 00 00 70
```

Unknown request opcodes and reserved fields can be inspected and copied without discarding raw bytes. Unknown operations are never executable through these modules because no transport is exposed.

## CPI profile-image layout

Both native profile readers copy 128 bytes into a retained image. In CLUTCH, the preimage-copy routine is `0x43aed0` through `0x43af52`, and the profile printing/copying routine begins at `0x43aa00`. The corresponding FLICK printing/copying routine begins at `0x412820`.

The ordinary CPI write loop changes three X bytes and three Y bytes. CLUTCH uses a profile buffer at `ebp-0x110`, writing X at `ebp+stage-0xbc` and Y at `ebp+stage-0xb4`. FLICK uses a buffer at `ebp-0x114`, writing X at `ebp+stage-0xc0` and Y at `ebp+stage-0xb8`. Both independently give X offset `0x54` and Y offset `0x5c`.

| Item | CLUTCH addresses | FLICK addresses |
| :-- | :-- | :-- |
| Three-stage write loop | `0x43bdc3`, `0x43bdca`, `0x43bdd2` | `0x4139cf`, `0x4139d6`, `0x4139de` |
| CPI slider minimum 1 | `0x459eca` | `0x43997a` |
| CPI slider maximum 100 | `0x45a00d`, `0x45a05b` | `0x439abd`, `0x439b0b` |
| Display multiplies by 50 | `0x45bf01`, `0x45c1a8` | `0x43b961`, `0x43bc06` |

The supported offline CPI interpretation is therefore 50 through 5000 CPI in 50-CPI steps. X and Y may be edited separately. This is a software-layout conclusion; no sensor measurement or hardware acceptance has been performed.

`patchFnaticGen1Cpi` requires a complete existing image and only changes explicitly requested stage/axis bytes. It retains all other bytes, including unknown fields and unknown CPI codes in untouched stages. Invalid edits are rejected without changing the input. Unknown raw CPI codes remain available with null CPI interpretation and diagnostic issues.

Additional diagnostic bytes have labels in the native profile printf: offset 2 `profiles enabled`, offset `0x40` `polling enabled`, offset `0x46` `cpi max stage`, offset `0x47` `led effect`, and offset `0x64` `cpi enabled`. The parser exposes their raw values. Their complete bit meanings and mutation semantics are unverified.

## Profile transfers and response limits

The source's SetProfileData path submits a nine-byte `0c` command, then two 64-byte arguments to `HidDevice_Write`. The delivered plan reproduces that argument partition without submitting it. No wire-level output-report prefix, durable save operation or write-after-read transaction is claimed.

The profile query also involves asynchronous read callbacks. The native callback strips the first byte and copies payload into the pending buffer. A GetFeature call returning true does not independently prove that a complete 128-byte profile arrived.

`FnaticGen1ProfileAssembly` replays already-obtained callback vectors offline. It requires an explicit expected report ID, rejects empty payloads, ID changes and overflow, and produces an image only after 128 payload bytes. Transport failures, disconnects and caller-signaled timeouts terminate the assembly. It has no device I/O, automatic timers or recovery loop.

Byte-count completion cannot detect correctly sized duplicates, reordered chunks or lost data replaced by unrelated payload. The result always states `sequenceVerified: false` and `semanticAckVerified: false`. The arbitrary-fragment test is a bounds test for the offline accumulator, not proof of physical report sizes.

Scalar response inspection is similarly limited. The native CPI/rate paths consume response byte 3 after a successful transport operation. Complete response opcode, checksum, correlation, negative status and error-frame semantics were not established. The inspector rejects invalid lengths, report IDs and field enums but always marks the result `field-only-unverified-response`. Unknown status bytes remain raw. Plausible byte 3 never becomes an acknowledged device write.

## Buttons, colors, profiles and host settings

The key-matrix parser exposes sixteen opaque little-endian 32-bit slots from an exact 128-byte image and preserves the remaining 64-byte tail. The native parser bounds and source bytes are retained. Physical-button order, action enums, macro allocator and write/readback semantics remain incomplete. No remapping encoder is exposed.

Three profile selectors and Backup/Restore controls were found. Profile-image commands and images are supported offline. Export/import serialization, durable save behavior, active-profile response semantics and firmware persistence are incomplete.

Color and angle-snapping controls were recorded, but no complete mutation codec is delivered. Their unknown fields are preserved by CPI editing. Macro recorder and keyboard-hook components remain excluded from protocol success.

Pointer speed, scrolling and double-click controls include host-global settings. The native Windows `SystemParametersInfo` and double-click calls are retained in the CLUTCH `host-os-settings` evidence window. These controls have not been misclassified as proven HID configuration writes.

## API example

```ts
import { fnaticClutchGen1Offline } from '../../research/protocols/fnatic-r01-clutch.ts';

const profile = fnaticClutchGen1Offline.parseProfile(existing128Bytes);
const edited = fnaticClutchGen1Offline.patchCpi(profile.raw, [
  { stageIndex: 1, xCpi: 1500 },
  { stageIndex: 2, yCpi: 5000 },
]);
const request = fnaticClutchGen1Offline.encodeRequest({
  kind: 'query-profile', profileIndex: 0,
});
```

`existing128Bytes` must come from a separately verified complete source. Neither `edited` nor `request` is submitted by these APIs. Use the separate FLICK wrapper for its pinned family identity.

## Validation and remaining gates

`test-01.json` records 77 passing unique tests, exit code 0, with unchanged test inputs. Fixtures contain literal native instruction bytes, eleven independently derived command buffers and a synthetic profile with an independently calculated full edited-image oracle. They contain no device capture.

The first four-file TypeScript check failed with TS2322 in the assembler's return type. Its exact log remains in `typecheck-01.stdout.log`. The return control flow was made explicit, and `test-assembly-02.json` records all 15 affected tests passing. The other 62 tests retain the first run's result because their implementation, test file and fixtures were unchanged. The corrected four-file strict TypeScript check passed with exit code 0 in `typecheck-02.json`.

All command argument vectors, times, exit codes, input hashes and output logs are retained in the evidence directory. No full-project test run, build or shared dependency change occurred.

Before any device registration or live transport, root needs verified per-model HID descriptors and matching rules, complete correlated GET/negative-response semantics, correct output framing, independent post-write reads and persistence evidence where saving is claimed. Button/action and profile export/import extensions need their own complete source derivations. `ACQUISITION_REQUESTS.md` lists the precise missing evidence. These gates remain closed.
