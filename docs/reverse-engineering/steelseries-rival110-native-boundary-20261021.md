# SteelSeries Rival 110: native source and transfer boundary

2026-10-21. **Research only; no runtime adapter is registered by this work.** The ordinary Rival 110's own firmware establishes its container, normal USB descriptor and bounded GET handlers. It also exposes a receive-accounting boundary: dispatch can occur with bytes still outstanding, including after a local FIFO wait abort that copied no new bytes. Successfully delivered GET handlers alone therefore do not justify opening a read-only session.

This is static source analysis and a literal one-chunk accounting model. No vendor executable, DLL, firmware, emulator or physical device was run. The conditional retained-buffer consequence below is not a hardware reproduction, a claim that every failed read changes settings, or a finding generalized to other devices.

## Original inputs and official Holtek definitions

The retained SteelSeries GG118 package supplies `272111401/firmware-rival110_v036.bin`: 16,573 bytes, SHA-256 `468b8e1fa3f001a4ec9903e4077f8c7209ddb99cf14655fa0bd1a44e3476628f`. Its own version.json labels rival_110 /0.54.0.0. Those package fields are not a full running-image authentication result.

The instruction definitions came from Holtek's [official e-Link tool page](https://www.holtek.com.tw/page/tool-detail/ice/i_8/e-link) and its linked [HT-IDE3000 V8.3.4 archive](https://www.holtek.com.tw/webapi/187116/HT-IDE3KV834_Setup.zip). The archive and installer were statically extracted with an existing open-source innoextract; the installer was not executed. The retained [HT68FB540/550/560 datasheet, Rev2.00](https://www.holtek.com/webapi/116711/HT68FB540_550_560v200.pdf) supplies the instruction, banked-memory and USB peripheral semantics.

| Retained original | Bytes | SHA-256 |
|---|---:|---|
| HT-IDE3KV834_Setup.zip |103,210,845|`b5f58cf37f85ec98261082510e56cde4e8fa7774b7707a8d90196c4d5e3b1b7c`|
| HT68FB550.fmt |3,503|`b7618e8c89d877f79c6d55858e305d560c5a466bbaaa4e2af1a17948adce9ed2`|
| HT68FB550.inc |9,909|`4e56c143fa077b6735a678cc5de1a04774c3c0e27a16dbc32e8dcebd5c1a9ac4`|
| HT68FB540_550_560v200.pdf |2,737,430|`17a4ba85d18af858fcaf5ba1f2da60e6a5115f89a8783fb476bdccb38dc12d54`|
| Generic EFORMAT.INI |24,867|`97604eafcb57fbc7f930461c7e2f86ce213204c2b8d6be7161f85c5cf44fe162`|
| Generic ISPDLL.dll |1,684,480|`e5a764211af93ca028f248cea746da7ba732166cf1c91e6d031a127c629f138f`|

The last two files came from another retained vendor-distributed Holtek driver. They establish the common container format and chip lookup only. No device protocol, mouse behavior or model identity is borrowed from that driver. Exact retained paths and all additional hashes are in the [artifact](../../research/artifacts/steelseries-rival110-native-boundary-20261021.json).

## Container, ISA and address interpretation

The original file comprises nine exact records: tag:u8, length:u16 little-endian, then `length` bytes including a trailing checksum. Every record's byte sum modulo256 is zero. The DLL's record builder computes that checksum; this does **not** establish that its original loader rejects bad checksums. The independent research parser performs its own strict checksum and truncation checks.

Own C0 fields10/11 provide body00ee/chip0216. The DLL's C0 tuple parser and actual INI lookup uniquely select body6, HT68FB550. HT68FB560/chip0217 and the same-capacity HT66FB550/chip0212 are negative controls. The official550 FMT says `type word`, ROM0000..1fff; the datasheet identifies8K×16 program memory. Header field14=0010 remains opaque and is not called an options length.

The program data record starts at file0065; its address field is0 and its payload is **file006c..406c**, exactly16,384 bytes. Options are file4074..40b4,64 bytes, address00080000. The DLL doubles INI counts2000/20 to byte capacities4000/40 and copies program records at destination+2*wordAddress. It also reads the resulting program buffer as little-endian16-bit words. Therefore static word PC maps to **file offset006c+2*PC**,0000≤PC≤1fff. Starting at006d is incorrect.

Own metadata14 records mode2/boot0200 and clears the loader's default program-shift flag, so the explicit package program remains intact. Do not strip0400 bytes or relocate all PCs by0200. This does not prove an execution entry at0200 or a physical protection boundary. Actual reset words2801/ad1f decode0000→0001→151f. USB vector000c saves A/BP and branches0ee6. A full linear listing includes data and is not a complete reachable CFG; register labels alone do not model indirect bank selection.

An independent review checked12 decoder anchors, all65,53616-bit input operand projections and all8,192 word-PC positions. It found no actionable operand-extraction or address-conversion error. This is validation of the bounded static decoder, not execution of the firmware.

## Ordinary normal USB interface and successful GET leaves

Own descriptor initialization and GET_DESCRIPTOR handling establish VID1038, ordinary PID1729 and bcdDevice0036. This scope excludes other models and boot interfaces. Far-ROM byte-reader0e3b and descriptor request paths bind the actual configuration and report pointers, rather than relying on an unreferenced descriptor-shaped byte sequence.

