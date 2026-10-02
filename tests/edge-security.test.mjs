import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// Exercise the real Worker without loading Vinext's build-time router module.
// Only the unrelated SSR handler import is replaced with a response stub.
const source = (await readFile(new URL('../worker/edge.ts', import.meta.url), 'utf8')).replace(
  "import handler from 'vinext/server/app-router-entry';",
  "const handler = {async fetch() {return new Response('<html>SSR</html>', {headers: {'content-type':'text/html'}});}};"
);
const output = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 }
}).outputText;
const { default: worker, proxyApi } = await import(
  `data:text/javascript;base64,${Buffer.from(output).toString('base64')}`
);
const origin = 'https://mouselab.test';
const ctx = { waitUntil() {}, passThroughOnException() {} };

function fixture() {
  const calls = [],
    objects = new Map();
  const env = {
    PUBLIC_ORIGIN: origin,
    BACKEND_ORIGIN: 'http://mouselab-api.internal',
    ORIGIN_SHARED_SECRET: 'test-origin-secret-000000000000000000000000',
    BACKUP_TOKEN: 'test-backup-secret-000000000000000000000000',
    BACKEND: {
      async fetch(target, options) {
        assert.equal(this, env.BACKEND);
        calls.push({ target: String(target), options });
        return new Response('{"ok":true}', {
          headers: {
            'Content-Type': 'application/json',
            'Set-Cookie': 'private=1',
            'Cache-Control': 'public, max-age=3600'
          }
        });
      }
    },
    FILES: {
      async put(key, data) {
        objects.set(key, new Uint8Array(data));
      },
      async get(key) {
        const bytes = objects.get(key);
        return bytes
          ? { body: new Blob([bytes]).stream(), size: bytes.byteLength, httpEtag: '"fixture"' }
          : null;
      }
    }
  };
  return { env, calls, objects };
}

test('edge uses bound VPC fetch, replaces spoofed trusted headers, retains admin authorization', async () => {
  const { env, calls } = fixture();
  const response = await proxyApi(
    new Request(origin + '/api/v1/admin/devices', {
      headers: {
        'cf-connecting-ip': '203.0.113.5',
        'x-forwarded-for': 'spoof',
        'x-mouselab-client-ip': 'spoof',
        'x-mouselab-origin-token': 'spoof',
        cookie: 'session=spoof',
        authorization: 'Bearer admin-test'
      }
    }),
    env
  );
  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  const { target, options } = calls[0];
  assert.equal(target, 'http://mouselab-api.internal/api/v1/admin/devices');
  assert.equal(options.headers.get('x-mouselab-origin-token'), env.ORIGIN_SHARED_SECRET);
  assert.equal(options.headers.get('x-mouselab-client-ip'), '203.0.113.5');
  assert.equal(options.headers.get('authorization'), 'Bearer admin-test');
  for (const name of ['cookie', 'cf-connecting-ip', 'x-forwarded-for'])
    assert.equal(options.headers.has(name), false);
  assert.equal(options.redirect, 'manual');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.has('set-cookie'), false);
  assert.ok(!(await response.text()).includes(env.ORIGIN_SHARED_SECRET));
});

test('edge rejects cross-site writes before contacting the VPS', async () => {
  const { env, calls } = fixture();
  for (const headers of [
    {},
    { Origin: 'https://attacker.test' },
    { Origin: origin, 'sec-fetch-site': 'cross-site' }
  ]) {
    assert.equal(
      (await proxyApi(new Request(origin + '/api/v1/reports', { method: 'POST', headers, body: '{}' }), env))
        .status,
      403
    );
  }
  assert.equal(calls.length, 0);
  assert.equal(
    (
      await proxyApi(
        new Request(origin + '/api/v1/reports', {
          method: 'POST',
          headers: { Origin: origin, 'Content-Type': 'application/json' },
          body: '{}'
        }),
        env
      )
    ).status,
    200
  );
  assert.equal(calls.length, 1);
  assert.equal(new TextDecoder().decode(calls[0].options.body), '{}');
});

test('edge enforces the API byte cap on streamed content without trusting Content-Length', async () => {
  const { env, calls } = fixture();
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(65537));
    },
    cancel() {
      cancelled = true;
    }
  });
  const response = await proxyApi(
    new Request(origin + '/api/v1/reports', {
      method: 'POST',
      duplex: 'half',
      headers: { Origin: origin },
      body: stream
    }),
    env
  );
  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
  assert.equal(calls.length, 0);
  const mismatch = await proxyApi(
    new Request(origin + '/api/v1/reports', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Length': '1' },
      body: '{}'
    }),
    env
  );
  assert.equal(mismatch.status, 400);
  assert.equal(calls.length, 0);
});

