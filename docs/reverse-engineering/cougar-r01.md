# COUGAR R01 static-source findings

The actual workflow session is `wc_sess_5393f4e9363444af82b0e4e85f6acd64` in project `agent:device-d55e0752ba3c4726:driverless-4accce21`. Full provenance and limitations are under `output/reviews/brand-parallel-20260912/pro/cougar-r01/`.

## Scope and findings

The frozen source manifest SHA256 is `ce43d8a8f9b574abc4eb70c903b495731b6f449effb2dca0a4fd12fad559e0bb`. Eighteen complete official setting packages cover twenty driver rows through aliases. Their existing installer EXEs were verified and statically extracted without executing manufacturer programs.

The six InstallShield inputs use an observed PE overlay containing a record count, four NUL-terminated UTF-16LE strings per record and a length-delimited body. AIRBLADER, DUALBLADER and 700M EVO each have 25 records beginning at PE overlay offset 1,209,344. Their complete parsed records match independent extraction metadata and body hashes. The Python CAB parser verifies selected uncompressed bodies against embedded MD5 and size fields.

The independent TypeScript source parser is deliberately conservative about lengths, path structure, duplicate paths and malformed PE or UTF-16 input. It retains unknown payload bytes and version fields. The limits are local parser safeguards, not claims about every historical InstallShield release.

The AIRBLADER IcGM61.dll source hash is `66f167f0c1025b48aafbfb78ab034a7046103a905bad73db8cafd7451b773a2c`. The previously completed static disassembly of `_setCurrentRPS@8` at VA `0x10008680`, file offset `0x7a80`, maps native enum values 0x80, 0x81, 0x82 and 0x83 to raw values 0x00, 0x40, 0x90 and 0xB0. The offline converter implements only this mapping. Physical polling rates, actual byte locations and HID framing remain unqualified.

Config DLL exports and firmware-resource DLL exports are kept separate. Export names alone do not establish a complete transport, safe device binding or persistence behavior. Managed disassembly of all three main apps failed with exit -11 and remains partial.

550M text observations include DPIStageValue, DPI, sniper and button-function fields. The parser/preparation patch was explicitly refused; there is no delivered 550M codec. Its proposed checksum and slot interpretation have not become validated capabilities.

## Verification and status

The final focused run executed 13 tests, all passing. Scoped tsc completed with exit 0. A separate source check validated all 75 records in the three complete original installers. A Buffer.slice aliasing bug was caught in the first run and fixed using explicit copies without weakening the original assertion.

Source expectations include a direct original installer record and literal native instruction bytes. Synthetic envelopes are confined to labeled parser tests. No manufacturer binary, HID device or firmware was executed by these tests.

Status remains offline, unregistered and partially complete. No experimental session or timeout/disconnect behavior was implemented. See the handoff directory's two STOPPED_ACTIONS files for mandatory refusal boundaries and DELIVERY.json for the final scope.
