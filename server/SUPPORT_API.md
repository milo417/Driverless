# Device support research API

All routes use `/api/v1`. POST and PATCH requests require JSON and an exact `Origin` matching `PUBLIC_ORIGIN`. Bodies are limited to 64 KiB. Admin routes require `Authorization: Bearer <ADMIN_TOKEN>` with a configured token of at least 32 characters. No endpoint authorizes hardware operations.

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

## Storage and verification

SQLite/D1 migrations are in `drizzle/`. PostgreSQL migrations are in `server/migrations/postgres/`. Startup migration tracking preserves existing reports and catalog rows. The SQLite catalog migration retains the original `0002_compatibility.sql` name so existing VPS databases do not recreate those tables.

Run focused checks with:

```sh
node --test server/api.test.mjs server/compatibility.test.mjs server/support.test.mjs server/postgres.test.mjs
```

Set `TEST_DATABASE_URL` to an isolated PostgreSQL test database to run the real PostgreSQL integration test. It creates and removes its own uniquely named schema. Without that environment variable the integration test is explicitly skipped, while SQL binding and SQLite-backed API tests run.
