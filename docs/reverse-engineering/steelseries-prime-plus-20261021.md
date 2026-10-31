# SteelSeries Prime+ wired native contract — 2026-10-21

The original GG 118 **Prime+ `1038:182c`**, firmware **`1.0.16+c4f2004`**, independently establishes current DPI, five stored DPI words, enabled stage values, active stage and polling rate. The dedicated codec and session use that exact identity. They remain experimental and unverified on physical hardware. No firmware, original application or device I/O was executed.

This is a separate original-image review. Similar core frames in regular Prime are not evidence for Prime+. The original Prime+ host descriptor explicitly includes `prime_base.scm`; its native firmware has its own 38-record command table and different callback addresses. No regular Prime or Mini codec is imported by this implementation. Shared lifecycle patterns use the project's existing HID closer.

The [machine-readable contract](../../research/artifacts/steelseries-prime-plus-20261021.json) contains hashes for the original firmware, version metadata and both host descriptors, all 38 callback entries, exact native excerpt bytes and hashes. Repeatable parsing and Capstone disassembly are retained under `.mouselab-local/strengthen-goal-20261021/primeplus/`. The original package source is [SteelSeries GG 118](https://engine.steelseriescdn.com/SteelSeriesGG118.0.0Setup.exe).

## Original identity and mapping

The retained image is `unpacked/apps/engine/firmware/272111660/firmware-prime-plus-v1.0.16+c4f2004.bin`, **47,104 bytes**, SHA-256 **`9a31a6952db2895fb5cd4b355db54ecd8031c13dfc94043f7d6a9448d0bda815`**. Its adjacent `version.json` independently names `prime_plus` and the complete version.

The raw image maps at **`08005400`**. Native version GET `0800b9e4` loads literal `0800fe25` at `0800b9fc`, resolving to original file offset `aa25`, the complete version ASCII and NUL. This fixes the address mapping independently of other models. Reset vector is `0800e1a5`.

`prime_plus.scm` explicitly declares product `1038182c`, bootloader `1038182d`, control usage `ffc0:0001`, shared host include `prime_base`, initial sleep 500 ms, post-deploy sleep 200 ms and supported firmware `1.0.16+c4f2004`. The included original host source defines five LE16 CPI words, 50-DPI units, 1–5 enabled levels and up to 18,000 DPI. Command spacing begins at 30 ms; the session keeps that conservative spacing and never performs a sensor-unlock sequence.

Only PID `182c` is matched. Bootloader `182d`, regular Prime `182e`, Prime Mini `184d` and edition IDs are rejected. A name or similar USB report shape does not grant compatibility.

## USB transport

Original USB device descriptor at file `ad54` identifies `1038:182c`. Configuration at `ad68` has four interfaces. Control interface 0 uses endpoint **`81 IN`**, packet size 64, interval 1. Its 37-byte report descriptor at file `b1c0` is:

```text
06 c0 ff 09 01 a1 01 06 c1 ff 15 00 26 ff 00 75 08
09 f0 95 40 81 02 09 f1 95 40 91 02
09 f2 96 82 02 b1 02 c0
```

It declares an unnumbered `ffc0:1` Application root with **Input 64, Output 64 and Feature 642 bytes**. Normal commands use WebHID `sendReport(0,payload64)`, and Input events must have `reportId=0` and exactly 64 payload bytes. The host HIDIO buffer size 65 includes its API report-zero placeholder; that placeholder is not copied into the WebHID payload. Feature transfers are outside this implementation.

The matcher requires one exact, childless control root and these capacities, rejects missing or ambiguous reports and does not probe another interface. The public factory also requires the actual Output and event APIs. OS/browser exposure has not been verified on physical hardware.

## Native dispatcher and core frames

The original 38-record table is at file `9e78`, runtime `0800f278`. Dispatcher `0800c090–0800c0f8` clears the normal response buffer and initializes length 64. It masks request command with `7f`; the high bit selects GET rather than SET. Table address arithmetic is `0800ef5c+31c`, which resolves to this image's table. Getter argument 3 points directly at response payload byte 0: **normal replies do not echo the opcode**.

The normal completion at `0800c5fe–0800c620` sends exactly 64 bytes on endpoint `81` whenever response length is nonzero. A handler that sets length zero emits no normal Input response.

All requests below are zero-padded to 64 payload bytes; all replies are also exactly 64 bytes. Byte offsets exclude the host placeholder.

| Request prefix | Reply prefix | Original callback |
| --- | --- | --- |
| `90 00` | ASCII `1.0.16+c4f2004`, NUL and zeros | `0800b9e4` |
| `e1` | count at 0, active at 1, five LE16 raw words at 2–11 | `0800735c` |
| `d3 index` | enabled at 0, stored LE16 units at 1–2 | `08007490` |
| `e6` | zero-based active index at 0 | `0800734c` |
| `dd` | polling selector at 0 | `080073f0` |
| `61 count active <five LE16 words>` | **No Input reply** | `08007800` |
| `66 index` | **No Input reply** | `080077d8` |
| `5d selector` | 64 zeros; no acceptance field | `080073d8` |
| `59 00` | 64 zeros; no persistence proof | `0800956c` |

The firmware getter copies and zero-fills up to 64 bytes through `0800ef30`; the full build string is required. Polling SET accepts selectors 1–4. Native `0800cca6–0800ccbc` computes divisor `1 << (selector-1)` and `0800ca40–0800ca54` consumes the countdown. The nominal mapping used here is 1=1000, 2=500, 3=250, 4=125 Hz; these are source-derived interval semantics, not measured hardware rates. The batch SET copies all ten CPI bytes, including disabled stored words, and validates count/index only partially. The application boundary validates requested enabled values as 50–18,000 DPI in steps of 50; every other word comes from an actual GET and is retained verbatim. D3 independently returns each slot's enabled flag and raw stored word.

Active-stage SET checks its index against current count and reapplies that stored CPI. Both batch and active setters explicitly suppress Input replies. Polling and SAVE leave the cleared 64-byte normal response intact. SAVE calls `08009398`; its all-zero transport response does not establish storage success, reconnect retention or power-cycle persistence.

## Session and preservation

Each complete read cycle performs full firmware GET, whole DPI table GET, all five independent D3 slot reads, independent active-stage GET, polling GET and another full firmware GET. Two complete cycles must agree. Firmware bytes are checked before any setting query and around every configuration observation; another full version or unexpected padding terminates the session. Unknown raw CPI or polling values are retained without guessed defaults; only the affected editing capability is withheld.

The session exposes scalar DPI, enabled stage DPI edits, complete 1–5-stage linked DPI tables, active-stage selection and polling rate. Table edits preserve the active index and reject removing it; all newly disabled or already disabled raw words remain unchanged. Newly enabled values require explicit valid X/Y pairs. OLED, LOD, lighting, buttons, macros, profile switching, reset and firmware updates are not exposed.

A confirmed edit captures a copy of the displayed raw configuration when invoked. Serialized preflight repeats all independent reads and requires equality with that snapshot. Unchanged intent performs no SET or SAVE. A real edit sends one setting command, waits, and repeats the independent readback. Only an exact match permits one SAVE. It waits and independently reads again after SAVE. All five words, disabled slots, count, active stage, polling selector and full firmware bytes participate in comparisons. This does not assert preservation of unrelated device features that were not read by this core scope.

A changed baseline requires explicit reread. An ignored setting never triggers SAVE. Transport uncertainty terminates the session without automatic setting retry. Wrong report IDs, foreign Input events, unsolicited normal replies, invalid lengths/padding, mismatched slot/active data and timeouts fail closed. No command echo or transaction ID is invented; the single pending request and independent repeat reads are essential limitations of this native transport.

Owned handle cleanup, cancellation, unplug, late open and failed-close retry use the common HID closer. Final publication checks the session is still connected. Returned state and event details are independent copies and cannot replace the captured raw baseline.

## Validation

The local source script verifies **57 static assertions**, including original identity, image mapping, exact USB descriptor, all 38 table records and the six core GET/SET associations. Fourteen native instruction spans are saved with raw hashes and annotated disassembly. The independent synthetic fixture imports no production codec, and a test pins its identity and wire contract to this separate original artifact.

Targeted tests cover exact request/reply framing, independent slot reads, disabled raw-word preservation, strict identity, no-op, explicit consent and invalid input, stale queued intent, ignored SET, independent readback before and after SAVE, unknown values, response faults, cancellation and ownership. Dedicated tests also change the full firmware before a setting, after SET and after SAVE; none may publish a changed identity as successful control.

Synthetic checks do not establish hardware acceptance or browser/OS compatibility. No physical I/O, vendor application or firmware code was executed, and no power-cycle persistence test was performed.

The codec/session tests pass **44/44** checks and the separate native-contract tests pass **6/6**, for **50 total** passing tests. Targeted ESLint reports zero errors or warnings; `npx tsc --noEmit --incremental false` passes. Logs and final source hashes are retained in `primeplus/validation.json`; these test results do not change the hardware evidence level.

### Complete-table follow-up

The native batch handler at `08007804–08007818` independently checks count minus one against four and writes count/active fields before all five CPI words. This and the exact Prime+ host include establish the count editor; no additional opcode or guessed field is introduced. Nine table-specific regressions pass, covering grow/shrink, retained active/disabled slots, invalid and sparse values, no-op, copied queued intent, stale edits, ignored SET, collateral change and post-SAVE drift. Existing core checks are recorded separately from this follow-up.

After this change, all 50 core/native tests passed again in `table-core-tests.log`; the nine table regressions passed separately in `table-tests.log`, and scoped lint passed. `table-validation.json` records current hashes. The source verifier now writes `native-evidence.json` locally so rechecking original bytes cannot overwrite public implementation results.

The later [linked-table input snapshot repair](steelseries-table-input-snapshot-20261021.md) makes validation and serialization use the same captured X/Y values, including direct API inputs with getters. It records separate before/after checks.

## Later button and LOD qualification

The [original-native follow-up](steelseries-prime-family-buttons-lod-20261021.md) finds the ordinary `DB` mapping getter is a stub on this exact firmware; the alternative filesystem read remains separately unqualified. Prime+ LOD selector readback likewise does not prove physical threshold application. These findings retain the existing button/LOD exclusions.
