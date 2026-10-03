import assert from 'node:assert/strict';
import { ChildProcess, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request, Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { buildInspector } from '../native/build.mjs';
import { startInspectorController } from '../native/controller.mjs';

const origin = 'http://localhost:3000';
const temporary = await mkdtemp(join(tmpdir(), 'driverless-controller-'));
// This is the same production C linked only to the strict fake HID implementation.
const fakeBinary = buildInspector({ mock: true });
after(() => rm(temporary, { recursive: true, force: true }));
let fixtureNumber = 0;
const candidate = {
  id: '0123456789abcdef0123456789abcdef',
  vendorId: 0x24ae,
  productId: 0x1205,
  usagePage: 0xff00,
  usage: 0x0e,
  interfaceNumber: 2,
  releaseNumber: 0x0102,
  busType: 1
};
const goodList = { ok: true, source: 'mock', candidates: [candidate] };

async function fixtureWorker(code) {
  const directory = join(temporary, `fixture-${++fixtureNumber}`);
  const path = `${directory}.mjs`;
  const pidPath = `${directory}.pid`;
  const exitPath = `${directory}.exit`;
  const script = `#!${process.execPath}\nimport { writeFileSync } from 'node:fs';\nimport { createInterface } from 'node:readline';\nwriteFileSync(${JSON.stringify(pidPath)}, String(process.pid));\nprocess.on('exit', () => writeFileSync(${JSON.stringify(exitPath)}, 'exited'));\nconst lines = createInterface({ input: process.stdin });\nconst list = ${JSON.stringify(goodList)};\nlines.on('line', (line) => { if (line === 'quit') process.exit(0); ${code} });\n`;
  await writeFile(path, script);
  await chmod(path, 0o700);
  return { path, pidPath, exitPath };
}

async function eventually(predicate, message, milliseconds = 2500) {
  const limit = Date.now() + milliseconds;
  while (Date.now() < limit) {
    if (await predicate()) return;
    await delay(10);
  }
  assert.fail(message);
}

async function calls(path) {
  try {
    return (await readFile(path, 'utf8')).trim().split('\n');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function fakeController(t, scenario, options = {}) {
  const oldScenario = process.env.INSPECTOR_FAKE_SCENARIO;
  const oldLog = process.env.INSPECTOR_FAKE_LOG;
  const log = join(temporary, `fake-${++fixtureNumber}.log`);
  if (scenario) process.env.INSPECTOR_FAKE_SCENARIO = scenario;
  else delete process.env.INSPECTOR_FAKE_SCENARIO;
  process.env.INSPECTOR_FAKE_LOG = log;
  const controller = await startInspectorController({
    origin,
    mode: 'mock',
    port: 0,
    workerPath: fakeBinary,
    ...options
  });
  t.after(async () => {
    await controller.close();
    if (oldScenario === undefined) delete process.env.INSPECTOR_FAKE_SCENARIO;
    else process.env.INSPECTOR_FAKE_SCENARIO = oldScenario;
    if (oldLog === undefined) delete process.env.INSPECTOR_FAKE_LOG;
    else process.env.INSPECTOR_FAKE_LOG = oldLog;
  });
  return { ...controller, log };
}

async function post(controller, path, body, sessionId, options = {}) {
  const response = await fetch(`${controller.url}${path}`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...(sessionId ? { Authorization: `Bearer ${sessionId}` } : {}),
      ...options.headers
    },
    body: options.rawBody ?? JSON.stringify(body),
    signal: options.signal
  });
  return { status: response.status, body: await response.json(), headers: response.headers };
}

async function pair(controller) {
  const result = await post(controller, '/v1/pair', { code: controller.pairingCode });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.deepEqual(Object.keys(result.body), ['protocol', 'source', 'sessionId', 'expiresAt']);
  assert.equal(result.body.protocol, 3);
  assert.match(result.body.sessionId, /^[a-f0-9]{64}$/);
  return result.body.sessionId;
}

async function list(controller, token) {
  const result = await post(controller, '/v1/candidates', {}, token);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body.candidates;
}

async function assertStopped(pidPath) {
  const pid = Number(await readFile(pidPath, 'utf8'));
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
}

function rawHttp(controller, headers, method = 'POST', path = '/v1/pair', body = '{}') {
  return new Promise((resolveResponse, reject) => {
    const req = request(`${controller.url}${path}`, { method, headers }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        text += chunk;
      });
      res.once('end', () =>
        resolveResponse({
          status: res.statusCode,
          body: text ? JSON.parse(text) : null,
          headers: res.headers
        })
      );
    });
    req.once('error', reject);
    req.end(body);
  });
}

