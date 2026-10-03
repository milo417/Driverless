import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = fileURLToPath(new URL('..', import.meta.url));
const { outputFiles } = await build({
  stdin: {
    contents: `import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { MouseBridgeInspector } from './components/mouse-bridge-inspector';
      const root = createRoot(document.getElementById('root'));
      root.render(React.createElement(MouseBridgeInspector));
      window.unmountInspector = () => root.unmount();`,
    loader: 'tsx',
    resolveDir: root
  },
  alias: { '@': root },
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  jsx: 'automatic',
  loader: { '.css': 'empty' },
  define: { 'process.env.NODE_ENV': '"development"' }
});
const bundle = outputFiles[0].text;
const code = 'c'.repeat(64);
const token = 'd'.repeat(64);
const metadata = {
  vendorId: 0x24ae,
  productId: 0x1205,
  usagePage: 0xff00,
  usage: 14,
  interfaceNumber: 2,
  releaseNumber: 256,
  busType: 1
};
const candidates = [1, 2].map(number => ({ ...metadata, id: String(number).repeat(32) }));
const evidence = (source = 'mock', overrides = {}) => ({
  schemaVersion: 1,
  kind: 'driverless-native-descriptor',
  source,
  capturedAt: '2026-10-03T10:20:30.000Z',
  qualification: 'unverified',
  candidate: { ...metadata },
  descriptor: { hex: '05010902', byteLength: 4, sha256: 'e'.repeat(64), possiblyTruncated: false },
  ...overrides
});
const expiry = () => new Date(Date.now() + 60_000).toISOString();
const response = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const deferred = () => {
  let resolve;
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
};
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, message = 'Expected DOM state') {
  for (let n = 0; n < 200; n++) {
    if (check()) return;
    await delay(5);
  }
  assert.fail(message);
}
async function page(t, source = 'mock', settingsFixture = null) {
  const console = new VirtualConsole();
  const messages = [];
  console.on('jsdomError', value => messages.push(value.message));
  const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
    url: 'https://driverless.test/mouse/bridge',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: console
  });
  const { window } = dom;
  const requests = [];
  const handlers = [];
  const downloads = [];
  let blob;
  window.Blob = Blob;
  window.TextEncoder = TextEncoder;
  window.TextDecoder = TextDecoder;
  window.URL.createObjectURL = value => {
    blob = value;
    return 'blob:inspector-test';
  };
  window.URL.revokeObjectURL = () => {};
  window.HTMLAnchorElement.prototype.click = function () {
    downloads.push({ href: this.href, filename: this.download, blob });
  };
  window.fetch = async (url, options) => {
    requests.push({ url, ...options, body: JSON.parse(options.body) });
    const next = handlers.shift();
    if (next) return next(requests.at(-1));
    const route = new URL(url).pathname;
    if (route === '/v1/pair') return response({ protocol: 3, source, sessionId: token, expiresAt: expiry() });
    if (route === '/v1/candidates')
      return response({ source, candidates: settingsFixture?.candidates ?? candidates, expiresAt: expiry() });
    if (route === '/v1/inspect')
      return response({
        source,
        inspection: settingsFixture?.inspection ?? evidence(source),
        selection: settingsFixture?.selection ?? null,
        expiresAt: expiry()
      });
    if (route === '/v1/connect')
      return response({
        protocol: 3,
        source,
        generation: '3'.repeat(32),
        operationId: requests.at(-1).body.operationId,
        observedRevision: '4'.repeat(32),
        state: settingsFixture.state,
        expiresAt: expiry()
      });
    if (route === '/v1/disconnect') return response({ closed: true });
    throw Error('Unexpected request');
  };
  window.eval(bundle);
  await until(() => window.document.querySelector('#bridge-code'));
  const text = () => window.document.body.textContent;
  const button = label =>
    [...window.document.querySelectorAll('button')].find(item => item.textContent === label);
  const set = (id, value) => {
    const input = window.document.getElementById(id);
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const pair = async () => {
    set('bridge-code', code);
    await delay(0);
    button('Pair').click();
    await until(() => !button('List interfaces').disabled);
  };
  const list = async () => {
    button('List interfaces').click();
    await until(() => window.document.querySelectorAll('input[type="radio"]').length === 2);
  };
  const select = async (index = 0) => {
    window.document.querySelectorAll('input[type="radio"]')[index].click();
    await until(() => !button('Inspect selected interface').disabled);
  };
  const inspect = async () => {
    button('Inspect selected interface').click();
    await until(() => !button('Export JSON').disabled);
  };
  t.after(async () => {
    window.unmountInspector();
    await delay(0);
    dom.window.close();
    assert.deepEqual(messages, [], 'No DOM runtime errors');
  });
  return { window, text, button, set, pair, list, select, inspect, requests, handlers, downloads };
}

