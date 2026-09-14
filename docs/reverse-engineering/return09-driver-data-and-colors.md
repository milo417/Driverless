# Return09: source-backed driver data and stored effect colors

## Scope

This stage preserves the Return08 working tree and all stopped operations. It changes no USB admission, firmware identity, registry branch or runtime authorization. The complete corpus remains 1,675 catalog models, 191 brands, the original 224 packages and all added native, web and original-input material. This document covers two bounded OEM batches, not completion of either complete driver.

Current TypeScript still reports the existing Endgame unit TS2322. Its stopped correction was not retried. Hardware acceptance, browser layout and power-cycle persistence remain unverified.

## Hardcoding review

### Darmoshark model data was duplicated

`darmoshark-candidates.ts` declared 16 wired identities; `darmoshark-light-codec.ts` separately listed 14 lighting PIDs; `darmoshark-button-codec.ts` selected wheel indices with PID conditionals and a default pair. The admitted mappings agreed with their retained source definitions. No wrong wheel mapping on an already admitted device was demonstrated.

The real helper defect was the default layout for an unknown PID: a direct call such as `darmosharkButtonLayout(0x0725)` returned a layout despite having no reviewed wired model definition. The runtime matcher already excluded that receiver ID. Removing this fallback strengthens the helper boundary without claiming a new observed hardware failure.

The shared candidate rows now hold source-defined `wheelIndices` and `hasLightDefinition`. Lighting membership derives from those rows. The layout function requires an exact known candidate and copies its declared wheel pair. All original identities, maximum DPI values, descriptor checks and negotiated protocol selection remain unchanged.

Three wheel layouts are intentionally retained: M5 Air uses 6/7; M3XS and M3XS Pro use 8/7; the remaining admitted definitions use 7/8. M3 Micro retains its 26,000-DPI limit. The two null lighting declarations remain excluded from new lighting requests; null does not prove absence of hardware lighting.

All 16 complete saved product records and 16 complete definitions were parsed independently after the processed source manifest. Their SHA-256 values matched the manifest. The raw source names include inconsistent spellings and labels. These were retained as evidence, not used to override exact USB/product identity.

Source details: `return09/DARMOSHARK_DEFINITION_COMPARISON.json` and the independent test fixture `tests/fixtures/darmoshark-model-definitions.json`, under the handoff root for the former. The fixture expectations were not generated from production candidates.

### Glorious selector inherited the wrong draft scope

`glorious-session.ts` exposes a stored-profile selector. It changes `settingsTarget`, while the old selector itself inherited the ordinary profile-local draft scope. After selecting profile 2, the successful result could not consume the profile-1 selector draft. Further selection then conflicted with the previous target.

The new three-test reproduction failed its consecutive-selection assertion before the patch. The patch adds `draftScope: 'device'` only to `gloriousStoredProfile`, reusing the existing shared implementation. Ordinary setting drafts still retain their selected profile, device and session identity.

This selector reads a chosen stored profile; it does not activate that profile on the mouse. The three-profile bound, selector formula `16 * profile + 1`, Feature report roles and Model O Eternal identity `3794:A000` remain necessary source-defined data.

## Darmoshark driver batch: stored effect colors

The existing 16 wired model scopes remain unchanged. Fourteen have affirmative retained light definitions. On a successful `dms_v2` handshake and valid effect records, these models now expose independently saved static and breathing RGB colors in the unified lighting page:

M3XS Pro, M3XS, M3 Pro Max, M3S Max, M3 Micro Pro, M2, M2 Pro, M5 Pro, M5 Air, M5, N7, N7 Max, N5 and M3 Micro.

M3 Pro and M3S Pro retain their existing non-lighting settings and profile selection. The legacy `dms` lighting layout is not admitted by the new color path. Tests exercising two software layouts do not prove that both firmware variants exist on every commercial model.

### Original-source comparison

The complete retained raw main bundle is `.mouselab-local/eloshapes-other-brands-20260909/darmoshark-app.js`, 1,636,066 bytes, SHA-256 `6eb9d758a036cac87f1e2f3bd8e433af828e1062d7e1dc1ace2d5125eb91ee2b`. The processed controller methods were read first. The raw class was then identified by its own methods and the constructor, `getLight`, `setLight` and `saveData` were extracted directly with original byte offsets. No vendor JavaScript was imported or executed.