test('launch validates exact origin, explicit source mode, and numeric port', async () => {
  for (const badOrigin of [
    undefined,
    'null',
    'file:///test',
    'http://localhost:3000/',
    'https://example.com/path',
    'http://user:secret@example.com'
  ]) {
    await assert.rejects(
      startInspectorController({ origin: badOrigin, mode: 'mock', port: 0 }),
      /exact http\(s\)/
    );
  }
  await assert.rejects(startInspectorController({ origin, port: 0 }), /mode/);
  await assert.rejects(startInspectorController({ origin, mode: 'mock', port: -1 }), /port/);
  await assert.rejects(startInspectorController({ origin, mode: 'mock', operationTimeoutMs: 0 }), /deadline/);
});

test('pairing and every rejected request leave the compiled fake unstarted', async t => {
  const controller = await fakeController(t);
  const host = new URL(controller.url).host;
  const headers = { Host: host, Origin: origin, 'Content-Type': 'application/json' };
  const bad = [
    [
      { ...headers, Host: `localhost:${new URL(controller.url).port}` },
      'POST',
      '/v1/pair',
      '{}',
      403,
      'invalid_host'
    ],
    [{ ...headers, Origin: 'http://localhost:3001' }, 'POST', '/v1/pair', '{}', 403, 'invalid_origin'],
    [{ ...headers, Origin: `${origin}/` }, 'POST', '/v1/pair', '{}', 403, 'invalid_origin'],
    [{ Host: host, 'Content-Type': 'application/json' }, 'POST', '/v1/pair', '{}', 403, 'invalid_origin'],
    [headers, 'GET', '/v1/candidates', '{}', 405, 'invalid_method'],
    [headers, 'POST', '/v1/candidates?mode=native', '{}', 404, 'invalid_route'],
    [headers, 'POST', '/v1/unknown', '{}', 404, 'invalid_route'],
    [{ ...headers, 'Content-Type': 'text/plain' }, 'POST', '/v1/pair', '{}', 400, 'invalid_headers'],
    [headers, 'POST', '/v1/pair', '{', 400, 'invalid_body'],
    [headers, 'POST', '/v1/pair', '[]', 400, 'invalid_body'],
    [
      headers,
      'POST',
      '/v1/pair',
      JSON.stringify({ code: controller.pairingCode, mode: 'native' }),
      400,
      'invalid_body'
    ],
    [headers, 'POST', '/v1/pair', JSON.stringify({ code: 'a'.repeat(64) }), 401, 'invalid_pairing_code'],
    [headers, 'POST', '/v1/pair', JSON.stringify({ code: 'a'.repeat(4097) }), 400, 'invalid_body'],
    [headers, 'POST', '/v1/candidates', '{}', 401, 'invalid_session']
  ];
  for (const [requestHeaders, method, path, body, status, code] of bad) {
    const result = await rawHttp(controller, requestHeaders, method, path, body);
    assert.equal(result.status, status);
    assert.equal(result.body.error, code);
    assert.deepEqual(Object.keys(result.body), ['error', 'message']);
    assert.ok(!JSON.stringify(result.body).includes(controller.pairingCode));
  }
  const token = await pair(controller);
  for (const [path, body] of [
    ['/v1/candidates', { workerPath: fakeBinary }],
    ['/v1/inspect', { candidateId: '../../private' }],
    ['/v1/inspect', { candidateId: 'a'.repeat(32), descriptorHex: '00' }],
    ['/v1/disconnect', { source: 'mock' }]
  ])
    assert.equal((await post(controller, path, body, token)).body.error, 'invalid_body');
  assert.equal(
    (await post(controller, '/v1/inspect', { candidateId: 'a'.repeat(32) }, token)).body.error,
    'invalid_candidate'
  );
  assert.equal((await post(controller, '/v1/pair', { code: controller.pairingCode })).status, 409);
  assert.equal((await post(controller, '/v1/candidates', {}, 'b'.repeat(64))).status, 401);
  assert.equal(existsSync(controller.log), false);
  assert.deepEqual((await post(controller, '/v1/disconnect', {}, token)).body, { closed: true });
  assert.equal(existsSync(controller.log), false);
});

