import test from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from '../tests/helpers/test-database.mjs';
import { handleApi } from './api.mjs';
import { canonicalDevice, sha256, DEMO_DEVICE } from '../shared/device-schema.mjs';
import { API_MAX_BODY, CAPTURE_MAX_BODY } from '../shared/http-body-limits.mjs';

const ADMIN_TOKEN = 'test-only-admin-credential-000000000000000000000';
const origin = 'https://mouselab.test';

test('API body limits precede dispatch, origin checks and database side effects', async () => {
  let databaseReads = 0;
  const env = {
    get DB() {
      databaseReads++;
      throw new Error('Body rejection must precede database access');
    }
  };
  for (const [path, method, maximum, declared] of [
    ['/reports', 'POST', API_MAX_BODY, false],
    ['/protocol-captures/', 'POST', CAPTURE_MAX_BODY, false],
    ['/unknown', 'POST', API_MAX_BODY, false],
    ['/reports', 'OPTIONS', API_MAX_BODY, false],
    ['/admin/devices', 'PATCH', API_MAX_BODY, false],
    ['/reports', 'POST', API_MAX_BODY, true]
  ]) {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(declared ? 1 : maximum + 1));
      },
      cancel() {
        cancelled = true;
        throw new Error('Cancellation failure must not mask 413');
      }
    });
    const request = new Request(origin + '/api/v1' + path, {
      method,
      duplex: 'half',
      // Deliberately no Origin and a wrong content type: size rejection is first.
      headers: {
        'Content-Type': 'text/plain',
        ...(declared ? { 'Content-Length': String(maximum + 1) } : {})
      },
      body
    });
    const response = await handleApi(request, env);
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: `上报内容超过 ${maximum / 1024} KB。` });
    assert.equal(cancelled, true);
    assert.equal(body.locked, false);
  }
  assert.equal(databaseReads, 0);
});

test('a failing upload releases its reader without database or rate-limit effects', async t => {
  t.mock.method(console, 'error', () => {});
  let databaseReads = 0;
  let reads = 0;
  const body = new ReadableStream({
    pull(controller) {
      reads++;
      if (reads === 1) controller.enqueue(new TextEncoder().encode('{'));
      else throw new Error('private transport failure');
    }
  });
  const response = await handleApi(
    new Request(origin + '/api/v1/reports', {
      method: 'POST',
      duplex: 'half',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body
    }),
    {
      get DB() {
        databaseReads++;
        throw new Error('Must not access DB');
      }
    }
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: '服务暂时不可用，已保留你的输入，请稍后重试。' });
  assert.equal(databaseReads, 0);
  assert.equal(reads, 2);
  assert.equal(body.locked, false);
});

test('missing Fetch body and an empty byte stream retain their distinct JSON errors', async () => {
  const env = {
    PUBLIC_ORIGIN: origin,
    DB: {
      async query() {
        return { rows: [{ count: 1 }] };
      }
    }
  };
  for (const [body, error] of [
    [undefined, '缺少请求内容。'],
    [
      new ReadableStream({
        start(controller) {
          controller.close();
        }
      }),
      'JSON 格式无效。'
    ]
  ]) {
    const response = await handleApi(
      new Request(origin + '/api/v1/reports', {
        method: 'POST',
        duplex: 'half',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body
      }),
      env
    );
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error });
  }
});

