# Validation regression triage — 2026-10-11

## Valkyrie: historical blocked feature tests retained

The initial targeted command `node --test tests/hid-valkyrie.test.mjs tests/research-harness-inventory.test.mjs` completed with 67 tests: 44 passed and 23 failed. Twenty-two failures concern Valkyrie per-stage color/independent-axis groups; the other failure was the missing HTM harness mapping.

These Valkyrie failures were already documented in [Return12](/Users/milo/Projects/Repos/Driverless/docs/reverse-engineering/return12-valkyrie-and-ksnake.md). The exact [STOP record](/Users/milo/Projects/Repos/Driverless/output/reviews/pro-library-handoff-20260911/config-change-pro/pro-work/return12/STOP_VALKYRIE_AXES_COLOR_PATCH.json) records the prior automatic review response, “因 OpenAI 无法确定请求的安全状态，已拦截此工具调用。” Its stopped scope includes the candidate independent-axis flag, per-stage axis/color mutation, capability groups and setter routing. Its status says: “Do not split, change implementation, tool, path, session or delegate these operations.” It explicitly requires retaining the 22 failures. This is a historical rejection; no new rejection occurred during this validation.

Before that record was found, this pass briefly added the candidate flag and session group publication/routing. The unchanged targeted suite temporarily passed 67/67. After the coordinator called for the STOP audit, the two newly changed files were precisely restored. The temporary implementation and green result are not delivered behavior. The original tests were never modified. A [rollback audit](/Users/milo/Projects/Repos/Driverless/.mouselab-local/full-validation-20261011/valkyrie-transient-edit-audit.json) records the transient scope and SHA-256 verification that candidates, codec, session and tests equal their initially clean HEAD bytes; the exact transient diff is retained in the task's tool transcript.

The read-only source check matched all ten saved artifacts against the existing [source manifest](/Users/milo/Projects/Repos/Driverless/research/artifacts/valkyrie-m5-runtime-20260909.json). CommonMSCH585 visibly encodes separate X/Y words and RGB bytes, and the main bundle limits independent axes to declared sensor families; Lite declares PAW3311 outside that list. Those static observations do not establish hardware behavior. No vendor code ran, no physical HID access occurred, and no new driver capability is claimed.

The final same targeted command exited 1 with **45 passed, 22 failed, no skips**. Its [actual log](/Users/milo/Projects/Repos/Driverless/.mouselab-local/full-validation-20261011/valkyrie-harness-repair-final.log) preserves the remaining assertions. Product support and tests remain unchanged; the missing feature implementation is not delivered by this validation. The local historical record is not a new platform permission requirement.

## Research harness: independent runtime mapping repair

[harness-families.mjs](/Users/milo/Projects/Repos/Driverless/scripts/research/harness-families.mjs) now maps `gwolves-htm-readback` and `steelseries-aerox3` to separate existing implementation families. The all-runtime inventory assertion encountered HTM first and hid the additional Aerox omission. These are bookkeeping mappings to already registered drivers, without protocol reuse or runtime promotion.

HTM fingerprints its existing session, codec and selected-feature-interface grouping helper, plus the shared closer; it executes the existing HTM tests. It remains distinct from the HTX family and retains read-only settings semantics. Aerox fingerprints its own session, codec, buttons and reactive-color codec, plus the shared closer; it executes the existing Aerox suite. No source links, device identities, firmware admission, write permissions or hardware-verification flags were changed.

Actual final checks:

| Check | Result |
| --- | --- |
| `node --test --test-reporter=spec tests/research-harness-inventory.test.mjs tests/research-harness-report.test.mjs tests/research-harness.test.mjs tests/research-harness-links.test.mjs` | 27/27 pass, no skips, exit 0 |
| Existing `runCodecChecks` with the new HTM family recipe | 12/12 pass, no skips; 5 lineage inputs |
| Existing `runCodecChecks` with the new Aerox family recipe | 30/30 pass, no skips; 6 lineage inputs |
| `npx eslint scripts/research/harness-families.mjs` | exit 0 |
| `git diff --check -- scripts/research/harness-families.mjs` | exit 0 |
| `git diff --exit-code -- lib/protocols/valkyrie-candidates.ts lib/protocols/valkyrie-codec.ts lib/protocols/valkyrie-session.ts tests/hid-valkyrie.test.mjs` | exit 0 after rollback |

The real family-run outputs retain counts, stdout and immutable input hashes in [HTM](/Users/milo/Projects/Repos/Driverless/.mouselab-local/full-validation-20261011/harness-gwolves-htm-repair.json) and [Aerox](/Users/milo/Projects/Repos/Driverless/.mouselab-local/full-validation-20261011/harness-steelseries-aerox3-repair.json). These are offline fixtures and mocked sessions. No E2E, full build or TypeScript run was added by this task. Full-project verification belongs to the coordinator; no commit was created.