test('actual React controls require explicit actions and export the exact mock observation', async t => {
  const p = await page(t);
  await delay(20);
  assert.equal(p.requests.length, 0, 'Mount does not contact loopback or WebHID');
  assert.equal(p.button('List interfaces').disabled, true);
  assert.equal(p.button('Inspect selected interface').disabled, true);
  assert.equal(p.button('Export JSON').disabled, true);
  assert.match(p.text(), /Source reviewed; physical hardware unverified/);
  assert.match(p.text(), /Rapoo remains descriptor inspection only/);
  assert.match(p.text(), /--native --origin https:\/\/driverless.test/);
  await p.pair();
  assert.equal(p.requests.length, 1, 'Pair does not enumerate');
  assert.equal(p.requests[0].url, 'http://127.0.0.1:17847/v1/pair');
  assert.deepEqual(p.requests[0].body, { code });
  assert.equal(p.window.document.getElementById('bridge-code').value, '', 'Code cleared after pairing');
  assert.match(p.text(), /Source: mock · Test evidence; no physical device inspected/);
  await p.list();
  assert.deepEqual(p.requests[1].body, {});
  assert.equal(p.requests[1].headers.Authorization, `Bearer ${token}`);
  assert.equal(p.requests.length, 2, 'List does not automatically select or inspect');
  assert.match(p.text(), /Candidate interface 1/);
  assert.match(p.text(), /Candidate interface 2/);
  assert.equal(p.window.document.querySelectorAll('input[type="radio"]:checked').length, 0);
  await p.select(1);
  assert.equal(p.requests.length, 2, 'Selecting does not open a device');
  await p.inspect();
  assert.deepEqual(p.requests[2].body, { candidateId: candidates[1].id });
  assert.match(p.text(), /Unverified descriptor evidence/);
  p.button('Export JSON').click();
  assert.equal(p.downloads.length, 1);
  assert.match(p.downloads[0].filename, /descriptor-mock-/);
  assert.deepEqual(JSON.parse(await p.downloads[0].blob.text()), evidence());
  const exported = await p.downloads[0].blob.text();
  for (const privateValue of [code, token, candidates[1].id, 'sessionId', 'serialNumber', 'path'])
    assert.ok(!exported.includes(privateValue));
  assert.equal(p.window.location.search, '');
  assert.equal(p.window.localStorage.length, 0, 'Authentication and port were not persisted');
  await p.select(0);
  assert.equal(p.button('Export JSON').disabled, true, 'Changing selection clears prior evidence');
  assert.doesNotMatch(p.text(), /Unverified descriptor evidence/);
});

test('failed refresh and failed inspection cannot leave old evidence ready', async t => {
  const p = await page(t);
  await p.pair();
  await p.list();
  await p.select();
  await p.inspect();
  p.handlers.push(() => response({ error: 'inventory_failed', message: 'safe' }, 502));
  p.button('List interfaces').click();
  await until(() => p.text().includes('Native inventory failed.'));
  assert.equal(p.button('Export JSON').disabled, true);
  assert.equal(p.window.document.querySelectorAll('input[type="radio"]').length, 0);
  assert.doesNotMatch(p.text(), /Unverified descriptor evidence/);
  assert.equal(p.button('List interfaces').disabled, false, 'Fixed native failure keeps owner');
  await p.list();
  await p.select();
  await p.inspect();
  p.handlers.push(() => response({ error: 'descriptor_failed', message: 'safe' }, 502));
  p.button('Inspect selected interface').click();
  await until(() => p.text().includes('No descriptor of a valid length was retrieved.'));
  assert.equal(p.button('Export JSON').disabled, true);
  assert.doesNotMatch(p.text(), /Unverified descriptor evidence/);
});

