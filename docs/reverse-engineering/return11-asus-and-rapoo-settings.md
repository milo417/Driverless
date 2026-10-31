# Return11: ASUS wired settings and Rapoo table status

Later follow-up, 2026-10-21: [dedicated Rapoo table validation](rapoo-dpi-table-validation-20261021.md) now records 14 passing synthetic lifecycle checks and renewed original-source verification. The text below preserves this stage's historical authorization, results and limitations.

This stage adds verified software paths for angle snapping and click debounce to the existing ASUS wired family. It also adds a Rapoo DPI-table implementation whose dedicated verification remains incomplete. No device admission, registry, firmware gate or candidate population was expanded. The current whole project still has the pre-existing Endgame unit TS2322.

## ASUS: exact applicability

| Existing model/edition | Wired VID:PID | DPI presets | Snapping SET field / raw offset | Debounce SET field / raw offset |
| --- | --- | --- | --- | --- |
| ROG Keris | 0B05:195C | 4 | 6 / 16 | 5 / 14 |
| ROG Gladius II Origin | 0B05:1877 | 2 | 4 / 12 | 3 / 10 |
| ROG Gladius II Origin PNK LTD | 0B05:18CD | 2 | 4 / 12 | 3 / 10 |

Offsets are relative to the existing 64-byte unnumbered protocol payload, excluding the host-side report-ID prefix. The existing exact identity and vendor Input0/Output0 descriptor checks remain. Keris Wireless identities, other Gladius products, Omni receivers and SETTINGS_V2 layouts do not inherit these additions.

The same shared implementation selects fields from the source-confirmed number of presets. Snapping uses field `presetCount + 2`, with only uint16 values 0 and 1 accepted as observed booleans. Debounce uses field `presetCount + 1`; protocol codes 2 through 7 map to 12, 16, 20, 24, 28 and 32 milliseconds. The code list is not a linear millisecond wire value.

Two upstream implementations disagree on the lowest debounce code: libratbag lists 4 ms at code 0, while G-Helper labels it OFF and explicitly questions that interpretation. G-Helper's applicable normal UI range is 12 through 32 ms. This stage implements the agreed six choices. Unknown observed uint16 values are preserved and leave only that control unavailable; they are not clamped, rewritten or interpreted as disabled. Unknown debounce does not prevent a confirmed snapping or polling edit.

Each operation reuses the established transaction: compare the complete displayed profile/settings snapshot with fresh reads, send one field SET, verify profile identity, send one SAVE, then independently read the complete settings and profile twice. ACK reception alone never establishes persistence. Stale requests, ignored SET/SAVE, changed neighboring bytes, changed profile and cancellation do not publish a confirmed result. There is no write retry or rollback. Physical power-cycle persistence remains unverified.

The unified UI already has scalar angle-snapping and discrete debounce controls. State publication and the MouseSession setters connect those controls without modifying shared UI or unit types. Component mounting checks the real React controls, busy locking, dispatch and readback publication on a literal simulated device.

## ASUS source comparison and limits

The processed starting point was `research/artifacts/asus-wired-runtime-20260909.json` and the existing wired runtime report. This stage then independently read the complete pinned upstream source files and compared the relevant definitions and call paths:

* `libratbag/src/asus.h`, SHA256 `e8e325720c33fd5870dda9be5cc97bf983c24ac4eb1797215476f5d6ca3cad03`, lines 97 to 113, declares the uint16 settings layout.
* `libratbag/src/asus.c`, SHA256 `934649ffedabd82701baac9b782f95a4dca7506bdae296f9909c2447e9f1635c`, lines 45 to 48, 81 and 474 to 522, supplies field numbers and enum mapping.
* `G-Helper/AsusMouse.cs`, SHA256 `928973578d9901cd9103ff151153a97a4929dce04b098056ac84b03aaf3ae92c`, supplies the four-preset read/write offsets, normal debounce range and SET/SAVE sequence.
* `G-Helper/Models/GladiusII.cs`, SHA256 `c1567f02ef506b4b545f30b06aeb292e92c0ac742b0cc0999b88d2bdae11259c`, lines 242 to 280 and 301 to 307, overrides two-preset fields and binds the PNK LTD edition.
* `G-Helper/Models/KerisWireless.cs`, SHA256 `08e2d75317bcd38c9217aae2c6f284d8b23004d57a9daefe87d16b6798606294`, identifies the wired 195C subclass and inherited setting capabilities.

Exact local paths, source spans and hashes are in `return11/asus/SOURCE_COMPARISON.json` and `DEBOUNCE_SOURCE_COMPARISON.json` under the stage work directory. These are complete pinned upstream implementation files. This stage did not independently unpack an original ASUS installer and does not claim that native-OEM portion of the corpus is complete. Entire ASUS software, buttons/macros, other sensor features, wireless variants and full hardware acceptance remain outstanding.

## Rapoo Web Hub: implemented, dedicated verification incomplete

The existing VT_nrf54L wired path remains limited to VT0 24AE:4610, VT3S 24AE:4611 and VT3 24AE:4612, with the existing FF00:000E Output6/Feature8 transport and current-profile checks.

The new whole-table operation accepts one to seven independent X/Y pairs, 50 to 26000 DPI in steps of 50. It copies the caller's nested input before queuing. Each changed X or Y pair is written through the existing narrowly scoped EEPROM writer and independently read back before the next operation. New axes are initialized before the count-minus-one byte at profile offset 662 is written. Removal preserves the retired slot contents and requires the active slot to remain in the retained range. A multi-write operation can partially apply before failure; it is not atomic and does not retry or invent rollback.

Processed material was inspected first, followed by the complete saved DPI helper and page plus selected address/transport ranges in the original main bundle. The helper's source order writes X, then Y, then enabled-count-minus-one. The original page constrains one to seven stages. The relevant helper SHA is `d934ec90011a6076d7d904c7cc399c94dbce807527ed917642f73a04c03ace5a`; the DPI page SHA is `d36014f0295db9b82b9953dc07cfbb8ca7ffbcb09deb1b1b7c6f13cc9778133e`. Existing declaration scope was retained without adding receivers or newer products from the broader catalog. Full encrypted-catalog comparison is incomplete.

The dedicated new table test/fixture creation was not authorized, and it was not repeated or replaced. The original 42-test Rapoo suite passed, including the explicitly updated count-byte encoder boundary assertion. That suite does not verify the new table transaction lifecycle or mounted table behavior. The code and advertised table capability exist in the current experimental worktree; this new feature must remain labelled unverified and must not be counted as a verified usable addition.

## Actual checks

ASUS started with 13 original tests. Seven new snapping tests first failed because the implementation was absent, then passed after implementation. Seven additional debounce tests bring the file to 27/27. Three real React mounting scenarios passed for the three exact ASUS model/edition identities; all devices were synthetic. The selected 13-file cross-driver suite completed with 485/485, no skipped/cancelled tests, exit 0. It excludes unverified Rapoo table lifecycle and the stopped Glorious V2Pro tests. ESLint for the six changed product/test files exited 0. TypeScript still exits 2 for the existing Endgame unit error.

The historical Return09 25 failures remain unresolved and were not re-run by this selected suite. Neither this report nor the test totals establish whole-project release readiness, complete OEM-driver coverage or new hardware acceptance. All old sources and uncommitted work remain; no vendor program or physical HID/firmware operation was executed.
