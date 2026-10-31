# Wired Prime native contract and experimental session — 2026-10-21

The original GG 118 regular wired Prime image independently establishes core DPI stages and polling for `1038:182e`, firmware `1.0.15+4244c08`. The new codec and session are experimental and remain unverified on physical hardware. No vendor executable, firmware code, or device I/O was executed.

The [machine-readable contract](../../research/artifacts/steelseries-prime-wired-20261021.json) records hashes, all 25 native command-table entries, native excerpt bytes and locations, and limitations. Original retained source is `.mouselab-local/pipelines/brand-round2-20260908/steelseries/`. The repeatable local verification script and fresh GNU ARM objdump disassembly are under `.mouselab-local/strengthen-goal-20261021/primewired/`.

## Original sources and mapping

Firmware `unpacked/apps/engine/firmware/272111662/firmware-prime-v1.0.15+4244c08.bin` contains 47,104 bytes, SHA-256 `205faae43e6a0109167c1f301b5825ab55bc2aa14d0d2f508001dfc92e264662`. Its raw image maps at `08005400`. This mapping is cross-checked by native version getter `08008d7c`: its PC-relative literal at `08008d94` is pointer `0800c3b3`, which resolves to original file offset `6fb3`, the ASCII string `1.0.15+4244c08` plus NUL. Reset-vector address is `0800b215`. A raw file offset is not itself a runtime address.

Host `prime.scm` declares regular PID `182e`, bootloader `182f`, usage `ffc0:1`, includes `prime_base`, and names the firmware. `prime_base.scm` separately establishes host HIDIO buffers of 65 bytes including report-zero placeholder, commands, five LE16 CPI values, 50-DPI units and advertised maximum 18,000 DPI. It also specifies initial 30 ms between commands, reduced to 10 only after sensor unlock; the session conservatively retains 30 ms.

`prime_r6.scm` declares PID `182a`, bootloader `182b`; `prime_neo_noir.scm` declares PID `1856`, bootloader `1857`. These host IDs are evidence only. Their distinct native images have since received separate static review, but new runtime admission remains withheld under the [receive-boundary correction](steelseries-prime-receive-boundary-20261021.md); the matcher still rejects them. Prime Mini's protocol was not reused as protocol evidence.

## USB transport is distinct from Prime Mini

Original device descriptor is at file offset `7088`, configuration at `709c`, and the control report descriptor at `7298`. Control interface **0** uses endpoint **81 IN**, max packet 64. The descriptor is:

```text
06 c0 ff 09 01 a1 01 06 c1 ff 15 00 26 ff 00 75 08
09 f0 95 40 81 02 09 f1 95 40 91 02
09 f2 96 82 02 b1 02 c0
```

This declares unnumbered report zero, 64-byte Input, 64-byte Output and **642-byte Feature** reports. WebHID normal commands therefore use `sendReport(0, payload64)` and Input events with `reportId=0`. Payload byte zero is the command, with no extra report-ID placeholder. Feature transfer is separate and is not used by the implementation.

Native dispatcher `080091aa` zeroes the normal response buffer and initializes response length to 64. `080091e2` masks the command with `7f`, uses its high bit to choose GET/SET from the 25-record table at runtime `0800c11c` / file `6d1c`, then passes the response buffer directly as argument 3. **There is no response command echo.** Normal completion `08009818` sends a fixed 64-byte response on endpoint `81` when the handler's response length is nonzero; zero length suppresses Input entirely.

## Core frames

All frames below are exactly 64 bytes with zero padding, excluding the host report-ID placeholder. Response prefixes start at payload byte zero.