test('preflight requires exact origin, loopback host, POST, and allowed headers', async t => {
  const controller = await fakeController(t);
  const headers = {
    Host: new URL(controller.url).host,
    Origin: origin,
    'Access-Control-Request-Method': 'POST',
    'Access-Control-Request-Headers': 'content-type, authorization'
  };
  const good = await rawHttp(controller, headers, 'OPTIONS');
  assert.equal(good.status, 204);
  assert.equal(good.headers['access-control-allow-origin'], origin);
  assert.equal(good.headers['access-control-allow-methods'], 'POST');
  assert.equal(good.headers['access-control-allow-credentials'], undefined);
  for (const changes of [
    { Origin: 'https://evil.example' },
    { Host: 'localhost:17847' },
    { 'Access-Control-Request-Method': 'GET' },
    { 'Access-Control-Request-Headers': 'content-type, x-mode' }
  ])
    assert.notEqual((await rawHttp(controller, { ...headers, ...changes }, 'OPTIONS')).status, 204);
  assert.equal(existsSync(controller.log), false);
});

test('advertised HTTP port 80 accepts canonical Host and keeps strict host rejection without starting a worker', async t => {
  const address = Server.prototype.address;
  let socketPort;
  const addressMock = t.mock.method(Server.prototype, 'address', function () {
    const actualAddress = address.call(this);
    socketPort = actualAddress.port;
    return { ...actualAddress, port: 80 };
  });
  let controller;
  try {
    controller = await fakeController(t);
  } finally {
    addressMock.mock.restore();
  }
  assert.equal(controller.url, 'http://127.0.0.1:80');
  const transport = { ...controller, url: `http://127.0.0.1:${socketPort}` };
  const headers = {
    Host: new URL(controller.url).host,
    Origin: origin,
    'Content-Type': 'application/json'
  };
  assert.equal(headers.Host, '127.0.0.1');
  const preflight = await rawHttp(
    transport,
    { ...headers, 'Access-Control-Request-Method': 'POST' },
    'OPTIONS'
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], origin);
  for (const host of ['localhost', '127.0.0.1:81', '127.0.0.2']) {
    const rejected = await rawHttp(transport, { ...headers, Host: host });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.body.error, 'invalid_host');
  }
  const duplicate = await rawHttp(transport, ['Host', headers.Host, 'Host', headers.Host, 'Origin', origin]);
  assert.equal(duplicate.status, 403);
  assert.equal(duplicate.body.error, 'invalid_host');
  const paired = await rawHttp(
    transport,
    headers,
    'POST',
    '/v1/pair',
    JSON.stringify({ code: controller.pairingCode })
  );
  assert.equal(paired.status, 200);
  assert.equal(paired.body.protocol, 3);
  assert.match(paired.body.sessionId, /^[a-f0-9]{64}$/);
  assert.equal(existsSync(controller.log), false);
});

