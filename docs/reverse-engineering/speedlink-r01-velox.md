# SPEEDLINK R01: VELOX offline source evidence

## Scope and delivered API

This document applies only to the acquired VELOX SL-680102-BK Windows 1.2.5 package. `DeviceDriver.exe` is identified by SHA256 `0196e57abb0faa12dadd8387334de1a363d7b15d8e7ecbed90a272d94408e67e`; its generic filename grants no compatibility with another application. `YJXUI.dll` has SHA256 `51b5e718654bfec10ba8c6418ba17bc2e312da8232e27f67096411da35c0b9c4`.

`research/protocols/speedlink-r01-velox-offline.ts` implements an offline configuration-declaration reader and a source-level ordinary output-frame parser. The only named ordinary operation is the observed `report_rate` request. It also exposes conservative inspection of the caller's reply marker and the separate Feature API wrapper's return value. It creates no outbound command, transport or experimental session, opens no HID device and registers no production support.

The module's gates remain `writeBaselineEligible=false`, `productionRegistered=false`, `hardwareVerified=false`. Independent GET, request correlation, freshness, cache exclusion, persistence and per-connection report binding are unproven.

## Sources and identities

Source paths below are relative to `output/reviews/brand-acquisition-20260912/two-hour-195816/speedlink/payload/velox-installer/app`.

| Source | Bytes | SHA256 |
| --- | ---: | --- |
| `DeviceDriver.exe` | 1509888 | `0196e57abb0faa12dadd8387334de1a363d7b15d8e7ecbed90a272d94408e67e` |
| `YJXUI.dll` | 1079808 | `51b5e718654bfec10ba8c6418ba17bc2e312da8232e27f67096411da35c0b9c4` |
| `config.xml` | 527 | `eea25a9c7370acc185b0cd277e12ab50af3b36a509949cbd7227daabfd07fbf1` |

The frozen XML-shaped configuration declares `device_type=101`, name `speedlink VELOX`, version `1.2.5` and two distinct modes:

| Mode | Declared connection | VID | PID | Interface token |
| --- | --- | --- | --- | --- |
| 0 | USB | A8A4 | 2255 | `VID_A8A4&PID_2255&MI_02` |
| 1 | 2.4G TYPE-A | A8A5 | 2255 | `VID_A8A5&PID_2255&MI_02` |

The original attribute strings contain literal unescaped ampersands. The reader handles this bounded vendor dialect without entity expansion, DTD, external resources or processing instructions. It preserves unknown attributes and original bytes. It rejects conflicting identities, duplicate modes/attributes, unsupported family/version and incomplete structure. Its size, nesting and node-count limits are reader policy.

The native configuration consumer references `vid` at VA `0x549dc4`, `pid` at `0x549dcc` and `hid_interface` at `0x549dd4`. The inspected instructions at `0x40e4e2`, `0x40e530` and `0x40e578` pass those keys to `0x40dfc0`; numeric values are passed to `wcstol` with base 16. Native enumeration includes a branch comparing UsagePage `0xff01` and Usage `0x10` at `0x439e3b..0x439e55`. The inspected VID/PID lookup at `0x43a530` compares both fields in an internal table.

These are partial native-consumer and enumeration observations. The complete binding of that table, collection path and ordinary report branch to each declared connection was not established. The exported identity objects are configuration declarations, not runtime device-match predicates. Generic Bluetooth/Nordic literals in the application are outside this delivery and grant no additional model or connection support.

## Ordinary `report_rate` evidence chain

The evidence directory is `output/reviews/brand-parallel-20260912/pro/speedlink-r01`. Every native range record includes exact original bytes, source SHA256 and disassembly. Addresses are virtual addresses in the exact acquired binary, not file offsets. Linear xrefs are discovery evidence; semantic claims below use inspected instruction sequences with known boundaries. Some recorded range edges begin or end inside instructions; those fragments are not used for semantics.

1. UI selection code at `0x419d4f..0x419d84` maps four selection IDs to literal strings `1`, `2`, `3`, `4`. It then refers to the `report_rate` key at `0x419db1`. The actual frequencies in Hz remain unproven.
2. The request function starts at `0x4208c0`. At `0x420934` it requests the `report_rate` setting. At `0x420974`, `_wtoi` converts the string, and `0x42097a` stores the low byte.
3. The function uses a raw application field at object offset `0xca4`, shifts its low byte left by 6 and ORs with 4. It writes `00 82` at payload offsets 1 and 2, `04` at payload offset 3, and the converted rate byte at payload offset 4. It calls `0x43ae60` at `0x420989`. The selector's meaning and binding to connection/profile are unknown.
4. `0x43ae60` sums caller payload bytes 0 through 62. The loop at `0x43aea2..0x43aeba` processes 21 groups of three bytes. It copies the 64-byte caller payload into a 65-byte local buffer starting at offset 1, then sets local byte 64 to `(0xa1 - sum(payload[0..62])) & 255` at `0x43aee4` and `0x43af04`.
5. The local buffer is sent through `0x43bd80`. Its WriteFile length starts at 65 and may increase to the capability-derived value at object offset 8, with extra zero padding. The offline parser supports only the 65-byte pre-padding source shape, with no claim that every device descriptor uses that exact transfer size.

