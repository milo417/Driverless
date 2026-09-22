# Device support research API

All routes use `/api/v1`. POST and PATCH requests require JSON and an exact `Origin` matching `PUBLIC_ORIGIN`. Bodies are limited to 64 KiB, except `/protocol-captures`, which accepts up to 768 KiB at the Worker, VPS ingress and API parser. Admin routes require `Authorization: Bearer <ADMIN_TOKEN>` with a configured token of at least 32 characters. No endpoint authorizes hardware operations.

## Consent and descriptor identity

`POST /reports` keeps the existing `device-report-v1` explicit-consent contract. It stores only the supplied USB identifiers, HID report formats and optional form context. Its response now includes `support` alongside `fingerprint`, `submissionId` and `duplicate`.

The SHA-256 fingerprint includes VID, PID and canonicalized collection paths, usages and report layouts. Human-readable product names and form context are excluded from the fingerprint. Different report layouts remain different devices even when a receiver shares VID/PID. Collections and report IDs are sorted; duplicate collection paths and duplicate report IDs within a collection/report kind are rejected.

The same submission UUID and identical content are idempotent. Reusing that UUID with a different descriptor or context returns `409`. To submit changed information, create a new UUID.

## Descriptor-only lookup

`POST /support/match` accepts:

```json
{
  "schemaVersion": 1,
  "consentVersion": "support-lookup-v1",
  "consent": true,
  "device": {
    "vendorId": 4660,
    "productId": 5678,
    "collections": [{
      "path": "0",
      "usagePage": 65280,
      "usage": 1,
      "input": [],
      "output": [],
      "feature": [{"id": 5, "items": [{"size": 8, "count": 64}]}]
    }]
  }
}
```

The response is the support object directly, not `{ "support": ... }`. Lookup does not create device, report or test-evidence rows. A rate-limit digest is stored. Product names, serial numbers, raw input packets and unexpected fields are rejected.

The response contains:

| Field | Meaning |
| --- | --- |
| `fingerprint` | Exact canonical descriptor identity |
| `status` | `unknown`, `catalog-candidate` or `reported` |
| `knownDescriptor` | Exact descriptor is already in the support database |
| `registryStatus` | Existing reviewer stage, or `null` |
| `candidates` | Up to 40 catalog entries with exact VID/PID matches |
| `candidatesTruncated` | More catalog candidates exist |
| `evidence` | Up to 200 aggregate feature/protocol/outcome/type/connection groups |
| `hardwareControlAvailable` | Always `false`; the database grants no device access |

Catalog candidates use `match: "vid-pid-only"` and `supportStatus: "catalog-only"`. Their upstream verification status describes the source's claim. Runtime adapters independently check collection formats, internal identities and supported operations. Neither catalog imports nor admin review can enable a runtime adapter.

## Admin research queue

`GET /admin/research-queue` exports descriptor identities, report counts, observed connection counts, catalog candidates and feature-evidence summaries. The default order is report count descending, then first-seen time and fingerprint.

Parameters:

| Parameter | Default | Accepted values |
| --- | --- | --- |
| `limit` | `25` | Integer `1..100` |
| `offset` | `0` | Integer `0..1000000` |
| `status` | All | `new`, `analyzing`, `testing`, `validated` |
| `includePrivate` | `false` | `true` or `false` |

The default export omits device product names, user-entered model names, firmware strings, notes, report UUIDs and narrative review evidence. It is suitable for offline research ingestion. It still requires authentication because descriptors and counts are operational data.

An authenticated request with `includePrivate=true` adds a `privateContext` object per device with up to 20 recent report contexts and 50 detailed feature-evidence records. Treat this export as private and do not commit it to Git or publish it as a research artifact. Pagination describes the device list; the nested context limits are exposed separately.

## Admin feature evidence

`POST /admin/devices/:fingerprint/evidence` records evidence for one exact descriptor and one feature. A UUID provides idempotency; changed content using the same UUID returns `409`. The target descriptor must already exist.

```json
{
  "schemaVersion": 1,
  "id": "d3a56b90-1c2d-4ad2-bae5-e74cd92db432",
  "protocol": "example-protocol",
  "adapterVersion": "0.1.0",
  "feature": "battery",
  "outcome": "pass",
  "kind": "offline-fixture",
  "connection": "receiver",
  "firmware": "unknown",
  "notes": "Synthetic fixture only; physical-device acceptance pending.",
  "testedAt": "2026-09-01T00:00:00.000Z"
}
```

