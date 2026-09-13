# KO-ONE receiver: selecting and editing stored DPI slots

The `373e:006b` receiver exposes every DPI slot returned by its validated snapshot through `dpi.editableStages` and `activeDpiStage`. Editing a stored value and selecting the active slot are separate operations. The original stage-editing fix on 2026-09-09 enabled the complete-table setter; the 2026-09-10 selection fix also exposes the already implemented independent stage selector. Both capabilities had been assigned only inside the wired branch, despite source-defined commands shared by both transports.

Both operations keep the existing write gate: USB `373e:006a` or `373e:006b`, firmware payload `01 07 01 0e 00 6a`, profile 1, and every existing X/Y value within 50–30000 in steps of 50. The lists of editable and selectable slots come from the actual table length. Other wired-only controls remain outside receiver support.

## Official source

The cached [official protocol bundle](https://panel.crdrako.com/static/js/index-fc0939af.js) has SHA-256 `0a01ddd146dcdbaad9cc4aa1dbe1b4f73487a306108500e6c91d8b2103c2db0f`. The following are zero-based UTF-8 byte offsets, with exclusive ends:

- `setDPIStageInfo` at `[1366894,1367220)` writes the supplied complete table. It has no active-slot field or receiver restriction.
- `setActiveDPIValue` at `[1368107,1368880)` first reads the complete table, replaces the requested slot's X/Y bytes, and sends the same complete-table SET. The requested slot argument determines the offset; this method does not read or switch the active slot.
- `setActiveDPI` at `[1367528,1367818)` selects the supplied slot using command `01/02`. Its independent getter at `[1367220,1367528)` reads command `01/82`. Neither method has a receiver exclusion.
- Model routing at `[1562415,1565210)` selects the wired flag and shares the same SDK instance with the settings UI. `setReport` at `[1347917,1348187)` preserves target 2 on the receiver.

The official UI bundle, SHA-256 `f635560f42de8e3cd44f671cab6e61b06e51288fde4138f6a41d9740870fb831`, passes the edited slot into the setter at `[167422,168294)`. Its independent slot-click handler at `[169462,169747)` calls only `setActiveDPI`; the separate input-focus handler at `[169747,170488)` selects a slot before writing the table. The model configuration identifies the same TD013 UI for `006a` and `006b` and specifies five slots. These sources do not expand support to different firmware revisions.

All DPI writes use report ID 0 and a 64-byte feature payload:

```text
00 00 02 1a 01 01 01 count X1hi X1lo Y1hi Y1lo ... zero padding
```

The declared payload length stays `1a`. For one-based slot `s`, X starts at byte `8 + 4 × (s − 1)` and Y at `10 + 4 × (s − 1)`. Values are big-endian DPI integers. Driverless changes both axes of the requested slot and preserves the other slots' axes independently. Editing a stored value sends no active-slot SET.

Independent selection uses the same report ID and size:

```text
00 00 02 02 01 02 01 slot zero padding
```

It sends no DPI-table SET. The existing queued transaction requires explicit write consent, compares a fresh complete snapshot with the requested starting state, validates the slot against the newly read table, accepts only an exact correlated ACK, then independently rereads the full snapshot. All table X/Y values, profile and polling rate must remain unchanged. Selecting the already active slot still checks a fresh snapshot but sends no SET.

## Evidence and regression checks

The existing receiver capture, `koone-live-write-verified-20260908.json`, demonstrates the same complete-table transaction while changing the active third slot from 1600 to 1700 and back. Its SHA-256 is `be1739a800d35bac0a7cfbab68eb4c4993ab9b2c42a105ec718029cf956d2058`. The wired inactive-slot capture, `koone-wired-inactive-dpi-verified-20260908.json`, demonstrates slot 1 changing from 400 to 450 and back while slot 3 stays active; SHA-256 `fb69fca6a657185b23022212234d4e9c8c986b3b3ad0d0262ab0c6352d57a02d`.

The new artifact `research/artifacts/koone-receiver-dpi-stages-source-20260909.json` is explicitly synthetic. It uses a five-slot receiver baseline with slot 2 active and different X/Y values in two non-target slots. Its complete expected SET frames were derived independently from the source layout, without calling the Driverless encoder.

Tests exercise separate first-slot and last-slot writes, preserve the active slot, profile, polling rate, and unrelated X/Y values, and check an unchanged-value no-op. They reject missing consent, invalid values, an absent sixth slot, stale settings before SET, ignored writes, unrelated readback changes, and a second queued edit captured before the first change. Each successful change still requires a fresh full snapshot; an ACK alone cannot publish success. Existing firmware and profile rejection tests also cover the new method.

No new physical HID operation was performed for this change. Receiver inactive-slot behavior is supported by official source, the existing receiver complete-table capture, the wired inactive-slot capture, and synthetic session tests. It has not gained a new receiver inactive-slot hardware capture or persistence claim.

The 2026-09-10 active-slot extension likewise has no new receiver hardware capture. The retained wired `koone-wired-performance-verified-20260908.json` independently records the exact `01/02` SET/ACK and `01/82` readback for slot 3→4→3, with table, profile and rate unchanged. The official receiver routing supplies the transport evidence. Added synthetic receiver tests select slots 1, 5, 3 and 2 without editing a value, including an asymmetric X/Y target; require no table writes; and reject stale settings, missing consent, invalid slots, mismatched ACKs, ignored writes, changed preserved fields, and queued changes based on an earlier state. The earlier JSON fixture's `stageSelectionExposed:false` describes its 2026-09-09 checkpoint and remains unmodified.
