# SPEEDLINK R01: DECUS NX offline configuration reader

## Delivered scope

DECUS NX SL-680024-RRBK, Windows package 1.0. The executable name `Gaming Mouse 3.0.exe` does not establish a package version. This delivery implements two file-only views: the six raw shared DPI stage values and the four configured profile names/current raw selection. It has no HID transport, report builder, device matcher, session, ACK decoder or device save operation.

`research/protocols/speedlink-r01-decus-nx-offline.ts` exposes `readDecusNxOfflineConfig(Uint8Array)`. Its output explicitly has `kind: "offline-file"` and unknown physical DPI units. `writeBaselineEligible`, production registration and hardware verification are false. Independent GET, freshness, cache exclusion and persistence remain unproven.

## Sources and exact observations

Frozen manifest: `output/reviews/brand-parallel-20260912/continuations/resume-eight-20260912/requests/speedlink-r01/SOURCES.json`, recorded SHA256 `d6e7560d000ffbc013a741442a721f223bbba609b70e43cfbbd3e9f066800044`.

Original package SHA256: `b4e196eca2e674b9535259b15fa73a447e17007a2fca5d58629dc9a4334038ff`. The original ZIP was not unpacked again in this session. The two fixture files are byte-exact copies of the already extracted settings files, individually checked against the frozen source hashes.

| Input | SHA256 | Evidence used |
| --- | --- | --- |
| `skins/config/config.ini` | `78b5a02f1462f01a2602989e6a838f67b7a13bb101863a45d2d83e8c27e13e8b` | `[Init]`, `[PRODUCTNAME]`, `[ShareData]` |
| `skins/config/configReset.ini` | `020abdc2491c3ee308fc3732e9ea63a79f69f96d47bbfcba41263db981df3f65` | Independent reset-file marker and identical shared DPI values |
| `skins/1_INI_EN/skin_main.ini` | `3f1da7eec1cfa002c0b83237bb82e5993c6d63542041d4f9c03beebd5c85ae7c` | Profile UI labels, Apply, import/export/reset and function labels |
| `skins/1_INI_EN/skin_keyset.ini` | `59dbaf8f38f99c038db965b951cb03b778dde54915a7ab9db4d5c658727df5f2` | Key-entry UI only; no report encoding inferred |

All paths above are relative to the DECUS `app` directory in the acquisition tree. `pro/speedlink-r01/decus-config-evidence.json` stores full source paths, checked hashes, encoding used only for the evidence view, and numbered source lines. The original bytes remain untouched.

The configured profile names are Office, Game I, Game II and Game III. `skin_main.ini` also contains the label Media for the fourth profile. These are recorded separately. The extra `[Config4]` section is preserved; it does not create a fifth active profile name when `ConfigNum=4`.

Both settings files have `[ShareData]` values `DPI_SET0..5 = 5,10,13,15,16,22`, `DPI_LEVEL=1`, and six enable fields equal to 1. The stale `[Config0]` DPI fields remain separate. No conversion from those raw indices to DPI units is implemented. The original configuration marker is `Speedlink DECUS NX`; the reset marker is `DECUS NX`. Neither is a hardware identity predicate.

## Native evidence and stopped boundary

`Gaming Mouse 3.0.exe`, SHA256 `e4a2b1ea731859d982f11732d549581d6ca6ba12e9c2fd071572c0e4b81522a7`, was parsed as PE data only. The completed `decus-survey.json`, `decus-xrefs-entry.json` and `decus-xrefs-hid.json` retain imports, string addresses and candidate instruction references. They do not establish complete functions or transport semantics.

Examples already recorded before the stop:

* `0x41bcd7` references `DPI_LEVEL`, followed by `ShareData` and `GetPrivateProfileStringW` at `0x41bce1`.
* `0x43b771` references `CurConfig` before `GetPrivateProfileStringW` at `0x43b77b`. Other references reach `WritePrivateProfileStringW`, a local file operation.
* Import thunks at `0x5bdfc4` and `0x5bdfca` reach GetFeature and SetFeature. Candidate call sites reference the same global buffer at `0x659488`.

The subsequent bounded DECUS function-range inspection was blocked by the tool safety check. `BLOCKED_ACTIONS.json` preserves the exact command, ranges and original return. The expected output files were observed absent. No retry, alternate tool, replacement session or reconstruction of those ranges was performed. Further DECUS PE inspection was stopped conservatively.

Consequently the VID/PID and collection filters, report ID/length/commands, parameter encoding, native error checks, device ACK, independent GET behavior, freshness and device save semantics remain unknown or unproven. A GetFeature import alone is insufficient evidence of independent device state.

## Reader behavior and verification

The reader handles only ASCII field syntax while retaining the original non-ASCII bytes. It keeps unknown sections and values, rejects case-insensitive duplicate sections/keys and missing required fields, and rejects malformed or unsafe numeric values. It supports the observed four-name/six-stage schema. The 65,536-byte cap and safe-integer checks are reader safeguards, with no claim about device limits. Unrecognized raw stage/enable values remain raw values.

The P2 section-isolation correction treats every line starting with `[` after space/tab indentation as a section candidate. Names may contain punctuation and spaces, including `Future.Settings`, and retain their byte-level spelling. Names must be nonempty and not whitespace-only; brackets, ASCII control bytes and DEL are rejected inside a name. A valid closing bracket may be followed only by space/tab padding and an existing `//`, `;` or `#` comment. Malformed candidates throw `DecusNxParseError` with code `invalid-section` and a line number, before any following assignment can inherit the previous scope. Known key syntax and case-insensitive duplicate checks are unchanged.

Unknown-section assignments are recorded under that section in `entries` and `copyRawValue`; `copySourceBytes` preserves the complete input. A dotted unknown section cannot supply missing `ShareData` DPI fields, overwrite existing values or cause cross-section false duplicates. This is a parser safeguard, not a claim about additional vendor configuration features.

The input is copied with `Uint8Array.from`, including when the caller supplies a Node Buffer. Returned source/value copies cannot mutate the stored snapshot. This ownership property is unrelated to hardware freshness.

Current correction command: `node research/tests/helpers/speedlink-r01-validate.mjs decus 02`.

Actual result: exit 0, 24 tests passed, no failures/cancellations/skips, and 0 directed TypeScript diagnostics. Six new regression tests use in-memory copies of the unchanged fixtures to cover dotted section isolation, missing-field non-completion, immediate scope termination, punctuation/comments/raw preservation, malformed-heading rejection and genuine duplicate detection. The checker uses actual `tsconfig.json` compiler options with a single root source file, ES2017/ESNext/bundler, no emission and no incremental file. It does not enable `allowImportingTsExtensions`. Tests run with isolation `none` and concurrency 1 in the same process. Source, test, helper, fixture and config SHA256 values, exact argv, stdout/stderr and counts are recorded in `decus-validation-02.json` and sibling logs.

The original `decus-validation-01` result (18 passed) and all its logs remain unchanged as historical evidence, superseded for the current DECUS files. This correction executed DECUS only. VELOX's 25 passing tests are reused from its unchanged `01` record, with no rerun; the current selected total is 24 + 25 = 49, excluding the historical DECUS 18.

The tests validate file parsing and byte ownership using frozen fixture bytes and independent literal expectations. They provide no transport simulation or hardware evidence. No production registry, UI, runtime, catalog, dependency or shared configuration was modified.
