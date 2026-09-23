# Acquired official web drivers: operation extraction

This audit produces reusable protocol evidence, not enabled device adapters. It covers every previously acquired route in `.mouselab-local/pipelines/eloshapes-20260907/web/manifest.json`: 17 routes, 523 application artifacts, 160,932,371 bytes. All 501 JavaScript assets were parsed, all 21 configuration artifacts were hashed and checked for JSON validity, and the single WASM asset was hashed. WASM was not decompiled or executed. Source pages and firmware/installers are outside this corpus.

There are 49 separately reviewed static facts. None establishes hardware support or enables a write. A read/write label describes the vendor source operation; it does not authorize this project's runtime to send it.

## Reproduce

```sh
node scripts/research/web-protocol-extract.mjs
node --test research/tests/web-protocol-extract.test.mjs
```

The scanner uses Acorn from the project's installed development toolchain. It runs locally without network, source evaluation or device access. It verifies every original asset's SHA-256 and length before generating output. `--web`, `--out` and `--recipes` select alternative directories. Output is deterministic for the same acquired manifest, source bytes and reviewed recipes.

| Artifact | Meaning |
| --- | --- |
| `research/protocol-extraction/web/coverage.json` | Stable entry point: `counts` and one coverage/gap record per route |
| `research/protocol-extraction/web/sources.json` | All source URLs, paths, full SHA-256, lengths and parse status |
| `research/protocol-extraction/web/commands.json` | `facts[]` with family, operation, direction, structured `wire`, evidence references and gaps; `evidence` maps to original byte ranges and segment hashes |
| `research/protocol-extraction/web/reviewed-facts.json` | Review inputs, pinned source hashes, anchors and byte ranges |
| `research/protocol-extraction/web/candidates.ndjson` | AST-discovered calls, function-name candidates and literal device objects; **not decoded commands** |

Offsets are zero-based UTF-8 **bytes**, not JavaScript string indexes, and lengths exclude the end position. Each reviewed fact records `evidenceLevel: manually-reviewed-static-code`, `hardwareVerified: false` and `runtimeEnabled: false`. Automated matches retain weaker labels: `syntax-only-call-target-unresolved`, `name-only-candidate`, or `literal-object-not-device-compatibility`. Comments and ordinary string contents are not treated as actual calls; a call can still belong to a mock, keyboard, updater or another unrelated controller. String-table obfuscation and dynamically loaded code remain gaps.

## Reusable findings

| Reviewed branch | Concrete operation evidence | Important boundary |
| --- | --- | --- |
| LAMZU / WLMOUSE page protocol | Feature report 0, 64 bytes; button read/write on page 3, opcodes `0x80`/`0`; macro allocate/write/size-read on page 4, opcodes `1`/`3`/`0x81`; macro ID BE16 and offset/size BE32 | Macro event vocabulary and device/firmware admission remain separate work. Some legacy-named methods in the same class are no-op stubs. |
| DELUX / SCYROX / Attack Shark EEPROM branch | 16-byte opcode-7 writes, BE16 address, ten data bytes, checksum summing with report ID to `0x55`; button records at `96 + 4 * button`; macro slots at `768 + 384 * slot` | Sensor and DPI-lock encoders differ. Similar memory layouts do not admit arbitrary VID/PID combinations. |
| Same EEPROM macro representation | Event count at slot offset 31, then five-byte actions: packed state/type, value LE16, delay BE16, additive checksum | Name size, event limits, repeat/binding semantics and model selection require validation. |
| VGN EEPROM branch | Same ten-byte write framing and 384-byte macro slots | Its macro builder additionally transforms mouse-button codes before serialization. Other VGN controllers coexist. |
| G-Wolves legacy branch | Real macro read/write, 384-byte slots, five-byte actions; reader accepts names up to 30 bytes and up to 70 events, names decoded as GBK | A different page branch exposes similarly named macro methods returning `undefined`. |
| Darmoshark / Keychron mouse branch | Macro `0x54` on report `0xB3`, LE loop/count/delay header; long transfer `0x71` with 59 data bytes and flow-control reply `0x72` | Bundles also contain keyboard and alternative mouse controllers; broad response subscriptions are unsuitable for direct reuse. |
| Ninjutso Sora V2 | DPI opcode `5`, polling `6`, button table `1` on feature report 5 with 31 bytes; macro opcode `7` on feature report 4 | Exact Sora V2 8K name selects 73-byte reports and 64-byte chunks; other Sora V2 names select 703-byte reports. |
| ATK WAIZOWL mouse controller | Feature report 2, 63 bytes, explicit length/type/command header; three-byte macro actions, up to 33-byte chunks, final repeat/mode fields | Declared filters include ATK Duckbill ELITE and its dongle. Other ATK/VXE branches are not thereby decoded. |
| Original WAIZOWL driver | Eleven three-byte macro actions per packet; delay encoding uses radix **255**, not 256 | Old full packet, control preservation and loop binding are still unresolved. |
| Finalmouse ULX/SLX | 63-byte output payloads, `0x80 | command`, LE16 DPI/polling writes `0x10`/`0x11`; ULX reads `3`/`4`, SLX reads `16`/`17` | No ordinary remap or macro capability established in this review. |
| Corsair property/file services | Polling property ID 1 with enums 1..7; LE32 DPI stage properties 24..28; variable-length macro event serialization and file write flow | Shared services do not prove a particular mouse has macro storage. Session/authentication and per-model assignment are unresolved. |
| MCHOSE mouse parsers | Six LE16 DPI values after a five-byte profile/axis/stage header; variable-length button records | Full write transport and newest obfuscated controller are unresolved. Large keyboard report builders are not mouse evidence. |

