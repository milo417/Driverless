# API release archive failure handling

2026-10-21. Fixed `scripts/build-api-release.mjs` reporting success when tar could not start or was terminated by a signal. Both cases return a null process status; the old truthiness check missed them and replaced the previous release pointer with a nonexistent or incomplete archive.

The script now requires no spawn error and a zero exit status before publishing `latest-api-release.json`. It reports the launch error, signal or exit code and fails otherwise. Existing successful archive creation remains unchanged.

All3 deployment-package tests passed, including packaged API boot without the source checkout, Docker runtime COPY closure and the new failure regression. Independent actual-process tests reproduced two old false-success cases and passed9 current cases: missing tar, exit17 and SIGTERM with/without a previous pointer; two real system-tar success/content controls; and a pre-tar copy failure. The parent checked9 evidence/source pins and reran the independent script. Failure preserved the previous pointer and archive bytes, or left the pointer absent for first packaging. Targeted lint reported zero errors and one existing unused-import warning.

The tests used disposable fixtures, not production release pointers or deployments. Failed packaging may retain a partial staging directory or archive. Atomic receipt publication, crash durability and arbitrary successful tar output validation are outside this fix. [Evidence manifest](../../research/artifacts/api-release-spawn-failure-20261021.json). This repair postdates full-project verification wave9.
