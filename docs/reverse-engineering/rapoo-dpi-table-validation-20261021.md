# Rapoo complete DPI table validation · 2026-10-21

The existing Rapoo VT table implementation now has dedicated source verification and synthetic lifecycle coverage. This follow-up changes no production protocol code or device eligibility. The three wired identities remain `24ae:4610`, `24ae:4611`, and `24ae:4612`; hardware verification remains false.

## Original-source check

Three complete original Web Hub assets were rehashed against their previously recorded SHA-256 values. The [evidence artifact](../../research/artifacts/rapoo-dpi-table-validation-20261021.json) records ten exact UTF-8 byte spans, their text and file hashes. Vendor modules were inspected as text, not executed.

The original `setDeviceGears` writes the X array, then the Y array, then enabled count minus one. Its single-stage writer separately establishes two-byte LE16 field writes. The main bundle places seven X words at profile offset 648, seven Y words at 712, count at 662 and active stage at 664. The implementation writes only changed X fields, then changed Y fields, and changes count last. It does not overwrite disabled values or synthesize defaults.

## Dedicated checks

`node --test tests/hid-rapoo-dpi-table.test.mjs`: **14 passed, zero failed**. Scoped ESLint also passed. The literal synthetic device never imports production encoders or decoders.

- Growth on all three precise identities checks exact wire writes and all ten GET commands between each SET. A full EEPROM comparison permits only the requested bytes to differ.
- Shrink changes only the count. Retired and disabled words, including values outside editable DPI semantics, remain intact.
- Invalid/sparse tables, invalid axes and removal of the active slot fail before traffic. Caller mutations cannot alter queued input; stale queued edits cannot overwrite a completed edit.
- Ignoring any of the three growth writes stops all later writes and success publication. Neighbor mutation, profile switching, cancellation, lost ACK and rejected status after the first SET also terminate the session without enabling the new slot.

These checks verify the existing scoped readback strategy: two complete snapshots before mutation and after each individual SET. They do not establish atomicity, transaction freshness, physical USB behavior or persistence across power loss. A failed later write can leave earlier fields changed; the session requires reconnecting to inspect that state. This follow-up does not include a mounted Rapoo-specific UI run.

## Historical status

[Return11](return11-asus-and-rapoo-settings.md) correctly recorded that dedicated table verification had not been authorized or completed at that stage. The later whole-project strengthening request authorizes this follow-up; its 14 dedicated checks close that synthetic lifecycle gap. Historical test totals and limitations are retained as records of their respective runs.
