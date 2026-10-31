# HID++ observed-closed-handle publication guard

2026-10-21. A valid final reply could arrive before the synthetic device's opened flag became false. The HID++ session previously accepted that cached reply and could publish connect/read/write success after the handle was already observed closed. A synchronous state listener closing the handle could also leave the operation fulfilled.

A connected guard now requires the existing terminal/identity checks, owned-open state, matching software owner and the browser-visible opened flag. It runs before and after publication, and after the final identity read before internal readback returns. Initial connect still uses its pre-open checks, so a healthy closed device can open normally. Existing ownership cleanup remains responsible for pending opens and retained reservations.

The original 18-case matrix changed 12 faulty successes into rejections while retaining six normal successes. Its existing/new family set passed 110/110, with types and lint passing. An independent literal peer drove the real registry/session through 14 baseline and 14 current scenarios, including a paired receiver's final asynchronous identity reply, listener closure, changed-write internal readback and ownership replacement. All 28 case expectations passed. The independent review also reran 18 new and seven existing lifecycle tests. The parent verified 18 release hashes, seven input hashes and the exact three-hunk delta, then reran all 28 independent cases.

This change is scoped against the retained before file, which already contains prior extended-polling work; those older features are not attributed to this fix. The independent peer does not use the production packet codec. Tests are synthetic and do not establish physical device compatibility.

An event already dispatching cannot be retracted when its listener closes the handle. The operation instead rejects completion and becomes terminal. A SET already sent before a final close remains sent; no rollback is attempted. A close occurring after the last synchronous check is outside this observed-state guard. Full-project verify wave7 predates this change.

See [evidence and fixed hashes](../../research/artifacts/hidpp-closed-handle-publication-20261021.json). Local baseline, replay scripts and logs are under `.mouselab-local/strengthen-goal-20261021/project-session-audit/` and `project-session-independent/`.
