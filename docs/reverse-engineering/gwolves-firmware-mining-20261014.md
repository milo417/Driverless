# G-Wolves GW056 original firmware: native DPI bounds and persistence

Direct REA analysis of the original HTX Ultra mouse nRF54L15 firmware **0.0.9.4** confirms a seven-stage DPI table, separate X/Y values, a single supported settings index, and a delayed 203-byte persistent user-settings write. It also exposes a native bounds mismatch: the setter clamps the saved stage count to seven but copies the original requested number of pairs. The existing host encoder already rejects counts outside 1–7; this finding requires no production change.

This is static analysis. No vendor program, firmware, HID operation, or physical device was executed. The [machine-readable evidence](../../research/artifacts/gwolves-firmware-mining-20261014.json) records exact source hashes, native ranges, REA evidence hashes, and limitations. It supplements the earlier [macro lifecycle analysis](gwolves-gw056-macro-lifecycle.md).

## Original source and model binding

The historical source manifest `research/protocol-extraction/gwolves/gw056-macro-firmware-0904.json` records the official package URL `https://www.mouse.fit/firmware/HTX_Ultra_54XG.zip` and its SHA-256. The saved `FWLINK.txt` contains the same URL. This round independently verified the saved package and selected its **mouse** 0.9.04 updater, rather than deriving identity from the firmware filename:

| Link | Independently checked identity |
| --- | --- |
| Saved original package | 10,396,488 bytes; SHA-256 `e09b2aafad534fce139469f7ff6845c0a0cf1e261d6c318aa30eb59cbe2e3c0f` |
| Package member | `HTX_Ultra_54XG/HTX_Ultra_8K_0.9.04/Step2-HTX_Ultra_Mouse_09.04.exe`; 2,260,288 bytes; SHA-256 `aede9a70a8d9675acc4214dbf2b6028087fdeb86431e397ff7668f188c2270ee` |
| Inert archive extraction | `7z x -so` re-extracted `XVI.zip` from that updater; its SHA-256 `140451d64747388940cfa33b804d5e8a384fedea56bdcd144e21a728d9a5ed1f` matches the saved archive |
| Selected updater configuration | Re-extracted `Config.ini` is byte-identical to the saved file. `[FWUpdater] Type=Nordic`; Nordic `FWFile2` selects the 54L15 HEX, `FwVersion=00.00.09.04`, `NewVID=33E4`, `NewPID=5608`. `FWFile` selects the separate 405 image. The shared `ChipName=00052840` is insufficient by itself to identify the secondary processor. |
| Selected original HEX | Re-extracted HEX is byte-identical; 291,451 bytes; SHA-256 `6da53a73cd82f84b8e638169c9c8c7e42fa579de8d729571e0a76e69f00eb7a7` |
| Independent HEX decode | All 6,479 record checksums validated; contiguous addresses `0x21000..0x3a4b7`; no holes or conflicting overlaps. 103,608 decoded bytes match the saved BIN, SHA-256 `60929c8b33536880b29c0ae17fa600b9a4c9b6a03272697d7a6a04ae60ea00d0` |
| Native application suffix | Decoded BIN offset `0x800`, runtime base `0x21800`; exactly 101,560 bytes, SHA-256 `35b74a5c495596bb0c6a2ae551f6e06ad0270798ca7d087b5f1cb6a7fd2a673a`. Initial SP `0x2000ee48`, Thumb reset vector `0x2be31`. The prefix is excluded from native code mapping. |

The package's archive dates and firmware filename dates differ; neither is used to infer a release date. These are preserved historical bytes, without a new claim about the current vendor download.

## Direct native REA method

The installed REA `createBinarySession` and `executeFunctionAnalysisEvidence` APIs used Ghidra 12.1.2 with explicit `ARM:LE:32:v8-m`. The derived ELF is an address-preserving container around the unchanged application suffix, with Cortex-M33 attributes and vector-derived entry annotations. Its SHA-256 is `261eedfa0c2d6fe28043bc43f9cdaab569813bd70739f424506c50e448872c18`. It is never a flash image. No guessed RAM or peripheral mappings were added.

Historical macro facts supplied initial entries `0x28b24`, `0x28e68`, and `0x29818`. Current REA callers and callees led to the page dispatcher `0x28fbc`, settings handler `0x28498`, page-0 handler `0x28124`, scheduler `0x299e8`, registration `0x29968`, and nonvolatile-memory writer `0x29798`. This is a focused native re-analysis with disclosed seeds. Some Ghidra bodies merge tail-called blocks; the decisive conclusions below have local instruction corroboration. One request for `0x29768` returned “No procedure exists”; that failed evidence is retained and the surrounding scheduler decompilation is used with this limitation.

## DPI request, table, and sensor dispatch

The native dispatcher at `0x28fbc` chooses page 1 from RAM request byte `0x20006c08` and calls `0x28498`. In this handler, command `0x01` uses settings selector `request[6]` and count `request[7]`; pairs begin at request byte 8. The record stride is `0xc3` (195), using `(selector−1)*195`.

