# Whole-project verification wave8 — 2026-10-21

The frozen application suite passed **8,151/8,151 tests**, with zero failures or skips; all **35 offline Python tests** also passed. TypeScript, VPS client build, SSR fixture, research snapshot and driver coverage checks passed. PostgreSQL tests used an isolated real PostgreSQL 17 instance over a local Unix socket with no TCP listener; the instance was stopped and its temporary data removed. All 1,223 recorded input hashes remained unchanged during this run.

The overall verification command exited nonzero at the runtime inventory check. Its generated JSON had not recorded three new test files and the updated edge-security test hash. The original failing result is retained. Regeneration changed only `research/generated/runtime-surface.json` among the frozen inputs: scanned test files 248→251, the three new test entries and the changed edge test hash. Driver/adapter counts were unchanged.

After that generated-file-only repair, the failed inventory check, dedicated inventory tests and the remaining Cloudflare production build all passed. The resumed runner verified that no other recorded input changed. Full-project lint passed with zero errors and 18 existing warnings. This is a passing test suite plus a completed verification tail after repair, not an assertion that the original command exited successfully.

The later workspace navigation/Vial cancellation fixes and battery extension are outside this frozen run and have their own targeted checks. No actual hardware operation, vendor/firmware execution, deployment or commit occurred.

[Machine-readable evidence](../../research/artifacts/whole-project-verification-wave8-20261021.json) records both the original result and the resumed tail. Raw logs and input hashes are under `.mouselab-local/strengthen-goal-20261021/full-verify-wave8/`.
