# Corsair iCUE R01

## Scope and status

This batch extends the existing NIGHTSWORD RGB live configuration session. It adds no device registrations, protocol-family registrations or hardware verification claims. The existing identity remains 1B1C:1B5C, wired USB, usage page FFC2 / usage 4, feature report ID 0 with the existing descriptor checks. The upstream capture names firmware 3.41 and bootloader 3.08. Package versions 5.34.1 and 5.49.34 are software versions, not firmware evidence.

Delivery directory: `output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/corsair/`.

## Source inventory and precise evidence

`SOURCE_INVENTORY.json` contains the full SHA256 and size of the five supplied originals. `EXTRACTED_MEMBERS.json` records each cuepkg member and its hash. Two NIGHTSWORD resource bundles, one LegacyProtocols DLL, and the original MSI containers have been inspected without loading vendor code.

The Windows NIGHTSWORD RCC SHA256 is `bd931bf7d9948374db90827e65acfa742554219f1bd033447a9886d45866421a`. The macOS RCC SHA256 is `cf4c19aad0c1abf375eb6ae61245fe9731dad34fe773ba1d437327dffefa94ca`. In both files the first JSON resource starts at byte 28 and occupies 60,315 bytes. Its SHA256 is `e933585eea4848b6ff3325f81a63ba654946dbc96bed50e8f7596c354f7fdaeb`. This establishes equality of this configuration JSON only; it does not establish equality of all bundle bytes or platform behavior.

The module describes images and metadata and depends on `legacy-proto`. Its actual configuration JSON declares `MaxDpiSlots: 3`, independent X/Y support, DPI range 100 to 18000 with step 1, a legacy protocol channel for the existing VID/PID, and three hardware profile slots. The zero minimum-firmware metadata is not used to expand firmware admission or claim verification.

`CONFIGURATION_EVIDENCE.json` includes eight abbreviated capture texts, original hashes and the following exact source ranges:

| Source under `.mouselab-local/mainstream-recheck-20260909/mouse-protocol/` | Lines | Meaning |
| --- | --- | --- |
| `src/corsair/index.ts` | 139 to 173 | GET requests, mask SET encoding and DPI SET layout |
| `src/drivers/corsair/hid.ts` | 159 to 195 | Upstream enable-before-initialize behavior; not copied as a stage-count implementation |
| `captures/corsair-nightsword/PROTOCOL.md` | 108 to 147 | Live write scope, disabled-slot behavior, persistence and polling caveats |

The raw mask capture contains only `0e 13 05 00 0f`. A dedicated raw mask-write/readback capture is absent. The SET mask vector is derived from the actual upstream encoder and command notes. The independent-Y change is supported by the upstream wire encoder and native metadata, with synthetic validation in this batch. Neither new path has been exercised on hardware here.

The abbreviated captures omit bytes. Tests explicitly reject them as complete 64-byte reports. Padding used by the synthetic transport does not convert a prefix into a full hardware capture.

`MSI_CONTAINERS.json` records the actual `7z l -slt` commands, exit codes, streams and logs for the iCUE 3.38.88 and 4.33.138 MSI containers. This is a directory inventory, with no MSI installation, custom action execution or packet-handler proof.

## Implemented changes

### Complete numbered-stage enable table

Group `corsair-dpi-enabled` requires exactly `stage1`, `stage2`, and `stage3`, each numeric 0 or 1. Only mask bits 1 to 3 change. Sniper bit 0 and existing bits 4 and 5 are retained. All six stage records remain untouched.

At least one of the three numbered stages must remain enabled. Disabling the selected stage is rejected before I/O; select a retained stage first. A disabled stage can only be enabled when both stored axes already lie within the supported DPI range. Empty stages require initialization in iCUE. The implementation never enables a zero-DPI slot and then seeds it, never creates an intermediate zero-DPI state, and never adds a generic five-stage count setter.

An accepted change issues one live `07 13 05 00 <mask>` SET. Fresh complete snapshots of currently decoded settings are read before and after the write, twice per snapshot, using the existing session transaction. No-op edits issue no SET. A pre-write conflict requires a new read. A post-write mismatch or transport failure cannot publish success.

