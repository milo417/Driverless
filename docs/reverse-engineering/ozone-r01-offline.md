# Ozone r01: source-backed offline configuration work

Session: `wc_sess_70d5a2218a284390b4a3292403f6a3ab`.

This delivery covers Neon X40 1.0.3, its two frozen configuration variants, and Exon X90 1.0.4. The code is `research/protocols/ozone-r01-offline.ts`. It has no transport, device access, experiment session, production registration, or persistence claim. Every decoded record remains `writeBaselineEligible=false`, with freshness and cache exclusion unproven.

## Evidence and provenance

The frozen request `SOURCES.json` is 107434 bytes, SHA256 `a3b31c8a9c6ecdf5f0581c688c81590fe8869639a868efbde27c600cc665b9b3`. The archived acquisition date is 2026-09-12T21:22:14.069481+00:00. The source snapshot and the selected application/configuration bytes were checked during actual analysis. ZIP completeness, CRC results, and unexamined duplicate file hashes remain inherited acquisition evidence. No packages were downloaded, installed, or executed in this session.

`output/reviews/brand-parallel-20260912/pro/ozone-r01/SOURCE_EVIDENCE.json` contains original source paths, hashes, imports, exports, 27 bounded instruction ranges with file offsets and bytes, four virtual-table slices, UI text citations, and three exact configuration specimens. `NEON_UI_SUPPLEMENT.json` records the three-mode UI selection path. `SOURCE_MAP.json` connects claims to these ranges. The native instruction indexes were produced by static PE parsing and x86 disassembly; this is not hardware observation.

Source identities:

| Source | SHA256 |
| --- | --- |
| Neon OemDrv.exe | `8aae20279d72c337f816bd48e51ae2bda5bca5e8ba2fd5513d278a363883a0d5` |
| Exon OemDrv.exe | `345cb4e3358ceab12f58efad9199f5b3dba833ee2e8d1e3e11b7e2a23508a895` |
| Shared Lowerdev.dll | `f565b735a294bcf647efbb82566b8d3257c0539177495406cb2150a7295fe13f` |

All native addresses below are preferred-image virtual addresses. The executable image base is `0x00400000`; the DLL image base is `0x10000000`. File offsets are available in the evidence JSON.

## Configuration variants and identity boundaries

| Variant | Configured VID:PID | Sensor token | Software selector | Config SHA256 |
| --- | --- | --- | --- | --- |
| Neon base | `1222:2018` | `3330` | `MsFw=7` | `e2aadb0b19963a2b21341085db4e490408643db9dacf080a517be2d30335613a` |
| Neon -0814 | `258A:1007` | `3330` | `MsFw=7` | `0bde43157110aafa7c7a17ef6b3b05c53f5b48b91bfe9b63d78272fb99bea613` |
| Exon -1808 | `258A:0028` | `3360` | `MsFw=0x002` | `80d12e654e44a510b8dffa88bf2bff36ea7f215160d7daa63101b385e0f3bbd2` |

Neon Cfg.ini lines 40 and 41 change VID/PID between variants. Lines 69 to 72 change the fourth fields of K5 to K8 from `6,5,8,7` to `8,7,6,5`. These are the only six different lines. A common main-program hash allows one program analysis while retaining both mappings.

Exon Cfg.ini lines 41 to 43 independently identify VID, PID and sensor. Its native discovery function additionally probes PID `0x1007` before `0x0028` and compares the four configured PSD bytes `49 4D 30 33` with a separate native query result. That probe alias does not qualify Neon -0814 as Exon. The offline module does not implement automatic device matching. The Cfg.ini `MsFw` value is treated as a software family selector; no device firmware version is inferred from its name.

The configuration parser retains original text, all entries and opaque values. It exposes source DPI defaults/choices and key tuples without creating DPI or button HID encoders. Exon K9_1 contains third integer `0x950`; preserving it as an integer avoids inventing a four-byte report. `MDNUM`, `DM`, and `ProfileNum` are not combined into an inferred hardware profile capacity. The parser's duplicate-key, numeric-width, syntax and 65536-character guards are conservative offline validation rules, not claims about the vendor parser's entire accepted language.

## Shared Lowerdev.dll result for root to forward to Hama

Ozone is the sole analysis owner for the exact 57856-byte DLL hash above. Only the frozen Neon base DLL was used for this analysis. Exon and Hama may reuse the resulting low-level facts for the same hash; they still require their own application call sites, configuration identity and report evidence.

