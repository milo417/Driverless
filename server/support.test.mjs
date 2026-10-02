import test from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from '../tests/helpers/test-database.mjs';
import { handleApi } from './api.mjs';
import { importCompatibility } from './compatibility.mjs';
import { DEMO_DEVICE } from '../shared/device-schema.mjs';

const token = 'support-test-admin-only-00000000000000000000000000';
const origin = 'https://driverless.test';
const report = () => ({
  schemaVersion: 1,
  consentVersion: 'device-report-v1',
  consent: true,
  submissionId: crypto.randomUUID(),
  device: {
    ...structuredClone(DEMO_DEVICE),
    vendorId: 4660,
    productId: 5678,
    productName: 'Private hardware label'
  },
  context: {
    model: 'Private exact model',
    connection: 'receiver',
    firmware: 'Private firmware',
    notes: 'Private owner note'
  }
});
const lookup = (device = report().device) => ({
  schemaVersion: 1,
  consentVersion: 'support-lookup-v1',
  consent: true,
  device: { vendorId: device.vendorId, productId: device.productId, collections: device.collections }
});
const evidence = () => ({
  schemaVersion: 1,
  id: crypto.randomUUID(),
  protocol: 'test-protocol',
  adapterVersion: '0.1.0',
  feature: 'battery',
  outcome: 'pass',
  kind: 'offline-fixture',
  connection: 'receiver',
  firmware: 'Private tested firmware',
  notes: 'Private fixture observation',
  testedAt: '2026-09-01T00:00:00.000Z'
});
const catalog = () => ({
  schemaVersion: 1,
  id: 'support-fixture',
  repository: 'https://github.com/example/protocol',
  commit: 'a'.repeat(40),
  fetchedAt: '2026-09-01T00:00:00.000Z',
  license: { status: 'not-declared' },
  records: ['A', 'B'].map(model => ({
    id: `model-${model}`,
    brand: 'Example',
    model,
    protocol: 'test-protocol',
    identifiers: [{ vendorId: 4660, productId: 5678 }],
    sourceUrl: 'https://github.com/example/protocol',
    upstreamStatus: 'verified',
    upstreamVerified: true,
    mouseLabStatus: 'catalog-only'
  }))
});
async function setup() {
  const DB = await openTestDatabase();
  const env = { DB, ADMIN_TOKEN: token, PUBLIC_ORIGIN: origin, RATE_LIMIT_SALT: 'test-support-salt' };
  const call = (path, method = 'GET', body, admin = false, headers = {}) =>
    handleApi(
      new Request(origin + '/api/v1' + path, {
        method,
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          ...(admin ? { Authorization: `Bearer ${token}` } : {}),
          ...headers
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      }),
      env
    );
  return { DB, env, call };
}

test('descriptor lookup is consented and non-persistent', async () => {
  const { DB, call } = await setup();
  try {
    const unknown = await (await call('/support/match', 'POST', lookup())).json();
    assert.equal(unknown.status, 'unknown');
    assert.equal(unknown.knownDescriptor, false);
    assert.equal(unknown.candidates.length, 0);
    await importCompatibility(DB, catalog());
    const matched = await (await call('/support/match', 'POST', lookup())).json();
    assert.equal(matched.status, 'catalog-candidate');
    assert.equal(matched.candidates.length, 2);
    assert.deepEqual(Object.keys(matched).sort(), [
      'candidates',
      'candidatesTruncated',
      'evidence',
      'fingerprint',
      'knownDescriptor',
      'registryStatus',
      'reportsCount',
      'status'
    ]);
    assert.deepEqual(Object.keys(matched.candidates[0]).sort(), [
      'brand',
      'id',
      'model',
      'protocol',
      'sourceId',
      'sourceUrl',
      'upstreamStatus'
    ]);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM devices')).rows[0].count, 0);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM reports')).rows[0].count, 0);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM feature_evidence')).rows[0].count, 0);
  } finally {
    await DB.close();
  }
});

