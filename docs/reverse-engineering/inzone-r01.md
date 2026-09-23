# Sony INZONE R01: Mouse-A ordinary configuration

## Status and source boundary

This work adds standalone offline codecs and an unregistered experimental session. There is no production registry entry, browser/native HID adapter, UI integration, physical-device validation, or persistence guarantee. FNATIC Edition is part of this Mouse-A family.

The fixed source manifest is `output/reviews/brand-parallel-20260912/two-hour-195816/requests/inzone-r01/SOURCES.json`, SHA256 `267ca6cfecd63acbae05c5841136a1bdb2040be869718bbfa6a20c771fc41b04`. All nine listed local objects matched size and SHA256. Configuration version `1.2.1.0` comes from the saved web `config.json`; firmware versions are separate fields.

Web protocol evidence is `main.b792e1a8.js`, SHA256 `08a7f4f6e49b3cc3179ad3d096ae51b4c01c134d5aaa14836ca3197ef8116e86`. Exact source text, UTF-8 byte ranges, UTF-16 code-unit ranges and Python character ranges are retained in `output/reviews/brand-parallel-20260912/pro/inzone-r01/SOURCE_EVIDENCE.json`. References below use that file's snippet IDs. Vendor JavaScript was never evaluated.

## Identity and transport evidence

`mouse-constants`, `class-Al`, `fnatic-label` and `interface-predicate` identify Sony VID `0x054c`, USB PID `0x0fae`, receiver PID `0x0faf`, four profiles numbered 1 through 4, and SKU 1 rendered as the FNATIC model. The `GM1.0`/`GM1.1` discriminator is derived from SKU and is not an observed firmware version.

`class-Kr`, `class-Hr`, `class-eo`, `class-zo` and `class-El` show WebHID Output Report ID 0 with a 64-byte body. The first four bytes are command, index, packet and declared length. Packet bits 4 through 7 select profile, bits 0 through 3 select the part. The source enumerator tests one collection with one input and one output report. This predicate does not supply a real descriptor, usage page or interface binding.

Ordinary commands are GET `0xa0`, SET `0x20` and notification `0x99`. ACK data is `ec ac` with declared length 2. Device failure is `ec fa XX` with declared length 3. Codes 0 through 4 are command/key/index/length/data errors; an unknown error code retains its numeric value and raw report. `inspectReport` preserves the entire report, including unclassified trailing bytes. Typed operations reject malformed lengths, unsupported enums and mismatched request headers.

## Settings and profiles

| Operation | Index | Payload or result |
| --- | --- | --- |
| GET device information | `00` | 18 bytes: PID, VID, three raw 4-byte firmware fields, current profile, SKU |
| GET enable mask | `01` | 1 byte, bits 0 through 3 |
| GET profile name | `02` | Header plus counted four-byte UTF-8 slots |
| GET wireless/battery/charge | `03`, `04`, `09` | Separate one-byte enums |
| GET settings | `05` | 10-byte settings image |
| GET bindings/types/defaults | `06`, `07`, `08` | 15, 5, 15 bytes |
| SET profile/select mask | `00`, `01` | Global packet, one-byte value |
| SET LOD/LED/snap/DPI/motion/buttons/rate | `03`, `05`, `06`, `07`, `08`, `09`, `10` | Profile-selected single-setting preview |
| SET save | `50` | Optional settings/types/bindings blocks, parts 0/1/2 |

`class-Ul`, `class-Gl`, `class-tc`, `class-sc`, `class-Ec` and `led-validation` define the settings image:

| Byte | Meaning |
| --- | --- |
| 0 | Polling code 0/1/2/3/4 means 500/1000/2000/4000/8000 Hz |
| 1 | Sensor snap, 0 or 1 |
| 2 | LOD short/middle/long, 0/1/2 |
| 3, 4 | Little-endian DPI code: `DPI = (code + 1) * 50` |
| 5 | Motion sync, 0 or 1 |
| 6 | LED alpha/brightness, integer 0 through 100 |
| 7, 8, 9 | RGB, integer bytes |

DPI is 100 through 30000, in increments of 50. For example, 800 DPI is code `0x000f`, 1600 is `0x001f`, and 30000 is `0x0257`. These byte expectations are derived independently in fixtures. The source contains one DPI setting per profile; a separate variable-length DPI stage list has not been established. `wired-polling-help` states that higher selected polling rates fall back to 1000 Hz when wired. Selected configuration rate must not be presented as measured USB throughput.

`preview-save-ui` distinguishes immediate setters from an explicit save action. The experimental session reads identity, current profile, enable mask and a complete settings image; sends individual preview setters with strict ACKs; then issues an independent GET and compares all ten settings bytes. It returns `persistence: "unverified"`. No experimental save method is provided. Offline save encoding does not establish atomicity, durability or power-cycle behavior.

## Buttons and names

