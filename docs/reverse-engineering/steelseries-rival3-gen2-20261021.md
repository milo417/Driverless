# Wired Rival 3 Gen 2 native settings contract — 2026-10-21

The original SteelSeries GG 118 package independently establishes a normal 64-byte Output/Input configuration channel and live DPI, active-stage, polling and complete button-mapping getters for **wired `1038:1870`, firmware `1.1.6 +e57ff6a1`**. The new experimental adapter reads real state, preserves all ten raw XY table bytes and all forty button-mapping bytes, and requires independent live readback before saving a change. It makes no hardware acceptance or persistence claim.

[Machine-readable evidence](../../research/artifacts/steelseries-rival3-gen2-20261021.json) records hashes, exact descriptor bytes, all 25 native callback records, addresses and expected response bytes. The repeatable read-only script and fresh GNU Thumb disassembly are retained under `.mouselab-local/strengthen-goal-20261021/rival3gen2/`. No vendor executable, firmware or device I/O ran; no REA session was opened.

## Original source and exact scope

Original firmware: `.mouselab-local/pipelines/brand-round2-20260908/steelseries/unpacked/apps/engine/firmware/272111728/firmware-rival-3-v2-v1.1.6+e57ff6a1.bin`, 47,104 bytes, SHA-256 `1788f196ba12fd74b7e81c296d390693ef3d3afd7989c4cf5912531d78476863`. The adjacent original `version.json` identifies `rival_3_v2` and `1.1.6+e57ff6a1`. The original decrypted host specification is `decrypted-descriptors/rival-3-v2.scm` in the same retained GG 118 extraction.

Fresh upstream OpenMouse source was a lead only. Its statement that both masks are zero is contradicted by original SCM lines 20–26 (`write-mask=00`, `read-mask=80`) and the native dispatcher. Its default table is not read from the mouse and is never used by this adapter. The old Rival 3, wireless Gen 2 and bootloader `1871` remain outside this contract.

The binary is interpreted as little-endian Thumb at runtime base `3800`, consistent with the original vector table and native absolute pointers. GNU ARM objdump generated the fresh disassembly directly from this binary. Assertions independently verify the original digest, exact descriptors, complete configuration descriptor walk, callback table, version literal and key handler instruction bytes.

## USB boundary and version

Device descriptor `929c` has VID `1038`, PID `1870`. Configuration descriptor `922c`, length 109, has four interfaces; vendor sync interface 2 uses endpoint `83`, while control interface 3 uses interrupt IN `84` with max packet 64. There is no interrupt OUT endpoint on control interface 3.

The 37-byte control report descriptor at `9204` is:

```text
06 c0 ff 09 01 a1 01 06 c1 ff 15 00 26 ff 00 75 08
09 f0 95 40 81 02 09 f1 95 40 91 02
09 f2 96 02 02 b1 02 c0
```

It declares usage page `ffc0`, usage 1, 8-bit fields, 64-byte Input, 64-byte Output, 514-byte Feature, and no report IDs. Host SCM's 65-byte HIDIO buffer includes report-ID-zero as its first byte. Normal firmware dispatcher `5350` takes the opcode at payload byte zero; the high bit chooses the read callback at offset 4 in each 12-byte command record at `9058`. It emits the echoed command at reply byte zero and sends exactly 64 bytes through endpoint index 4 (`53e6`–`53ec`). The separate Feature buffer/path does not justify normal 64-byte Feature I/O.

The corresponding WebHID construction is `sendReport(0, payload64)` and input reports with `reportId=0`; no extra zero is inserted in payload data. This mapping follows the descriptor and native path; no OS/browser capture was obtained. The matcher requires the exact unnumbered control collection shape before opening.

Version getter `5284` always bounded-copies 64 bytes from literal `9048` using `8f32`, including the build suffix, then zero-fills. It does not inspect a hash selector. Request `90` plus zero padding returns payload `90` followed by ASCII `1.1.6 +e57ff6a1` and zeros. Full string equality gates connection before configuration is published. The host's incoming 15-byte field happens to fit this build string; it is not the native endpoint length.

## Independent live reads

All packets are 64-byte payloads excluding the host report-zero placeholder; unused request and short response bytes are zero.

| GET request | Response prefix | Native getter |
|---|---|---|
| `b4` | `b4 count active x0 y0 x1 y1 ... x4 y4` | `4e38` |
| `b3 index` | `b3 enabled x y` | `4dc0` |
| `ad` | `ad count active x0 x1 x2 x3 x4` | `4cb8` |
| `ae` | `ae active` | `4d2c` |
| `ab` | `ab selector` | `4b70` |
| `90` | `90 ASCII-version-and-build` | `5284` |
| `aa` | `aa <eight five-byte mapping records>` | `4be8` |

Count is 1–5, active is zero-based and less than count. All five XY pairs exist even when disabled. B4 interleaves the two separate five-byte X/Y storage arrays (`20000ad5` and `20000ada`); B3 independently reads the selected slot's enabled flag and both bytes. AD independently returns count, active and all five X values. The session cross-checks every B3 slot including disabled/unknown bytes, AD, and AE. Two equal complete snapshots are needed before publishing and before a write.

