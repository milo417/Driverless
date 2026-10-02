import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDatabase } from '../tests/helpers/test-database.mjs';
import { handleApi } from './api.mjs';
import { importCompatibility, listCompatibility } from './compatibility.mjs';
import { DEMO_DEVICE } from '../shared/device-schema.mjs';

// Runs on a throwaway local PostgreSQL server (embedded-postgres, a real server
// process) or, in CI, on TEST_DATABASE_URL. Either way the concurrent requests
// really race.
test(
  'PostgreSQL: migrations, report races, atomic reviews and catalog rollback',
  { timeout: 45000 },
  async () => {
    const database = await createTestDatabase();
    await database.migrate();
    const DB = await database.open({ max: 8 });
    const token = 'test-only-admin-token-000000000000000000000000';
    const origin = 'https://mouselab.test';
    const env = { DB, ADMIN_TOKEN: token, RATE_LIMIT_SALT: 'test-only-salt', PUBLIC_ORIGIN: origin };
    const call = (path, method = 'GET', body, admin = false) =>
      handleApi(
        new Request(origin + '/api/v1' + path, {
          method,
          headers: {
            Origin: origin,
            'Content-Type': 'application/json',
            ...(admin ? { Authorization: `Bearer ${token}` } : {})
          },
          ...(body ? { body: JSON.stringify(body) } : {})
        }),
        env
      );
    const report = () => ({
      schemaVersion: 1,
      consentVersion: 'device-report-v1',
      consent: true,
      submissionId: crypto.randomUUID(),
      device: {
        ...structuredClone(DEMO_DEVICE),
        vendorId: 4660,
        productId: 5678,
        productName: 'Private test label'
      },
      context: { model: 'Private model', connection: 'receiver', firmware: '1.0', notes: 'Private test note' }
    });
    try {
      const a = report(),
        b = structuredClone(a);
      b.device.productId = 99;
      assert.deepEqual(
        (await Promise.all([call('/reports', 'POST', a), call('/reports', 'POST', b)]))
          .map(response => response.status)
          .sort(),
        [201, 409]
      );
      const first = await (await call('/devices')).json();
      assert.equal(first.stats.devices, 1);
      assert.equal(first.stats.reports, 1);
      const winning = first.devices[0].product_id === a.device.productId ? a : b;
      assert.equal((await call('/reports', 'POST', winning)).status, 200);
      // Distinct ids for the same hardware contend on the aggregate count.
      const concurrent = await Promise.all(
        Array.from({ length: 4 }, () =>
          call('/reports', 'POST', { ...winning, submissionId: crypto.randomUUID() })
        )
      );
      assert.ok(concurrent.every(response => response.status === 201));
      const after = await (await call('/devices')).json();
      assert.equal(after.stats.devices, 1);
      assert.equal(after.stats.reports, 5);
      assert.equal(after.devices[0].reports_count, 5);
      assert.ok(!JSON.stringify(after).includes('Private'));
      const path = '/admin/devices/' + after.devices[0].fingerprint;
      assert.equal((await call(path)).status, 401);
      const patch = {
        version: 0,
        status: 'analyzing',
        displayName: 'Reviewed test',
        protocol: '',
        testedFirmware: '',
        testedConnection: 'unknown',
        evidence: 'Integration test only'
      };
      const reviews = await Promise.all([call(path, 'PATCH', patch, true), call(path, 'PATCH', patch, true)]);
      assert.deepEqual(reviews.map(response => response.status).sort(), [200, 409]);
      const detail = await (await call(path, 'GET', undefined, true)).json();
      assert.equal(detail.history.length, 1);
      assert.equal(detail.device.version, 1);
      const catalog = {
        schemaVersion: 1,
        id: 'pg-fixture',
        repository: 'https://github.com/example/protocol',
        commit: 'a'.repeat(40),
        fetchedAt: '2026-09-06T00:00:00.000Z',
        license: { status: 'not-declared' },
        records: [
          {
            id: 'mouse',
            brand: 'Test',
            model: 'Mouse',
            protocol: 'test-protocol',
            identifiers: [{ vendorId: 4660, productId: 5678 }],
            sourceUrl: 'https://github.com/example/protocol',
            upstreamStatus: 'verified',
            upstreamVerified: true,
            mouseLabStatus: 'catalog-only'
          }
        ]
      };
      assert.equal((await importCompatibility(DB, catalog)).unchanged, false);
      assert.equal((await importCompatibility(DB, catalog)).unchanged, true);
      assert.equal((await listCompatibility(DB, new URLSearchParams('vendorId=4660'))).devices.length, 1);
      await assert.rejects(
        DB.transaction(async client => {
          await client.query('DELETE FROM compatibility_devices');
          await client.query('INSERT INTO nonexistent_table VALUES ($1)', [1]);
        })
      );
      assert.equal((await listCompatibility(DB)).stats.devices, 1);
      const vendor = {
        ...catalog,
        id: 'vendor-fixture',
        sourceKind: 'vendor-public-snapshot',
        repository: null,
        commit: null,
        revision: `sha256:${'b'.repeat(64)}`,
        sourceUrls: ['https://vendor.example/driver']
      };
      assert.equal((await importCompatibility(DB, vendor)).unchanged, false);
      assert.equal((await importCompatibility(DB, vendor)).unchanged, true);
      const combined = await listCompatibility(DB);
      assert.equal(combined.stats.devices, 2);
      assert.equal(
        JSON.parse(
          (await DB.query('SELECT metadata_json FROM compatibility_sources WHERE id=$1', ['vendor-fixture']))
            .rows[0].metadata_json
        ).commit,
        null
      );
      const descriptor = {
        vendorId: winning.device.vendorId,
        productId: winning.device.productId,
        collections: winning.device.collections
      };
      const lookup = {
        schemaVersion: 1,
        consentVersion: 'support-lookup-v1',
        consent: true,
        device: descriptor
      };
      const matched = await (await call('/support/match', 'POST', lookup)).json();
      assert.equal(matched.knownDescriptor, true);
      assert.equal(matched.reportsCount, 5);
      const evidence = {
        schemaVersion: 1,
        id: crypto.randomUUID(),
        protocol: 'test-protocol',
        adapterVersion: '0.1.0',
        feature: 'battery',
        outcome: 'pass',
        kind: 'offline-fixture',
        connection: 'receiver',
        firmware: 'Private evidence firmware',
        notes: 'Private evidence note',
        testedAt: '2026-09-01T00:00:00.000Z'
      };
      const evidencePath = path + '/evidence';
      assert.equal((await call(evidencePath, 'POST', evidence)).status, 401);
      const evidenceResponses = await Promise.all([
        call(evidencePath, 'POST', evidence, true),
        call(evidencePath, 'POST', evidence, true)
      ]);
      assert.deepEqual(evidenceResponses.map(response => response.status).sort(), [200, 201]);
      assert.equal((await call(evidencePath, 'POST', { ...evidence, outcome: 'fail' }, true)).status, 409);
      const withEvidence = await (await call('/support/match', 'POST', lookup)).json();
      assert.equal(withEvidence.registryStatus, 'analyzing');
      assert.equal(withEvidence.evidence[0].kind, 'offline-fixture');
      assert.equal(withEvidence.evidence[0].count, 1);
      assert.ok(!JSON.stringify(withEvidence).includes('Private'));
      assert.equal((await call('/admin/research-queue')).status, 401);
      const queue = await (await call('/admin/research-queue', 'GET', undefined, true)).json();
      assert.equal(queue.pagination.total, 1);
      assert.equal(queue.devices[0].reportsCount, 5);
      assert.equal(queue.privacy.privateContextIncluded, false);
      assert.ok(!JSON.stringify(queue).includes('Private'));
      const privateQueue = await (
        await call('/admin/research-queue?includePrivate=true', 'GET', undefined, true)
      ).json();
      assert.equal(privateQueue.devices[0].privateContext.featureEvidence[0].notes, 'Private evidence note');
      const reopened = await database.open();
      try {
        assert.equal(
          (await reopened.query('SELECT COUNT(*) AS count FROM _mouselab_migrations')).rows[0].count,
          4
        );
      } finally {
        await reopened.close();
      }
    } finally {
      await DB.close();
      await database.drop();
    }
  }
);

// Retried at once, a serialization failure meets the same conflict while the
// other transaction is still open (seen in CI: four attempts within 10 ms).
test(
  'PostgreSQL: a serialization failure is retried after the conflicting transaction had time to finish',
  { timeout: 45000 },
  async () => {
    const database = await createTestDatabase();
    await database.migrate();
    const DB = await database.open({ max: 2 });
    try {
      const conflictEnds = Date.now() + 150;
      let attempts = 0;
      const result = await DB.transaction(async client => {
        attempts++;
        await client.query('SELECT 1');
        if (Date.now() < conflictEnds)
          throw Object.assign(new Error('could not serialize access'), { code: '40001' });
        return 'committed';
      });
      assert.equal(result, 'committed');
      assert.ok(attempts > 1);
      await assert.rejects(
        DB.transaction(async () => {
          throw Object.assign(new Error('not retryable'), { code: '23505' });
        }),
        /not retryable/
      );
    } finally {
      await DB.close();
      await database.drop();
    }
  }
);
