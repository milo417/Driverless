# Prime Mini complete DPI table and physical buttons — 2026-10-21

The registered experimental wired Prime Mini adapter now exposes complete linked DPI tables and five bounded physical mouse-button mappings. Scope remains **1038:184d, original firmware `1.0.11 +b30061bc` only**, with the exact `ffc0:1` 64-byte Input/Output and 514-byte Feature descriptor gate. Hardware acceptance remains unverified. This work read original files and native disassembly; no vendor program, firmware, or hardware transaction ran.

The machine-readable record is [steelseries-prime-mini-controls-20261021.json](../../research/artifacts/steelseries-prime-mini-controls-20261021.json). Existing transport, version, AD/AC/AE and save semantics remain documented in [the native contract](steelseries-prime-mini-contract-20261020.md). OpenMouse was not used as authority for this extension.

## Original sources and reproducible checks

Original GG118 firmware `.mouselab-local/pipelines/brand-round2-20260908/steelseries/unpacked/apps/engine/firmware/272111693/firmware-prime-mini-1.0.11.bin` is 41,984 bytes, SHA-256 `e3f1a3e698cbfebc9854391c01ec945d496d2564cda299722279237dcff1eb2b`. Original decrypted `prime_mini.scm` is SHA-256 `b13ee6efc89314d1158046b290f1a2e8fd66a2c2a43cb259417b8fccb70cd3cd` at `.mouselab-local/pipelines/brand-round2-20260908/steelseries/decrypted-descriptors/prime_mini.scm`.

Retained original Thumb disassembly is `.mouselab-local/openmouse-strengthen-20261020/native/prime-mini-original-thumb-disassembly.txt`, with runtime base `0x3800`. This round's `.mouselab-local/strengthen-goal-20261021/primemini-controls/verify_native.py` independently rehashes both originals and checks exact byte ranges at the command record, getters/setters, physical mapper and configuration pointers. Its output is included in the JSON. Baseline source/test/helper copies are in that directory's `baseline/`.

## Complete DPI tables

The native batch setter at `0x5ebc` validates count `1..5` and active index `<count`, writes the count and active index, copies all **ten** raw slot bytes from request offset 3 and reapplies active CPI. Its instruction bytes do not establish arbitrary numeric sensor values as supported. The original host advertises 50–18,000 DPI in 50-DPI increments, with linked X/Y axes.

Public `setDpiTable` accepts one through five explicit linked stages. It starts from the displayed AD table, replaces each explicitly supplied stage and count, and preserves the active index and every disabled raw slot. Shrinking a three-stage table to two therefore retains the old third stored value as a disabled slot, including its exact bytes. Existing disabled zero/unknown words also remain intact. Expanding requires explicit values for each newly enabled stage. A shrink that would disable the current active index is rejected before I/O; callers can deliberately select a surviving stage first. The implementation never guesses a new active stage. Sparse arrays, invalid axes, bounds and step values are rejected. Existing enabled invalid values continue to withhold DPI capabilities conservatively.

## Native button contract

All payloads below contain 64 bytes **excluding** the host report-ID-zero placeholder; WebHID continues to use output report ID zero. The command table record at runtime `0x8218` is `2a000000655c0000995c0000`: command `2a`, Thumb getter `0x5c65`, Thumb setter `0x5c99`.

| Operation | Request | Response / mutation |
|---|---|---|
| Read complete mapping | `aa` + zero padding | `aa` + 40 mapping bytes + zero padding |
| Write complete mapping | `2a` + 40 mapping bytes + zero padding | `2a` + zero padding; acceptance requires separate AA reads |

Getter `0x5c64` copies 30 bytes from `0x200000c9+106` (`0x20000133`), then 10 from base+136 (`0x20000151`), and returns length 40. Setter `0x5c98` copies request+1 for 30 bytes and request+31 for 10 bytes into the same storage. Six physical records and two wheel records are each five bytes: one function and four parameter bytes. Configuration initialization points physical mappings to `0x20000133` and wheels to `0x20000151`.

Original SCM lines 122–158 label `01` left, `02` right, `03` middle, `04` mouse button 4, and `05` mouse button 5. Its frontend exposes the first five records, treats physical record 6 as the bottom CPI button, and preserves wheel records 7–8. The vendor host forces bottom record 6 to `30 00 00 00 00`; this preserving implementation deliberately retains the currently read record rather than restoring a default while editing another button. Native AA/2A supports reading and copying the exact current bytes.

Native physical mapper `0x63ee` reads only record byte zero for function codes `01..08`, then produces bit `1<<(function-1)` at `0x6428..0x6434`. The parameter-reading branches are separate (for example keyboard function `51` at `0x643e`). This independently justifies changing **only** the function byte for bounded mouse functions while preserving all four parameter bytes, including nonzero bytes left from an unknown prior binding.

Public `setButtonAction` permits physical buttons 1–5 and functions left/right/middle/button4/button5. It serializes the full live 40-byte table while changing exactly one opcode. Bottom record 6, wheel records 7–8, all non-target records and target parameters remain byte-for-byte intact. Unknown current functions are shown as raw identifiers and retained in telemetry; they are not invented as defaults or offered as targets. At least one left-click function must remain among the editable physical records. Keyboard, media, macros, wheel, CPI, disable and extra buttons remain unavailable as requested targets.

## Full preservation and uncertain writes

Every complete configuration snapshot now consists of AD, five independent AC slot checks, AE, AB and **AA covering every one of the 40 bytes**. Two equal complete snapshots establish each read. Scalar DPI, table, stage, polling and button writes all compare the same complete configuration, so an external mapping change—including an opaque bottom/wheel parameter—invalidates any stale edit.

Each edit binds its displayed snapshot before entering the queue, then obtains two fresh snapshots. A successful SET-shaped ACK is followed by two independent complete snapshots before save `11`; every changed and retained byte must match. After save, another two snapshots must match before publishing state. Any ignored SET, unexpected cross-field mutation or unstable read prevents save and requires a deliberate fresh read. Post-save disagreement also invalidates displayed state; it does not issue an automatic rollback. Transport uncertainty, malformed framing, cancellation or timeout closes the session and prevents retry traffic. No readback claims power-cycle persistence or flash endurance.

## Verification

The independent fixture imports no production codec. New literal 40-byte vectors include an unknown keyboard action, nonzero parameters, a non-default bottom action and unusual wheel data, allowing full-frame assertions to detect resets or truncation. Tests cover table expansion/shrink, active removal, sparse inputs, complete AA framing, opcode-only updates, stale opaque bytes, ignored writes, pre-save cross-field corruption, post-save mismatch, lost readback and cancellation. Existing lifecycle and descriptor tests remain in place with their read cycles extended to include AA.

The original-source verifier passed. The 54 existing Prime Mini tests passed after adding AA snapshots; the control suite adds 21 cases. Scoped ESLint passed. Project TypeScript checking passed after the separate INZONE BufferSource issue was repaired. Physical hardware, OS transport, persistence after power-cycle and other firmware builds remain unverified.

The later [linked-table input snapshot repair](steelseries-table-input-snapshot-20261021.md) makes validation and serialization use the same captured X/Y values, including direct API inputs with getters. It records separate before/after checks.