Features: `identity`, `battery`, `dpi`, `polling-rate`, `buttons`, `lift-off-distance`, `debounce`, `angle-snapping`, `sleep`, `lighting`, `pairing`.

Outcomes: `pass`, `fail`, `inconclusive`. Evidence kinds: `source-only`, `offline-fixture`, `hardware-observation`, `hardware-capture`. A `source-only` record requires a public HTTPS `sourceUrl`. The server stores the link without fetching it. `hardware-capture` describes a reviewed external capture; this API does not accept binary captures or raw packets.

These records are admin-entered assertions, not cryptographic proof or automated hardware verification. Recording an `offline-fixture` pass cannot promote a device to hardware-validated support. Existing device review and optimistic versioning remain separate. Admin device detail now includes `featureEvidence`.

## Catalog source pagination

Both `GET /api/v1/compatibility` and `/api/compatibility` retain the legacy default: `sources` contains all source metadata and `stats.sources` is the global count. Legacy response size still grows with the source count. No default truncation is applied.

Use `sources=page` to opt in to independent metadata pagination. `sourceLimit` is an integer from 1 to 200 (default 50); `sourceOffset` is an integer from 0 to 1000000 (default 0). The added `sourcePagination` reports `{offset, limit, total, hasMore}`. Sources are ordered by ID, including sources with zero device records. Device filters and device offsets do not filter or advance the source page. `stats.sources` and `sourcePagination.total` remain global counts.

Paged responses also include `catalogRevision`, a SHA-256 digest of sorted source IDs, content hashes and import timestamps. Pass that token as `catalogRevision` on later pages. Changed revisions return 409, including changes during page construction. Source imports update metadata and records atomically; direct SQL edits which bypass import hashes are outside this revision contract. The revision queries still scan lightweight source identities, so this is not constant-cost database access. Full metadata reads, JSON parsing and transport are limited to the requested source page; individual metadata sizes are not newly capped by this change.

The support SSR page and browser loader opt in with `sourceLimit=1`, since rendering uses per-record attribution. `loadCompleteCatalog(fetchPage, {sources:'page'})` collects all devices, compares global statistics and revisions, and retains the first explicit partial source page. Device completeness does not assert metadata completeness. Consumers needing all metadata must page `sourceOffset` independently using one pinned revision. The old one-argument loader preserves its request contract. An older server which ignores opt-in parameters falls back to the legacy full-source identity comparison and retains legacy costs; mixed response modes are rejected during loading.

## Storage and verification

SQLite/D1 migrations are in `drizzle/`. PostgreSQL migrations are in `server/migrations/postgres/`. Startup migration tracking preserves existing reports and catalog rows. The SQLite catalog migration retains the original `0002_compatibility.sql` name so existing VPS databases do not recreate those tables.

`0004_device_id_ranges.sql` adds named devices VID/PID range checks matching PostgreSQL's 0..65535 predicate. Apply the entire file atomically through the SQLite runner or a D1 migration batch, never statement-by-statement with autocommit. Checked copy precedes replacement; an invalid legacy ID aborts and preserves the original table and rows. No values are deleted or clamped. Resolve legacy data through a separately authorized process before retrying. Foreign keys stay enabled: the replacement temporarily defers them, checks all references, then resets deferral. This migration preserves the declared columns, defaults and indexes. It rejects additional/generated device columns, device triggers and nonstandard indexes before replacement. The named last-seen index must be nonunique, nonpartial, ascending, BINARY-collated and keyed only by last_seen; a matching name alone is insufficient. Only the repository-declared legacy schema is supported; other manual schema changes or custom child foreign-key actions require separate review. Historical migration SQL and snapshots remain unchanged.

Run focused checks with:

```sh
node --test server/api.test.mjs server/compatibility.test.mjs server/support.test.mjs server/postgres.test.mjs
```

Set `TEST_DATABASE_URL` to an isolated PostgreSQL test database to run the real PostgreSQL integration test. It creates and removes its own uniquely named schema. Without that environment variable the integration test is explicitly skipped, while SQL binding and SQLite-backed API tests run.