test('concurrent conflicting IDs do not create orphan devices', async () => {
  const { DB, call } = await setup();
  try {
    const a = report();
    const b = structuredClone(a);
    b.device.productId = 99;
    const responses = await Promise.all([call('/reports', 'POST', a), call('/reports', 'POST', b)]);
    assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
    const data = await (await call('/devices')).json();
    assert.equal(data.stats.devices, 1);
    assert.equal(data.stats.reports, 1);
  } finally {
    await DB.close();
  }
});
function report() {
  return {
    schemaVersion: 1,
    consentVersion: 'device-report-v1',
    consent: true,
    submissionId: crypto.randomUUID(),
    device: { ...structuredClone(DEMO_DEVICE), vendorId: 4660, productId: 5678, productName: 'Test mouse' },
    context: {
      model: 'Test model',
      connection: 'receiver',
      firmware: '1.0',
      notes: 'No identifying information'
    }
  };
}
async function setup() {
  const DB = await openTestDatabase();
  const env = { DB, ADMIN_TOKEN, RATE_LIMIT_SALT: 'test-rate-salt', PUBLIC_ORIGIN: origin };
  const call = (path, method = 'GET', body, admin = false, headers = {}) =>
    handleApi(
      new Request(origin + '/api/v1' + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
          ...(admin ? { Authorization: `Bearer ${ADMIN_TOKEN}` } : {}),
          ...headers
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      }),
      env
    );
  return { DB, env, call };
}
test('report persists, same request is idempotent, matching structures merge', async () => {
  const { DB, call } = await setup();
  try {
    const r = report();
    assert.equal((await call('/reports', 'POST', r)).status, 201);
    assert.equal((await call('/reports', 'POST', r)).status, 200);
    const next = { ...r, submissionId: crypto.randomUUID() };
    assert.equal((await call('/reports', 'POST', next)).status, 201);
    const data = await (await call('/devices')).json();
    assert.equal(data.stats.devices, 1);
    assert.equal(data.stats.reports, 2);
    assert.equal(data.devices[0].reports_count, 2);
    assert.equal(data.devices[0].display_name, 'USB 1234:162E');
    assert.equal(data.devices[0].status, 'new');
  } finally {
    await DB.close();
  }
});
test('public listing excludes private report content and descriptors', async () => {
  const { DB, call } = await setup();
  try {
    await call('/reports', 'POST', report());
    const data = await (await call('/devices')).text();
    assert.ok(!data.includes('Test model'));
    assert.ok(!data.includes('No identifying'));
    assert.ok(!data.includes('descriptor_json'));
    assert.ok(!data.includes('evidence'));
  } finally {
    await DB.close();
  }
});
test('consent, schema version, unexpected keys, and demo data rejected', async () => {
  const { DB, call } = await setup();
  try {
    for (const mutate of [
      r => ({ ...r, consent: false }),
      r => ({ ...r, schemaVersion: 2 }),
      r => ({ ...r, serialNumber: 'SECRET' }),
      r => ({ ...r, device: { ...r.device, serialNumber: 'SECRET' } }),
      r => ({ ...r, device: DEMO_DEVICE })
    ]) {
      assert.equal((await call('/reports', 'POST', mutate(report()))).status, 400);
    }
    assert.equal((await (await call('/devices')).json()).stats.reports, 0);
  } finally {
    await DB.close();
  }
});
test('negative IDs, excessive collections and oversized bodies rejected', async () => {
  const { DB, call } = await setup();
  try {
    const r = report();
    r.device.vendorId = -1;
    assert.equal((await call('/reports', 'POST', r)).status, 400);
    const large = report();
    large.device.collections = Array.from({ length: 65 }, () => large.device.collections[0]);
    assert.equal((await call('/reports', 'POST', large)).status, 400);
    assert.equal((await call('/reports', 'POST', { ...report(), extra: 'x'.repeat(65537) })).status, 413);
  } finally {
    await DB.close();
  }
});
test('cross-origin and absent-origin writes rejected', async () => {
  const { DB, call, env } = await setup();
  try {
    assert.equal(
      (await call('/reports', 'POST', report(), false, { Origin: 'https://attacker.test' })).status,
      403
    );
    assert.equal(
      (
        await handleApi(
          new Request(origin + '/api/v1/reports', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(report())
          }),
          env
        )
      ).status,
      403
    );
  } finally {
    await DB.close();
  }
});
test('admin endpoints require secret, including GET export', async () => {
  const { DB, call } = await setup();
  try {
    assert.equal((await call('/admin/devices')).status, 401);
    assert.equal((await call('/admin/export')).status, 401);
    assert.equal((await call('/admin/devices', 'GET', undefined, true)).status, 200);
    assert.equal(
      (await call('/admin/devices', 'GET', undefined, false, { Authorization: 'Bearer wrong' })).status,
      401
    );
  } finally {
    await DB.close();
  }
});
test('review enforces evidence and optimistic concurrency, records history', async () => {
  const { DB, call } = await setup();
  try {
    const result = await (await call('/reports', 'POST', report())).json();
    const path = '/admin/devices/' + result.fingerprint;
    const patch = {
      version: 0,
      status: 'validated',
      displayName: 'Reviewed device',
      protocol: '',
      testedFirmware: '',
      testedConnection: 'unknown',
      evidence: ''
    };
    assert.equal((await call(path, 'PATCH', patch, true)).status, 400);
    const valid = { ...patch, status: 'analyzing', evidence: 'Waiting for protocol references' };
    assert.equal((await call(path, 'PATCH', valid, true)).status, 200);
    assert.equal((await call(path, 'PATCH', valid, true)).status, 409);
    const detail = await (await call(path, 'GET', undefined, true)).json();
    assert.equal(detail.history.length, 1);
    assert.equal(detail.device.version, 1);
    assert.equal(detail.reports.length, 1);
    const verified = {
      ...valid,
      version: 1,
      status: 'validated',
      protocol: 'Test protocol',
      testedFirmware: '1.0',
      testedConnection: 'wired',
      evidence: 'Unit-test evidence fixture only, no real hardware compatibility is claimed.'
    };
    assert.equal((await call(path, 'PATCH', verified, true)).status, 200);
  } finally {
    await DB.close();
  }
});
test('fingerprints ignore human labels, but distinguish descriptor formats', async () => {
  const a = report().device;
  const b = { ...a, productName: 'Other human label' };
  assert.equal(await sha256(canonicalDevice(a)), await sha256(canonicalDevice(b)));
  const c = structuredClone(a);
  c.collections[0].feature[0].items[0].count = 32;
  assert.notEqual(await sha256(canonicalDevice(a)), await sha256(canonicalDevice(c)));
});
test('IP is not stored in business rows; limiter stores rotating digests', async () => {
  const { DB, call } = await setup();
  try {
    await call('/reports', 'POST', report(), false, { 'cf-connecting-ip': '203.0.113.55' });
    const { rows: limits } = await DB.query('SELECT * FROM rate_limits');
    assert.equal(limits[0].key.length, 64);
    assert.ok(!JSON.stringify(limits).includes('203.0.113.55'));
    const { rows: raw } = await DB.query('SELECT * FROM reports');
    assert.ok(!JSON.stringify(raw).includes('203.0.113.55'));
  } finally {
    await DB.close();
  }
});
test('report limit persists in database', async () => {
  const { DB, call } = await setup();
  try {
    for (let i = 0; i < 20; i++) assert.equal((await call('/reports', 'POST', report())).status, 201);
    assert.equal((await call('/reports', 'POST', report())).status, 429);
  } finally {
    await DB.close();
  }
});