### Critical prefix and freshness qualification

The local 65-byte buffer is initially zeroed. Before the payload copy, `0x43aed4` calls the read helper into that same buffer. The subsequent copy begins at offset 1 and does not restore offset 0. Thus the first byte may be modified by a previously read report. The parser preserves `prefixByteRaw`; `reportId` remains `unproven`. A fixed zero report ID is not established for this path.

The checksum covers outgoing buffer bytes 1 through 64 and sums to `0xa1` modulo 256. It does not cover the leading byte. The parser does not impose this outgoing checksum on replies.

The read helper at `0x43be60` can retain an outstanding overlapped read across a non-signaled wait. A prior drain attempt therefore does not establish exclusion of stale data. No freshness or cache-exclusion claim is made.

## Reply, error and save boundaries

`0x43be60` issues ReadFile, distinguishes immediate error from the pending-error value `0x3e5`, waits, and returns `-1`, `0` or a received byte count. It strips an initial zero byte when present at `0x43bf43..0x43bf62`; otherwise it copies from the first received byte. This helper's normalized return length differs from the Windows output buffer length.

`0x43ae60` accepts a read count of 64, then copies those bytes into the caller's buffer. The `report_rate` caller checks only caller byte 2 against `0x81` at `0x42098e` and may repeat its request when the marker differs. The delivered module never copies that retry behavior. It exposes only `vendorCallerMarkerMatched`, always with `ackValidated=false`, `requestCorrelation=unproven` and `writeState=unknown`. Neither marker equality nor a 64-byte response proves post-write state or persistence.

The distinct Feature path at `0x43bfa0` calls dynamically resolved SetFeature with length 21. On API failure it formats the OS error and returns `-1`; on API success it returns `21`. The separate `classifyVeloxFeatureWrapperReturn` classifies these two source-observed return values, with no device ACK or ordinary-frame compatibility inference. Its caller at `0x439940` also uses DeviceIoControl. That path has not been established as an independent `report_rate` GET.

The application resolves GetFeature at `0x43b6e4..0x43b6f1`. The bounded pointer-reference search did not establish an ordinary configuration GET caller. This search does not prove that no such caller exists. No firmware, recovery or pairing command semantics are implemented.

## Source records

| Evidence file in the lane directory | Main purpose |
| --- | --- |
| `velox-survey.json` | PE identity, imports, string locations |
| `velox-yjxui-survey.json` | Exact UI DLL identity and exports |
| `velox-config-and-api-evidence.json` | Source config lines, exact auxiliary IAT names and literal strings |
| `velox-xrefs-entry.json` | UI controls, config consumer, dynamic HID resolution |
| `velox-transport-and-config.json` | Feature return handling and config attribute consumer |
| `velox-enumeration-and-feature-caller.json` | Partial collection enumeration and separate Feature caller |
| `velox-ordinary-wrapper-and-rate.json` | Checksum, WriteFile/ReadFile normalization, UI rate strings |
| `velox-rate-command.json` | `report_rate` request fields and caller response-marker comparison |

The remaining xref artifacts preserve the discovery chain. The YJXUI DPI imports/exports establish UI linkage only; no DPI wire implementation was derived from their names.

## Verification

Command: `node research/tests/helpers/speedlink-r01-validate.mjs velox 01`.

Actual result: exit 0, 25 tests passed, 0 failures/cancellations/skips and 0 directed TypeScript diagnostics. Source/test/helper/config SHA256 values, exact argv, stdout/stderr, TAP and checker settings are saved in `velox-validation-01.json` and sibling logs. The checker uses the project's ES2017/ESNext/bundler options without `allowImportingTsExtensions` and without shared configuration edits. The tests run in one process with isolation `none`, concurrency 1.

Config tests use the byte-exact source fixture. Frame tests use independently specified literal vectors derived from the recorded source instructions. They are constructed test inputs, not captured device traffic and not independent device readback. Tests cover non-default fields, selector bit patterns, observed and unobserved raw parameter values, checksum wraparound, all shorter output lengths, extra padding, unknown bytes/commands, malformed source declarations, immutable snapshots and non-qualifying ACK/error observations. No hardware or exchange simulation was performed.
