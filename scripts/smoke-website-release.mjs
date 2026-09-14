import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const releaseRoot = resolve(process.argv[2] ?? '.');
const secret = 'website-smoke-origin-secret-0000000000000001';
const model = 'Website SSR Smoke Model';
const catalogQueries = [];

const catalog = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname !== '/api/v1/compatibility') {
    res.writeHead(404).end();
    return;
  }
  assert.equal(req.headers['x-mouselab-origin-token'], secret);
  assert.equal(url.searchParams.get('limit'), '40');
  catalogQueries.push(url.searchParams.get('query'));
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({
    devices: [{
      id: 'website-smoke-model',
      sourceId: 'website-smoke',
      brand: 'Driverless',
      model,
      protocol: 'smoke',
      identifiers: [{ vendorId: 0x1234, productId: 0x5678 }],
      identityKind: 'usb-product',
      sourceUrl: 'https://example.invalid/smoke',
      upstreamStatus: 'likely',
      upstreamVerified: true,
      mouseLabStatus: 'experimental',
    }],
    sources: [{ id: 'website-smoke' }],
    stats: { devices: 1, sources: 1, upstreamVerified: 1, mouseLabValidated: 0 },
    pagination: { offset: 0, limit: 40, total: 1, hasMore: false },
    hardwareControlAvailable: false,
  }));
});

await listen(catalog);
const catalogPort = catalog.address().port;
const website = fork(resolve(releaseRoot, 'server/website.mjs'), [], {
  cwd: releaseRoot,
  env: {
    ...process.env,
    BACKEND_ORIGIN: `http://127.0.0.1:${catalogPort}`,
    HOST: '127.0.0.1',
    NODE_ENV: 'production',
    ORIGIN_SHARED_SECRET: secret,
    PORT: '0',
    PUBLIC_ORIGIN: 'http://127.0.0.1',
  },
  silent: true,
});

try {
  const websitePort = await readyPort(website);
  const origin = `http://127.0.0.1:${websitePort}`;
  const health = await fetch(`${origin}/__website_health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('x-driverless-renderer'), 'vps');
  assert.deepEqual(await health.json(), { ok: true });

  const unauthorized = await fetch(`${origin}/`, {
    headers: { 'x-mouselab-origin-token': 'caller-controlled-value' },
  });
  assert.equal(unauthorized.status, 401);

  const gatewayHeaders = { 'x-mouselab-origin-token': secret };
  const home = await fetch(`${origin}/`, { headers: gatewayHeaders });
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') ?? '', /^text\/html/);
  assert.equal(home.headers.get('x-driverless-renderer'), 'vps');
  assert.match(await home.text(), /Driverless/);

  const html = await fetch(`${origin}/support?query=Smoke`, {
    headers: gatewayHeaders,
  });
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type') ?? '', /^text\/html/);
  assert.equal(html.headers.get('x-driverless-renderer'), 'vps');
  const htmlBody = await html.text();
  assert.match(htmlBody, new RegExp(model));
  assert.doesNotMatch(htmlBody, new RegExp(secret));

  const rsc = await fetch(`${origin}/support.rsc?query=Smoke`, {
    headers: { RSC: '1', ...gatewayHeaders },
  });
  assert.equal(rsc.status, 200);
  assert.match(rsc.headers.get('content-type') ?? '', /^text\/x-component/);
  assert.equal(rsc.headers.get('x-driverless-renderer'), 'vps');
  const rscBody = await rsc.text();
  assert.match(rscBody, new RegExp(model));
  assert.doesNotMatch(rscBody, new RegExp(secret));
  for (const path of ['/.vite/manifest.json', '/.dev.vars', '/wrangler.jsonc', '/source.map', '/diagram.dot', '/research/private.js']) {
    const blocked = await fetch(`${origin}${path}`, { headers: gatewayHeaders });
    assert.equal(blocked.status, 404, path);
  }
  assert.ok(catalogQueries.length >= 2);
  assert.ok(catalogQueries.includes('Smoke'));
  console.log('Website release smoke checks passed (health, gateway auth, HTML SSR, catalog SSR, and RSC).');
} finally {
  website.kill('SIGTERM');
  await Promise.all([close(catalog), exited(website)]);
}

function listen(server) {
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
}

function close(server) {
  return new Promise((resolvePromise) => server.close(resolvePromise));
}

function readyPort(child) {
  return new Promise((resolvePromise, reject) => {
    const timeout = setTimeout(() => reject(new Error('Website runtime did not become ready.')), 15_000);
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`Website runtime exited before ready (${code}).`)));
    child.on('message', (message) => {
      if (message?.type !== 'ready') return;
      clearTimeout(timeout);
      resolvePromise(message.port);
    });
    child.stderr?.on('data', (chunk) => process.stderr.write(chunk));
  });
}

function exited(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolvePromise) => child.once('exit', resolvePromise));
}