test('disconnect cancels inspection even when busy and suppresses its late result after another pairing', async t => {
  const p = await page(t);
  await p.pair();
  await p.list();
  await p.select();
  const pending = deferred();
  p.handlers.push(() => pending.promise);
  p.button('Inspect selected interface').click();
  await until(() => p.button('Inspecting…'));
  const request = p.requests.at(-1);
  assert.equal(p.button('Disconnect / cancel').disabled, false);
  p.handlers.push(() => response({ closed: true }));
  p.button('Disconnect / cancel').click();
  await until(() => p.text().includes('Disconnected'));
  assert.equal(request.signal.aborted, true);
  assert.equal(p.requests.at(-1).url, 'http://127.0.0.1:17847/v1/disconnect');
  await p.pair();
  await p.list();
  await p.select(1);
  pending.resolve(response({ source: 'mock', inspection: evidence(), selection: null, expiresAt: expiry() }));
  await delay(20);
  assert.equal(p.button('Export JSON').disabled, true);
  assert.doesNotMatch(p.text(), /Unverified descriptor evidence/);
  assert.equal(p.window.document.querySelector('input[type="radio"]:checked').value, candidates[1].id);
  await p.inspect();
});

test('same-owner cancellation stays disconnected without an alert after late inspection settlement', async t => {
  const p = await page(t);
  await p.pair();
  await p.list();
  await p.select();
  const pending = deferred();
  p.handlers.push(() => pending.promise);
  p.button('Inspect selected interface').click();
  await until(() => p.button('Inspecting…'));
  const request = p.requests.at(-1);
  p.button('Disconnect / cancel').click();
  await until(() => p.text().includes('Disconnected'));
  assert.equal(request.signal.aborted, true);
  pending.resolve(response({ source: 'mock', inspection: evidence(), selection: null, expiresAt: expiry() }));
  await until(() => p.button('Inspect selected interface'));
  await delay(20);
  assert.match(p.text(), /Disconnected/);
  assert.equal(p.window.document.querySelector('[role="alert"]'), null);
  assert.equal(p.button('Export JSON').disabled, true);
  assert.equal(p.button('List interfaces').disabled, true);
  assert.doesNotMatch(p.text(), /Unverified descriptor evidence/);
  assert.equal(p.requests.filter(request => request.url.endsWith('/pair')).length, 1);
  assert.equal(p.requests.filter(request => request.url.endsWith('/disconnect')).length, 1);
});

test('cancelled inspection cannot clear a newer inspection busy state or publish its late result', async t => {
  const p = await page(t);
  await p.pair();
  await p.list();
  await p.select();
  const cancelled = deferred();
  p.handlers.push(() => cancelled.promise);
  p.button('Inspect selected interface').click();
  await until(() => p.button('Inspecting…'));
  const cancelledRequest = p.requests.at(-1);
  p.button('Disconnect / cancel').click();
  await until(() => p.text().includes('Disconnected'));
  assert.equal(cancelledRequest.signal.aborted, true);
  await p.pair();
  await p.list();
  await p.select(1);
  const current = deferred();
  p.handlers.push(() => current.promise);
  p.button('Inspect selected interface').click();
  await until(() => p.button('Inspecting…'));
  cancelled.resolve(
    response({ source: 'mock', inspection: evidence(), selection: null, expiresAt: expiry() })
  );
  await delay(20);
  assert.ok(p.button('Inspecting…'), 'Old finally cannot clear the newer inspection busy state');
  assert.equal(p.button('List interfaces').disabled, true);
  assert.equal(p.button('Export JSON').disabled, true);
  assert.doesNotMatch(p.text(), /Unverified descriptor evidence/);
  assert.equal(p.window.document.querySelector('[role="alert"]'), null);
  assert.equal(p.window.document.querySelector('input[type="radio"]:checked').value, candidates[1].id);
  const observation = evidence('mock', { capturedAt: '2026-10-03T11:20:30.000Z' });
  current.resolve(
    response({ source: 'mock', inspection: observation, selection: null, expiresAt: expiry() })
  );
  await until(() => !p.button('Export JSON').disabled);
  assert.ok(p.button('Inspect selected interface'));
  assert.equal(p.requests.filter(request => request.url.endsWith('/inspect')).length, 2);
  p.button('Export JSON').click();
  assert.deepEqual(JSON.parse(await p.downloads[0].blob.text()), observation);
});

