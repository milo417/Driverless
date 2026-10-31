# Rival 5 native read and preserving-write contract — 2026-10-21

The retained original **SteelSeries Rival 5 `1038:183c`, firmware `1.0.16 +344d4866`** establishes native DPI, active-stage and polling reads. The experimental implementation reads actual state, preserves all five stored DPI slots, and independently checks live state before and after save. Hardware acceptance and power-cycle persistence remain unobserved. No vendor application, firmware, or physical device was executed.

The [machine-readable evidence](../../research/artifacts/steelseries-rival5-20261021.json) records source hashes, exact descriptors, all 24 command records, checked native instruction bytes, and all 180 DPI mappings from the original host descriptor. Fresh raw-binary disassembly and its repeatable byte verifier are retained in `.mouselab-local/strengthen-goal-20261021/rival5/`.

## Original source and scope

The GG 118 retained image is `.mouselab-local/pipelines/brand-round2-20260908/steelseries/unpacked/apps/engine/firmware/272111676/firmware-rival-5-v1.0.16+344d4866.bin`, 38,912 bytes, SHA-256 `45229dadbe832a79884e6df9380098b6eb3d499fcf336b4195ed8670772ca8df`. The adjacent original `version.json` and decrypted original `rival-5.scm` independently identify the version and wired product. The upstream OpenMouse Rival 5 source supplied a comparison lead, including the write-only limitation to investigate. It supplies none of the native conclusions here.

The runtime image base is **`0x08005000`**: the initial vector contains stack `0x20004000` and reset `0x08005435`, whose target at file offset `0434` contains the startup routine. Callback records at file offset `832c` point into actual routines when interpreted at this base. GNU ARM objdump directly disassembled the original image with binary input, forced Thumb and that base; no emulator or native execution was used.

The separate Rival 5 Destiny 2 image and bootloader `183d` are excluded. A matching name or nearby product ID does not select this adapter. Only the reviewed full firmware string permits reading settings or writing them after connection.

## USB boundary

Device descriptor `0x0800d660` establishes VID `1038` and PID `183c`. The 109-byte configuration at `0x0800d5b8` contains four HID interfaces. **Interface 0** is the configuration channel, with endpoint `81` IN, max packet 64. Its report descriptor at `0x0800d490` is:

```text
06 c0 ff 09 01 a1 01 06 c1 ff 15 00 26 ff 00 75 08
09 f0 95 40 81 02 09 f1 95 40 91 02
09 f2 96 00 02 b1 02 c0
```

The top-level collection is usage page `ffc0`, usage `1`: **64-byte Input, 64-byte Output, 512-byte Feature, no report IDs**. Separate sync interface 2 uses `ffc1/1`; the host source explicitly names that sync interface. Interface 1 carries mouse input; interface 3 carries keyboard/media reports. The adapter requires exactly the reviewed control collection and report lengths. The Prime Mini's interface number, sync usage page, feature size and 16-bit DPI encoding do not apply here.

The original host descriptor uses `report_id=00` in a 65-byte HIDIO host buffer. That is the API's unnumbered-report placeholder, excluded from the 64-byte firmware payload. The corresponding WebHID construction is `sendReport(0, payload64)`; an `inputreport` has `reportId=0` and its `data[0]` is the command echo. No browser/OS transport trace was captured.

Native USB class setup `0x080056ac` handles report requests with a maximum length of 512; its transfer completion `0x08005628` forwards the payload and mode to the registered callback `0x080077fc`. The normal dispatcher `0x08007824` zeroes a 64-byte response, masks the command with `7f`, and selects the getter at command-record offset 4 when the high bit is set. Getter output starts at response byte 1, after the echoed high-bit command. Normal replies send **exactly 64 bytes** on endpoint `81` (`0x080078a4`). The Feature buffer follows a separate route and is not the normal query transport.

## Packet contract

All offsets describe canonical 64-byte USB payloads, excluding the host report-ID placeholder. Short requests/replies are zero padded.