Polling selectors are `1=1000`, `2=500`, `3=250`, `4=125` Hz, corroborated by original host mapping and native `4b84` selector bound. Unknown polling selectors remain readable and hide polling editing alone. Unknown enabled X or Y bytes hide DPI editing/telemetry; polling edits preserve them unchanged.

The original vendor `convert_cpi_fw_to_driver` supplies 84 specific sensor-byte mappings for 200–8500 DPI in steps of 100. Examples include `34→2300`, `3b→2600`, `49→3200`, `c5→8500`. It disagrees with the legacy rivalcfg/OpenMouse shared table at 23 values. This implementation explicitly uses the original model's vendor table and no `raw*50` fallback; raw native storage and a vendor conversion table do not prove measured physical sensitivity. Unrecognized raw bytes remain opaque and are carried forward unchanged.

## Preserving edits and acknowledgment limit

- `34 count active <all ten XY bytes>` at `4e74` validates count and active, copies both complete arrays, and marks the active sensitivity for application. It does not validate every sensor byte. The scalar DPI API edits X of the requested enabled stage and preserves an observed distinct Y value. When X/Y were equal, the edit keeps them equal. Current and per-stage axis semantics come from the observed relationship; every other pair, count, active index, disabled raw byte and polling byte is preserved.
- `2e index` at `4d40` changes active index only when below count.
- `2b selector` at `4b84` changes only stored polling for 1–4.
- `11` at `5160` calls the three configuration save routes via `6a90`; its generic acknowledgment cannot establish accepted flash content or power-cycle persistence.

The dispatcher initializes SET replies to `command 00`, and setters return this same generic success shape even when rejecting an argument. A matching ACK is required, followed by two complete independent live snapshots equal to both changed and preserved fields. Only then is SAVE sent. Two more equal complete snapshots are required after SAVE. A no-op produces no SET/SAVE. A mismatch invalidates the displayed snapshot and requires a fresh deliberate read; malformed frames, unmatched responses, timeout, unplug or transport errors terminate the session and close its owned handle. Exchanges serialize; queued edits retain the display snapshot from request time and reject stale second edits.

## Full independent X/Y stage table

The same native `34` setter also supports explicit complete tables of 1–5 stages. The runtime now publishes this capability only when every currently enabled axis is known. Each requested X/Y value must belong to the original 84-entry vendor map; there is no rounding or axis coupling in this editor. The active zero-based index is retained, so shrinking past it is rejected before I/O. All pairs beyond the requested count remain byte-for-byte unchanged, including disabled opaque values and newly disabled stages. Re-enabling a slot requires both new axis values.

The complete payload is prepared synchronously from the displayed snapshot, preventing later caller edits from changing a queued operation. It uses the full B4/B3/AD/AE/AB/AA preflight, live-readback-before-SAVE and post-SAVE checks. Tests use the independent raw native fixture to verify exact disputed map values, growth/shrinkage, sparse-input rejection, active retention, all disabled/polling bytes, caller mutation, queued stale edits, ignored SET and collateral mutations.

## Validation and remaining limits

`node --test tests/hid-steelseries-rival3-gen2*.test.mjs` passes 83 source-derived synthetic tests, including 11 full-table and 32 native basic-button/snapshot/lifecycle checks. The independent device oracle imports no production codec. Coverage includes split-Y preservation, equal-axis coupling, unequal axes, opaque disabled values, every readback window, ignored SET with success-shaped ACK, preflight drift, post-save mismatch, no optimistic publication, unknown field isolation, descriptor rejection, full-build gating, invalid inputs, bad frames, cancellation, ownership and delayed open cleanup. Targeted ESLint and TypeScript checks pass.

There is no physical hardware capture, sensitivity/cadence measurement, observed transport timing, browser/OS trace, power-cycle persistence or endurance evidence. One original wired firmware image is reviewed. Other firmware, wireless variants, bootloader operations, firmware updates, advanced button actions, CPI/wheel remapping, lighting and unrelated sensor settings are not implemented in this wave.


## Interactive shared-controls check, 2026-10-21

Ego Lite exercised the real React controls against independent synthetic devices. Rival 5 changed a linked stage, added a fourth stage, and blocked all write controls after an intentionally ignored SET without sending SAVE. Gen 2 rejected an off-grid 1150 DPI draft and changed X to1200 while retaining Y1600. Prime shrank its table to two stages, saved850 DPI, retained disabled raw words and disabled deletion of the active last stage. [Recorded results](../../research/artifacts/steelseries-table-ui-20261021.json) include source hashes. These are browser/synthetic checks, not hardware acceptance. No screenshot was available because the browser window was minimized.


## Native basic-button extension

Independent inspection of this exact original firmware closes the basic-button contract; no Prime Mini behavior is used as evidence. Local reproducible proof is retained in `.mouselab-local/strengthen-goal-20261021/rival3-gen2-buttons-native/`: `verify.py` checks three original hashes, 24 raw instruction/data spans, 18 decoded Thumb calls and 25 independent preservation fixtures. `evidence.json` and `reviewed-spans.txt` record original addresses, offsets and bytes.