for (const action of ['cancel', 'unmount']) {
  test(`replacement Pair stops after ${action} while the previous release is pending`, async t => {
    const p = await page(t);
    await p.pair();
    const release = deferred();
    p.handlers.push(
      () => response({ error: 'operation_timeout', message: 'ended' }, 504),
      () => release.promise
    );
    p.button('List interfaces').click();
    await until(
      () => p.button('Pair') && !p.button('Pair').disabled && p.requests.at(-1).url.endsWith('/disconnect')
    );
    p.set('bridge-code', code);
    await delay(0);
    p.button('Pair').click();
    await until(() => p.button('Pairing…'));
    const routes = p.requests.map(request => new URL(request.url).pathname);
    assert.deepEqual(routes, ['/v1/pair', '/v1/candidates', '/v1/disconnect']);
    if (action === 'cancel') {
      assert.equal(p.button('Disconnect / cancel').disabled, false);
      p.button('Disconnect / cancel').click();
      await until(() => p.button('Disconnecting…'));
    } else p.window.unmountInspector();
    release.resolve(response({ closed: true }));
    if (action === 'cancel') await until(() => p.text().includes('Disconnected'));
    await delay(20);
    assert.deepEqual(
      p.requests.map(request => new URL(request.url).pathname),
      routes,
      'Cancelled replacement sends no Pair, list, connect or write request'
    );
    if (action === 'cancel') {
      assert.equal(p.button('List interfaces').disabled, true);
      assert.doesNotMatch(p.text(), /Paired; click to list interfaces/);
      await p.pair();
      assert.equal(p.requests.length, routes.length + 1, 'A fresh explicit Pair can recover');
      assert.equal(p.requests.at(-1).url, 'http://127.0.0.1:17847/v1/pair');
    } else assert.equal(p.window.document.querySelector('.mouse-bridge'), null);
  });
}

test('replacement Pair waits for a confirmed previous release and sends exactly one new Pair', async t => {
  const p = await page(t);
  await p.pair();
  const release = deferred();
  p.handlers.push(
    () => response({ error: 'operation_timeout', message: 'ended' }, 504),
    () => release.promise
  );
  p.button('List interfaces').click();
  await until(
    () => p.button('Pair') && !p.button('Pair').disabled && p.requests.at(-1).url.endsWith('/disconnect')
  );
  p.set('bridge-code', code);
  await delay(0);
  p.button('Pair').click();
  await until(() => p.button('Pairing…'));
  assert.equal(p.requests.filter(request => request.url.endsWith('/pair')).length, 1);
  await delay(20);
  assert.equal(p.requests.length, 3, 'Replacement waits without enumerating or opening a device');
  release.resolve(response({ closed: true }));
  await until(() => !p.button('List interfaces').disabled);
  assert.deepEqual(
    p.requests.map(request => new URL(request.url).pathname),
    ['/v1/pair', '/v1/candidates', '/v1/disconnect', '/v1/pair']
  );
  assert.deepEqual(p.requests.at(-1).body, { code });
  assert.match(p.text(), /Paired; click to list interfaces/);
});

