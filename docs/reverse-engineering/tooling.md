# Local driver inspection

`scripts/driver-inspect.mjs` performs repeatable static triage of a downloaded driver, web bundle or installer. It uses Node.js built-ins and never imports, executes, installs or unpacks its input. Its findings help choose the next reverse engineering task. They do not register a supported mouse or authorize HID writes.

## Run

Use Node.js 22.13 or later from the project root:

```sh
node scripts/driver-inspect.mjs /path/to/driver.exe
node scripts/driver-inspect.mjs /path/to/web-driver.js --out /path/to/new-report.json
node scripts/driver-inspect.mjs /path/to/installer.zip --max-bytes 134217728 --max-findings 512
npm run driver:inspect -- /path/to/driver.exe
npm run test:drivers
```

The first command writes JSON to stdout. `--out` creates a new file with owner-only permissions on Unix. Existing files are never overwritten, including the inspected input. The output directory must already exist. Filenames are not emitted in the report. A `.zip` suffix is insufficient to identify an archive; downloaded RAR files retain their RAR classification.

Default input limit: 64 MiB. Explicit limit: 1 through 256 MiB. Default findings limit: 256, configurable from 1 through 2,048. The entire accepted file is hashed even when the findings limit stops further literal scanning. A capped report sets both `findingLimitReached` and `scan.literalScanningTruncated` to true.

Directories, symbolic links, devices and other non-regular files are rejected. Reads use a bounded buffer. A detected size or timestamp change during inspection aborts the report. The CLI returns a nonzero status and a compact JSON error for invalid arguments, missing files, excessive size and output conflicts.

## Evidence returned

| Field | Meaning |
| --- | --- |
| `sha256`, `byteLength` | Identity and size of the exact local bytes inspected. |
| `fileType` | PE, MZ, ELF, ZIP, RAR4, RAR5, 7z, GZIP, CAB, MSI/OLE, or a text heuristic. |
| `fileType.signatures` | Exact magic bytes and their zero-based offsets. |
| `findings` | Allowlisted literals with byte offset, byte length, encoding and evidence category. |
| `hypotheses` | Explicit inferences suggested by reference categories, separate from literal observations. |
| `hardwareVerified`, `writeEnabled` | Always false for a static scan. |

PE classification requires both `MZ` and a valid in-bounds `PE\0\0` signature at the DOS header offset. Only the first 64 KiB is used for signature classification. An MZ file whose PE header is outside that window is left unconfirmed with an explanation. HTML and JavaScript labels disclose their heuristic basis. MSI and generic OLE compound files share a signature, so the result says `msi-or-ole`.

The scanner recognizes ASCII and UTF-16LE, including odd byte alignment. Offsets always refer to original file bytes. Chunk overlaps preserve complete tokens and preceding boundary characters.

Only these evidence classes are emitted:

* USB pairs such as `VID_046D&PID_C084`. The following interface suffix, serial or device path is excluded.
* Separate `vendorId` and `productId` numeric declarations. Values must fit in 16 bits. Two declarations are never automatically paired.
* Fixed Windows HID, HIDAPI, libusb and WebHID API names.
* A short allowlist of protocol, chip and sensor names.
* Fixed Inno Setup and NSIS installer markers, treated as research hints.

No general strings dump is produced. Arbitrary passwords, tokens, URLs, serial numbers, user text and filesystem paths are outside the extraction rules. A matching API name can still occur in documentation or unused code. The scan cannot prove that the executable actually calls it.

## From a download to an adapter

1. Record the official download page, exact artifact URL, retrieval time, version and local SHA256 in the source ledger. Prefer the vendor's English-language site and primary source repositories. Keep opaque installers out of the application bundle.
2. Inspect the original artifact. Verify its magic before selecting an archive reader. This CLI does not extract files. If a separate archive reader is used, review its member list first and reject absolute paths, traversal paths and links before writing into an isolated directory.
3. Inspect relevant unpacked files or public web bundles independently. A packed executable may reveal almost nothing in this pass. Keep the parent archive hash and child file hash together in the ledger.
4. Review actual calls and response handling in source or disassembly. Establish the exact VID/PID, collection, report ID, payload length, command layout and response validation. A sensor name or shared receiver ID is insufficient.
5. Implement an independent codec with synthetic fixtures. Start with documented read commands. Preserve identity ambiguity and keep all unverified write or pairing operations disabled.
6. Collect a user-approved hardware readback for the exact mouse, receiver and firmware. Treat successful static tests and real hardware observations as separate evidence. Only then evaluate a narrowly scoped writable adapter with explicit confirmation and readback.