For settings index 1, the count is at `0x20006c81`, active zero-based index at `0x20006c82`, and seven X/Y pairs at `0x20006c83..0x20006c9e`. Every X/Y pair is received as two big-endian 16-bit numbers and stored as two native little-endian halfwords. Both axes are copied independently.

When the edited index matches current native index `0x20006c68`, instructions `0x285bc..0x2860c` copy the table into the active snapshot, fetch the selected pair, update active DPI values, and call the function pointer at `[*(0x20006c60)+0x10]` with X and Y. The concrete sensor implementation and sensor-register effects are unresolved. This path does not test the separate flag at `0x20006ca4`; page-1 `SET0d` stores that flag, but its meaning in other paths remains unproven. The ordinary table path therefore supports independent X/Y without proving a user-facing mode toggle.

Reducing the table does not clamp the existing active index to the new count in this handler. Keeping the active stage present is a host-side invariant, already enforced by `lib/protocols/compx-session.ts:881`.

## Saved count is clamped; copy count is not

The distinction is visible directly in the original instructions:

```text
0x28594: ldrb r7, [r4,#0x7]       ; original requested count
0x28598: cmp r7, #0x7
0x2859a: mov r1, r7
0x2859c: it cs
0x2859e: mov.cs r1, #0x7
0x285a8: strb r1, [r2,#0x1d]     ; saved count = min(count,7)
0x285ac: uxtb r1, r4             ; loop index
0x285ae: cmp r7, r1              ; compares original count
0x285b4: bhi 0x00028628          ; copy another X/Y pair
...
0x2863e: strh.w r6, [r1,#0xf]    ; X native halfword
0x2864a: strh.w r6, [r1,#0x11]   ; Y native halfword
0x2864e: b 0x000285ac
```

Thus the reported/clamped seven-stage count does not make an oversized request safe. An eighth pair reaches immediately adjacent settings:

| Native address | Eighth pair source byte | Adjacent field identified by native GET/SET |
| --- | --- | --- |
| `0x20006c9f` | X low | Polling code, page 1 `80/00` |
| `0x20006ca0` | X high | Motion Sync, `89/09` |
| `0x20006ca1` | Y low | Angle snapping, `84/04` |
| `0x20006ca2` | Y high | Native ripple flag, `8a/0a` |

This overlap is derived from static addressing and halfword byte order. No malformed packet was sent or synthesized. The native ripple branch does not establish GW056 UI support or justify adding a host control.

The current host already prevents this path: `lib/protocols/compx-codec.ts:144` rejects a table outside 1–7 and invalid axis values; line 149 writes the bounded BE16 pairs. `lib/protocols/compx-session.ts:881` independently checks the model bounds and active stage. The GW056 candidate declares seven stages at `lib/protocols/compx-candidates.ts:58`.

## One settings index and delayed persistent record

Page-0 `SET05`, instructions `0x282ca..0x282e4`, compares the requested profile with the current zero-based index and clamps every nonzero requested selector to native index 0. Selector 0 would underflow to `0xff` in the storage byte and is outside host scope. `GET85` returns the stored index plus one. Meanwhile the DPI and button handlers accept a nonzero settings selector and use `(selector−1)*195` without establishing a valid upper profile count. Those arithmetic paths are not evidence of extra supported onboard profiles. The current encoder fixes GW056 selector 1 at `lib/protocols/compx-codec.ts:140`; the candidate also fixes it at `lib/protocols/compx-candidates.ts:59`.

The settings-to-persistence chain is:

1. A successful DPI edit calls `0x299e8(8)` after updating the RAM settings and, when active, invoking the sensor callback.
2. `0x299e8` sets dirty bit `4` in `0x20006d58`; its REA pseudocode resolves the scheduler tail to `0x30928` with work item `0x20003b10` and delay argument `0x493e`. The time unit was not established.
3. `0x29968` registers Thumb callback `0x29819` on that work item; registration helper `0x34c76` stores the callback at work-item offset 4.
4. Callback `0x29818` writes record length `0xcb` (203), calculates a CRC over the first `0xc9` (201) bytes with helper `0x33460`, and stores the two-byte CRC at RAM `0x20006d2d`.
5. Instructions `0x2984a..0x29852` call `0x29798(0x11e000,0x20006c64,203)`. That writer checks its address range, serializes access, enables the memory write mechanism, copies the bytes, executes barriers, and disables it.

Consequently the neighboring settings overwritten by an oversized DPI copy lie inside the same persistent record. Static scheduling and storage calls do not verify completion timing or durability across reconnect/power loss. The seven-button/two-mode record logic remains consistent with the earlier macro analysis; its selector and mode arithmetic should not be generalized into additional supported profiles or modes.

Both owned REA sessions completed cleanup; the interactive session returned `CLOSED {"ok":true,"value":null}`. Production code and tests were not changed or executed for this documentation-only result.