| Request | Reply prefix | Native getter |
|---|---|---|
| `90` | `90` then ASCII `1.0.16 +344d4866` | `0x0800779c` |
| `ab` | `ab selector` | `0x0800721c` |
| `ac index` | `ac enabled code` | `0x08007310` |
| `ad` | `ad count active code0 code1 code2 code3 code4` | `0x08007344` |
| `ae` | `ae active` | `0x0800737c` |

The native firmware getter always copies the full version/build literal at `0x0800d31a` using bounded string-copy `0x0800cbe0`. It does not use Prime Mini's hash selector. The meaningful version is 16 ASCII bytes followed by zero padding within the 64-byte report. The host incoming `bytearray(size32)` declaration does not mean a 32-byte wire response or an unprefixed version string.

`ad` obtains count, active index and all five one-byte codes from shared native configuration. Count must be 1 through 5 and active must be less than count. `ac index`, with index 0 through 4, independently returns whether the slot is enabled (`index<count`) and the slot's stored code, including disabled slots. `ae` independently returns the active index. All five `ac` replies and `ae` must agree with `ad`.

The original host `rival-5.scm` contains an explicit, non-linear mapping of 180 codes to 100–18,000 DPI, in steps of 100. Every entry was independently extracted and is retained in the JSON. Examples: `00=100`, `04=400`, `09=800`, `12=1600`, `d6=18000`. **Code zero is valid 100 DPI.** Unmapped native values are exposed only as opaque stored bytes; the implementation does not apply the host translator's fallback arithmetic. An unknown enabled code hides DPI editing while leaving independently readable polling available. Disabled bytes remain byte-for-byte preserved.

Polling selectors are `1=1000`, `2=500`, `3=250`, `4=125` Hz. The original host values and native setter's range check corroborate each other. No USB cadence was measured. An unknown selector hides polling editing without inventing a value or suppressing readable DPI.

## Preserving write behavior

| Write | Native setter | Relevant behavior |
|---|---|---|
| `2d count active <five codes>` | `0x080076c4` | Accepts count1..5 and active<count; copies all five bytes and reapplies selected CPI |
| `2e index` | `0x08007698` | Accepts index<count and reapplies CPI |
| `2b selector` | `0x08007234` | Accepts only selectors1..4 |
| `11` | `0x08007678` | Saves three profile records through `0x08006214` |

The dispatcher produces a generic `[command,00]` acknowledgment. Invalid setters can still return that acknowledgment, so it cannot establish that a setting changed. The session uses two complete independent read cycles for each snapshot and checks the user's displayed snapshot against fresh state immediately before SET. It then independently reads back the requested and preserved fields before SAVE, and again after SAVE. A mismatch prevents optimistic publication; a mismatch before SAVE sends no SAVE. Unchanged settings do not write or save.

The session serializes exchanges, requires experimental read/write confirmation through the existing runtime contract, reserves ownership across asynchronous open/close, validates every descriptor boundary, and terminates on malformed, foreign, unsolicited, mismatched or timed-out reports. Cancellation blocks later traffic. A failed or timed-out close retains ownership until successful completion, preventing another session from taking over a live handle. Returned state and events are detached from the preserving snapshot.

The independent synthetic device fixture imports no production codec. Its literal native framing and intentionally opaque disabled codes catch cross-model LE16 errors, default-state overwrites and matching encoder/decoder mistakes. Tests also cover ignored setters, early/late readback mismatches, firmware/descriptor gates, read consent, queued stale edits, invalid input, partial capability degradation, cancellation and close races. Synthetic tests do not establish physical behavior.

Live readback after SAVE proves current state only; a device that ignores persistence can return the same live bytes. No persistence-confirmed flag or hardware-verified capability is published. Lighting, reset, bootloader and firmware operations remain outside this implementation. The later bounded button-mapping extension is documented below.

## Complete linked stage tables

The runtime also exposes complete one-to-five-stage linked X/Y tables through the same original native batch setter documented above. Every requested row has equal X/Y and must lie on the model's exact original grid. The active index remains unchanged; shrinking past it is rejected before I/O. All raw slots beyond the new count remain untouched, including opaque disabled values and newly disabled stages. Expanding requires explicit new values; no defaults or guessed active stage are inserted. Current enabled unknown values withhold this capability.