test('cancelled Pair cannot publish its late error or clear a newer Pair attempt', async t => {
  const p = await page(t);
  const cancelled = deferred();
  p.handlers.push(() => cancelled.promise);
  p.set('bridge-code', code);
  await delay(0);
  p.button('Pair').click();
  await until(() => p.requests.length === 1);
  p.button('Disconnect / cancel').click();
  await until(() => p.text().includes('Disconnected'));
  const replacement = deferred();
  p.handlers.push(() => replacement.promise);
  p.set('bridge-code', code);
  await delay(0);
  p.button('Pair').click();
  await until(() => p.requests.length === 2);
  cancelled.resolve(response({ error: 'invalid_pairing_code', message: 'cancelled' }, 401));
  await delay(20);
  assert.ok(p.button('Pairing…'), 'Old finally cannot clear the newer busy Pair');
  assert.equal(p.window.document.querySelector('[role="alert"]'), null);
  assert.equal(p.button('List interfaces').disabled, true);
  replacement.resolve(response({ protocol: 3, source: 'mock', sessionId: token, expiresAt: expiry() }));
  await until(() => !p.button('List interfaces').disabled);
  assert.match(p.text(), /Paired; click to list interfaces/);
  assert.equal(p.requests.length, 2);
});

test('second owner denial, unreachable companion and timeout give safe recovery without automatic retries', async t => {
  const p = await page(t);
  p.set('bridge-code', code);
  p.handlers.push(() =>
    response({ error: 'owner_active', message: '/private/path should not be shown' }, 409)
  );
  await delay(0);
  p.button('Pair').click();
  await until(() => p.text().includes('Another page owns this companion'));
  assert.equal(p.requests.length, 1);
  assert.equal(p.button('List interfaces').disabled, true);
  assert.ok(!p.text().includes('/private/path'));
  p.handlers.push(() => {
    throw Error('private network detail');
  });
  p.button('Pair').click();
  await until(() => p.text().includes('The companion could not be reached.'));
  assert.equal(p.requests.length, 2);
  assert.match(p.text(), /local network or loopback access/);
  assert.ok(!p.text().includes('private network detail'));
  await p.pair();
  await p.list();
  await p.select();
  await p.inspect();
  p.handlers.push(() => response({ error: 'operation_timeout', message: 'safe' }, 504));
  p.button('Inspect selected interface').click();
  await until(() => p.text().includes('The operation timed out and the session ended.'));
  assert.equal(p.button('List interfaces').disabled, true);
  assert.equal(p.button('Export JSON').disabled, true);
  assert.equal(p.button('Pair').disabled, false);
  assert.equal(
    p.window.document.querySelectorAll('input[type="radio"]').length,
    2,
    'Prior public inventory remains visible after owner loss'
  );
  assert.equal(p.window.document.querySelector('fieldset').disabled, true);
});

test('malformed evidence, unexpected private fields and changed source fail closed', async t => {
  const p = await page(t);
  await p.pair();
  await p.list();
  await p.select();
  p.handlers.push(() =>
    response({
      source: 'mock',
      inspection: evidence('mock', { path: '/private/device' }),
      selection: null,
      expiresAt: expiry()
    })
  );
  p.button('Inspect selected interface').click();
  await until(() => p.text().includes('The companion returned incompatible data.'));
  assert.equal(p.button('Export JSON').disabled, true);
  assert.ok(!p.text().includes('/private/device'));
  assert.equal(
    p.requests.at(-1).url,
    'http://127.0.0.1:17847/v1/disconnect',
    'Unreadable result releases the known owner'
  );
  await p.pair();
  await p.list();
  await p.select();
  p.handlers.push(() =>
    response({ source: 'native', inspection: evidence('native'), selection: null, expiresAt: expiry() })
  );
  p.button('Inspect selected interface').click();
  await until(() => p.text().includes('The companion returned incompatible data.'));
  assert.equal(p.button('Export JSON').disabled, true);
});

test('empty inventory is qualified and a lost connection releases its known owner without retrying', async t => {
  const p = await page(t);
  await p.pair();
  p.handlers.push(() => response({ source: 'mock', candidates: [], expiresAt: expiry() }));
  p.button('List interfaces').click();
  await until(() => p.text().includes('No candidate interfaces were returned.'));
  assert.match(p.text(), /does not establish that a device is absent or unsupported/);
  assert.equal(p.button('Inspect selected interface').disabled, true);
  assert.equal(p.requests.length, 2);
  await p.list();
  await p.select();
  await p.inspect();
  const before = p.requests.length;
  p.handlers.push(() => {
    throw Error('unreachable');
  });
  p.button('List interfaces').click();
  await until(() => p.text().includes('The companion could not be reached.'));
  assert.equal(p.requests.length, before + 2, 'One failed list and one best-effort cleanup; no retry');
  assert.equal(p.requests.at(-1).url, 'http://127.0.0.1:17847/v1/disconnect');
  assert.equal(p.requests.at(-1).headers.Authorization, `Bearer ${token}`);
  assert.equal(p.button('Export JSON').disabled, true);
  assert.equal(p.button('List interfaces').disabled, true);
});