test('lookup rejects nonconsent, product strings, serial numbers and raw reports', async () => {
  const { DB, call } = await setup();
  try {
    const bodies = [
      { ...lookup(), consent: false },
      { ...lookup(), consentVersion: 'device-report-v1' },
      { ...lookup(), device: { ...lookup().device, productName: 'Not allowed' } },
      { ...lookup(), device: { ...lookup().device, serialNumber: 'Private' } },
      { ...lookup(), rawInputReports: [1, 2, 3] }
    ];
    for (const body of bodies) assert.equal((await call('/support/match', 'POST', body)).status, 400);
    const demo = lookup(DEMO_DEVICE);
    assert.equal((await call('/support/match', 'POST', demo)).status, 400);
  } finally {
    await DB.close();
  }
});

test('lookup checks origin, JSON content type and actual streaming body size', async () => {
  const { DB, call, env } = await setup();
  try {
    assert.equal(
      (await call('/support/match', 'POST', lookup(), false, { Origin: 'https://attacker.test' })).status,
      403
    );
    assert.equal(
      (await call('/support/match', 'POST', lookup(), false, { 'Sec-Fetch-Site': 'cross-site' })).status,
      403
    );
    assert.equal(
      (await call('/support/match', 'POST', lookup(), false, { 'Content-Type': 'text/plain' })).status,
      415
    );
    const missingOrigin = new Request(origin + '/api/v1/support/match', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lookup())
    });
    assert.equal((await handleApi(missingOrigin, env)).status, 403);
    const tooLarge = JSON.stringify({ ...lookup(), padding: 'x'.repeat(65537) });
    const request = new Request(origin + '/api/v1/support/match', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'Content-Length': '1' },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(tooLarge));
          controller.close();
        }
      }),
      duplex: 'half'
    });
    assert.equal((await handleApi(request, env)).status, 413);
    const invalid = new Request(origin + '/api/v1/support/match', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{invalid'
    });
    assert.equal((await handleApi(invalid, env)).status, 400);
  } finally {
    await DB.close();
  }
});

test('matching a VID/PID never collapses distinct descriptor report layouts', async () => {
  const { DB, call } = await setup();
  try {
    await importCompatibility(DB, catalog());
    const first = report(),
      second = report();
    second.device.collections[0].feature[0].items[0].count = 32;
    const a = await (await call('/reports', 'POST', first)).json();
    const b = await (await call('/reports', 'POST', second)).json();
    assert.notEqual(a.fingerprint, b.fingerprint);
    assert.equal(a.support.knownDescriptor, true);
    assert.equal(a.support.status, 'reported');
    assert.equal(a.support.registryStatus, 'new');
    assert.equal(a.support.candidates.length, 2);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM devices')).rows[0].count, 2);
    const match = await (await call('/support/match', 'POST', lookup(first.device))).json();
    assert.equal(match.fingerprint, a.fingerprint);
    assert.equal(match.reportsCount, 1);
    const unknown = lookup();
    unknown.device.collections[0].usagePage = 65283;
    const variant = await (await call('/support/match', 'POST', unknown)).json();
    assert.equal(variant.knownDescriptor, false);
    assert.equal(variant.candidates.length, 2);
  } finally {
    await DB.close();
  }
});

test('descriptor canonicalization handles order but rejects duplicate paths and report IDs', async () => {
  const { DB, call } = await setup();
  try {
    const a = report();
    a.device.collections.push({ ...structuredClone(a.device.collections[0]), path: '1' });
    a.device.collections[0].feature.push({ id: 4, items: [{ size: 8, count: 16 }] });
    const b = structuredClone(a);
    b.submissionId = crypto.randomUUID();
    b.device.collections.reverse();
    for (const collection of b.device.collections) collection.feature.reverse();
    const first = await (await call('/reports', 'POST', a)).json();
    const second = await (await call('/reports', 'POST', b)).json();
    assert.equal(first.fingerprint, second.fingerprint);
    const paths = lookup();
    paths.device.collections.push(structuredClone(paths.device.collections[0]));
    assert.equal((await call('/support/match', 'POST', paths)).status, 400);
    const ids = lookup();
    ids.device.collections[0].feature.push(structuredClone(ids.device.collections[0].feature[0]));
    assert.equal((await call('/support/match', 'POST', ids)).status, 400);
    const hugeReport = lookup();
    hugeReport.device.collections[0].feature[0].items = [{ size: 65535, count: 65535 }];
    assert.equal((await call('/support/match', 'POST', hugeReport)).status, 400);
  } finally {
    await DB.close();
  }
});