The table is built synchronously from the displayed snapshot, so caller mutation and queued stale edits cannot replace a later baseline. Existing full preflight, independent live readback before SAVE and complete post-SAVE readback apply unchanged. The shared `tests/hid-steelseries-linked-tables.test.mjs` uses each model's independent raw fixture and checks exact differing wire formats, disabled-byte preservation, growth/shrinkage, sparse/invalid input, no-op, unknown values, input capture, ignored SET, collateral changes and post-SAVE drift. Prime's raw serializer now rejects sparse words rather than coercing missing words to zero. These additions do not broaden firmware, device or physical validation scope.


## Interactive shared-controls check, 2026-10-21

Ego Lite exercised the real React controls against independent synthetic devices. Rival 5 changed a linked stage, added a fourth stage, and blocked all write controls after an intentionally ignored SET without sending SAVE. Gen 2 rejected an off-grid 1150 DPI draft and changed X to1200 while retaining Y1600. Prime shrank its table to two stages, saved850 DPI, retained disabled raw words and disabled deletion of the active last stage. [Recorded results](../../research/artifacts/steelseries-table-ui-20261021.json) include source hashes. These are browser/synthetic checks, not hardware acceptance. No screenshot was available because the browser window was minimized.

The later [linked-table input snapshot repair](steelseries-table-input-snapshot-20261021.md) makes validation and serialization use the same captured X/Y values, including direct API inputs with getters. It records separate before/after checks.


## Complete firmware identity refreshed around every settings observation

The session now repeats this model's own already-qualified full firmware GET before and after **each** configuration cycle. Two complete cycles must agree, including both64-byte firmware frames and all previously preserved raw settings. The redundant first-connect-only version query is removed; the first configuration cycle now performs the same exact build gate before any settings query. Initial/repeated connect, deliberate read, unchanged intent, stale-display preflight, postSET/preSAVE and postSAVE all use this route. Each public setter, including full tables and any model-qualified basic buttons, retains its existing behavior and raw-field preservation.

Every version response must pass this model's original framing, ASCII/NUL/padding decoder and equal the complete reviewed version/build constant. Firmware frames participate in snapshot equality. Another numeric version, a correct version prefix with a different final build character, version-only text, malformed/short/padded responses, cancellation or timeout terminate the session; neither cached state nor cached identity can authorize a subsequent SET/SAVE. A mismatch afterSET prevents SAVE; a mismatch afterSAVE rejects completion and publication, while retaining the fact that SET/SAVE were already sent. This is an observation boundary, not image authentication, atomic USB identity, or evidence that real devices can change firmware without disconnecting.

`tests/hid-steelseries-firmware-refresh.test.mjs` passes123 source-derived synthetic checks across the four refreshed runtimes and unchanged Prime+ negative control. Its independent per-model raw fixtures exercise the45 reproduced pre-repair phases, every public setter entry, model-specific full request selectors/echo rules, first/last firmware cancellation with late input, no-op reads, exact three write windows, opaque peers, valid-build drift, malformed/absent firmware replies and a malformed settings reply after valid firmware. The prior family suites ran338 checks:336 passed initially; two literal command offsets required the new exact cycle length and then passed their targeted rerun. Targeted TypeScript and ESLint pass. Earlier native hashes, qualification limits and historical synthetic results above retain their original meaning; no new hardware, firmware execution or original program execution occurred.

The replayable pre-repair source snapshots,45-case baseline, verification logs and source hashes are retained under `.mouselab-local/strengthen-goal-20261021/steelseries-firmware-refresh/`. The baseline script loads saved preimages so it remains reproducible after the production repair. Shared capability catalog/harness integration is maintained separately.


## Source-numbered B1–B5 button actions

The original native mapping getter is implemented independently of the other SteelSeries families. Command table `0800d32c` binds `aa` to getter `0800729c`, which copies **45 physical bytes plus 10 wheel bytes** from live RAM `200018b5`/`200018e2`. The normal reply is exactly `aa + 55 observed bytes + 8 zero bytes`. Setter `080072d8` accepts `2a + 55 bytes + 8 zero bytes` and copies all eleven five-byte records unchanged. Its `2a 00` acknowledgment is generic and needs independent GET verification. The original SCM's `repeat 11` is correct; its “8 button mappings, 2 wheel mappings” comment is stale. Native count nine at `0800643a` resolves the actual layout as **nine physical slots and two wheel slots**.