## Coverage and source gaps

Every route is represented even when no configuration command was recovered:

| Route | Acquired application assets | Current result |
| --- | ---: | --- |
| Ninjutso | 72 | Sora V2 DPI, polling, button and macro builders |
| Darmoshark | 3 | Mouse settings and macro/long-transfer branch |
| MCHOSE | 26 | Mouse response fields; write branch incomplete |
| DELUX | 3 | EEPROM write, button and macro representation |
| WAIZOWL | 2 | Macro action representation; old complete packets incomplete |
| ATK / VXE | 19 | WAIZOWL controller branch; other controllers/WASM incomplete |
| WLMOUSE | 20 | Page protocol reads, button and macro allocation/write |
| Keychron | 38 | Mouse macro/long-transfer branch |
| Attack Shark | 3 | EEPROM configuration branch; separate native bridge remains a different route |
| Pulsar | 2 | Acquired application is an updater; no DPI/button/macro configuration logic established |
| LAMZU | 20 | Page protocol plus legacy branch distinction |
| VGN | 5 | EEPROM configuration branch; other implementations unresolved |
| SCYROX | 1 | EEPROM configuration branch |
| ASUS | 98 | Shell dynamically resolves `/view/{pid}/manifest.json` and model-specific JS; those model bundles are missing |
| Corsair | 74 | Property/file settings and macro serializer; model admission incomplete |
| G-Wolves | 42 | Real legacy macros separated from page compatibility stubs |
| Finalmouse | 95 | ULX/SLX DPI and polling commands |

The 17 routes are the acquired corpus, not all mainstream brands. Failed downloads and assets selected only at runtime are not silently counted as acquired. Newly acquired Akko/RAPOO/EWEADN work is recorded separately in `research/protocol-extraction/sources/`; it is intentionally not added to the frozen acquisition manifest.

## What can be reused in Driverless

The best reusable unit is a protocol-family codec plus an explicit model/mode admission rule and a capability description. The recovered macro data cannot be treated as one universal format: this corpus alone contains five-byte mixed-endian events, three-byte radix-255 events, variable-length file events, chunked page storage and fixed EEPROM slots.

The next hardware work should use a reviewed original driver capture to establish the selected controller, descriptor, request/reply normalization, event encoding and preservation/commit behavior. Then one bounded setting change can be compared and restored. The artifacts here supply packet builders, byte locators and unresolved questions for that work. They deliberately do not install new runtime matchers or grant writes based on device names, shared method names or a keyword count.

## Validation

Ten focused tests cover comment/string false positives, nonexecution, exact Unicode byte spans, unresolved report IDs, same-object VID/PID extraction, no-op method candidates, invalid source encoding, pinned source/segment integrity, complete route accounting, deterministic output and fail-closed stale/missing evidence. The source scanner and its tests pass ESLint. Hardware writes and vendor script execution were not performed by this audit.