The v2 record layout has three 28-byte records: page 0 offsets 7 and 35, and page 1 offset 4. The active effect remains page 0 byte 6. The new color path targets record index 0 for static and 2 for breathing, leaving the color-cycle record and off mode unedited.

The record SET is a 64-byte Output report-0 payload beginning `05 00 9D 04 index`; the 28-byte record starts at offset 5. The source fixes record bytes 0/1/4/5 to `00 07 00 00`. It carries existing speed and brightness at bytes 2/3, RGB at bytes 6/7/8, and retains bytes 9 through 27. Therefore the color editor requires those four fixed bytes already to match. An unknown record shape hides only that record's color editor and is never normalized as a side effect.

RGB accepts integer bytes 0 through 255. The command is constructed from the displayed raw record with only the requested three bytes changed. No guessed percentage, brightness scale or speed enum is introduced. Color updates do not send the separate effect-switch subcommand 5.

### Save and failure behavior

The mode and color paths share the existing display-bound lighting transaction. A queued request retains its original full configuration and both lighting pages. Fresh repeated GETs must match the displayed snapshot before one SET and one SAVE are sent. Independent repeated full reads must then match the complete expected pages and unrelated settings before success is published.

Missing or wrong acknowledgments, cancellation and transport failure do not retry writes. An unconfirmed light readback does not publish success. Unknown or unreadable lighting does not disable the established DPI or profile paths. This stage does not implement the separately stopped button-GET isolation or independent sleep timers.

## Glorious CORE batch boundaries

The full retained `core-2.1.21-app.asar` was hashed and its main source member was independently read using the actual ASAR header and member offset. Archive SHA-256: `5a3fd42e820bfa5ee3a89d019b714816f970c9e42103a04364804bce96a5d1ea`. Member `out/main/index.js`: 2,686,776 bytes, SHA-256 `9de8428785a7a0aee5aa965a782d41c891152411cb47051fa386ac802149bb75`. It matched the retained extracted member. Only selected semantics were analyzed; this is not a claim to have understood the whole archive.

The saved source registers 29 named mouse declarations across eight handler classes. `CORE_FAMILY_ALIGNMENT.json` records every declaration, connection, factory mapping and exact line. These are OEM source declarations, not 29 Driverless-compatible models.

Model D Minus Wireless and Model D2 Minus Wired both declare `258A:2014`, but dispatch to different handlers. The O3 and D3 wireless declarations share receiver `3794:A300`. Neither shared identity was admitted through the existing Eternal adapter.

The broader V2Pro handler also contains a response-validation gap. Its normal `getReportFromDevice` returns a Promise. `SetAndCheckStatus` assigns that Promise to `rtnData` and checks `rtnData[0]` without awaiting, so those status comparisons do not examine the eventual response on this path. `setPerformance` also invokes its final debounce and Motion Sync operations without awaiting completion before saving local state. These are static original-code findings; they do not demonstrate hardware failures. A future runtime must establish independent device readback rather than copying these completion semantics.

## Validation and remaining work

The stage includes source-data parity tests for all 16 Darmoshark declarations, literal RGB packet expectations, both editable effects in all five profiles for the 14 affirmative definitions, wrong-record isolation, input boundaries, stale queued edits, ignored writes, independent readback and preserved unrelated bytes.

Actual React mounts cover both colors, busy-state locking and cross-profile draft conflicts for all 14 models. A separate Glorious mount performs four consecutive stored-profile selections with zero profile-data writes and zero active-profile switch commands. All devices are local synthetic fixtures.

Completed validation receipts, final regression differences and precise file hashes live in `output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return09/`. Failed preliminary results are retained. A source-input digest refresh is separate from the stopped Incott/Pwnage/AULA metadata sync: the existing candidate population and all source/review rows must remain byte-for-byte equal.

Still open: Darmoshark brightness/speed controls, legacy lighting, full macro lifecycle, receivers/Bluetooth, five native-only model declarations and remaining original packages; Glorious non-Eternal families, exact shared-identity discrimination and complete feature readback; all other original corpus branches and physical acceptance. No new full-driver or full-corpus completion is claimed.