| Request prefix | Response prefix | Native handler |
|---|---|---|
| `90 00` | ASCII `1.0.15+4244c08`, NUL/zeros | `08008d7c` |
| `dd` | polling selector | `0800621c` |
| `d3 index` | enabled, unitsLo, unitsHi | `0800622c` |
| `e1` | count, active, five LE16 raw units | `08006188` |
| `e6` | active index | `08006178` |
| `61 count active <five LE16 units>` | **No Input response** | `080064c0` |
| `66 index` | **No Input response** | `08006498` |
| `5d selector` | 64 zeros; no acceptance field | `08006204` |
| `59 00` | 64 zeros; no persistence proof | `08007a20` |

Polling selectors are `1=1000`, `2=500`, `3=250`, `4=125` Hz. Native polling SET accepts only 1..4. DPI count is 1..5, active is zero based and must be less than count. Five stored words always exist. D3 independently returns the enabled flag (`index<count`) and stored word for each of indices 0..4. Unknown raw units remain preserved and are not replaced by defaults.

Native batch SET stores all ten bytes, with partial count/index validation and no per-unit range checks. The host boundary validates requested enabled DPI as 50..18,000 in steps of 50, and retains every other stored word, including disabled zero or opaque values. Active SET checks index against stored count and reapplies its CPI. These handlers explicitly set response length to zero. Polling and save leave the initial response length unchanged; the zero reply is only a transport response. Save calls `080079b8`; no power-cycle test was performed.

## Session behavior and validation

The public factory matches only regular Prime with exactly one `ffc0:1` collection, unnumbered Input/Output 64 and Feature 642, and rejects ambiguous/nested descriptors or missing Output API. It requires the existing experimental read confirmation, then verifies the complete firmware string before reading settings.

Each stable snapshot consists of two complete cycles: whole DPI table, all five independent slot reads, independent active-stage read, and polling. Every edit rechecks the live snapshot against the displayed snapshot, sends only its bounded setting command, verifies the requested and preserved fields with independent complete cycles, saves, and repeats complete independent readback. Unknown active DPI disables DPI controls, while unknown polling disables only polling. Invalid/stale readbacks never publish optimistic success. Cancel, disconnect, timeout, foreign events and transport errors invalidate state; existing shared HID-close behavior retains ownership through late open/close and failed close.

Tests use an independent source-derived synthetic device with literal native frames, no production codec import, and offset DataViews. They exercise preserving writes, unchanged/no-save behavior, malformed replies, ignored writes, stale/queued edits, firmware rejection, unknown fields, cancellation, disconnect, timeout, ownership and close races. They are not physical captures and cannot establish actual hardware timing, persistence, endurance or OS/browser acceptance.

Because native replies carry no transaction identifier or opcode echo, the session strictly serializes requests and checks structural padding and independent snapshots. This does not establish a transaction-correlation guarantee for arbitrary delayed external traffic. Only the regular reviewed firmware is enabled; no reset, bootloader, file transfer, firmware update, button or lighting operation is exposed.

## Complete linked stage tables

The runtime also exposes complete one-to-five-stage linked X/Y tables through the same original native batch setter documented above. Every requested row has equal X/Y and must lie on the model's exact original grid. The active index remains unchanged; shrinking past it is rejected before I/O. All raw slots beyond the new count remain untouched, including opaque disabled values and newly disabled stages. Expanding requires explicit new values; no defaults or guessed active stage are inserted. Current enabled unknown values withhold this capability.

The table is built synchronously from the displayed snapshot, so caller mutation and queued stale edits cannot replace a later baseline. Existing full preflight, independent live readback before SAVE and complete post-SAVE readback apply unchanged. The shared `tests/hid-steelseries-linked-tables.test.mjs` uses each model's independent raw fixture and checks exact differing wire formats, disabled-byte preservation, growth/shrinkage, sparse/invalid input, no-op, unknown values, input capture, ignored SET, collateral changes and post-SAVE drift. Prime's raw serializer now rejects sparse words rather than coercing missing words to zero. These additions do not broaden firmware, device or physical validation scope.


## Interactive shared-controls check, 2026-10-21