`SetFeature` at `0x100014F0` passes the caller's handle, buffer pointer and length through `0x10001642` to `HidD_SetFeature`, IAT `0x1000B020`. `GetFeature` at `0x10001510` similarly reaches `0x10001648` and `HidD_GetFeature`, IAT `0x1000B024`. The wrappers return the native API result. They construct no mouse-specific packet, validate no command reply and establish no application ACK or persistence semantics.

`OpenHidDevice` at `0x10001170` enumerates HID interfaces through SetupAPI. The helper at `0x10001280` obtains the interface path, optionally applies a case-insensitive path-substring filter, opens the interface and inspects HID capabilities. Usage-page and usage comparisons are at `0x10001489` to `0x100014A5`. A caller-provided capability predicate is invoked at `0x100014C6` with handle and input/output/feature lengths. Nonmatching handles are closed. No complete universal ABI or callback lifetime contract is exported by the TypeScript module.

The shared result intentionally stops at these transport/enumeration facts. Export names such as GetProductID, GetInputReport and GetProductString do not establish that a particular mouse path uses them. The separate `LOWERDEV_SHARED_EVIDENCE.json` gives reusable offsets, import identities and limits.

## Neon ordinary path: mode and three native polling tokens

The source chain is:

`Cfg.ini [MS]` -> reader `0x45C530`, configured VID/PID globals `0x5FC318/0x5FC31A` -> `MsFw` reader `0x45EC94` -> construction `0x4481D0` -> driver vtable `0x5BE0EC` -> UI virtual call `0x428B04` -> mode updater `0x40C4C0` -> feature sender `0x40C260` -> dynamically loaded DLL SetFeature.

The UI supplementary range `0x428990` visits three mode controls and stores the selection at source profile offset `0x5F9C`. The string at `0x5BFAB8` labels the operation `SwitchMode`. Neon text.xml lines 110 and 111 label the polling-rate controls. The normal updater reads its three rate tokens from the source profile's rate fields; no restore/reset branch is implemented here.

The driver enumerates usage page `0xFF00`, usage `1`. The mode-interface capability predicate at `0x40BB90` requires FeatureReportByteLength `9`, based on an eight-byte payload initialized at construction. This is distinct from the driver's other interfaces and report paths.

All frames in the module include the report ID:

| Full report offset | Meaning established by ordinary caller |
| --- | --- |
| 0 | Report ID `8` |
| 1 | Mode index plus one; offline supported indices `0,1,2` |
| 2, 3, 4 | Three native polling-token encodings |
| 5, 6, 7, 8 | Preserved from supplied specimen; not decoded by this implementation |

The native caller encodes the literal tokens `0x125`, `0x250`, `0x500`, `0x1000` as `1,2,3,4`. The API deliberately uses these native tokens. Decimal frequency conversion is not exposed without tracing the complete numeric display conversion. Unknown decoder codes remain raw with a null decoded token; the encoder rejects unsupported tokens rather than emitting the native fall-through code zero.

`createNeonModeGetSeed()` produces `08 00 00 00 00 00 00 00 00`. The independent native GET path `0x40C420` calls the GetFeature wrapper through `0x40C330`, without requiring a preceding selector SET. It copies the eight returned bytes after the report ID. A native read-before-write path is present, but OS/device cache exclusion and hardware freshness have not been demonstrated.

`patchNeonModeReport()` patches an offline specimen, never an authorized live baseline. The native ordinary setter first reads the mode report and then updates the first four payload bytes. Its final native SET checks transport success only. There is no demonstrated post-SET independent state read or nonvolatile-save guarantee. The native retries on transport failure were not copied into this module.

Example constructed test specimen and result:

```
input:  08 02 01 02 03 7D 80 A5 FF
patch:  modeIndex=0; nativePollingTokens=[0x1000,0x500,0x125]
result: 08 01 04 03 01 7D 80 A5 FF
```

These are source-derived synthetic bytes, not a captured device exchange.

## Exon ordinary path: mode command

The independent chain is:

`Cfg.ini [MS]/[OPT]` -> readers `0x46A740` and `0x46D1F4` -> construction `0x4544E0` and `0x4124B0` -> driver vtable `0x5D0A1C` -> mode-control calls at `0x459EC4`, `0x459F21`, `0x459F8C` -> UI mode method `0x45ADF0` -> virtual setter call `0x45AE3E` -> mode setter `0x4131D0` -> command sender `0x412D90` -> the same exact DLL wrapper.