test('private backups require a strong token, enforce actual stream length and round trip bytes', async () => {
  const { env, objects } = fixture();
  const url = origin + '/internal/backups/mouselab-20260906T120000Z.dump';
  assert.equal((await worker.fetch(new Request(url), env, ctx)).status, 401);
  assert.equal(
    (
      await worker.fetch(
        new Request(url, { headers: { Authorization: 'Bearer short' } }),
        { ...env, BACKUP_TOKEN: 'short' },
        ctx
      )
    ).status,
    401
  );
  const headers = { Authorization: `Bearer ${env.BACKUP_TOKEN}` };
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(2));
    },
    cancel() {
      cancelled = true;
    }
  });
  assert.equal(
    (
      await worker.fetch(
        new Request(url, {
          method: 'PUT',
          duplex: 'half',
          headers: { ...headers, 'Content-Length': '1' },
          body: stream
        }),
        env,
        ctx
      )
    ).status,
    400
  );
  assert.equal(cancelled, true);
  assert.equal(objects.size, 0);
  assert.equal(
    (
      await worker.fetch(
        new Request(url, { method: 'PUT', headers: { ...headers, 'Content-Length': '33554433' }, body: 'x' }),
        env,
        ctx
      )
    ).status,
    413
  );
  assert.equal(
    (
      await worker.fetch(
        new Request(url, { method: 'PUT', headers: { ...headers, 'Content-Length': '8' }, body: 'dump' }),
        env,
        ctx
      )
    ).status,
    400
  );
  const bytes = new Uint8Array([0, 1, 2, 3, 255]);
  assert.equal(
    (
      await worker.fetch(
        new Request(url, {
          method: 'PUT',
          headers: { ...headers, 'Content-Length': String(bytes.length) },
          body: bytes
        }),
        env,
        ctx
      )
    ).status,
    201
  );
  const downloaded = await worker.fetch(new Request(url, { headers }), env, ctx);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get('cache-control'), 'no-store');
  assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()), bytes);
});

test('legacy page origins redirect to the canonical domain while API and backups remain compatible', async () => {
  const { env, calls } = fixture();
  env.LEGACY_PUBLIC_ORIGINS = 'https://legacy.workers.dev,https://old.example';
  for (const legacy of ['https://legacy.workers.dev', 'https://old.example']) {
    const response = await worker.fetch(new Request(legacy + '/devices?brand=ATK'), env, ctx);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), origin + '/devices?brand=ATK');
    assert.equal((await worker.fetch(new Request(legacy + '/api/v1/health'), env, ctx)).status, 200);
    assert.equal(
      (await worker.fetch(new Request(legacy + '/internal/backups/mouselab-20260906T000000Z.dump'), env, ctx))
        .status,
      401
    );
  }
  assert.equal(calls.length, 2);
  assert.equal((await worker.fetch(new Request(origin + '/'), env, ctx)).status, 200);
});

test('renamed website routes preserve query parameters and leave API routes alone', async () => {
  const { env, calls } = fixture();
  for (const [from, to] of [
    ['/app?demo=1', '/mouse?demo=1'],
    ['/devices/?query=Pwnage&query=AULA', '/support?query=Pwnage&query=AULA']
  ]) {
    const response = await worker.fetch(new Request(origin + from), env, ctx);
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), origin + to);
  }
  await worker.fetch(new Request(origin + '/api/v1/devices'), env, ctx);
  assert.equal(calls.at(-1).target, 'http://mouselab-api.internal/api/v1/devices');
});

test('website pages are forwarded to the VPS with RSC headers and never rendered at the edge', async () => {
  const { env, calls } = fixture();
  const response = await worker.fetch(
    new Request(origin + '/support?query=CRDRAKO', {
      headers: {
        rsc: '1',
        authorization: 'Bearer spoof',
        cookie: 'spoof=1',
        'x-mouselab-origin-token': 'spoof',
        'x-forwarded-host': 'evil.test'
      }
    }),
    env,
    ctx
  );
  assert.equal(response.status, 200);
  assert.equal(calls[0].target, 'http://mouselab-api.internal/support?query=CRDRAKO');
  assert.equal(calls[0].options.headers.get('rsc'), '1');
  assert.equal(calls[0].options.headers.get('x-mouselab-origin-token'), env.ORIGIN_SHARED_SECRET);
  for (const key of ['authorization', 'cookie', 'x-forwarded-host'])
    assert.equal(calls[0].options.headers.has(key), false);
  assert.equal(
    (await worker.fetch(new Request(origin + '/mouse', { method: 'POST', body: 'x' }), env, ctx)).status,
    405
  );
  assert.equal(calls.length, 1);
  assert.doesNotMatch(source, /vinext\/server\/app-router-entry/);
});
