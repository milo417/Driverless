# Registered session publication cancellation, 2026-10-21

The [initial nine-session fix](session-publication-cancellation-20261021.md) has been extended to 30 existing implementations. A synchronous `statechange` listener can close its session while an operation is publishing its result. Each affected publication now invokes that session's existing terminal-state guard before returning, so cancellation rejects the pending operation. This does not retract device commands already sent before cancellation.

The current registry has 43 session implementations. A source inventory found 65 `statechange` dispatch sites, all followed by their own `check()` or `connected()` guard. This inventory is a static coverage aid, not proof of every branch or device. Rival 310, Sensei 310 and be quiet information already had the guard. KOONE has no state publication and remains an unchanged control; it is an independent session, not a CompX subclass.

| Group | Implementations changed | Validation |
|---|---|---|
| Initial | Prime Mini, Prime wired, Prime+, Rival 5, Rival 3 Gen 2, moddoMOUSE, WALLHACK, INZONE, Glorious V2Pro | 36/36 including unchanged guarded controls; 30 failures on pre-change source |
| 2 | Aerox, ASUS, Keychron, ROCCAT, Razer | 23 reproduced cancellation defects across two Razer paths; 303-case run had 302 passes and one invalid ROCCAT no-op expectation. After correction, the entire ROCCAT suite passed 20/20. |
| 3 | Pulsar cMouse, HID++, CompX | Final three-family run 315/315, including 21 cancellation cases and structured CompX operations |
| 4 | AULA, Rapoo, Darmoshark, Pwnage, Scyrox, Glorious Eternal | 24 pre-change failures; final related suites 535/535 |
| 5 | Incott, EEPROM16, Ksnake, Corsair, Zaunkoenig, Valkyrie | 28 pre-change failures, with independent ATK/VGN EEPROM fixtures; final related suites 374/374 |
| 6 | Ninjutso, Pulsar V, Finalmouse, Nape | 16 initial pre-change failures; expanded 24 cancellation cases. Three complete family suites 237/237 and focused Pulsar checks 11/11 |
| 7 | Endgame OP1, Endgame profile, G-Wolves HTX, G-Wolves HTM, legacy SteelSeries, MCHOSE | 22 pre-change defects plus four KOONE no-event controls; final related suites 314/314 |

The regressions use the real registered sessions with source-derived synthetic transports. They exercise connection, explicit read, changed writes and same-value operations where supported, synchronous cancellation during publication, subsequent terminal operations, handle closure and absence of later protocol I/O. Additional cases cover multiple publication paths and selected structured writes. A no-op that never publishes, such as the reviewed ROCCAT path, correctly returns normally and is not a cancellation defect.

The [machine-readable record](../../research/artifacts/session-publication-cancellation-expanded-20261021.json) retains preimages, release/current hashes, per-run logs, corrected test mistakes and the static inventory. Earlier fixture or assertion failures are not counted as device defects. Counts from different runs are not summed into a fictitious single test execution. Aerox's current source also contains its separately documented firmware refresh change.

No device command, firmware admission, write timing or supported feature was broadened by the guard changes. No physical HID, vendor code or firmware was executed. The subsequent full-project wave5 passed all 7,737 application/service tests and 35 Python tests, along with types, builds and generated checks. Its 1,136 input hashes were unchanged at completion. An independent AST/import-closure review found no missing publication source or terminal cached-success bypass, and three focused session replays passed; these bounded findings do not imply exhaustive behavioral proof.
