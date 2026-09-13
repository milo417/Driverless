# Return13: Scyrox S-center configuration batch

## Scope

This batch reads the saved Scyrox S-center 3.1.0 distribution as inert text, then extends the existing Scyrox adapter. It adds three configuration paths: stored angle adjustment, enabled DPI stage count, and stored per-stage RGB. It adds no device admission, firmware whitelist, or new transport. All hardware validation flags remain false.

The saved cfg.json declares CID 62 and 17 admitted MIDs. MIDs 1/10/11 map to V8 and 2/12/13 to V6 through the existing pinned model evidence. The other eleven PAW3955 revisions have no verified retail name in this material. They must not be counted as eleven additional commercial models.

Existing USB endpoints remain vendor 3554: receiver F5F4/F5F7/F517 and wired F5F6/F515. Matching still requires the existing report-8 collection, identity exchange, CID/MID, returned transport capability, current profile behavior and receiver online/pairing guards. Unit and mounted batch loops cover every MID on representative F5F4 receiver and F5F6 wired paths. Those 34 cases do not certify every possible physical endpoint/firmware combination.

## Processed-first and independent raw comparison

The first pass read the existing runtime, protocol report and formatted application. The second pass parsed the complete saved original application without executing it, extracted selected complete functions and UI objects, and compared their syntax trees to the formatted material. Fifteen selected ranges match structurally. Three exported functions for additional sensor/response settings are navigation-only; their caller and UI ranges are not established here.

Raw application:

`.mouselab-local/eloshapes-other-brands-20260909/scyrox-app.js`

SHA-256 `d560f4865814980807d4e2a58d6340474405c66b75626f572077ea370236532f`, 753055 bytes.

Processed application:

`.mouselab-local/scyrox-runtime-20260909/official-app.pretty.js`

SHA-256 `1f20af1d676ea12efb945edf66ae1f83e391109853fc846172baf4d4a0041988`, 937274 bytes.

Original cfg.json:

`.mouselab-local/scyrox-runtime-20260909/cfg.json`

SHA-256 `676d20a3f2617feee39b247c4f681b28c4990261c52a47802e1d322d710c7d49`, 15852 bytes.

Full positions, individual range hashes, comparison details and remaining assumptions are in the Return13 `scyrox/SOURCE_COMPARISON.json` and `scyrox/DPI_COLOR_SOURCE.json`. Syntax equivalence and file hashes establish the inspected material's identity; neither proves the entire program has been understood or a device works.

## Angle adjustment

The original `j5` setter checks the online state, enables the two-byte AngleTuneState record at address 191 when needed, and then writes the signed angle at address 189. Negative angles use their eight-bit representation. Each scalar contains its value followed by a byte making the sum 85 modulo 256. Original UI object `Zj` restricts the angle to integral degrees from -30 through 30.

The implementation preserves the enable-before-value order. It only publishes a control when both stored records have valid checksums, the enable value is 0 or 1, and the stored signed angle is in range. An unknown record suppresses this group alone. Every actual write is followed by a new target GET and the existing complete repeated snapshot comparison, including profile and identity. A failure after enabling can leave a partial change; no success, blind rollback or automatic SET retry is issued.

The field displays the stored angle even when adjustment is disabled, with an explicit description. Saving a different angle enables adjustment. There is no separate disable switch in this batch, and an unchanged UI draft does not activate a disabled setting.

## Enabled DPI stage count

Original `m5` writes the scalar at address 2. Each of the five cfg branches declares five UI slots. The original `qG` component also moves saved DPI and color records when reducing the count past the active position.

Driverless keeps the requested count change local to address 2. It never moves or synthesizes another stage's values. The options contain only the contiguous, independently decoded valid stored prefix, up to five slots, and exclude counts which remove the active stage. The user can first select a retained active stage and then reduce the count. This intentional difference avoids silently exchanging stored axes and colors.

Existing counts above five remain readable under the prior protocol rules; this new count editor is hidden for them. Invalid inactive DPI records are preserved and cannot become enabled through this editor. Both the four-byte PAW3950 records and six-byte PAW3955 records retain their existing encoding and bounds.

## Stored stage RGB

Original `x5` writes exactly four bytes at `44 + 4 * zeroBasedStage`: R, G, B, and a checksum making the record sum 85 modulo 256. Original `d5` reads those same three bytes, independent of the DPI axis encoding. `Wh` and `jh` confirm RGB channel order. The native CSS parser's fallback to black on malformed text is not reproduced; semantic input rejects invalid values before I/O.

Only the first five source-declared records are editable. Each valid record becomes a separate color group in the existing Lighting tab. A bad record hides that group alone; another valid record remains editable. Colors for disabled stored stages can be saved without enabling them. No lighting mode, brightness, effect enable, active stage, axes, button or macro record is changed. In particular, all-black is a valid stored RGB value and does not imply an off command.

The writer reuses the existing one-write transaction: fresh displayed-snapshot validation, a single exact four-byte SET, new target GET, and complete independent repeated readback before publication. Unknown neighboring bytes and inactive slots remain intact. Physical LED behavior and power-cycle persistence are unverified.

## Implementation and validation

Product changes are confined to `scyrox-codec.ts` and `scyrox-session.ts`. The existing generic settings and color controls supply the UI; no shared field type or device registry changed. The address/length allowlist adds only the confirmed count, angle and first-five color records. Other exported vendor setters remain unavailable until separately analyzed.

Two new test files add 98 tests. With the prior 40 Scyrox tests, the three-file scope passes 138 tests. Tests use independent synthetic EEPROM behavior and literal vectors, not the production encoder to create expected responses. They cover both formats, MID routing, malformed/unknown records, boundaries, inactive-slot preservation, queued/stale requests, partial writes, profile/pairing changes, ignored writes and unrelated readback changes.

The final actual React DOM harness covers 34 MID/link cases. Each saves an angle, changes the count three times, navigates to Lighting and saves two stored colors. It checks no write on draft edits, invalid-color rejection, busy controls, independent readback, draft clearing, profile retention and unchanged unrelated memory. This is simulated component interaction, not physical HID or browser layout acceptance. Final complete regression, lint and TypeScript results are recorded separately in Return13 validation receipts; no local pass substitutes for the existing compile or unrelated test failures.

## Incomplete scope

The entire Scyrox driver remains incomplete. Separate FPS20K, wheel/release debounce semantics, additional lighting/effect parameters, device/receiver information, every firmware/transport variant, full function inventory and physical acceptance remain open. Existing button and macro implementations are preserved and regression-tested; their presence is not a new complete re-analysis of all native lifecycle code.

The original installer/native components, where available elsewhere in the corpus, have not been exhaustively compared in this web batch. The full 1675-model, 191-brand and all-package target remains open. No original baseline, preimage or stopped full-model audit was reconstructed.