test('HTTP to compiled fake preserves duplicate interfaces and exports exact unverified evidence', async t => {
  const controller = await fakeController(t, 'serial');
  const token = await pair(controller);
  assert.equal(existsSync(controller.log), false);
  const candidates = await list(controller, token);
  assert.equal(candidates.length, 3);
  assert.equal(candidates.filter(item => item.productId === 0x1205).length, 2);
  assert.equal(new Set(candidates.map(item => item.id)).size, 3);
  assert.deepEqual(Object.keys(candidates[0]).sort(), Object.keys(candidate).sort());
  const inspected = await post(controller, '/v1/inspect', { candidateId: candidates[0].id }, token);
  assert.equal(inspected.status, 200);
  assert.equal(inspected.headers.get('access-control-allow-origin'), origin);
  assert.equal(inspected.headers.get('cache-control'), 'no-store');
  const record = inspected.body.inspection;
  assert.deepEqual(
    Object.keys(record).sort(),
    ['schemaVersion', 'kind', 'source', 'capturedAt', 'qualification', 'candidate', 'descriptor'].sort()
  );
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.kind, 'driverless-native-descriptor');
  assert.equal(record.source, 'mock');
  assert.equal(inspected.body.source, 'mock');
  assert.equal(record.qualification, 'unverified');
  assert.equal(new Date(record.capturedAt).toISOString(), record.capturedAt);
  assert.deepEqual(
    record.candidate,
    Object.fromEntries(Object.entries(candidates[0]).filter(([key]) => key !== 'id'))
  );
  assert.deepEqual(record.descriptor, {
    hex: '0600ff090ea101c0',
    byteLength: 8,
    sha256: createHash('sha256').update(Buffer.from('0600ff090ea101c0', 'hex')).digest('hex'),
    possiblyTruncated: false
  });
  assert.doesNotMatch(
    JSON.stringify(inspected.body),
    /SECRET|PRIVATE|private-device|serial|path|sessionId|pairingCode/
  );
  assert.deepEqual(JSON.parse(JSON.stringify(record)), record);
  const events = await calls(controller.log);
  assert.ok(events.includes('descriptor'));
  assert.equal(events.at(-1), 'close', 'native handle must be closed before evidence reaches HTTP');
  assert.equal(
    (await post(controller, '/v1/inspect', { candidateId: candidates[1].id }, token)).status,
    200,
    'normal response close must preserve session and worker'
  );
  const newCandidates = await list(controller, token);
  assert.ok(newCandidates.every(item => !candidates.some(old => item.id === old.id)));
  const opensBefore = (await calls(controller.log)).filter(event => event.startsWith('open:')).length;
  const stale = await post(controller, '/v1/inspect', { candidateId: candidates[0].id }, token);
  assert.equal(stale.status, 400);
  assert.equal(stale.body.error, 'invalid_candidate');
  assert.equal((await calls(controller.log)).filter(event => event.startsWith('open:')).length, opensBefore);
  assert.deepEqual((await post(controller, '/v1/disconnect', {}, token)).body, { closed: true });
  assert.equal((await calls(controller.log)).at(-1), 'exit');
  assert.equal((await post(controller, '/v1/candidates', {}, token)).status, 401);
  assert.notEqual(await pair(controller), token);
});

test('4096-byte fake descriptor has truthful truncation marker and full digest', async t => {
  const controller = await fakeController(t, 'descriptor_max');
  const token = await pair(controller);
  const candidates = await list(controller, token);
  const result = await post(controller, '/v1/inspect', { candidateId: candidates[0].id }, token);
  assert.equal(result.status, 200);
  const descriptor = result.body.inspection.descriptor;
  assert.equal(descriptor.byteLength, 4096);
  assert.equal(descriptor.hex.length, 8192);
  assert.equal(descriptor.possiblyTruncated, true);
  assert.equal(
    descriptor.sha256,
    createHash('sha256').update(Buffer.from(descriptor.hex, 'hex')).digest('hex')
  );
});

test('safe native failures retain owner and expose only fixed errors', async t => {
  const controller = await fakeController(t, 'wrong_open_identity');
  const token = await pair(controller);
  const candidates = await list(controller, token);
  const result = await post(controller, '/v1/inspect', { candidateId: candidates[0].id }, token);
  assert.equal(result.status, 502);
  assert.equal(result.body.error, 'identity_changed');
  assert.doesNotMatch(JSON.stringify(result.body), /private|serial|path/i);
  assert.equal((await calls(controller.log)).at(-1), 'close');
  assert.equal((await list(controller, token)).length, 3);
});