test('native provenance stays unverified, capacity evidence is qualified, and Chinese covers the same flow', async t => {
  const p = await page(t, 'native');
  await p.pair();
  await p.list();
  await p.select();
  const record = evidence('native', {
    descriptor: { hex: '00'.repeat(4096), byteLength: 4096, sha256: 'a'.repeat(64), possiblyTruncated: true }
  });
  p.handlers.push(() =>
    response({ source: 'native', inspection: record, selection: null, expiresAt: expiry() })
  );
  await p.inspect();
  assert.match(p.text(), /Source: native · Descriptor evidence is unverified/);
  assert.match(p.text(), /Possibly truncated/);
  p.button('中文').click();
  await until(() => p.text().includes('未经验证的描述符证据'));
  assert.match(p.text(), /原生鼠标 Bridge/);
  assert.match(p.text(), /来源：native/);
  assert.match(p.text(), /可能被截断/);
  assert.equal(p.window.document.documentElement.lang, 'zh-CN');
  p.button('导出 JSON').click();
  assert.deepEqual(JSON.parse(await p.downloads[0].blob.text()), record);
  p.button('断开 / 取消').click();
  await until(() => p.text().includes('已断开'));
  assert.equal(p.button('导出 JSON').disabled, true);
});

test('invalid port never requests another host and unmount aborts and releases an active owner', async t => {
  const p = await page(t);
  p.set('bridge-code', code);
  p.set('bridge-port', '0');
  await delay(0);
  p.window.document
    .querySelector('form')
    .dispatchEvent(new p.window.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => p.text().includes('Enter a numeric port'));
  assert.equal(p.requests.length, 0);
  p.set('bridge-port', '17848');
  await p.pair();
  await p.list();
  await p.select();
  assert.equal(p.requests[0].url, 'http://127.0.0.1:17848/v1/pair');
  const pending = deferred();
  p.handlers.push(() => pending.promise);
  p.button('Inspect selected interface').click();
  await until(() => p.button('Inspecting…'));
  const request = p.requests.at(-1);
  p.window.unmountInspector();
  assert.equal(request.signal.aborted, true);
  assert.equal(p.requests.at(-1).url, 'http://127.0.0.1:17848/v1/disconnect');
  assert.equal(p.requests.at(-1).keepalive, true);
  pending.resolve(response({ source: 'mock', inspection: evidence(), selection: null, expiresAt: expiry() }));
  await delay(10);
  assert.equal(p.window.document.querySelector('.mouse-bridge'), null);
});

test('unknown and inherited error codes render a safe fallback without unmounting', async t => {
  const p = await page(t);
  for (const error of ['unknown_failure', 'toString', '__proto__', 'constructor']) {
    p.set('bridge-code', code);
    p.handlers.push(() => response({ error, message: '/private/device' }, 502));
    await delay(0);
    p.button('Pair').click();
    await delay(0);
    await until(
      () => p.text().includes('Local inspection failed.') && p.button('Pair') && !p.button('Pair').disabled
    );
    assert.ok(p.window.document.querySelector('.mouse-bridge'));
    assert.equal(p.button('Pair').disabled, false);
    assert.equal(p.button('List interfaces').disabled, true);
    assert.ok(!p.text().includes('/private/device'));
    p.button('中文').click();
    await until(() => p.text().includes('本地检查失败。'));
    p.button('EN').click();
    await until(() => p.button('Pair'));
  }
});