`EXON_UI_CALLERS.json` records three mode-control paths passing literal indices 0, 1 and 2 and write flag 1 to `0x45ADF0`. The method updates the UI selection and invokes driver vtable offset `0x1C` when its write flag is nonzero and the mode changes. The source getter accepts wire mode values 1, 2 and 3. GUI `ProfileNum=1` remains separately recorded configuration metadata; the code does not infer which controls are visible under every configuration or claim physically verified profile capacity.
+
+The two apply-related flags are distinct. Cfg.ini line 52 sets `ApplyMode=0`, read into `0x621F18` at `0x46A9DF`; it disables the apply-tail SET branch at `0x4165D1`. Line 53 sets `SyncModeAfterApply=1`, read into `0x621F1C` at `0x46A9F0`; this gates a separate post-apply mode GET at `0x45A2CD` when the surrounding apply-state condition is 1. The returned mode is range-checked before updating UI state. `EXON_UI_SUPPLEMENT.json` records both mappings and the read/switch paths. This distinction corrects a preliminary association of the sync flag with the apply-tail setter.

The command interface is usage page `0xFF00`, usage `1`, FeatureReportByteLength `6`, checked at `0x412620`. The separately enumerated data interface requires `0x208` bytes; it is not implemented by this delivery. Shared DLL membership does not make these layouts compatible with Neon's nine-byte mode frame.

| Full report offset | Query | Mode SET | Native GET result interpretation |
| --- | --- | --- | --- |
| 0 | `5` | `5` | Expected ID `5` enforced by offline decoder |
| 1 | Command `2` | Command `2` | Retained as observed command; correlation unproven |
| 2 | `0` | Mode index plus one | `1,2,3` are native valid values |
| 3 to 5 | `0,0,0` | `0,0,0` | Opaque, preserved |

`createExonModeQuery()` constructs `05 02 00 00 00 00`. `createExonModeGetSeed()` constructs a separate GET buffer `05 00 00 00 00 00`. In the source mode getter `0x413160`, the selector command is sent, the configured delay is observed, and a separate GetFeature call is issued through `0x412E60`. The getter checks the returned mode field against 1, 2 and 3 and uses `0xFF` as its native invalid/failure sentinel. The source does not establish response-opcode matching, late-response rejection or freshness. The offline decoder preserves unknown opcodes and invalid mode bytes, with no claim that they are correlated state.

`encodeExonModeSet(2)` produces `05 02 03 00 00 00`. The setter itself uses only the native transport return and performs no post-write mode GET or application-ACK verification. A separate UI post-apply GET exists as described above; it does not establish transport correlation, cache exclusion or persisted state, and it is not a mandatory confirmation inside the mode setter. The TypeScript module implements no delays, retries, asynchronous exchange or transport session.

## Validation and deliberately unimplemented work

The directed suite executed once: 35 tests passed, 0 failed, 0 skipped, 0 cancelled. Nine tests use fixed archived configuration or instruction-byte evidence. Twenty-six use independent expected synthetic bytes and malformed-input cases. No test is a hardware capture or hardware validation. Specimen decoders copy caller storage immediately, return frozen metadata, and return new copies from `copyReport()`. Caller mutation, returned-copy mutation, buffer subviews, unknown values, malformed lengths, report IDs, numeric overflow, invalid enums and sparse arrays are covered.

The code and tests were unchanged after the successful run. The exact process command was:

```
node --experimental-strip-types research/tests/helpers/ozone-r01-validate.mjs test
```

Directed TypeScript validation also exited 0:

```
node research/tests/helpers/ozone-r01-validate.mjs types
```

The helper invokes the installed TypeScript 5.9.3 CLI in the same process with `--project output/reviews/brand-parallel-20260912/pro/ozone-r01/tsconfig.directed.json`. This config extends the shared project settings and selects only the brand module. It preserves ES2017, esnext modules and bundler resolution, disables incremental output and adds no allowImportingTsExtensions flag. Node v22.19.0 executes the tests in one process. `validation/test.json` and `validation/types.json` contain actual commands, exit codes, input hashes and stdout/stderr hashes; the corresponding logs are retained.

The helper and module have since moved under `research/`, and the commands above name the new paths. The retained `tsconfig.directed.json` still selects `lib/protocols/ozone-r01-offline.ts`, so the `types` mode fails until that config names `research/protocols/ozone-r01-offline.ts`. `npm run check:types:research` type-checks the module today.

Unimplemented device operations include DPI writes, complete general-profile parsing, button remapping reports, lighting, macros, firmware, pairing and restore/reset. Configuration metadata alone does not support those encoders. Application/device error enumerations, state freshness, cache exclusion, persisted-save semantics and connected hardware qualification remain unknown. The separately observed Exon post-apply GET is recorded as a source call path, with no hardware freshness or persistence promotion. macOS settings and an actual web configurator were not obtained in the bounded archived acquisition; their existence and dependency closure remain unconfirmed. No runtime or production integration is authorized by the offline result.