test('compiled fake stall enforces deadline and revokes lease before reuse', async t => {
  const controller = await fakeController(t, 'descriptor_stall', { operationTimeoutMs: 100 });
  const token = await pair(controller);
  const candidates = await list(controller, token);
  const started = Date.now();
  const result = await post(controller, '/v1/inspect', { candidateId: candidates[0].id }, token);
  assert.equal(result.status, 504);
  assert.equal(result.body.error, 'operation_timeout');
  assert.ok(Date.now() - started < 2000);
  assert.ok((await calls(controller.log)).includes('descriptor'));
  assert.equal((await post(controller, '/v1/candidates', {}, token)).status, 401);
  assert.notEqual(await pair(controller), token);
});

test('disconnect cancels a pending compiled fake inspection and permits replacement only afterward', async t => {
  const controller = await fakeController(t, 'descriptor_stall', { operationTimeoutMs: 3000 });
  const token = await pair(controller);
  const candidates = await list(controller, token);
  const pending = post(controller, '/v1/inspect', { candidateId: candidates[0].id }, token);
  await eventually(
    async () => (await calls(controller.log)).includes('descriptor'),
    'fake inspection did not start'
  );
  assert.equal((await post(controller, '/v1/candidates', {}, token)).body.error, 'operation_busy');
  assert.equal(
    (await post(controller, '/v1/pair', { code: controller.pairingCode })).body.error,
    'owner_active'
  );
  const disconnected = await post(controller, '/v1/disconnect', {}, token);
  assert.equal(disconnected.status, 200);
  assert.deepEqual(disconnected.body, { closed: true });
  assert.equal((await pending).body.error, 'operation_aborted');
  assert.equal((await post(controller, '/v1/candidates', {}, token)).status, 401);
  assert.notEqual(await pair(controller), token);
});

test('aborted HTTP inspection retires compiled fake and suppresses late evidence', async t => {
  const controller = await fakeController(t, 'descriptor_stall', { operationTimeoutMs: 3000 });
  const token = await pair(controller);
  const candidates = await list(controller, token);
  const abort = new AbortController();
  const pending = post(controller, '/v1/inspect', { candidateId: candidates[0].id }, token, {
    signal: abort.signal
  });
  await eventually(
    async () => (await calls(controller.log)).includes('descriptor'),
    'fake inspection did not start'
  );
  abort.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await eventually(
    async () => (await post(controller, '/v1/candidates', {}, token)).status === 401,
    'aborted owner remained active'
  );
  await eventually(
    async () => (await post(controller, '/v1/pair', { code: controller.pairingCode })).status === 200,
    'aborted child was not reaped'
  );
});

test('idle expiry revokes and gracefully reaps an abandoned worker', async t => {
  const fixture = await fixtureWorker(
    "if (line === 'list') process.stdout.write(JSON.stringify(list) + '\\n');"
  );
  const controller = await startInspectorController({
    origin,
    mode: 'mock',
    port: 0,
    workerPath: fixture.path,
    idleTimeoutMs: 120
  });
  t.after(() => controller.close());
  const token = await pair(controller);
  await list(controller, token);
  await eventually(() => existsSync(fixture.exitPath), 'idle worker was not retired');
  await eventually(async () => {
    try {
      await assertStopped(fixture.pidPath);
      return true;
    } catch {
      return false;
    }
  }, 'idle worker exited but was not reaped');
  await assertStopped(fixture.pidPath);
  assert.equal((await post(controller, '/v1/candidates', {}, token)).status, 401);
  assert.notEqual(await pair(controller), token);
});