test('admitted native selection opens existing HardwareSession only on explicit action and retains stale view through replacement pairing', async t => {
  const metadata = {
    vendorId: 0x1532,
    productId: 0x0099,
    usagePage: 0xff00,
    usage: 1,
    interfaceNumber: 3,
    releaseNumber: 256,
    busType: 1
  };
  const observation = evidence('mock', { candidate: metadata });
  const snapshot = {
    vendorId: 0x1532,
    productId: 0x0099,
    productName: 'Basilisk V3',
    collections: [
      {
        path: '0',
        usagePage: 0xff00,
        usage: 1,
        input: [],
        output: [],
        feature: [{ id: 0, items: [{ size: 8, count: 90 }] }]
      }
    ]
  };
  const selection = {
    selectionId: '2'.repeat(32),
    snapshot,
    adapter: {
      adapterId: 'razer-basilisk-v3',
      model: 'Basilisk V3',
      vendorId: 0x1532,
      productId: 0x0099,
      connection: 'wired',
      writeMode: 'experimental-device',
      hardwareVerified: false,
      evidence: []
    }
  };
  const state = {
    adapterId: 'razer-basilisk-v3',
    model: 'Basilisk V3',
    protocolVersion: 'Razer 90-byte Feature',
    connection: 'wired',
    writeMode: 'experimental-device',
    hardwareVerified: false,
    identityVerified: false,
    evidenceLevel: 'source-reviewed-synthetic-tested',
    telemetry: { dpiX: 1600, dpiY: 1600 },
    dpi: { axes: 'xy', current: 1600, min: 100, max: 26000, step: 50 },
    pollingRate: { current: 1000, options: [125, 500, 1000] }
  };
  const p = await page(t, 'mock', {
    candidates: [1, 2].map(n => ({ ...metadata, id: String(n).repeat(32) })),
    inspection: observation,
    selection,
    state
  });
  await p.pair();
  await p.list();
  await p.select();
  await p.inspect();
  assert.equal(p.requests.length, 3);
  assert.match(p.text(), /Descriptor admitted/);
  assert.ok(!p.window.document.querySelector('.hs-devicebar'));
  p.button('Open settings').click();
  await until(() => p.window.document.querySelector('.hs-devicebar'));
  assert.equal(p.requests.length, 4);
  assert.equal(p.requests.at(-1).url, 'http://127.0.0.1:17847/v1/connect');
  assert.equal(p.button('List interfaces').disabled, true);
  assert.equal(p.button('Inspect selected interface').disabled, true);
  assert.match(p.text(), /do not grant write consent/);
  assert.ok(p.window.document.querySelector('.hs-technical'));
  const oldControls = p.window.document.querySelector('.hardware-session');
  p.button('Disconnect / cancel').click();
  await until(() => p.text().includes('Previous readback and drafts remain for review'));
  assert.match(p.text(), /The local Bridge session stopped/);
  assert.doesNotMatch(p.text(), /The USB device disconnected/);
  assert.match(p.text(), /1600/);
  await p.pair();
  await p.list();
  await p.select();
  await p.inspect();
  assert.equal(p.requests.filter(request => request.url.endsWith('/connect')).length, 1);
  assert.equal(
    p.window.document.querySelector('.hardware-session'),
    oldControls,
    'Stale HardwareSession remains until Open settings'
  );
  p.button('Open settings').click();
  await until(() => p.requests.filter(request => request.url.endsWith('/connect')).length === 2);
});

test('native descriptor refusal retains a local export and offers no settings session', async t => {
  const metadata = {
    vendorId: 0x1532,
    productId: 0x0099,
    usagePage: 0xff00,
    usage: 1,
    interfaceNumber: 3,
    releaseNumber: 256,
    busType: 1
  };
  const observation = evidence('mock', { candidate: metadata });
  const p = await page(t, 'mock', {
    candidates: [1, 2].map(n => ({ ...metadata, id: String(n).repeat(32) })),
    inspection: observation,
    selection: null
  });
  await p.pair();
  await p.list();
  await p.select();
  p.handlers.push(() =>
    response({
      source: 'mock',
      inspection: observation,
      selection: null,
      admissionError: {
        code: 'native_admission_failed',
        message: 'Feature0 aggregate is not exactly 720 bits.'
      },
      expiresAt: expiry()
    })
  );
  await p.inspect();
  assert.match(p.text(), /Native descriptor admission refused: Feature0 aggregate/);
  assert.equal(p.button('Open settings'), undefined);
  p.button('Export JSON').click();
  assert.deepEqual(JSON.parse(await p.downloads[0].blob.text()), observation);
  assert.equal(p.requests.length, 3);
});