The complete59-byte configuration has two interfaces: normal interface0, interrupt IN81/max32; mouse interface1, interrupt IN82/max8. Normal report bytes define a childless FFC0/1 application collection, unnumbered Input32 and Output32, no Feature report. WebHID report ID0 is separate from the32-byte report body.

Addresses below are word PCs. The dispatcher uses direct request opcodes, not a high-bit GET mask.

| Request | Own leaf | Bounded successful reply |
|---|---:|---|
|10 00|0fb2|36 00, then30 zero bytes|
|12, full32-byte request|0ff5|poll/active/raw CPI and other native projections in bytes0..8; bytes9..31 zero|
|14 00|113d|poll ordinal1/2/3/4 when bank0 AE is1/2/4/8; bytes1..31 zero|
|16 00|1208|active1/2 from bank0 C2.2; bytes1..31 zero|

10/14/16 require request byte1=0. **12 has no such selector gate.** It reads two raw CPI slots from bank1:c6/c7. The bounded leaves contain no helper call and no configuration, sensor, save/flash or mode write. Their indirect writes are manually traced to response bank3:80..9f; direct GPR writes are pointer/loop scratch. A direct-write inventory alone would not prove the destinations of indirect writes. SDZA computes a decrement into ACC without changing the source configuration byte.

Unknown AE does not select a polling default: GET14 can leave response byte0 holding request opcode14 while zeroing its tail. GET12 can similarly retain opcode12 for unknown poll state, and some additional projections do not initialize every semantic field on unhandled branches. No physical DPI/Hz conversion, enabled-stage count or UI value is claimed here. FW bytes36/00 are not an image hash; replies have no opcode echo or transaction token. Equal repeated replies do not prove physical freshness, and multiple queries are not atomic.

## Receive-accounting boundary and conditional retained-prefix consequence

The SET_REPORT setup path0aa0..0ab4 accepts request09/Output type2, records the low setup length and points at RAM bank3:80. It does not clear that request buffer. Configuration dispatch separately requires interface-low BD=0.

FIFO helper072a sets REQUEST, waits on MISC.READY and uses a local18hex retry counter. That counter is **not a24ms timing measurement**. With READY accepted, it copies the requested byte count. If READY remains0 through the bounded wait,0751..0755 clears REQUEST and returns without executing any FIFO→RAM store. There is no explicit copied-count/success result, and the caller does not check USR.ERR. A source instruction attempting to clear LEN0 is not a proven recovery guarantee: the datasheet describes LEN0 as read-only and FIFO-read-cleared.

Caller07a6 accounts for the **intended** chunk even after that no-copy return. For a32-byte input it subtracts8 and advances the pointer, leaving24 outstanding. ISR0f28..0f2b ORs the remaining length and uses `SZ Z`. Official bit semantics mean it exits when remaining=0 and skips that exit when remaining≠0. With BD=0 it can therefore dispatch RAM380 immediately after that first chunk. This is not a complete32-byte-received gate. An8-byte-total request reaches the zero-remaining exit and is not an established safe workaround.

A concrete retained prefix is old poll SET **04 00 02**. Its own leaf1112..113c maps byte2 codes1/2/3/4 to AE bitmaps1/2/4/8 and does not clear the prefix. Under the explicitly conditional history “a new intended GET enters this32-byte data-stage path, old04/00/02 remains, and the first local FIFO access stays not-ready and aborts”, the helper copies0, accounting still leaves24 and the ISR can dispatch old04 and perform an AE store. That store may be idempotent; changing the value additionally assumes a different current AE. A host-side GET whitelist cannot ensure that failed native receipt replaced retained bytes.

This establishes a source-supported boundary, not a complete USB transaction simulation. It does not prove an actual host/SIE history produces the required READY state, fault frequency, packet retry/reset behavior, physical persistence, or that every read/failure executes a setter. A successfully copied first chunk replaces the old opcode; retained getter/unknown prefixes need not cause a setter. The10-test literal model covers one input chunk and the immediate native predicate only. It is neither firmware emulation nor hardware acceptance.

## Reproduced evidence and admission decision

The archive pass first verified all29 hashes listed by the final transfer release, including hashes of superseded records. Superseded models were **not executed or counted**. Two superseded interpretations—dispatch on zero remaining, and calling the poll setter opcode13—are excluded; the final results use nonzero remaining and SET04.

| Replayed check | Result |
|---|---|
| Independent container verifier |93 assertions pass;23 DLL spans|
| Independent decoder review |12 anchors pass;65,536 input projections and8,192 PC mappings|
| Own normal-path/descriptor verifier |60 checks pass;15 native spans|
| Final independent FIFO transfer verifier |62 assertions pass;10 native spans|
| Final one-chunk literal model |10/10 tests pass;zero fail/skip|

Counts include hashes and mechanical assertions, and overlap across reviews; they are not counts of independently discovered device behaviors. Local replay logs, manifest validation and publication hashes are retained under `.mouselab-local/strengthen-goal-20261021/rival110-archive/`. The artifact preserves the verifier/source hashes and exact source spans.

Rival110 remains unregistered. Closing the actual SIE completion/error invariant is required before promoting these successful GET leaves into a runtime read-only contract. Extra reset, mode, SET or buffer-clearing commands have not been proposed as a workaround. This work does not alter registries, capabilities, shared manifests or project-wide support claims.