The original physical-input loop `08006664` scans nine bits; mapper `0800bea4` selects record `5 × bitIndex` using the live pointer established by initializer `08006384`. Own mouse interpreter `0800bd2c` maps function1..5 to the corresponding mouse-button bit without reading the four auxiliary bytes. Press/release handlers have no additional action for these functions. The source proof records native GPIO register addresses/masks, exact call bindings, bytes and hashes; no Mini/Gen2 mapping frame was borrowed.

GG118 `render/166.js` maps Rival5 configuration to module38126, which imports trigger86331 and pairs trigger index0..10 with the corresponding native record. Its physical labels/hotspots are B1..B9, followed by scrollUp/scrollDown. Original default records1..5 use functions1..5, records6..8 use keyboard defaults with auxiliary codes3a/3b/3c, record9 uses CPI30, then wheel31/32. These defaults prove intent and layout; they never supply a runtime baseline. Original CSS and the original side image place B4 at the rear side button and B5 at the front side button; this is a visual interpretation of original assets. The original labels are `button4`/`B4` and `button5`/`B5`, not an OS navigation guarantee.

The runtime therefore exposes only `buttonActions`/`setButtonAction` for source-numbered **Button B1 through Button B5**. Actions are left click, right click, middle click, Mouse button4 and Mouse button5; the latter two use neutral labels. B6..B9 and wheel records remain outside the controls. An unknown current function is reported as opaque `raw:xx`, with no options for that slot; direct writes to it reject before I/O. A known editable primary click must remain among B1..B5; the options and codec both enforce this application policy. No disable, keyboard, macro, CPI or wheel writer is exposed.

Every existing DPI, active-stage, table and polling snapshot now includes the entire independently read55-byte mapping frame, between the opening and closing fresh full-firmware GETs. A button edit captures its displayed baseline and changes only the target function byte, retaining all54 other mapping bytes, including nonzero inactive target parameters, all other physical records and both wheel records. Full preflight, repeated live readback before SAVE and repeated post-SAVE readback compare both mapping and core fields. A no-op still refreshes the complete snapshot and sends no SET/SAVE. Unknown records remain opaque; stale or collateral changes require a new read and never produce optimistic publication. Transport uncertainty remains terminal, with existing ownership/cancellation/publish guards retained.

Native SAVE11 calls all three profile routes. The mapping record starts at RAM `200018b4`: schema byte0, table bytes1..55, other bytes56..67, checksum68..71. Route1 checksums68 bytes and programs72 bytes in its flash erase page beginning `0800f000`, with2048-byte page spacing. It is not a dedicated mapping-only commit, and mapping GET does not observe every unrelated persisted byte. The wrapper ignores native save results, so ACK/live readback still cannot prove power-cycle persistence.

The independent fixture imports no production codec and retains55 literal bytes with distinct nonzero auxiliary values and B6..B9/wheel records. [The dedicated regressions](../../tests/hid-steelseries-rival5-buttons.test.mjs) cover exact55-byte frames, unknown/invalid controls, primary protection, full preservation, queued stale edits, all existing setters' mapping preflight, ignored/collateral SET, post-SAVE drift, malformed mapping traffic, cancellation and fresh firmware boundaries. Existing core, complete-table and shared fresh-firmware suites remain part of validation. The retained local source verifier passes74 static original-source checks plus25 independent preservation arithmetic cases; those are not hardware observations. The machine-readable artifact contains the exact original spans and UI archive anchors.

## Independent UI follow-up, 2026-10-21

The integrated B1–B5 editor also passed 20 independent original-image checks and nine actual HardwareControls / command-dispatch / session scenarios in React/jsdom. Eight changed mappings preserved the other 54 bytes of the 55-byte live image; a mismatched firmware identity rejected at the first fresh firmware GET with no SET, SAVE or publication. Unknown rows, last-primary protection and restoring a primary button were exercised. The evidence is retained in `independentButtonReview` in the JSON artifact. These are source-derived synthetic transport checks, not browser, physical HID or power-cycle validation.
