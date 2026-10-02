import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const releaseRoot = resolve(process.argv[2] ?? '.');
const secret = 'website-smoke-origin-secret-0000000000000001';
const model = 'Website SSR Smoke Model';
const catalogQueries = [];
let catalogError;
// The signal also bounds consumption of the response body, not only headers.
const request = (url, options = {}) => fetch(url, { ...options, signal: AbortSignal.timeout(5_000) });

const catalog = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname !== '/api/v1/compatibility') {
    res.writeHead(404).end();
    return;
  }
  try {
    assert.equal(req.headers['x-mouselab-origin-token'], secret);
    assert.equal(url.searchParams.get('limit'), '40');
  } catch (error) {
    catalogError = error;
    res.writeHead(500).end('Invalid smoke catalog request');
    return;
  }
  catalogQueries.push(url.searchParams.get('query'));
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      devices: [
        {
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
          mouseLabStatus: 'experimental'
        }
      ],
      stats: { devices: 1, sources: 1, upstreamVerified: 1 },
      pagination: { offset: 0, limit: 40, total: 1, hasMore: false }
    })
  );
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
    PUBLIC_ORIGIN: 'http://127.0.0.1'
  },
  silent: true
});
// fork({silent:true}) pipes both streams. An unread stdout can block startup.
website.stdout?.resume();
website.stderr?.on('data', chunk => process.stderr.write(chunk));

try {
  const websitePort = await readyPort(website);
  const origin = `http://127.0.0.1:${websitePort}`;
  const health = await request(`${origin}/__website_health`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('x-driverless-renderer'), 'vps');
  assert.deepEqual(await health.json(), { ok: true });

  const unauthorized = await request(`${origin}/`, {
    headers: { 'x-mouselab-origin-token': 'caller-controlled-value' }
  });
  assert.equal(unauthorized.status, 401);
  await unauthorized.body?.cancel();

  const gatewayHeaders = { 'x-mouselab-origin-token': secret };
  const home = await request(`${origin}/`, { headers: gatewayHeaders });
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type') ?? '', /^text\/html/);
  assert.equal(home.headers.get('x-driverless-renderer'), 'vps');
  const homeBody = await home.text();
  assert.match(homeBody, /Driverless/);
  const homeNonce = assertPagePolicy(home, homeBody);

  const repeatedHome = await request(`${origin}/`, {
    headers: {
      ...gatewayHeaders,
      'content-security-policy': "script-src 'nonce-caller-controlled'"
    }
  });
  assert.equal(repeatedHome.status, 200);
  const repeatedNonce = assertPagePolicy(repeatedHome, await repeatedHome.text());
  assert.notEqual(repeatedNonce, homeNonce, 'HTML responses must not reuse a cached nonce');
  assert.notEqual(repeatedNonce, 'caller-controlled', 'the renderer must own the nonce');

  const mouse = await request(`${origin}/mouse`, { headers: gatewayHeaders });
  assert.equal(mouse.status, 200);
  const mouseBody = await mouse.text();
  assertPagePolicy(mouse, mouseBody);
  const connectButton = mouseBody.match(/<button\b[^>]*class="[^"]*\bconnect-button\b[^>]*>/)?.[0];
  assert.ok(connectButton, 'the SSR mouse page must include its connect button');
  assert.match(connectButton, /\bdisabled(?:=|\s|>)/, 'connect must wait for client capability detection');

  const html = await request(`${origin}/support?query=Smoke`, {
    headers: gatewayHeaders
  });
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-type') ?? '', /^text\/html/);
  assert.equal(html.headers.get('x-driverless-renderer'), 'vps');
  const htmlBody = await html.text();
  assertPagePolicy(html, htmlBody);
  assert.match(htmlBody, new RegExp(model));
  assert.doesNotMatch(htmlBody, new RegExp(secret));

  const rsc = await request(`${origin}/support.rsc?query=Smoke`, {
    headers: { RSC: '1', ...gatewayHeaders }
  });
  assert.equal(rsc.status, 200);
  assert.match(rsc.headers.get('content-type') ?? '', /^text\/x-component/);
  assert.equal(rsc.headers.get('x-driverless-renderer'), 'vps');
  const rscBody = await rsc.text();
  assert.match(rscBody, new RegExp(model));
  assert.doesNotMatch(rscBody, new RegExp(secret));
  for (const path of [
    '/.vite/manifest.json',
    '/.dev.vars',
    '/wrangler.jsonc',
    '/source.map',
    '/diagram.dot',
    '/research/private.js'
  ]) {
    const blocked = await request(`${origin}${path}`, { headers: gatewayHeaders });
    assert.equal(blocked.status, 404, path);
    await blocked.body?.cancel();
  }
  assert.ok(catalogQueries.length >= 2);
  assert.ok(catalogQueries.includes('Smoke'));
  assert.ifError(catalogError);
  console.log(
    'Website release smoke checks passed (health, gateway auth, CSP, HTML SSR, catalog SSR, and RSC).'
  );
} finally {
  await Promise.all([close(catalog), stopChild(website)]);
}

function assertPagePolicy(response, html) {
  const policy = response.headers.get('content-security-policy') ?? '';
  const nonce = policy.match(/'nonce-([A-Za-z0-9+/]+=*)'/)?.[1];
  assert.ok(nonce, 'HTML requires a server-generated CSP nonce');
  assert.equal(Buffer.from(nonce, 'base64').length, 16);
  assert.match(policy, /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-(?:inline|eval)'/);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(
    response.headers.get('permissions-policy'),
    'hid=(self), camera=(), microphone=(), geolocation=()'
  );
  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)];
  assert.ok(scripts.length > 0, 'the smoke page must include real hydration scripts');
  for (const [script] of scripts) {
    assert.equal(script.match(/\bnonce="([^"]+)"/)?.[1], nonce, `untrusted SSR script: ${script}`);
  }
  return nonce;
}

function listen(server) {
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolvePromise);
  });
}

function close(server) {
  return new Promise(resolvePromise => {
    server.close(resolvePromise);
    server.closeAllConnections();
  });
}

function readyPort(child) {
  return new Promise((resolvePromise, reject) => {
    const cleanup = () => {
      clearTimeout(timeout);
      child.off('error', onError);
      child.off('exit', onExit);
      child.off('message', onMessage);
    };
    const onError = error => {
      cleanup();
      reject(error);
    };
    const onExit = code => onError(new Error(`Website runtime exited before ready (${code}).`));
    const onMessage = message => {
      if (message?.type !== 'ready') return;
      if (!Number.isInteger(message.port) || message.port < 1 || message.port > 65535) {
        onError(new Error('Website runtime sent an invalid ready port.'));
        return;
      }
      cleanup();
      resolvePromise(message.port);
    };
    const timeout = setTimeout(() => onError(new Error('Website runtime did not become ready.')), 15_000);
    child.once('error', onError);
    child.once('exit', onExit);
    child.on('message', onMessage);
  });
}

function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise(resolvePromise => {
    const killTimer = setTimeout(() => child.kill('SIGKILL'), 2_000);
    child.once('exit', () => {
      clearTimeout(killTimer);
      resolvePromise();
    });
    child.kill('SIGTERM');
  });
}