test('unconfirmed cleanup leaves explicit disconnect retry available', async t => {
  const p = await page(t);
  await p.pair();
  p.handlers.push(() => response({ error: 'invalid_session', message: 'revoked' }, 401));
  p.button('Disconnect / cancel').click();
  await until(() => p.text().includes('The companion is unavailable.'));
  assert.equal(p.button('Disconnect / cancel').disabled, false);
  p.button('Disconnect / cancel').click();
  await until(() => p.text().includes('Disconnected'));
  assert.equal(p.requests.filter(request => request.url.endsWith('/disconnect')).length, 2);
});

test('admitted C092 uses the existing settings view with actual independent DPI and named LOD capabilities', async t => {
  const metadata = {
    vendorId: 0x046d,
    productId: 0xc092,
    usagePage: 0xff00,
    usage: 2,
    interfaceNumber: 1,
    releaseNumber: 0x5200,
    busType: 1
  };
  const snapshot = {
    vendorId: 0x046d,
    productId: 0xc092,
    productName: 'Logitech G102 / G203 LIGHTSYNC',
    collections: [
      {
        path: '0',
        usagePage: 0xff00,
        usage: 2,
        input: [{ id: 17, items: [{ size: 8, count: 19 }] }],
        output: [{ id: 17, items: [{ size: 8, count: 19 }] }],
        feature: []
      }
    ]
  };
  const selection = {
    selectionId: '2'.repeat(32),
    snapshot,
    adapter: {
      adapterId: 'logitech-hidpp20-wired',
      model: snapshot.productName,
      vendorId: 0x046d,
      productId: 0xc092,
      connection: 'wired',
      writeMode: 'experimental-volatile',
      hardwareVerified: false,
      evidence: []
    }
  };
  const label = { en: 'Independent DPI', zh: '独立 DPI' };
  const state = {
    adapterId: selection.adapter.adapterId,
    model: snapshot.productName,
    protocolVersion: '4.2',
    connection: 'wired',
    writeMode: 'experimental-volatile',
    hardwareVerified: false,
    dpi: { axes: 'x', current: 800, default: 800, min: 100, max: 1600, step: 100 },
    telemetry: { dpiX: 800, dpiY: 1200 },
    settingGroups: [
      {
        id: 'hidpp-2202-dpi',
        label,
        section: 'performance',
        description: label,
        fields: ['x', 'y'].map((key, i) => ({
          key,
          label: { en: key.toUpperCase() + '-axis DPI', zh: key.toUpperCase() + '轴 DPI' },
          kind: 'number',
          current: i ? 1200 : 800,
          min: 100,
          max: 1600,
          step: 100
        }))
      }
    ],
    liftOffDistance: { current: 1, options: [1, 2, 3], levels: { 1: 'low', 2: 'medium', 3: 'high' } }
  };
  const p = await page(t, 'mock', {
    candidates: [1, 2].map(n => ({ ...metadata, id: String(n).repeat(32) })),
    inspection: evidence('mock', { candidate: metadata }),
    selection,
    state
  });
  assert.match(p.text(), /046D:C092/);
  await p.pair();
  await p.list();
  await p.select();
  await p.inspect();
  assert.equal(p.requests.length, 3);
  assert.ok(!p.window.document.querySelector('.hardware-session'));
  p.button('Open settings').click();
  await until(() => p.window.document.querySelector('.hs-devicebar'));
  assert.equal(p.requests.length, 4);
  assert.match(p.text(), /G102 \/ G203 LIGHTSYNC/);
  assert.match(p.text(), /X-axis DPI/);
  assert.match(p.text(), /Y-axis DPI/);
  assert.match(p.text(), /Low|low/);
  assert.match(p.text(), /High|high/);
  assert.match(p.text(), /Mock/);
  assert.equal(
    p.requests.some(request => request.url.endsWith('/write')),
    false
  );
});