## Coverage and pipeline

The coverage generator retains each source row, including duplicate models and connection variants. It maps reviewed evidence to a row without treating a brand download page as a verified device protocol. Regenerate the committed reports after changing their source inputs or generator:

```sh
npm run research
npm run driver:coverage
```

Check the evidence and generated reports without network access or changing files:

```sh
npm run test:research
npm run test:drivers
npm run research:check
npm run driver:coverage:check
```

The two snapshot checks fail when committed output differs from a fresh deterministic rendering. They are not part of `npm run verify`, which builds and tests only the product. `npm run test:research` runs every file in `research/tests`, including `research/tests/driver-*.test.mjs`.

The `Protocol research` workflow runs these evidence tests and snapshot checks, plus a type check of `research/protocols`, when a pull request changes research inputs, driver tools, the product code research imports (`lib/`, `shared/`) or their related pipeline files. It needs Node.js 22 and installs the locked dependencies with `npm ci`. Uploaded results include generated coverage, research reports and the JSON artifact ledgers. Vendor installers and executables are excluded from the artifact paths.

Its existing weekly schedule and optional manual refresh fetch only the public OpenMouse static source through the research collector. Refreshed reports are uploaded for review, and committed evidence remains unchanged. The workflow does not download or execute vendor binaries, inspect arbitrary user URLs, or promote research findings into runtime HID permissions. A newly downloaded local artifact can be inspected explicitly with `driver:inspect` and reviewed before its evidence is committed.

## Decode throw guard

A decoder must refuse a reply that is not the one it asked for (wrong length, checksum, echo, unknown device identity) and must not refuse a whole device over one value it does not recognise (out-of-range DPI, unknown enum code, unknown flag bit). The second kind returns issues from a tolerant `read*` function, and the strict `decode*` wrapper is built on that reader (`lib/protocols/gwolves-codec.ts`, `eeprom16-codec.ts`, `hidpp-extended-codec.ts`). `scripts/decode-throw-scan.mjs` freezes the remaining value throws so that number only moves on purpose:

```sh
npm run decode:scan          # regenerate tests/fixtures/decode-value-throws.baseline.json
npm run decode:scan:check    # fail when the live scan differs from the baseline
node scripts/decode-throw-scan.mjs --list   # every throw with file:line, class and reaching decoders
```

The scan parses `lib/protocols/registry.ts` and follows value imports to every `*-codec.ts` and `*-current-dpi.ts` it reaches; inside each, every exported function that is not an encoder (`encode*`), every method of an exported class, and the same-file helpers they call are searched for `throw` statements. A throw is allowed when its message carries identity or framing vocabulary (`length`, `checksum`, `mismatch`, `echo`, `identity`, `reply`, `packet`, `malformed`, ...), when its line ends in `// identity` or `// framing`, or when a local `catch` turns it into an issue -- but caught throws are frozen in their own `caught` list, because gwolves-codec's strict decoder rethrows exactly those messages, so a new one still fails `--check` (`+ caught ...`). Everything else is a value throw and belongs to the baseline. `// value` at the end of a line overrides the vocabulary in the other direction. Not scanned: callees in other files, and the session modules themselves.

`npm run decode:scan:check` compares the live scan with the baseline: a new value or caught throw fails and names the function; a removed one fails too, so a shrinking baseline is committed with the fix that earned it. CI does not run it, so run it after changing a decoder.

## Limits

This is a first-pass static inspection tool. It does not download files, parse archive members, validate Authenticode signatures, resolve PE imports, disassemble instructions, defeat packing, recover encrypted protocols or perform radio pairing. None of its output establishes report layouts or command semantics. No automatic pipeline stage should translate these findings directly into hardware permissions.

The tests cover PE signatures and corrupt headers, misleading archive suffixes, UTF-16 alignment and byte offsets, chunk boundaries, output bounds, standalone ID ambiguity, unrelated strings, size rejection, filesystem inputs, overwrite protection, and a JavaScript payload that must never execute.
