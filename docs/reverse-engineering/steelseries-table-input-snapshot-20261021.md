# Linked DPI table input snapshots — 2026-10-21

The linked-table codecs for Prime Mini, Prime wired, Prime+ and Rival 5 now read each requested X/Y value once, then validate and encode the captured numbers. This fixes a direct JavaScript API edge case: a caller-defined getter could change its value between validation and serialization. Ordinary UI rows are plain objects and do not trigger it.

An independent Prime+ synthetic reproduction made the first three X reads return 400 and the fourth return 50000. The previous codec accepted the initial value but wrote raw1000; independent readback then allowed SAVE before publication withheld the out-of-range DPI control. No real device was accessed.

The four new regression cases all failed before the repair. The complete linked-table suite now passes 32/32, and the four codecs pass 35/35. Existing table semantics remain covered: native frame layout, enabled count, retained active index and disabled raw slots, immutable queued intent, stale baseline, readback before SAVE and drift after SAVE. Rival 3 Gen 2 already maps each requested axis once and needed no analogous change.

[Machine-readable before/after evidence](../../research/artifacts/steelseries-table-input-snapshot-20261021.json) records hashes, counts and the original review result. This is API validation and synthetic transport evidence, with no new hardware acceptance.
