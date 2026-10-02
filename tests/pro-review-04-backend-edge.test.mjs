import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { loadEdgeWorker } from './helpers/edge-worker.mjs';
import { openTestDatabase } from './helpers/test-database.mjs';
import { handleApi } from '../server/api.mjs';
import { proxyWebsitePage } from '../server/website-proxy.mjs';
import { captureSubmissionSchema } from '../shared/protocol-capture-schema.mjs';
import { API_MAX_BODY, CAPTURE_MAX_BODY } from '../shared/http-body-limits.mjs';

// Run the checked-out Worker with a local Fetcher; no Cloudflare or remote traffic.
const { default: worker, proxyApi, proxyWebsite } = await loadEdgeWorker();
const origin = 'https://driverless.test';
const secret = 'review04-origin-secret-local-fixture-only-0000';
const ctx = { waitUntil() {}, passThroughOnException() {} };
function fixture() {
  const calls = [];
  const env = {
    PUBLIC_ORIGIN: origin,
    BACKEND_ORIGIN: 'http://backend.internal',
    ORIGIN_SHARED_SECRET: secret,
    BACKUP_TOKEN: 'review04-backup-secret-local-fixture-only-0000',
    BACKEND: {
      async fetch(target, options) {
        calls.push({ target: new URL(target), options });
        return new Response('local fixture');
      }
    },
    FILES: {
      async get() {
        return null;
      },
      async put() {}
    }
  };
  return { env, calls };
}

test('review04: scheme-relative page paths cannot change the authenticated backend authority', async () => {
  const { env, calls } = fixture();
  for (const path of [
    '//attacker.invalid/path?x=1',
    '///attacker.invalid/path',
    '/%2f%2fattacker.invalid/path'
  ]) {
    const response = await worker.fetch(new Request(origin + path), env, ctx);
    assert.equal(response.status, 200);
    assert.equal(calls.at(-1).target.origin, env.BACKEND_ORIGIN);
    assert.equal(calls.at(-1).options.headers.get('x-mouselab-origin-token'), secret);
  }
});

test('review04: legacy redirects remain on the configured public origin for double-slash paths', async () => {
  const { env, calls } = fixture();
  env.LEGACY_PUBLIC_ORIGINS = 'https://legacy.test';
  const response = await worker.fetch(
    new Request(env.LEGACY_PUBLIC_ORIGINS + '//attacker.invalid/path?q=1'),
    env,
    ctx
  );
  assert.equal(response.status, 308);
  assert.equal(new URL(response.headers.get('location')).origin, origin);
  assert.equal(new URL(response.headers.get('location')).search, '?q=1');
  assert.equal(calls.length, 0);
});

test('review04: private SSR proxy pins its loopback target even for absolute-form double-slash URLs', async t => {
  const targets = [];
  t.mock.method(globalThis, 'fetch', async target => {
    targets.push(new URL(target));
    return new Response(null, { status: 204 });
  });
  const req = {
    method: 'GET',
    url: origin + '//attacker.invalid/path',
    headers: { 'x-mouselab-origin-token': secret }
  };
  const res = Object.assign(new EventEmitter(), {
    writeHead() {
      this.headersSent = true;
    },
    end() {
      this.writableFinished = true;
    }
  });
  await proxyWebsitePage(req, res, {
    websiteOrigin: 'http://127.0.0.1:3001',
    publicOrigin: origin,
    originSecret: secret
  });
  assert.equal(targets.length, 1);
  assert.equal(targets[0].origin, 'http://127.0.0.1:3001');
});

function largeCapture() {
  return {
    consent: true,
    consentVersion: 'protocol-capture-v1',
    capture: {
      format: 'driverless-hid-capture',
      version: 1,
      captureId: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      sourceOrigin: 'https://vendor.test',
      stopReason: 'manual',
      device: {
        vendorId: 1000,
        productId: 1001,
        collections: [
          {
            path: '0',
            usagePage: 65535,
            usage: 0,
            input: [],
            output: [],
            feature: [{ id: 0, items: [{ size: 8, count: 2048 }] }]
          }
        ]
      },
      frames: Array.from({ length: 20 }, (_, sequence) => ({
        sequence,
        elapsedMs: sequence,
        operation: 'sendFeatureReport',
        reportId: 0,
        label: 'synthetic fixture',
        status: 'ok',
        hex: 'aa'.repeat(2048)
      }))
    }
  };
}

test('review04: a valid capture larger than 64 KiB reaches the API through the Worker', async () => {
  const { env } = fixture();
  const DB = await openTestDatabase();
  const payload = JSON.stringify(captureSubmissionSchema.parse(largeCapture()));
  assert.ok(Buffer.byteLength(payload) > 65536 && Buffer.byteLength(payload) < CAPTURE_MAX_BODY);
  env.BACKEND.fetch = async (target, options) =>
    handleApi(new Request(origin + new URL(target).pathname, options), { DB, PUBLIC_ORIGIN: origin });
  const call = path =>
    proxyApi(
      new Request(origin + path, {
        method: 'POST',
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        body: payload
      }),
      env
    );
  try {
    assert.equal((await call('/api/v1/protocol-captures')).status, 201);
    assert.equal((await call('/api/v1/protocol-captures/')).status, 200);
    const exactBody = payload + ' '.repeat(CAPTURE_MAX_BODY - Buffer.byteLength(payload));
    assert.equal(
      (
        await proxyApi(
          new Request(origin + '/api/v1/protocol-captures/', {
            method: 'POST',
            headers: { Origin: origin, 'Content-Type': 'application/json' },
            body: exactBody
          }),
          env
        )
      ).status,
      200
    );
    assert.equal((await call('/api/v1/reports')).status, 413);
    assert.equal((await DB.query('SELECT COUNT(*) AS count FROM protocol_captures')).rows[0].count, 1);
  } finally {
    await DB.close();
  }
});

test('review04: capture-specific body cap still rejects overflow before contacting the backend', async () => {
  const { env, calls } = fixture();
  for (const [path, maximum] of [
    ['/api/v1/reports', API_MAX_BODY],
    ['/api/v1/protocol-captures', CAPTURE_MAX_BODY],
    ['/api/v1/protocol-captures/', CAPTURE_MAX_BODY],
    ['/api/v1/unknown', API_MAX_BODY]
  ]) {
    const response = await proxyApi(
      new Request(origin + path, {
        method: 'POST',
        headers: { Origin: origin },
        body: 'x'.repeat(maximum + 1)
      }),
      env
    );
    assert.equal(response.status, 413);
  }
  assert.equal(calls.length, 0);
});

test('review04: invalid backend configuration becomes a controlled response, not an uncaught URL error', async () => {
  const { env, calls } = fixture();
  env.BACKEND_ORIGIN = 'not-an-origin';
  for (const proxy of [proxyApi, proxyWebsite]) {
    assert.equal((await proxy(new Request(origin + '/support'), env)).status, 503);
  }
  assert.equal(calls.length, 0);
});

test('review04: backup read failures return a non-cacheable 503 with edge security headers', async () => {
  const { env } = fixture();
  env.FILES.get = async () => {
    throw new Error('injected storage failure');
  };
  const request = new Request(origin + '/internal/backups/mouselab-20260921T120000Z.dump', {
    headers: { Authorization: `Bearer ${env.BACKUP_TOKEN}` }
  });
  const response = await worker.fetch(request, env, ctx);
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.doesNotMatch(await response.text(), /injected storage failure/);
});
