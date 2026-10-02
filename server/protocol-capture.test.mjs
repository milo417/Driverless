import test from 'node:test';
import assert from 'node:assert/strict';
import { openTestDatabase } from '../tests/helpers/test-database.mjs';
import { handleApi } from './api.mjs';
const origin = 'https://driverless.test',
  token = 'capture-test-token-000000000000000000000';
function capture() {
  return {
    format: 'driverless-hid-capture',
    version: 1,
    captureId: crypto.randomUUID(),
    startedAt: new Date().toISOString(),
    sourceOrigin: 'https://official.test',
    device: {
      vendorId: 1,
      productId: 2,
      collections: [
        {
          path: '0',
          usagePage: 65535,
          usage: 0,
          input: [],
          output: [],
          feature: [{ id: 0, items: [{ size: 8, count: 64 }] }]
        }
      ]
    },
    stopReason: 'manual',
    frames: [
      {
        sequence: 0,
        elapsedMs: 0,
        operation: 'sendFeatureReport',
        reportId: 0,
        label: 'DPI 800 -> 1600',
        status: 'ok',
        hex: '0102'
      }
    ]
  };
}
async function setup() {
  const DB = await openTestDatabase(),
    env = { DB, PUBLIC_ORIGIN: origin, ADMIN_TOKEN: token };
  const call = (path, body, headers = {}) =>
    handleApi(
      new Request(origin + '/api/v1' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
        ...(body ? { body: JSON.stringify(body) } : {})
      }),
      env
    );
  return { DB, call, env };
}
const submission = () => ({ consent: true, consentVersion: 'protocol-capture-v1', capture: capture() });
test('captures are private, idempotent, conflict checked and never promote device support', async () => {
  const { DB, call } = await setup();
  try {
    const body = submission();
    assert.equal((await call('/protocol-captures', body)).status, 201);
    assert.equal((await call('/protocol-captures', body)).status, 200);
    body.capture.frames[0].hex = '03';
    assert.equal((await call('/protocol-captures', body)).status, 409);
    assert.equal((await call('/protocol-captures')).status, 404);
    assert.equal((await call('/admin/protocol-captures')).status, 401);
    const admin = { Authorization: `Bearer ${token}` },
      list = await (await call('/admin/protocol-captures', undefined, admin)).json();
    assert.equal(list.captures.length, 1);
    assert.doesNotMatch(JSON.stringify(list), /DPI 800/);
    const detail = await (
      await call('/admin/protocol-captures/' + body.capture.captureId, undefined, admin)
    ).json();
    assert.equal(detail.frames[0].hex, '0102');
    assert.equal((await DB.query('SELECT COUNT(*) AS n FROM devices')).rows[0].n, 0);
  } finally {
    await DB.close();
  }
});
test('consent, strict metadata, stopped capture, origin and body limits are enforced', async () => {
  const { DB, call, env } = await setup();
  try {
    const invalid = [
      { ...submission(), consent: false },
      { ...submission(), capture: { ...capture(), stopReason: 'active' } },
      { ...submission(), capture: { ...capture(), sourceOrigin: 'https://official.test/?token=secret' } },
      { ...submission(), capture: { ...capture(), serialNumber: 'secret' } }
    ];
    for (const body of invalid) assert.equal((await call('/protocol-captures', body)).status, 400);
    assert.equal(
      (await call('/protocol-captures', submission(), { Origin: 'https://evil.test' })).status,
      403
    );
    const request = new Request(origin + '/api/v1/protocol-captures', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: ' '.repeat(786433)
    });
    assert.equal((await handleApi(request, env)).status, 413);
  } finally {
    await DB.close();
  }
});
test('UUID case normalizes before idempotency and admin detail retrieval', async () => {
  const { DB, call } = await setup();
  try {
    const body = submission();
    body.capture.captureId = body.capture.captureId.toUpperCase();
    const response = await (await call('/protocol-captures', body)).json();
    assert.equal(response.captureId, body.capture.captureId.toLowerCase());
    assert.equal(
      (
        await call('/admin/protocol-captures/' + response.captureId, undefined, {
          Authorization: `Bearer ${token}`
        })
      ).status,
      200
    );
    body.capture.captureId = response.captureId;
    assert.equal((await call('/protocol-captures', body)).status, 200);
  } finally {
    await DB.close();
  }
});