Command-table row `9100` contains `[2a, 4be9, 4c21]`. GET `aa` at `4be8` copies 30 bytes from `20000aac` followed by 10 bytes from `20000aca`, returning all **40 bytes**. SET `2a` at `4c20` performs the inverse full-table copy, with no selector or indexed write. The host SCM's stale “35 bytes” comment conflicts with its eight `(function:u8, key_codes:4B)` records; both native copies independently establish 40 bytes. GET only copies live storage into the reply; its normal dispatcher/transport bookkeeping is not a configuration write.

The mapper initialized at `6b64` holds the live physical pointer, physical count 6, and separate wheel pointer. The main path `47ce` calls raw physical input `6888`, mapper `7714`, then the separate CPI handler. Physical held bits 0–5 select `base + index*5`. Held-action interpreter `7578` maps function IDs 1–8 to `1 << (function-1)` in the mouse button field; the basic branch does not interpret the four auxiliary bytes. Press `7628` and release `76a6` only special-case other functions. The native mouse report descriptor declares eight button usages. Boot-protocol mode clamps to the first three bits, so this evidence does not promise side-button delivery in every boot mode.

The editor is deliberately limited to physical records 1–5 and function IDs 1–5. It changes the single function byte and preserves all remaining 39 bytes, including its four auxiliary bytes, the sixth CPI button, both wheel records, and unknown peer actions. A row with an unknown current action is retained in raw telemetry and is unavailable for editing. Client policy, absent from native SET, requires a primary action among the first five physical records after an edit; a user can first copy the primary action to another known row before changing the original primary row.

The generic dispatcher returns a 64-byte zero-filled reply whose first byte echoes `2a` or `11`; byte 1 zero is a success-shaped ACK, not proof of accepted state or persisted flash. `11` at `5160` invokes routes 0, 1 and 2 through `6a90`. Route 1 derives flash page `f200..f3ff` from `(1+78)<<9`; the stored block starts at RAM `20000aab`, mapping occupies block offsets 1–40, and checksum covers 60 bytes. This does not make AA a read of the entire flash page or all unrelated settings. No hardware or power-cycle verification is claimed.

The session adds the complete AA frame to **every** stable capture: two complete DPI/slot/active/polling/mapping rounds on read, stale-display preflight, after the sole SET before SAVE, and after SAVE. All existing DPI, stage-table, active-stage and polling edits therefore reject observed mapping collateral. A mapping edit sends one full `2a`, checks the echoed zero ACK, independently reads the complete expected settings before `11`, and reads again afterward. It never uses factory mappings as current state. The publish path also rechecks connection after `statechange` dispatch, so synchronous cancellation cannot return a successful result.

The independently verified prepared copies were applied after the verification freeze was released. Shared registry, metadata and capability catalog integration are tracked separately.


## Complete firmware identity refreshed around every settings observation

The session now repeats this model's own already-qualified full firmware GET before and after **each** configuration cycle. Two complete cycles must agree, including both64-byte firmware frames and all previously preserved raw settings. The redundant first-connect-only version query is removed; the first configuration cycle now performs the same exact build gate before any settings query. Initial/repeated connect, deliberate read, unchanged intent, stale-display preflight, postSET/preSAVE and postSAVE all use this route. Each public setter, including full tables and any model-qualified basic buttons, retains its existing behavior and raw-field preservation.

Every version response must pass this model's original framing, ASCII/NUL/padding decoder and equal the complete reviewed version/build constant. Firmware frames participate in snapshot equality. Another numeric version, a correct version prefix with a different final build character, version-only text, malformed/short/padded responses, cancellation or timeout terminate the session; neither cached state nor cached identity can authorize a subsequent SET/SAVE. A mismatch afterSET prevents SAVE; a mismatch afterSAVE rejects completion and publication, while retaining the fact that SET/SAVE were already sent. This is an observation boundary, not image authentication, atomic USB identity, or evidence that real devices can change firmware without disconnecting.

`tests/hid-steelseries-firmware-refresh.test.mjs` passes123 source-derived synthetic checks across the four refreshed runtimes and unchanged Prime+ negative control. Its independent per-model raw fixtures exercise the45 reproduced pre-repair phases, every public setter entry, model-specific full request selectors/echo rules, first/last firmware cancellation with late input, no-op reads, exact three write windows, opaque peers, valid-build drift, malformed/absent firmware replies and a malformed settings reply after valid firmware. The prior family suites ran338 checks:336 passed initially; two literal command offsets required the new exact cycle length and then passed their targeted rerun. Targeted TypeScript and ESLint pass. Earlier native hashes, qualification limits and historical synthetic results above retain their original meaning; no new hardware, firmware execution or original program execution occurred.

The replayable pre-repair source snapshots,45-case baseline, verification logs and source hashes are retained under `.mouselab-local/strengthen-goal-20261021/steelseries-firmware-refresh/`. The baseline script loads saved preimages so it remains reproducible after the production repair. Shared capability catalog/harness integration is maintained separately.