test('malformed, oversized, extra, wrong-source, and semantically invalid child output is fatal', async t => {
  const badOutputs = [
    '{bad json}\n',
    'x'.repeat(16385),
    JSON.stringify(goodList) + '\n' + JSON.stringify(goodList) + '\n',
    JSON.stringify({ ...goodList, source: 'native' }) + '\n',
    JSON.stringify({ ...goodList, extra: 'PRIVATE-PATH-SECRET' }) + '\n',
    JSON.stringify({ ...goodList, candidates: [candidate, candidate] }) + '\n',
    JSON.stringify({ ...goodList, candidates: [{ ...candidate, interfaceNumber: 1.5 }] }) + '\n',
    JSON.stringify({ ok: false, source: 'mock', error: 'PRIVATE-PATH-SECRET' }) + '\n',
    JSON.stringify({
      ...goodList,
      candidates: Array.from({ length: 65 }, (_, index) => ({
        ...candidate,
        id: index.toString(16).padStart(32, '0')
      }))
    }) + '\n'
  ];
  for (const output of badOutputs) {
    const fixture = await fixtureWorker(
      `if (line === 'list') process.stdout.write(${JSON.stringify(output)});`
    );
    const controller = await startInspectorController({
      origin,
      mode: 'mock',
      port: 0,
      workerPath: fixture.path
    });
    try {
      const token = await pair(controller);
      const result = await post(controller, '/v1/candidates', {}, token);
      assert.equal(result.status, 502);
      assert.equal(result.body.error, 'worker_protocol_error');
      assert.doesNotMatch(JSON.stringify(result.body), /PRIVATE-PATH-SECRET/);
      await assertStopped(fixture.pidPath);
      assert.equal((await post(controller, '/v1/candidates', {}, token)).status, 401);
      await pair(controller);
    } finally {
      await controller.close();
    }
  }
  t.assert.ok(true);
});

test('inspection evidence must match current candidate, byte length, and source exactly', async () => {
  const goodInspection = {
    ok: true,
    source: 'mock',
    candidate,
    descriptorHex: '00',
    byteLength: 1,
    possiblyTruncated: false
  };
  for (const inspection of [
    { ...goodInspection, candidate: { ...candidate, releaseNumber: 1 } },
    { ...goodInspection, descriptorHex: 'AA' },
    { ...goodInspection, byteLength: 2 },
    { ...goodInspection, byteLength: 0, descriptorHex: '' },
    { ...goodInspection, possiblyTruncated: true },
    { ...goodInspection, source: 'native' },
    { ...goodInspection, serial: 'PRIVATE-SERIAL' }
  ]) {
    const fixture = await fixtureWorker(
      `process.stdout.write(JSON.stringify(line === 'list' ? list : ${JSON.stringify(inspection)}) + '\\n');`
    );
    const controller = await startInspectorController({
      origin,
      mode: 'mock',
      port: 0,
      workerPath: fixture.path
    });
    try {
      const token = await pair(controller);
      await list(controller, token);
      const result = await post(controller, '/v1/inspect', { candidateId: candidate.id }, token);
      assert.equal(result.status, 502);
      assert.equal(result.body.error, 'worker_protocol_error');
      await assertStopped(fixture.pidPath);
    } finally {
      await controller.close();
    }
  }
});

test('unsolicited idle output retires ownership and late stdout cannot satisfy a new command', async t => {
  const fixture = await fixtureWorker(
    "if (line === 'list') { process.stdout.write(JSON.stringify(list) + '\\n'); setTimeout(() => process.stdout.write(JSON.stringify(list) + '\\n'), 70); }"
  );
  const controller = await startInspectorController({
    origin,
    mode: 'mock',
    port: 0,
    workerPath: fixture.path
  });
  t.after(() => controller.close());
  const token = await pair(controller);
  await list(controller, token);
  await eventually(
    async () =>
      (await post(controller, '/v1/inspect', { candidateId: 'f'.repeat(32) }, token)).status === 401,
    'unsolicited output did not revoke owner'
  );
  await eventually(async () => {
    try {
      await assertStopped(fixture.pidPath);
      return true;
    } catch {
      return false;
    }
  }, 'unsolicited worker was not stopped');
  await pair(controller);
});