`class-zl`, `class-Yl`, `class-ql`, `class-$l`, `class-nc` and `class-ic` establish five buttons, type values off `0`, redefined `64`, default `255`, and three-byte binding packages. Packages are mouse `0`, keyboard `1`, media `2`, empty `255`. Keyboard data includes an eight-bit modifier mask. Unknown package types are rejected by typed parsing; raw envelopes remain available. Unedited mouse-package reserved bytes and empty-package values survive full-block patching. The primary-click helper checks effective default/redefined mappings, but button writing remains offline.

`class-jo`, `class-Wo`, `class-Do`, `class-Uo`, `class-Po` and `class-Wc` establish name header part 0, at most 64 UTF-16 units, and 15 four-byte UTF-8 slots per continuation part. The continuation's declared length counts slots, not physical payload bytes. The codec supports lossless BMP names and the empty name; it rejects NUL, BOM and surrogate/astral inputs rather than reproduce the source's lossy behavior. Missing, duplicate, misordered and malformed packets fail closed. Reports retain original slot padding.

## Experimental session safeguards and limits

The transport is dependency-injected and has no supplied WebHID/native implementation. Explicit experimental mode is required; preview writes are opt-in. Whole operations are serialized. Response correlation checks command, index, profile and part. Send completion and response completion are both required, including when a response arrives synchronously before an asynchronous send failure.

Timeout, send failure, physical disconnect, receiver-disconnected notification, device error, malformed relevant response or readback mismatch faults the session, aborts the pending request, rejects queued work and removes listeners. There is no automatic retry, save, rollback or replay. Default pacing and timeout are 40 ms and 1000 ms, derived from the web source. A real report-ID/interface filter and disconnect source remain the responsibility of a future adapter.

The protocol has no demonstrated transaction sequence number. Exact-header duplicate freshness and profile changes concurrent with a transaction still require device captures. Strict byte comparison can conservatively fail if a device normalizes fields; no speculative normalization is implemented. No synthetic test proves the actual mouse accepts a command.

## Desktop Hub 1.0.19.0

The original installer SHA256 is `8cb73e7524281905ec3e5f52679bb757557ee069571ec8c68ceff89d0edd2540`. The initial acquisition could only list its PE wrapper and unsupported Packman overlay. This lane additionally parsed the two-entry uncompressed Packman table, verified exact boundaries and extracted the inner setup and settings as inert data. The settings' execution sections were not followed.

The provenance chain in `native-static/` is:

`NATIVE_STATIC.json` -> `PACKMAN_EXTRACTION.json` -> `CAB_INVENTORY.json` -> `MOUSE_COMPONENT_EXTRACTION.json` -> `MOUSE_METHOD_BODIES.json` -> `NATIVE_MOUSE_PROOFS.json`.

The inner setup SHA256 is `43544ab1c9af7175b5a76cefe849fecf0e898c4cd3cc83653828f39e0ebe2c0d`. Its MSI resource contains `Data1.cab`, SHA256 `f5e69a93767e3579e2972d55ff7d7247e9e0ef6d8101974d5e669f7fc3d44078`. Only the application DLL, dependency manifest and runtime configuration were selected from the CAB for mouse analysis. No MSI action or database API was executed.

`inzonehub.dll`, SHA256 `77082a578f25b2ef6722e256fd7f53de0d69678a8c852a7aaf4e8f569c542a5f`, is a .NET 8 application containing `PCWidget.Communication.MouseCommunication` and nested `MouseParam` types. Mono's type listing succeeded; its method dump aborted on unresolved .NET 8/WPF dependencies. The abort is preserved. A bounded raw metadata reader corroborated all 1577 type/method-list boundaries against the successful type table and extracted selected mouse IL bodies without loading the assembly.

Seven explicit static proofs match nine original DLL byte ranges: the encode/decode DPI formula, combined command `0x5020`, GET device-information length 18, four-byte header construction, maximum save part 2 and three-way save dispatch. Seven separate native-evidence tests corroborate the existing offline codec. These establish selected payload agreement, not full desktop transport parity. Mouse wired/receiver usage-page field names are indexed in `USAGE_FIELD_REFERENCES.json`; their values and native routing were not resolved in this batch.

## Verification

The web/offline/experimental suite ran once: 50 tests passed, exit 0. The added native-evidence suite ran separately: 7 tests passed, exit 0. Both have zero failures, cancellations, skips or todos. Commands and input/output hashes are in `validation/tests-01.json` and `validation/native-tests-01.json`.

Scoped TypeScript initially exited 2 on `NameImage | undefined` inference. Adding the explicit `NameImage` generic fixed the issue; `validation/types-02.json` records exit 0. `validation/TYPE_ONLY_EQUIVALENCE.json` proves all three emitted modules are byte-identical to the passing 50-test run, so that unchanged suite was not repeated. Native analysis did not alter protocol code.

Reproduce only the affected checks:

```text
python3 research/tests/helpers/inzone-r01-validate.py tests
python3 research/tests/helpers/inzone-r01-validate.py native-tests
python3 research/tests/helpers/inzone-r01-validate.py types
```

Real HID, browser UI, actual-device GET/readback and reboot persistence remain untested. Acquisition requests and integration constraints are in the lane handoff directory.
