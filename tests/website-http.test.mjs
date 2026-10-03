import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { securityHeaders } from '../server/security-headers.mjs';

const secret = 'review04-website-local-fixture-secret-00000000';
async function rendererFixture(t) {
  // Exercise the exact HTTP bridge in a disposable package, with a synthetic
  // Fetch renderer. No release build or live vinext/Cloudflare service is used.
  const directory = await mkdtemp(join(tmpdir(), 'driverless-review04-website-'));
  await mkdir(join(directory, 'server'));
  await mkdir(join(directory, 'shared'));
  await mkdir(join(directory, 'dist-website/server'), { recursive: true });
  await mkdir(join(directory, 'dist-website/client'), { recursive: true });
  await writeFile(join(directory, 'package.json'), '{"type":"module"}');
  for (const file of ['website.mjs', 'security-headers.mjs']) {
    await writeFile(
      join(directory, 'server', file),
      await readFile(new URL(`../server/${file}`, import.meta.url))
    );
  }
  await writeFile(
    join(directory, 'shared/secret-matches.mjs'),
    await readFile(new URL('../shared/secret-matches.mjs', import.meta.url))
  );
  await writeFile(join(directory, 'dist-website/client/fixture.txt'), 'local static fixture');
  await writeFile(
    join(directory, 'dist-website/server/index.js'),
    `
    export default function render(request) {
      const path = new URL(request.url).pathname;
      process.send?.({type:'render', path, policy: request.headers.get('content-security-policy')});
      if (path !== '/stream') return new Response('rendered fixture');
      let timer;
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('first chunk'));
          timer = setInterval(() => controller.enqueue(new Uint8Array(1024)), 10);
        },
        cancel() { clearInterval(timer); process.send?.({type:'cancelled'}); }
      }));
    }
  `
  );
  const env = {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: '0',
    PUBLIC_ORIGIN: 'https://review04.test',
    ORIGIN_SHARED_SECRET: secret
  };
  for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL', 'NODE_OPTIONS']) delete env[key];
  const child = fork(join(directory, 'server/website.mjs'), [], {
    cwd: directory,
    env,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc']
  });
  const messages = [],
    errors = [];
  child.on('message', message => messages.push(message));
  child.stderr.on('data', chunk => errors.push(chunk.toString()));
  const exited = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null) child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), 1500);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
      await rm(directory, { recursive: true, force: true });
    }
  });
  const waitFor = async (type, maximum = 2000) => {
    const until = Date.now() + maximum;
    while (Date.now() < until) {
      const message = messages.find(message => message.type === type);
      if (message) return message;
      if (child.exitCode !== null) throw new Error('Renderer exited: ' + errors.join(''));
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('Missing renderer event: ' + type + '; ' + errors.join(''));
  };
  const ready = await waitFor('ready');
  return {
    origin: `http://127.0.0.1:${ready.port}`,
    messages,
    waitFor,
    headers: { 'x-mouselab-origin-token': secret }
  };
}

test('SSR page CSP permits WASM, preserves other directives and leaves static CSP unchanged', async t => {
  const { origin, headers, messages } = await rendererFixture(t);
  const basePolicy = securityHeaders['Content-Security-Policy'];
  for (const path of ['/', '/keyboard']) {
    const response = await fetch(origin + path, {
      headers: { ...headers, 'content-security-policy': "script-src 'unsafe-eval' 'unsafe-inline'" }
    });
    assert.equal(response.status, 200);
    await response.text();
    const policy = response.headers.get('content-security-policy');
    const scriptDirective = policy.match(/script-src [^;]+/)[0];
    assert.match(scriptDirective, /^script-src 'self' 'nonce-[^']+' 'strict-dynamic' 'wasm-unsafe-eval'$/);
    assert.equal(policy.replace(scriptDirective, "script-src 'self'"), basePolicy);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(
      messages.find(message => message.type === 'render' && message.path === path)?.policy,
      policy
    );
    for (const [name, value] of Object.entries(securityHeaders)) {
      if (name !== 'Content-Security-Policy') assert.equal(response.headers.get(name), value);
    }
  }
  const [landing, keyboard] = messages.filter(message => message.type === 'render');
  assert.notEqual(landing.policy, keyboard.policy, 'Each rendered document needs a fresh nonce');
  const staticResponse = await fetch(origin + '/fixture.txt', { headers });
  assert.equal(staticResponse.headers.get('content-security-policy'), basePolicy);
  assert.equal(await staticResponse.text(), 'local static fixture');
});

test('review04: static HEAD finishes without falling through into SSR', { timeout: 8000 }, async t => {
  const { origin, headers, messages } = await rendererFixture(t);
  const response = await fetch(origin + '/fixture.txt', { method: 'HEAD', headers });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-length'), String(Buffer.byteLength('local static fixture')));
  assert.equal(await response.text(), '');
  // A subsequent completed render supplies a deterministic HTTP/IPC barrier.
  await (await fetch(origin + '/barrier', { headers })).text();
  assert.equal(
    messages.filter(message => message.type === 'render' && message.path === '/fixture.txt').length,
    0
  );
});

test('review04: only GET and HEAD reach the renderer', { timeout: 8000 }, async t => {
  const { origin, headers, messages } = await rendererFixture(t);
  for (const method of ['POST', 'PUT', 'DELETE']) {
    const response = await fetch(origin + '/support', { method, headers, body: 'not an action' });
    assert.equal(response.status, 405, method);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
    await response.body?.cancel();
  }
  // A subsequent completed render supplies a deterministic HTTP/IPC barrier.
  await (await fetch(origin + '/barrier', { headers })).text();
  assert.deepEqual(
    messages.filter(message => message.type === 'render').map(message => message.path),
    ['/barrier']
  );
});

test(
  'review04: disconnected HTTP consumers cancel the renderer response stream',
  { timeout: 8000 },
  async t => {
    const { origin, headers, waitFor } = await rendererFixture(t);
    const response = await fetch(origin + '/stream', { headers });
    const reader = response.body.getReader();
    assert.equal((await reader.read()).done, false);
    await reader.cancel();
    assert.equal((await waitFor('cancelled')).type, 'cancelled');
  }
);