test('lease stays unavailable until a stubborn child has actually exited', async t => {
  const fixture = await fixtureWorker(
    "if (line === 'list') { process.on('SIGTERM', () => {}); process.stdout.write(JSON.stringify(list) + '\\n'); }"
  );
  const controller = await startInspectorController({
    origin,
    mode: 'mock',
    port: 0,
    workerPath: fixture.path
  });
  t.after(() => controller.close());
  const token = await pair(controller);
  await list(controller, token);
  // quit is handled by the helper, so trigger immediate retirement using an aborted pending request.
  const abort = new AbortController();
  const pending = post(controller, '/v1/inspect', { candidateId: candidate.id }, token, {
    signal: abort.signal
  });
  await delay(30);
  abort.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  await eventually(
    async () =>
      (await post(controller, '/v1/pair', { code: controller.pairingCode })).body.error === 'operation_busy',
    'retirement gate was not observable',
    200
  );
  const pid = Number(await readFile(fixture.pidPath, 'utf8'));
  process.kill(pid, 0);
  await eventually(
    async () => (await post(controller, '/v1/pair', { code: controller.pairingCode })).status === 200,
    'replacement lease was never released'
  );
  await assertStopped(fixture.pidPath);
});

test('missing worker fails safely, revokes owner, and does not expose local path', async t => {
  const path = join(temporary, 'PRIVATE-missing-executable');
  const controller = await startInspectorController({ origin, mode: 'mock', port: 0, workerPath: path });
  t.after(() => controller.close());
  const token = await pair(controller);
  const result = await post(controller, '/v1/candidates', {}, token);
  assert.equal(result.status, 502);
  assert.equal(result.body.error, 'worker_unavailable');
  assert.doesNotMatch(JSON.stringify(result.body), /PRIVATE|ENOENT|missing-executable/);
  assert.equal((await post(controller, '/v1/candidates', {}, token)).status, 401);
  await pair(controller);
});

test('API close cancels an active worker and is idempotent', async () => {
  const fixture = await fixtureWorker(
    "if (line === 'list') process.stdout.write(JSON.stringify(list) + '\\n');"
  );
  const controller = await startInspectorController({
    origin,
    mode: 'mock',
    port: 0,
    workerPath: fixture.path
  });
  const token = await pair(controller);
  await list(controller, token);
  const pending = post(controller, '/v1/inspect', { candidateId: candidate.id }, token).catch(() => null);
  await delay(30);
  await Promise.all([controller.close(), controller.close()]);
  await pending;
  await assertStopped(fixture.pidPath);
});