### Explicit independent X/Y editing

Groups `corsair-dpi-1-axes`, `corsair-dpi-2-axes`, and `corsair-dpi-3-axes` are exposed only for enabled numbered stages. Each requires the complete `x` and `y` payload, both integer 100 to 18000.

The existing capture-corrected codec sends DPI little-endian and reads DPI big-endian. The independent-axis flag is derived from X/Y equality. The stage RGB is retained, other stages and Sniper are unchanged, and active telemetry changes only after independent GET verification. This extends the existing DPI feature; existing DPI, color, angle-snapping and lift controls are not counted as new support.

### Shared integration

Both additions use the existing setting-group contract and shared hardware-command dispatch. No shared UI, runtime, registry, metadata, type, dependency, lock or configuration file was edited. New enable and X/Y groups are appended after existing Corsair lift/color groups.

## Configuration and persistence boundaries

All writes address profile byte 0, the live configuration. They are not an onboard save, may be overwritten by iCUE, and do not survive power loss according to the upstream capture notes. The hardware-profile metadata does not establish an end-to-end file serializer, read/write layout, checksum, commit sequence or recovery procedure. No profile persistence control is exposed.

Native action metadata declares `SupportsActions` and `SupportsGetHardwareLayout`, two protected profile-switch keys, and vendor bitmap names. These are not a complete button table, HID mapping or normal-button readback protocol. Ordinary button mapping remains unavailable. `DemoUsbId` negative sentinels, UI metadata dimensions, string names and shared packaging are never converted into device identities or support claims.

Polling-rate writes remain rejected because reconnect handling is not implemented. No surface-calibration, flash, firmware, raw report or vendor execution path was added. Unknown models, other Corsair families, wireless connections and other firmware combinations are unverified.

## Validation

Exact command:

```sh
node --test --test-concurrency=1 tests/hid-corsair.test.mjs tests/hid-corsair-colors.test.mjs tests/hid-corsair-dpi-settings.test.mjs
```

`validation/RUN01/` retains 57 passing tests. `RUN02/` and final `RUN03/` retain 59 passing tests, zero failed/cancelled/skipped, exit code 0. Nine named input files have identical hashes before and after RUN03. `RUN03/VITE_INPUTS.json` additionally records 141 local modules in the new suite's actual Vite graph, unchanged between its two hash checkpoints. These are imported inputs, not 141 independently verified features.

Coverage includes 1,536 pure mask combinations inside one test, sparse masks, retained Sniper and opaque slots, active-stage protection, uninitialized slots, exact source-derived packet bytes, RGB preservation, asymmetric axes, complete payload validation, no-ops, caller/state mutation, queued edits, stale snapshots, ignored SET, wrong readback, unrelated setting changes, bounded echo retries, short replies, cancellation and timeout. Shared controls are statically rendered with busy/read-only locks. No browser interaction is included in these results.

`validation/TYPES01/` reports zero diagnostics for actual `corsair-codec.ts`, `corsair-dpi-settings.ts`, and the synthetic device helper, including their closed four-file local source graph. Full session/UI static typing and full-repository TypeScript validation are not claimed. The session and fixture imports were transpiled and exercised in the targeted runtime tests.

## UI handoff and next work

`tests/fixtures/corsair-r01-ui.html` and `tests/helpers/corsair-r01-ui.tsx` use the real shared controls with an explicit in-memory transport. Seven predefined states cover normal, sparse, uninitialized, Sniper, ignored-write, busy and read-only cases. A separate fixture button mutates synthetic configuration externally for conflict testing. The trace shows every SET and the number of independent GETs.

Only the main agent should execute `UI_FREEZE_REQUEST.json` in the existing Ego Lite space 1. The fixture server and browser were not started in this batch. Interactive acceptance, screenshots and persistence across a real disconnect remain unverified.

Next independent source task: use the MSI container directory entries already recorded here to inventory the MSI File/Media metadata and identify model-resource files. Keep this limited to package metadata and family separation. It must not reconstruct unavailable native packet handlers, reopen any stopped target, or register devices from filenames. Review the final session reply and coordination instructions before starting another batch.