Ego Lite exercised the real React controls against independent synthetic devices. Rival 5 changed a linked stage, added a fourth stage, and blocked all write controls after an intentionally ignored SET without sending SAVE. Gen 2 rejected an off-grid 1150 DPI draft and changed X to1200 while retaining Y1600. Prime shrank its table to two stages, saved850 DPI, retained disabled raw words and disabled deletion of the active last stage. [Recorded results](../../research/artifacts/steelseries-table-ui-20261021.json) include source hashes. These are browser/synthetic checks, not hardware acceptance. No screenshot was available because the browser window was minimized.

The later [linked-table input snapshot repair](steelseries-table-input-snapshot-20261021.md) makes validation and serialization use the same captured X/Y values, including direct API inputs with getters. It records separate before/after checks.

## Later button and LOD qualification

The [original-native follow-up](steelseries-prime-family-buttons-lod-20261021.md) finds the ordinary `DB` mapping getter is a stub on this exact firmware; the alternative filesystem read remains separately unqualified. Prime+ LOD selector readback likewise does not prove physical threshold application. These findings retain the existing button/LOD exclusions.


## Complete firmware identity refreshed around every settings observation

The session now repeats this model's own already-qualified full firmware GET before and after **each** configuration cycle. Two complete cycles must agree, including both64-byte firmware frames and all previously preserved raw settings. The redundant first-connect-only version query is removed; the first configuration cycle now performs the same exact build gate before any settings query. Initial/repeated connect, deliberate read, unchanged intent, stale-display preflight, postSET/preSAVE and postSAVE all use this route. Each public setter, including full tables and any model-qualified basic buttons, retains its existing behavior and raw-field preservation.

Every version response must pass this model's original framing, ASCII/NUL/padding decoder and equal the complete reviewed version/build constant. Firmware frames participate in snapshot equality. Another numeric version, a correct version prefix with a different final build character, version-only text, malformed/short/padded responses, cancellation or timeout terminate the session; neither cached state nor cached identity can authorize a subsequent SET/SAVE. A mismatch afterSET prevents SAVE; a mismatch afterSAVE rejects completion and publication, while retaining the fact that SET/SAVE were already sent. This is an observation boundary, not image authentication, atomic USB identity, or evidence that real devices can change firmware without disconnecting.

`tests/hid-steelseries-firmware-refresh.test.mjs` passes123 source-derived synthetic checks across the four refreshed runtimes and unchanged Prime+ negative control. Its independent per-model raw fixtures exercise the45 reproduced pre-repair phases, every public setter entry, model-specific full request selectors/echo rules, first/last firmware cancellation with late input, no-op reads, exact three write windows, opaque peers, valid-build drift, malformed/absent firmware replies and a malformed settings reply after valid firmware. The prior family suites ran338 checks:336 passed initially; two literal command offsets required the new exact cycle length and then passed their targeted rerun. Targeted TypeScript and ESLint pass. Earlier native hashes, qualification limits and historical synthetic results above retain their original meaning; no new hardware, firmware execution or original program execution occurred.

The replayable pre-repair source snapshots,45-case baseline, verification logs and source hashes are retained under `.mouselab-local/strengthen-goal-20261021/steelseries-firmware-refresh/`. The baseline script loads saved preimages so it remains reproducible after the production repair. Shared capability catalog/harness integration is maintained separately.

## Receive-boundary qualification reopened

The later [own-image USB follow-up](steelseries-prime-receive-boundary-20261021.md) confirms a conditional zero-count completion path can republish historical request bytes, including an earlier low-bit SET opcode under the stated preconditions. This is not a reproduced hardware or WebHID failure. Successful actual64 transfer remains consistent with this contract, but software64 framing, firmware gates and matching readbacks do not prove actual fresh delivery. The existing opt-in experimental runtime and writers remain unchanged; the new limitation is unresolved and must accompany any reuse of this qualification. R6 and Neo Noir remain unregistered.