test('changed context with the same submission ID conflicts without replacing stored report', async () => {
  const { DB, call } = await setup();
  try {
    const first = report();
    assert.equal((await call('/reports', 'POST', first)).status, 201);
    const changed = structuredClone(first);
    changed.context.notes = 'Changed notes';
    assert.equal((await call('/reports', 'POST', changed)).status, 409);
    assert.equal(
      (await DB.query('SELECT notes FROM reports WHERE id=$1', [first.submissionId])).rows[0].notes,
      first.context.notes
    );
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM reports')).rows[0].count, 1);
  } finally {
    await DB.close();
  }
});

test('concurrent same-ID changed contexts preserve exactly one report', async () => {
  const { DB, call } = await setup();
  try {
    const first = report(),
      second = structuredClone(first);
    second.context.notes = 'Other context';
    const statuses = (
      await Promise.all([call('/reports', 'POST', first), call('/reports', 'POST', second)])
    ).map(response => response.status);
    assert.deepEqual(statuses.sort(), [201, 409]);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM reports')).rows[0].count, 1);
    assert.equal((await DB.query('SELECT reports_count FROM devices')).rows[0].reports_count, 1);
  } finally {
    await DB.close();
  }
});

test('research queue is admin-only and strips free text and private context by default', async () => {
  const { DB, call } = await setup();
  try {
    await call('/reports', 'POST', report());
    await importCompatibility(DB, catalog());
    assert.equal((await call('/admin/research-queue')).status, 401);
    assert.equal((await call('/admin/research-queue?includePrivate=true')).status, 401);
    const response = await call('/admin/research-queue', 'GET', undefined, true);
    assert.match(response.headers.get('content-disposition'), /driverless-research-queue.json/);
    const text = await response.text(),
      queue = JSON.parse(text);
    assert.ok(!text.includes('Private'));
    assert.ok(!text.includes('product_name'));
    assert.ok(!text.includes('notes'));
    assert.equal(queue.privacy.privateContextIncluded, false);
    assert.equal(queue.devices[0].descriptor.vendorId, 4660);
    assert.equal(queue.devices[0].candidates.length, 2);
    assert.deepEqual(queue.devices[0].connections, [{ connection: 'receiver', reports: 1 }]);
    const detailed = await (
      await call('/admin/research-queue?includePrivate=true', 'GET', undefined, true)
    ).json();
    assert.equal(detailed.privacy.privateContextIncluded, true);
    assert.equal(detailed.devices[0].privateContext.reports[0].model, 'Private exact model');
  } finally {
    await DB.close();
  }
});

test('research queue pagination, priority, filter and bounds are deterministic', async () => {
  const { DB, call } = await setup();
  try {
    const first = report(),
      second = report();
    second.device.productId = 1;
    await call('/reports', 'POST', first);
    await call('/reports', 'POST', second);
    await call('/reports', 'POST', { ...first, submissionId: crypto.randomUUID() });
    const queue = await (await call('/admin/research-queue?limit=1', 'GET', undefined, true)).json();
    assert.equal(queue.devices[0].reportsCount, 2);
    assert.equal(queue.pagination.total, 2);
    assert.equal(queue.pagination.hasMore, true);
    const next = await (await call('/admin/research-queue?limit=1&offset=1', 'GET', undefined, true)).json();
    assert.equal(next.devices[0].reportsCount, 1);
    assert.equal(next.pagination.hasMore, false);
    const empty = await (await call('/admin/research-queue?status=validated', 'GET', undefined, true)).json();
    assert.equal(empty.devices.length, 0);
    for (const query of [
      'limit=0',
      'limit=101',
      'offset=-1',
      'offset=1000001',
      'includePrivate=1',
      'status=anything',
      'limit=1%20OR%201=1'
    ]) {
      assert.equal((await call('/admin/research-queue?' + query, 'GET', undefined, true)).status, 400);
    }
  } finally {
    await DB.close();
  }
});

