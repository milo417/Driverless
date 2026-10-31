# SQLite backup publication

2026-10-21. Fixed a real data-loss race in `server/backup.mjs`: after the initial absent-target check, another process could create a valid destination database that native SQLite backup then overwrote. The controlled baseline used actual SQLite databases and retained the overwritten table evidence. An unreadable source also left a partial destination.

The command now creates a private sibling directory, completes the native backup there, sets the file mode to0600, and uses a hard link to publish it. Publication atomically rejects any existing destination. It removes its own temporary directory on normal success or failure. The source is opened read-only. Filesystems that do not support hard links fail safely; the command does not fall back to an overwrite operation.

The four regression tests passed (corrected baseline: two passed, two failed). Independent review and parent replay passed10 scenarios with11 actual CLI subprocesses. These include a new destination created at the final publication boundary, a dangling symlink at that boundary,0600 permissions under umask000, private0700 temporary directory, corrupt source, chmod/link failures, missing paths, and a live WAL snapshot containing committed but not uncommitted data. The source main database and WAL bytes remained unchanged during that case. Targeted lint passed with no warnings or errors.

No production database or remote backup was accessed. Abrupt termination may leave a private temporary directory; crash durability, malicious parent-directory substitution and forced cleanup failure are outside these checks. [Evidence manifest](../../research/artifacts/sqlite-backup-publication-20261021.json). This repair postdates full-project verification wave9.
