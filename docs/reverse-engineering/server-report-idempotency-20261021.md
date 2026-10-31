# Report idempotency and server data-flow audit — 2026-10-21

A deterministic local API test found and fixed one report-response race: simultaneous identical `POST /api/v1/reports` requests could both return `201` and `duplicate:false`, although the database saved one report. The API now derives creation from the actual report INSERT in the existing transaction, returning one `201/new` and one `200/duplicate`. The SQL, schemas, database adapters, review logic, privacy boundaries and hardware permissions were unchanged.

Machine-readable evidence: [server-report-idempotency-20261021.json](../../research/artifacts/server-report-idempotency-20261021.json). The original local audit, dirty baseline copies, logs and hashes remain under `.mouselab-local/strengthen-goal-20261021/server-audit/`. The subsequent return-contract review changed only this document and its artifact while the coordinating full-project verification was running.

## Bug and bounded repair

The earlier code queried the submission UUID before starting its three-statement batch. If two identical requests both observed no UUID, each proceeded through the batch and unconditionally reported creation. The existing unique constraint correctly prevented a second stored report; the response classification was wrong.

The regression in `server/api.test.mjs`, `concurrent identical report retries return one created result and one duplicate`, uses real isolated in-memory SQLite. A barrier holds both completed initial UUID reads before allowing either caller into its batch. Database writes are not mocked, and the test uses no sleeps or external service. Before the repair it observed `[201,201]`; afterward it checks `[200,201]`, duplicate flags `[false,true]`, identical fingerprints, one report and aggregate count one.

The API keeps the returned array from `db.batch` and reads `results[1].meta.changes`, corresponding to the report INSERT. It still validates the stored winner's exact fingerprint and context **before** classifying a zero-change INSERT as an identical duplicate. Reusing the UUID for a different device or content therefore still returns `409`. Batch failure never returns successful creation. No transaction or mutation ordering was changed.

## Return-contract verification

The `reports` INSERT can create at most one row, uses `ON CONFLICT(id) DO NOTHING`, and has no application trigger in the checked migrations. The three batch statements are nonempty and ordered device INSERT, report INSERT, aggregate UPDATE. The result at index one is therefore the relevant result in each supported adapter.

| Backend | Read-only evidence | Conclusion and limit |
|---|---|---|
| Local SQLite | `server/sqlite.mjs` maps each statement's native `result.changes` to `meta.changes`; its transaction returns mapped results in input order | The actual deterministic race regression exercises this backend |
| PostgreSQL | `server/postgres.mjs` maps `pg.Result.rowCount` to `meta.changes`, pushes each statement's result in order, commits, then returns the successful attempt's array. Failed serializable attempts discard their result arrays | Report INSERT yields one for insertion and zero for `DO NOTHING`; no new PostgreSQL connection was opened during this review |
| Cloudflare D1 | Official binding documentation defines ordered per-statement batch results and a numeric changes field. Retained Miniflare computes each query's change count as the difference of before/after `total_changes()`, within `queries.map` in one transaction | This supports the contract used by the repair; a deployed remote D1 instance was not exercised |

PostgreSQL 17 documents the INSERT command-tag count as inserted or updated rows, with `DO NOTHING` avoiding insertion. The node-postgres result documentation explains that DML `rowCount` comes from that command tag rather than the number of returned rows. The retained `pg` 8.23.0 implementation independently parses that tag into `rowCount`. [PostgreSQL INSERT](https://www.postgresql.org/docs/17/sql-insert.html#SQL-INSERT-OUTPUTS), [node-postgres Result](https://node-postgres.com/apis/result#resultrowcount-int--null).

D1's binding docs specify sequential transactional batches, rollback on a failing statement, and result positions matching input statement positions. Its result schema includes `meta.changes`. These are binding-API facts; the review does not substitute REST API metadata for the Worker contract. The retained Miniflare 4.20260515.0 D1 worker supplies independent local implementation evidence for a per-query change count. [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch), [D1 return objects](https://developers.cloudflare.com/d1/worker-api/return-object/#d1result).

## Real PostgreSQL regression

After the whole-project verification completed, `server/postgres.test.mjs` gained a separate real PostgreSQL case with the same deterministic initial-read barrier. Both identical submissions finish their absent-UUID lookup before either INSERT batch starts. The test verifies statuses `200/201`, duplicate flags `false/true`, equal fingerprints, one report, one device and aggregate count one.

The three PostgreSQL tests passed with zero skips against a temporary PostgreSQL 17.11 instance restricted to a local Unix socket. The existing migration, conflicting-report, distinct-report concurrency, review, rollback, catalog and evidence checks also passed. Each integration case uses its own schema; the instance was stopped and its temporary files removed. Logs and cleanup results are in `.mouselab-local/strengthen-goal-20261021/postgres-idempotency/`. No remote database was used.

## Other reviewed data-flow boundaries

- **Input:** strict consent/version/schema checks, actual streamed body-size enforcement, bounded queue pagination/status/private flags, control-character restrictions, duplicate collection paths/report IDs, and same-origin write checks were inspected with their existing tests. SQL values remain bound.
- **Identity and persistence:** canonical descriptor identity excludes human labels and distinguishes report layouts. Existing transaction SQL prevents orphan devices from conflicting UUIDs and maintains report counts. SQLite uses an immediate transaction and rollback. PostgreSQL's serializable batch/retry implementation was read without opening a connection in this lane.
- **Review:** admin authorization and schema validation precede a version-qualified UPDATE; the audit INSERT depends on that UPDATE changing one row in the same batch. The existing review/version test remains passing.
- **Privacy and research queue:** public device lists exclude descriptor JSON, private report context and narrative review evidence. Support lookup and the default authenticated research export expose selected canonical/aggregate fields. Explicit authenticated `includePrivate=true` adds bounded private context and is not an anonymous export. Catalog status and review records never authorize hardware control.
- **Read consistency:** queue pages and nested summaries are separate reads rather than a point-in-time transaction. No stronger snapshot guarantee is documented or introduced by this repair.
- **Rate-limit address boundary:** business rows do not store raw address fields. The inspected VPS wrapper removes public client-address assertions and trusts a forwarded address only behind its authenticated edge-secret path; otherwise it uses the socket address.
- **Feature evidence:** its existing INSERT already uses actual change metadata to distinguish duplicate creation. Content-hash checks reject changed content with a reused UUID. Evidence remains an admin assertion for research, separate from runtime capability admission.

No second evidenced defect was identified in these bounded paths. This was not an exhaustive penetration test, deployment acceptance test or new remote-database verification.

## Completed checks

`node --test server/api.test.mjs server/support.test.mjs`: **29 passed, zero failed/skipped**, including the new deterministic race test and existing validation/privacy/review/queue/persistence checks. Scoped ESLint passed with zero errors or warnings. No external database/network write, physical HID transaction, firmware or vendor program ran. The return-contract follow-up performed only local reads, public documentation fetches and document/artifact writes; production and test hashes were checked unchanged.

The later real PostgreSQL run passed **3/3**, with no skipped tests; the new test also passed scoped ESLint. It is separate from the earlier 29-test SQLite/API run.
