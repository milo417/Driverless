import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { proxyWebsitePage, validateWebsiteOrigin } from '../server/website-proxy.mjs';

const secret = 'website-proxy-test-secret-0000000000000000';
const pagePolicy = "default-src 'self'; script-src 'nonce-renderer-test' 'strict-dynamic' 'wasm-unsafe-eval'";
const start = async handler => {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
};
const close = async server => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
};

test('website proxy authenticates private ingress and streams SSR/RSC without forwarding client credentials', async () => {
  const calls = [];
  const upstream = await start((req, res) => {
    calls.push({ url: req.url, headers: req.headers });
    res.writeHead(200, {
      'Content-Type': req.headers.rsc ? 'text/x-component' : 'text/html',
      'Content-Security-Policy': pagePolicy,
      'Set-Cookie': 'secret=1'
    });
    res.end('<main>Rendered on VPS</main>');
  });
  const gateway = await start((req, res) =>
    proxyWebsitePage(req, res, {
      websiteOrigin: upstream.origin,
      originSecret: secret,
      publicOrigin: 'https://driverless.test'
    })
  );
  try {
    for (const supplied of [undefined, '', `${secret}x`, secret.slice(0, -1), secret.replace(/0$/, '1')]) {
      const headers = supplied === undefined ? {} : { 'x-mouselab-origin-token': supplied };
      assert.equal((await fetch(gateway.origin + '/support', { headers })).status, 401);
    }
    assert.equal(calls.length, 0);
    const headers = {
      'x-mouselab-origin-token': secret,
      rsc: '1',
      cookie: 'session=bad',
      authorization: 'Bearer bad',
      'x-forwarded-host': 'evil.test'
    };
    const response = await fetch(gateway.origin + '/support?query=CRDRAKO', { headers });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '<main>Rendered on VPS</main>');
    assert.equal(response.headers.get('content-type'), 'text/x-component');
    assert.equal(response.headers.get('set-cookie'), null);
    assert.equal(response.headers.get('content-security-policy'), pagePolicy);
    assert.equal(calls[0].url, '/support?query=CRDRAKO');
    assert.equal(calls[0].headers.rsc, '1');
    for (const key of ['cookie', 'authorization', 'x-forwarded-host'])
      assert.equal(calls[0].headers[key], undefined);
    assert.equal(
      (await fetch(gateway.origin + '/', { method: 'POST', headers, body: 'not an action' })).status,
      405
    );
    assert.equal(calls.length, 1);
  } finally {
    await close(gateway.server);
    await close(upstream.server);
  }
});

test('website origin accepts only explicit loopback HTTP origins', () => {
  assert.equal(validateWebsiteOrigin('http://127.0.0.1:3001'), 'http://127.0.0.1:3001');
  assert.equal(validateWebsiteOrigin(undefined), null);
  for (const value of [
    'http://example.com',
    'http://127.0.0.1:3001/path',
    'https://127.0.0.1:3001',
    'http://user:pass@127.0.0.1:3001'
  ])
    assert.throws(() => validateWebsiteOrigin(value));
});
