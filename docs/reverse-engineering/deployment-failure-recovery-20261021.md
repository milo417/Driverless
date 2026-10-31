# Deployment failure recovery — 2026-10-21

Two demonstrated local-script failures are repaired in `scripts/deploy-vps.mjs`. A `spawnSync` error or signal can return `status:null`; the old truthiness check treated that as success. The helper now rejects errors, signals and every status other than zero, preserving positive numeric failure codes.

The remote activation script previously ran service enable/restart outside the health failure recovery branch. Under `set -e`, either failure exited with the new release still selected. Enable, restart and health now form one explicitly chained condition. Any failure attempts to restore the previous selection and restart it. Failed link restoration or restart is separately reported; every activation failure remains a nonzero result.

On an initial deployment there is no previous release. Recovery attempts to stop the failed service and removes the current symlink only if it still points at this attempted release. The release files remain available. Stop and unlink failures stay visible. This is failed-initial-selection cleanup; it does not claim a successful rollback.

## Verification

The 17 new regressions run the actual JavaScript in a VM with injected IO, and the actual emitted shell with fresh temporary paths and explicit command stubs. The retained baseline passes 5 and fails 12; the repaired version passes all 17. Four existing compatibility tests also passed in the author's combined 21-test run. Types and targeted lint passed.

An independent review pinned the script and test, then passed ten failure combinations across SCP/SSH, one clean command control and twelve temporary-shell recovery cases. The parent verified the released hashes and independently reran all 17 regressions and all independent command/shell cases. No blocking defect was found in this scope.

Additional isolated checks confirmed a failed SQLite catalog replacement preserved the previous rows, and simulated dump/upload/download-verification failures preserved the existing unsynced backup without a successful receipt. These are control-flow checks with injected failures, not real PostgreSQL dump or remote restore validation.

## Limits

No real SSH, SCP, systemctl, deployment, production database, credentials or external request was used. Restoring an application symlink does not reverse prior migrations or successful catalog imports. The conditional unlink case does not establish concurrent deployment isolation. A restored link is not proof that the previous service is healthy.

[Machine-readable evidence](../../research/artifacts/deployment-failure-recovery-20261021.json). Local reproductions and pinned review files are in `.mouselab-local/strengthen-goal-20261021/project-release-recovery-audit/` and `project-release-recovery-independent/`.
