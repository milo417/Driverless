# Pulsar cMouse buttons, sleep and independent X/Y tables — 2026-10-21

The registered cMouse runtime now exposes original-model physical button assignments, coupled sleep timing, and full enabled-stage X/Y editing. All additions remain `experimental-device`, `hardwareVerified:false`. They have original-source and synthetic-device evidence; no physical mouse was written or vendor code executed for this work.

## Original evidence

[Machine-readable evidence](../../research/artifacts/pulsar-cmouse-controls-20261021.json) records complete source hashes, exact UTF-8 byte spans and hashes for 12 original AST nodes, all model layouts, eleven original language-menu action codes and sleep options. The retained application SHA-256 is `bcd4de344d48a5d6358fcfe05b2533d8a926c9f7ff5ee01b72c267d9042a4c94`; Bibimbap 1.3.12 configuration is `dc85f446e4a3450d741c448ea59bc1eaf5cca61ba5f056924af33644053d9e11`. English option labels were acquired September 11, separately from the September 9 application/configuration; this is not asserted to be one acquisition build. Their hash is `87051355690c845bf8f823207ad282667a3b0f14f1a5013f5774be0791a1b52c`.

The ignored local verifier `.mouselab-local/strengthen-goal-20261021/pulsar/verify-source.mjs` parses the original JavaScript without executing it, verifies those hashes and AST anchors, compares every original physical slot list to the runtime table, and regenerates the evidence JSON. Configuration contains 137 layout records for 136 unique CID87 MIDs: MID86 occurs twice with the same layout. These internal identities do not establish 136 independently verified USB models.

## Physical button assignments

Original `lt.KeyFunction`, `Ji`, `ri`, `js` and `ns` establish address `96 + 4 * physicalSlot`, a type byte, big-endian two-byte parameter, and a checksum giving sum modulo 256 equal to `0x55`. For example, left click is `01 01 00 53`. The runtime offers left/right/middle/back/forward, DPI cycle/up/down, wheel up/down and disabled. Keyboard, macro, DPI-lock and custom-parameter assignments are preserved as raw values but are not authored.

The original configuration chooses five or six physical controls. X5/MID111 uses slots 0–4 and 6, leaving slot5 untouched. Left-click preservation counts only exposed physical slots. A valid left-click record in an unused slot cannot authorize removing the final physical left button. Unknown assignments and unused bytes remain in complete snapshots; an unavailable or invalid button table hides button controls without disabling otherwise readable DPI settings.

## Coupled sleep

The original sleep UI invokes `Set_MS_LightOffTime` and `Set_MS_PerformanceTime` together. Their cMouse routes are `Fi` → `zs(173, value)` and `Wi` → `zs(183, value)`. Each row is a value/checksum pair. The public options are 10 seconds, 30 seconds, 1 minute, 5 minutes, 10 minutes and 30 minutes; the original UI explicitly filters raw12 (2 minutes). Shared runtime units are minutes, converted to raw ten-second ticks.

Both rows must have valid known current codes before editing is offered. Each changed row is independently read back against the complete expected configuration before the next write. A failure after the first write stops without retry or rollback and publishes no intermediate success. The caller must reconnect to inspect a potentially partial result.

## Full enabled-stage X/Y edits

Existing original sensor-specific encodings for X1, 3950 and 3955 are reused. The operation retains the observed number of stages and edits only semantically changed enabled records. Unchanged raw aliases, disabled slots, colors, identity, active stage, polling, advanced settings and button records remain preserved. Each record is checked before another SET. Input is captured before queueing; no partial update is published as success.

The shared `DeviceDpiTable.values` capability describes nonuniform sensor grids. Command validation and the common UI enforce those exact values for both current and requested X/Y rows. Uniform devices continue to use min/max/step. This avoids accepting an unsupported DPI merely because it lies inside a broad numeric range.

## Verification and remaining scope

`node --test tests/hid-pulsar-cmouse.test.mjs` passed 111 tests after these changes. New cases cover all three sensor layouts, changed-record-only writes, preserved aliases, captured inputs, missing-row rejection before transport, multi-step failure, model-specific physical slots, unknown assignments, final-left protection, stale peer state, unavailable optional replies, sleep units and both coupled-write steps. The shared command/UI tests separately cover exact nonuniform value lists and draft invalidation when capabilities change.

Physical behavior, receiver behavior for every admitted identity, and power-cycle persistence remain unverified. No firmware flashing, new USB admission, stage-count editing, keyboard storage or macro storage is added by this work.
