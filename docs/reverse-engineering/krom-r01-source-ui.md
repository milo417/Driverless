# KROM R01: Korps source-UI inspection

## Result

This finite lane delivers a read-only parser for the frozen Korps `Setup.ini` and preserved static observations. Mouse setting transport, device writes and an experimental exchange session are **not implemented**. Koban remains an unextracted InstallShield application family. Neither family is production registered.

Session: `wc_sess_31d0d9d96aa04683924a173960b83ea6`.

## Source-bound implementation

`research/protocols/krom-r01-korps-source.ts` exports `inspectKorpsSourceIni(text)` and `KORPS_SOURCE_LIMITS`. The function consumes losslessly decoded INI source text and extracts:

| Frozen source location | Interpretation | Literal |
| --- | --- | --- |
| Setup.ini:517 | Application ProductID | `0x00611210` |
| Setup.ini:352 | CPI X slider rectangle | `552,325,292,18` |
| Setup.ini:353 | CPI Y slider rectangle | `552,389,292,18` |
| Setup.ini:354 | XY synchronization control rectangle | `538,452,18,18` |
| Setup.ini:319 | Light-on control rectangle | `406,377,21,21` |
| Setup.ini:320 | Light-off control rectangle | `406,429,21,21` |

Visibility declarations at lines 310 and 349 are parsed independently. These source declarations do not establish runtime visibility, CPI units, value ranges, selected device state or wire commands.

The exact source fixture is 13,091 bytes with SHA256 `f79033beb4a152e90806eb34a3c6dd5bd892c759b8b928a7505dd0e43c4ae35b`. A Latin-1 byte mapping preserves legacy comments; their human-language encoding is not interpreted. The parser retains the complete original string and every source line, including unknown fields and duplicate unknown keys. Known required keys must be unique.

The 65,536-character input limit and rectangle coordinate limit of 32,767 are defensive parser limits. They provide no device capability evidence. `matchesFrozenApplicationProductId` is a literal comparison, with no source authenticity or USB identity guarantee. `sourceHashVerifiedByParser` remains false; fixture hashing occurs in the separate source test.

All returned nested structures are frozen. There is no transport callback, exchange buffer, retry, HID access, writer or persistent state.

## Earlier static observations

The frozen application `Krom Korps.exe` has SHA256 `bde52668b743bb95304c5388f240d342df43b792e2eab337936879460eeb117d`; the selected static inventory recorded the matching 933,376-byte body. `KBGetKey.dll` has SHA256 `0c310b8e8052cf587e6552f14282910d5e649212a9a76a358ab5ad6a92c812e9`; the matching 42,496-byte DLL exports Windows keyboard-hook helpers. The main executable loads those exports. This establishes no DLL-based mouse protocol.

Completed observations before native work stopped are preserved in the lane's `korps-pe-inventory.json` and `exe-*.txt`/`dll-*.txt` files. In particular:

* `exe-product-id-disasm.txt` and `exe-identity-compare-disasm.txt` show reading the INI ProductID, parsing it in base 16, and comparing it with an application-side identity field. Do not split that value into USB vendor and product IDs.
* `exe-hid-enum-disasm.txt` records selected HID capability checks, including eight-byte input/output lengths and the literal `0xB3` in a report-capability check. These are static source observations with no hardware qualification.
* `exe-identity-request-disasm.txt` shows a seven-byte identity-command buffer beginning with `0x23` being passed to a virtual packet wrapper. Framing, reply interpretation and freshness remain incomplete.
* `exe-hid-transport-disasm.txt` and `exe-io-disasm.txt` show the underlying `WriteFile`/`ReadFile` path and host error handling. They do not prove a successful setting change, application ACK semantics or persistence.

Some preserved windows include adjacent instructions and partial boundary instructions. Addresses are virtual addresses for the recorded PE image. These excerpts are research observations, not a hardware capture or a completed callable protocol. No unproven native bytes are used by the TypeScript implementation.

Native work stopped after a tool safety denial. The requested denial-record file write was also denied. Its original tool records remain in the conversation; that file was not recreated. Historical analysis tooling is retained as evidence, with no authorization to repeat stopped work.

## Koban boundary

The two complete ZIPs are distinct SHA families. Koban's existing eight-member InstallShield directory was kept intact and used read-only. The installed `/opt/homebrew/bin/7z` was invoked once as `7z l -slt data1.cab` in that directory. It completed with exit code 2 and reported that it could not open the file as a CAB archive. This establishes a limitation of the available tool on this container, with no corruption claim. `unshield` and `cabextract` were unavailable. No installer was run, no tools were installed, and no Koban application was obtained.

## Validation

The directed Node test run passed 15 of 15 tests: five source checks and ten synthetic parser checks. Hardware tests: zero, unverified. The checks cover fixed literals and source SHA, nondefault synthetic values, malformed and missing fields, duplicate known fields, unknown field retention, visibility enumeration, input/coordinate/literal bounds and immutable results. These are source-parser tests, with no SET/GET, ACK or session-transport coverage claim.

The directed TypeScript command uses ES2017, ESNext modules, bundler resolution, strict mode and the current project libraries without changing shared configuration or enabling `allowImportingTsExtensions`. It passed with exit code 0. Logs, exact commands and before/after input SHA records are in the lane's `test.validation.json` and `types.validation.json`. No passed check was rerun.

`writeBaselineEligible=false`; freshness, cache exclusion, independent device-state readback and persistence remain unproven. No registry, UI, runtime, dependency, database, firmware or real-HID change was made.