test('CLI requires explicit launch options and signals clean up compiled fake child', async () => {
  const script = resolve('native/controller.mjs');
  const invalid = spawn(process.execPath, [script, '--mock'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let invalidError = '';
  invalid.stderr.on('data', data => {
    invalidError += data;
  });
  const invalidExit = await new Promise(resolveExit => invalid.once('close', resolveExit));
  assert.equal(invalidExit, 1);
  assert.match(invalidError, /exact --origin/);
  for (const signal of ['SIGINT', 'SIGTERM']) {
    const log = join(temporary, `cli-${signal}.log`);
    const child = spawn(process.execPath, [script, '--origin', origin, '--mock', '--port', '0'], {
      env: { ...process.env, INSPECTOR_FAKE_SCENARIO: '', INSPECTOR_FAKE_LOG: log },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let output = '';
    child.stdout.on('data', data => {
      output += data;
    });
    const childExit = new Promise(resolveExit =>
      child.once('close', (code, reason) => resolveExit({ code, reason }))
    );
    try {
      await eventually(() => /Pairing code: [a-f0-9]{64}/.test(output), 'CLI did not start');
      const controller = {
        url: output.match(/http:\/\/127\.0\.0\.1:\d+/)[0],
        pairingCode: output.match(/Pairing code: ([a-f0-9]{64})/)[1]
      };
      const token = await pair(controller);
      await list(controller, token);
      child.kill(signal);
      const result = await childExit;
      assert.deepEqual(result, { code: 0, reason: null });
      assert.equal((await calls(log)).at(-1), 'exit');
    } finally {
      if (child.exitCode === null) child.kill('SIGKILL');
    }
  }
});

test('a Pair body pending across failed retirement cannot acquire a replacement owner', async () => {
  const oldScenario = process.env.INSPECTOR_FAKE_SCENARIO;
  const oldLog = process.env.INSPECTOR_FAKE_LOG;
  const log = join(temporary, `unreaped-${++fixtureNumber}.log`);
  process.env.INSPECTOR_FAKE_SCENARIO = 'open_stall';
  process.env.INSPECTOR_FAKE_LOG = log;
  const controller = {
    ...(await startInspectorController({ origin, mode: 'mock', port: 0, workerPath: fakeBinary })),
    log
  };
  const token = await pair(controller);
  const candidates = await list(controller, token);
  const originalKill = ChildProcess.prototype.kill;
  const suppressedChildren = new Set();
  let slow;
  const suppressedSignals = [];
  // Only this test's compiled fake child ignores kill delivery. Never leave it unreaped.
  ChildProcess.prototype.kill = function (signal) {
    if (this.spawnfile === fakeBinary) {
      suppressedChildren.add(this);
      suppressedSignals.push(signal);
      return true;
    }
    return originalKill.call(this, signal);
  };
  try {
    const inspecting = post(controller, '/v1/inspect', { candidateId: candidates[0].id }, token);
    await eventually(
      async () => (await calls(controller.log)).some(event => event.startsWith('open:')),
      'compiled fake open did not stall'
    );
    const body = JSON.stringify({ code: controller.pairingCode });
    let resolveStarted;
    const started = new Promise(resolve => {
      resolveStarted = resolve;
    });
    const delayedReply = new Promise((resolveReply, reject) => {
      slow = request(
        `${controller.url}/v1/pair`,
        {
          method: 'POST',
          headers: {
            Origin: origin,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            Expect: '100-continue'
          }
        },
        response => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', chunk => {
            text += chunk;
          });
          response.once('end', () => resolveReply({ status: response.statusCode, body: JSON.parse(text) }));
        }
      );
      slow.once('error', reject);
      // The server's 100 response proves it received this request before retirement.
      slow.once('continue', () => {
        slow.write(body.slice(0, -1));
        resolveStarted();
      });
      slow.flushHeaders();
    });
    await started;
    const disconnected = await post(controller, '/v1/disconnect', {}, token);
    assert.equal(disconnected.status, 503);
    assert.equal(disconnected.body.error, 'controller_unavailable');
    await inspecting;
    const child = [...suppressedChildren][0];
    assert.ok(child?.pid);
    process.kill(child.pid, 0);
    assert.deepEqual(suppressedSignals, ['SIGTERM', 'SIGTERM', 'SIGKILL']);
    assert.equal((await post(controller, '/v1/pair', { code: controller.pairingCode })).status, 503);
    slow.end(body.slice(-1));
    const delayed = await delayedReply;
    assert.equal(delayed.status, 503);
    assert.equal(delayed.body.error, 'controller_unavailable');
    assert.equal(Object.hasOwn(delayed.body, 'sessionId'), false);
    assert.equal((await post(controller, '/v1/candidates', {}, token)).status, 503);
  } finally {
    ChildProcess.prototype.kill = originalKill;
    slow?.destroy();
    const child = [...suppressedChildren][0];
    if (child && child.exitCode === null && child.signalCode === null) {
      const reaped = new Promise(resolve => child.once('close', resolve));
      originalKill.call(child, 'SIGKILL');
      await reaped;
      assert.throws(() => process.kill(child.pid, 0), { code: 'ESRCH' });
    }
    // Failed retirement deliberately leaves the controller unavailable even after this
    // test's external cleanup. API close still stops the HTTP server before rejecting.
    await assert.rejects(controller.close(), /previous native process has not stopped/);
    if (oldScenario === undefined) delete process.env.INSPECTOR_FAKE_SCENARIO;
    else process.env.INSPECTOR_FAKE_SCENARIO = oldScenario;
    if (oldLog === undefined) delete process.env.INSPECTOR_FAKE_LOG;
    else process.env.INSPECTOR_FAKE_LOG = oldLog;
  }
});
