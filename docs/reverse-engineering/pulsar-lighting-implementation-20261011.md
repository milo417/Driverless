# Pulsar vMouse lighting implementation — 2026-10-11

Implemented the two pending lighting groups for the existing reviewed Pulsar eS Xlite vMouse endpoints: `3710:9604` wired and `3710:5602` receiver, with attached mouse PID `9604` and the existing FF05:0001 Feature 14 / 63-byte descriptor checks. This does not add models or change the hardware verification status. The earlier stop recorded in `pulsar-lighting-pending.md` is historical; the current implementation follows the user's explicit implementation authorization.

## Source and direct REA evidence

The saved official vMouse JavaScript is 253467 bytes, SHA-256 `a27c8ce5976e7a4e7b386caf9f32035f8134d3e6c7bbbca941c926c78ba190bc`. Direct REA `open_binary` independently confirmed that identity. The original was parsed inertly with `analyze_javascript_application`; its semantic worker exhausted the configured heap, so that observation remains explicitly partial. No vendor JavaScript was executed.

To bound the follow-up analysis, eight exact Acorn `MethodDefinition` source ranges were copied into an inert class: `buildPacket`, `sendFeatureCommand`, `readCommand`, `writeCommand`, and both lighting getter/setter pairs. `.mouselab-local/pending-features-20261011/pulsar/source-provenance.json` records original character/UTF-8 byte ranges and the source and derived digests. REA analyzed the 2032-byte slice without parse failure or resource exhaustion. This is a source-derived slice, not an independently shipped artifact or a whole-driver reconstruction. Static call and object resolution retain unknowns.

Relevant REA evidence IDs:

- Original application analysis: `ev_353db7732f31d3ccbe0b1756f50149988a1b319d2e4b726b68ee8820b7aee1d9` (partial semantic coverage).
- Bounded source-slice analysis: `ev_6ef43553d27307ecf5e365601d1c9b6c0fce3dcded0ec527a790b6f86d089147` (complete application inventory; conservative semantic coverage).
- Static `writeMouseLedControl` trace: `ev_391c65dea62484e1052b13a51ae042b32663d3cb594fb3207afe6aa82d370a6e` (one function found; four relevant unresolved static facts).
- Synthetic lighting replay through direct REA `capture_process_scenario`: `ev_8d257be5f56cc9a362338c2636039613ee33e4da722c7743442f6da88976bd9e` (13 passed, exit 0).

The final canonical bundle is `.mouselab-local/pending-features-20261011/pulsar/rea-evidence.json`: 12 records, four residual unknowns, exported before closing the REA target. Inherited process environment, short-lived descendants, filesystem effects and network effects are not established by the process capture. It ran the project's synthetic tests, not the vendor application.

## Implemented behavior

| Operation | Exact payload prefix, zero-padded to 63 bytes |
| --- | --- |
| Mouse lighting GET | `A5 1F 01 02 00 00` |
| Mouse lighting SET | `A5 1F 02 02 enabled brightness` |
| Receiver lighting GET | `A5 1E 01 01 00` |
| Receiver lighting SET | `A5 1E 02 01 enabled` |

Mouse brightness remains an integer in native units 1–10, including while disabled. Boolean setters require actual booleans at the codec boundary; group values require numeric 0/1. Invalid, missing, fractional or extra group values reject before I/O. No source fallback, percentage conversion, or guessed unknown-value default is reproduced. Receiver lighting is queried and exposed only on the reviewed receiver connection. Unsupported or unknown replies hide only the affected lighting control while preserving independent settings.

Every displayed snapshot reads lighting twice and compares the raw replies. Raw lighting joins the existing complete settings comparison, so all setters bind to the settings that were displayed when requested, verify a fresh preflight, preserve other settings, and require independent full readback before publishing success. A second queued edit cannot borrow the first edit's newly published snapshot. A no-op still preflights without sending a SET. The existing terminal handling of hanging optional transfers remains intact: timeouts close the session and do not allow overlapping commands.

## Validation and limits

- Baseline lighting tests: 1/13 passed, 12 failed (`lighting-before.tap`).
- Direct REA synthetic lighting replay after implementation: 13/13 passed, 0 failed.
- Complete existing Pulsar suite: 93/93 passed, 0 failed, including existing DPI axes/stages, polling, LOD, Motion Sync, angle, color, stale-write and lifecycle cases (`pulsar-after.tap`).
- Scoped ESLint for both changed Pulsar files: exit 0 (`scoped-eslint.log`).
- Scoped `git diff --check`: passed. No tests were changed or removed.

No physical HID transfers, vendor installer execution, commit or deployment occurred. Physical confirmation of lighting appearance, persistence, firmware support and disconnect timing remains outstanding. The adapter continues to report `hardwareVerified: false`, `identityVerified: false`, and experimental device writes. Repository-wide validation is handled by the coordinating task.