test('feature evidence is idempotent, private by default, and cannot promote support', async () => {
  const { DB, call } = await setup();
  try {
    const submitted = report();
    const { fingerprint } = await (await call('/reports', 'POST', submitted)).json();
    const path = '/admin/devices/' + fingerprint + '/evidence';
    const record = evidence();
    assert.equal((await call(path, 'POST', record)).status, 401);
    assert.equal((await call(path, 'POST', record, true)).status, 201);
    const duplicate = await call(path, 'POST', record, true);
    assert.equal(duplicate.status, 200);
    assert.equal((await duplicate.json()).duplicate, true);
    assert.equal((await call(path, 'POST', { ...record, outcome: 'fail' }, true)).status, 409);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM feature_evidence')).rows[0].count, 1);
    const lookupResponse = await (await call('/support/match', 'POST', lookup(submitted.device))).json();
    assert.equal(lookupResponse.registryStatus, 'new');
    assert.equal(lookupResponse.evidence[0].kind, 'offline-fixture');
    assert.equal(lookupResponse.evidence[0].count, 1);
    assert.ok(!JSON.stringify(lookupResponse).includes('Private'));
    const queue = await (await call('/admin/research-queue', 'GET', undefined, true)).text();
    assert.ok(!queue.includes('Private'));
    const detail = await (await call('/admin/devices/' + fingerprint, 'GET', undefined, true)).json();
    assert.equal(detail.featureEvidence[0].notes, 'Private fixture observation');
    assert.equal(detail.device.version, 0);
    const withPrivate = await (
      await call('/admin/research-queue?includePrivate=true', 'GET', undefined, true)
    ).json();
    assert.equal(
      withPrivate.devices[0].privateContext.featureEvidence[0].firmware,
      'Private tested firmware'
    );
  } finally {
    await DB.close();
  }
});

test('evidence requires exact existing descriptor and rejects unsafe or unbounded fields', async () => {
  const { DB, call } = await setup();
  try {
    const { fingerprint } = await (await call('/reports', 'POST', report())).json();
    const path = '/admin/devices/' + fingerprint + '/evidence';
    assert.equal(
      (await call('/admin/devices/' + 'f'.repeat(64) + '/evidence', 'POST', evidence(), true)).status,
      404
    );
    const records = [
      { ...evidence(), feature: 'firmware-flash' },
      { ...evidence(), protocol: 'anything with spaces' },
      { ...evidence(), connection: 'unknown' },
      { ...evidence(), kind: 'hardware-verified' },
      { ...evidence(), kind: 'source-only' },
      { ...evidence(), sourceUrl: 'http://example.com' },
      { ...evidence(), sourceUrl: 'https://user:password@example.com' },
      { ...evidence(), notes: 'x'.repeat(2001) },
      { ...evidence(), serialNumber: 'not accepted' },
      { ...evidence(), rawPacket: [1, 2, 3] },
      { ...evidence(), testedAt: '2999-01-01T00:00:00.000Z' }
    ];
    for (const record of records) assert.equal((await call(path, 'POST', record, true)).status, 400);
    assert.equal(
      (await call(path, 'POST', evidence(), true, { Origin: 'https://attacker.test' })).status,
      403
    );
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM feature_evidence')).rows[0].count, 0);
  } finally {
    await DB.close();
  }
});

test('catalog candidate lists are bounded and disclose truncation', async () => {
  const { DB, call } = await setup();
  try {
    const fixture = catalog();
    fixture.records = Array.from({ length: 45 }, (_, index) => ({
      ...fixture.records[0],
      id: `model-${String(index).padStart(3, '0')}`
    }));
    await importCompatibility(DB, fixture);
    const matched = await (await call('/support/match', 'POST', lookup())).json();
    assert.equal(matched.candidates.length, 40);
    assert.equal(matched.candidatesTruncated, true);
  } finally {
    await DB.close();
  }
});

test('support lookup rate limits survive requests and store no raw addresses', async () => {
  const { DB, call } = await setup();
  try {
    for (let i = 0; i < 60; i++)
      assert.equal(
        (await call('/support/match', 'POST', lookup(), false, { 'cf-connecting-ip': '203.0.113.77' }))
          .status,
        200
      );
    assert.equal(
      (await call('/support/match', 'POST', lookup(), false, { 'cf-connecting-ip': '203.0.113.77' })).status,
      429
    );
    const stored = JSON.stringify((await DB.query('SELECT * FROM rate_limits')).rows);
    assert.ok(!stored.includes('203.0.113.77'));
  } finally {
    await DB.close();
  }
});
