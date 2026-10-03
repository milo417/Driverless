import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { isNativeState, isWriteResult } from '../shared/native-bridge-protocol.mjs';
const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { MouseBridgeConnection, BridgeError } = await vite.ssrLoadModule('/lib/native/mouse-bridge.ts');
const { getRazerCandidate } = await vite.ssrLoadModule('/lib/protocols/razer-candidates.ts');
const candidate = {
  vendorId: 0x1532,
  productId: 0x0099,
  usagePage: 0xff00,
  usage: 1,
  interfaceNumber: 3,
  releaseNumber: 256,
  busType: 1,
  id: '1'.repeat(32)
};
const family = getRazerCandidate(candidate.vendorId, candidate.productId);
const selection = {
  selectionId: '2'.repeat(32),
  snapshot: {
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
  },
  adapter: {
    adapterId: family.adapterId,
    model: family.model,
    vendorId: 0x1532,
    productId: 0x0099,
    connection: 'wired',
    writeMode: 'experimental-device',
    hardwareVerified: false,
    evidence: []
  }
};
const state = {
  adapterId: family.adapterId,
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
const inspection = {
  schemaVersion: 1,
  kind: 'driverless-native-descriptor',
  source: 'mock',
  capturedAt: '2026-10-03T00:00:00.000Z',
  qualification: 'unverified',
  candidate: Object.fromEntries(Object.entries(candidate).filter(([key]) => key !== 'id')),
  descriptor: { hex: '0501', byteLength: 2, sha256: 'a'.repeat(64), possiblyTruncated: false }
};
const expiry = (ms = 60_000) => new Date(Date.now() + ms).toISOString();
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function captureDeadline(t) {
  const deadlines = [];
  const schedule = globalThis.setTimeout;
  t.mock.method(globalThis, 'setTimeout', (callback, ms, ...args) => {
    if (ms === 305_000) deadlines.push(callback);
    return schedule(callback, ms, ...args);
  });
  return deadlines;
}
const frame = (body, type, values = {}) => ({
  protocol: 3,
  source: 'mock',
  generation: body.generation,
  operationId: body.operationId,
  type,
  ...values
});
const result = body =>
  frame(body, 'result', {
    result: { state: { ...state, dpi: { ...state.dpi, current: 2000 } } },
    observedRevision: '4'.repeat(32),
    expiresAt: expiry()
  });
function stream(value) {
  return new Response(value, { headers: { 'Content-Type': 'application/x-ndjson' } });
}
function fixture(t) {
  const calls = [],
    handlers = [];
  const owner = new MouseBridgeConnection('http://127.0.0.1:17847', async (url, options) => {
    const body = JSON.parse(options.body);
    const route = new URL(url).pathname;
    const request = { ...options, route, body };
    calls.push(request);
    const handler = handlers.shift();
    if (handler) return handler(request);
    if (route === '/v1/pair')
      return json({ protocol: 3, source: 'mock', sessionId: 'b'.repeat(64), expiresAt: expiry() });
    if (route === '/v1/candidates')
      return json({ source: 'mock', candidates: [candidate], expiresAt: expiry() });
    if (route === '/v1/inspect') return json({ source: 'mock', inspection, selection, expiresAt: expiry() });
    if (route === '/v1/connect' || route === '/v1/read')
      return json({
        protocol: 3,
        source: 'mock',
        generation: '3'.repeat(32),
        operationId: body.operationId,
        observedRevision: '5'.repeat(32),
        state,
        expiresAt: expiry()
      });
    if (route === '/v1/write') return stream(JSON.stringify(result(body)) + '\n');
    if (route === '/v1/disconnect') return json({ closed: true });
    throw Error('Unexpected route');
  });
  t.after(() => owner.cancel());
  async function ready() {
    await owner.pair('c'.repeat(64));
    await owner.list();
    const admitted = await owner.inspect(candidate);
    const session = owner.createSession(admitted.selection);
    return { session, initial: await session.connect() };
  }
  return { owner, calls, handlers, ready };
}

test('one memory owner has explicit pair/list/inspect/connect; connect reads fresh correlated state', async t => {
  const { owner, calls, ready } = fixture(t);
  assert.equal(calls.length, 0);
  const { session, initial } = await ready();
  assert.deepEqual(initial, state);
  assert.deepEqual(
    calls.map(x => x.route),
    ['/v1/pair', '/v1/candidates', '/v1/inspect', '/v1/connect']
  );
  assert.equal(calls[0].headers.Authorization, undefined);
  assert.equal(calls[3].headers.Authorization, `Bearer ${'b'.repeat(64)}`);
  assert.equal(session.dpiOperations, undefined);
  await assert.rejects(
    owner.list(),
    cause => cause instanceof BridgeError && cause.code === 'operation_busy'
  );
  await assert.rejects(session.setDpi(2000, { confirm: false }), cause => cause.code === 'consent-required');
  assert.equal(calls.length, 4);
  const accepted = await session.setDpi(2000, { confirm: true });
  assert.equal(accepted.state.dpi.current, 2000);
  assert.equal(calls[4].body.observedRevision, '5'.repeat(32));
  assert.equal(calls[4].body.confirm, true);
  assert.match(calls[4].body.operationId, /^[a-f0-9]{32}$/);
  await session.read();
  assert.notEqual(calls[5].body.operationId, calls[4].body.operationId);
});

test('real streamed phases publish as received, result waits for clean EOF, and transition survives', async t => {
  const { ready, handlers } = fixture(t);
  const { session } = await ready();
  let control;
  let body;
  handlers.push(request => {
    body = request.body;
    return stream(
      new ReadableStream({
        start(value) {
          control = value;
        }
      })
    );
  });
  const phases = [];
  session.addEventListener('writephasechange', event => phases.push(event.detail));
  let settled = false;
  const pending = session.setDpi(2000, { confirm: true }).then(value => {
    settled = true;
    return value;
  });
  await delay(0);
  const emit = value => control.enqueue(new TextEncoder().encode(JSON.stringify(value) + '\n'));
  emit(frame(body, 'phase', { phase: 'checking' }));
  emit(frame(body, 'phase', { phase: 'sending' }));
  await delay(0);
  assert.deepEqual(phases, ['checking', 'sending']);
  const terminal = result(body);
  terminal.result.transition = {
    intent: { kind: 'scalar', setting: 'dpi', value: 2000 },
    before: state,
    fromTarget: 'old',
    toTarget: 'new'
  };
  emit(frame(body, 'phase', { phase: 'verifying' }));
  emit(terminal);
  await delay(0);
  assert.equal(settled, false);
  control.close();
  assert.deepEqual(await pending, terminal.result);
  assert.deepEqual(phases, ['checking', 'sending', 'verifying']);
});

for (const [name, encode] of [
  ['missing terminal', body => JSON.stringify(frame(body, 'phase', { phase: 'checking' })) + '\n'],
  ['truncated terminal', body => JSON.stringify(result(body))],
  ['trailing line', body => JSON.stringify(result(body)) + '\n{}\n'],
  ['extra terminal', body => JSON.stringify(result(body)) + '\n' + JSON.stringify(result(body)) + '\n'],
  ['wrong operation', body => JSON.stringify({ ...result(body), operationId: 'f'.repeat(32) }) + '\n'],
  ['wrong generation', body => JSON.stringify({ ...result(body), generation: 'f'.repeat(32) }) + '\n'],
  ['changed source', body => JSON.stringify({ ...result(body), source: 'native' }) + '\n'],
  ['malformed JSON', () => '{bad}\n'],
  ['long line', () => ' '.repeat(32769) + '\n'],
  [
    'too many frames',
    body =>
      Array.from({ length: 33 }, () => JSON.stringify(frame(body, 'phase', { phase: 'checking' }))).join(
        '\n'
      ) + '\n'
  ],
  [
    'over total bytes',
    body =>
      Array.from({ length: 30 }, () =>
        JSON.stringify({ ...frame(body, 'phase', { phase: 'checking' }), padding: ' '.repeat(10000) })
      ).join('\n') + '\n'
  ],
  [
    'unsupported future dpiControl',
    body => JSON.stringify({ ...result(body), result: { state: { ...state, dpiControl: {} } } }) + '\n'
  ]
])
  test(`write ${name} retires owner as uncertain without retry`, async t => {
    const { ready, owner, calls, handlers } = fixture(t);
    const { session } = await ready();
    handlers.push(request => stream(encode(request.body)));
    let error;
    session.addEventListener('disconnect', event => {
      error = event.detail;
    });
    await assert.rejects(
      session.setDpi(2000, { confirm: true }),
      cause => cause.mayHaveChanged === true && cause.terminal === true
    );
    assert.equal(owner.paired, false);
    assert.equal(error.mayHaveChanged, true);
    assert.equal(calls.filter(x => x.route === '/v1/write').length, 1);
    assert.equal(calls.at(-1).route, '/v1/disconnect');
  });

test('lost write response is uncertain before any phase; terminal DeviceError fields remain exact', async t => {
  const { ready, handlers, owner } = fixture(t);
  const { session } = await ready();
  handlers.push(() => {
    throw Error('lost');
  });
  await assert.rejects(
    session.setDpi(2000, { confirm: true }),
    cause => cause.mayHaveChanged && cause.terminal
  );
  assert.equal(owner.paired, false);
  const f = fixture(t);
  const next = await f.ready();
  const error = {
    code: 'readback-mismatch',
    category: 'write',
    message: 'Independent GET differs',
    setting: 'dpi',
    expected: 2000,
    observed: 1600,
    mayHaveChanged: true,
    terminal: true
  };
  f.handlers.push(request =>
    stream(
      JSON.stringify(frame(request.body, 'error', { error, observedRevision: null, expiresAt: null })) + '\n'
    )
  );
  await assert.rejects(
    next.session.setDpi(2000, { confirm: true }),
    cause =>
      cause.code === error.code &&
      cause.message === error.message &&
      cause.expected === 2000 &&
      cause.observed === 1600 &&
      cause.mayHaveChanged
  );
});

test('cancel synchronously invalidates and aborts pending frames; release failure stays awaitable', async t => {
  const { ready, handlers, calls, owner } = fixture(t);
  const { session } = await ready();
  let control;
  let body;
  handlers.push(request => {
    body = request.body;
    return stream(
      new ReadableStream({
        start(value) {
          control = value;
        }
      })
    );
  });
  const pending = session.setDpi(2000, { confirm: true });
  await delay(0);
  const signal = calls.at(-1).signal;
  handlers.push(() => json({ error: 'controller_unavailable', message: 'safe' }, 503));
  session.cancel();
  assert.equal(owner.paired, false);
  assert.equal(signal.aborted, true);
  control.enqueue(new TextEncoder().encode(JSON.stringify(result(body)) + '\n'));
  control.close();
  await assert.rejects(pending, cause => cause.mayHaveChanged === true);
  assert.equal(owner.needsRelease, true);
  handlers.push(() => json({ error: 'controller_unavailable', message: 'safe' }, 503));
  await assert.rejects(session.disconnect(), cause => cause.code === 'controller_unavailable');
  await session.disconnect();
  assert.equal(owner.needsRelease, false);
});

test('local deadline retains its request reason after the aborted fetch rejects', async t => {
  const { owner, handlers, calls } = fixture(t);
  await owner.pair('c'.repeat(64));
  const deadlines = captureDeadline(t);
  let reject;
  handlers.push(() => new Promise((_, fail) => (reject = fail)));
  const pending = owner.list();
  let losses = 0;
  owner.addEventListener('ownerloss', () => losses++);
  assert.equal(deadlines.length, 1);
  deadlines[0]();
  assert.equal(owner.paired, false);
  assert.equal(owner.lastError, 'operation_timeout');
  assert.equal(calls.find(request => request.route === '/v1/candidates').signal.aborted, true);
  reject(new DOMException('Aborted', 'AbortError'));
  await assert.rejects(pending, cause => cause.code === 'operation_timeout');
  assert.equal(owner.lastError, 'operation_timeout');
  assert.equal(losses, 1);
  await owner.disconnect();
  assert.equal(calls.filter(request => request.route === '/v1/disconnect').length, 1);
});

test('manual cancel stays reasonless after the same owner receives a late inspection reply', async t => {
  const { owner, handlers, calls } = fixture(t);
  await owner.pair('c'.repeat(64));
  let resolve;
  handlers.push(() => new Promise(done => (resolve = done)));
  const pending = owner.inspect(candidate);
  let losses = 0;
  owner.addEventListener('ownerloss', () => losses++);
  owner.cancel();
  assert.equal(calls.find(request => request.route === '/v1/inspect').signal.aborted, true);
  assert.equal(owner.lastError, null);
  resolve(json({ source: 'mock', inspection, selection, expiresAt: expiry() }));
  await assert.rejects(pending, cause => cause.code === 'invalid_session');
  assert.equal(owner.lastError, null);
  assert.equal(owner.paired, false);
  assert.equal(losses, 1);
  assert.throws(
    () => owner.createSession(selection),
    cause => cause.code === 'invalid_session'
  );
  await owner.disconnect();
  assert.equal(calls.filter(request => request.route === '/v1/disconnect').length, 1);
});

test('obsolete fetch rejection cannot retry a failed release; explicit disconnect can', async t => {
  const { owner, handlers, calls } = fixture(t);
  await owner.pair('c'.repeat(64));
  let reject;
  handlers.push(() => new Promise((_, fail) => (reject = fail)));
  const pending = owner.list();
  handlers.push(() => json({ error: 'controller_unavailable', message: 'safe' }, 503));
  await assert.rejects(owner.disconnect(), cause => cause.code === 'controller_unavailable');
  assert.equal(owner.needsRelease, true);
  assert.equal(owner.lastError, null);
  reject(new DOMException('Aborted', 'AbortError'));
  await assert.rejects(pending, cause => cause.code === 'invalid_session');
  assert.equal(owner.lastError, null);
  assert.equal(owner.needsRelease, true);
  assert.equal(calls.filter(request => request.route === '/v1/disconnect').length, 1);
  await owner.disconnect();
  assert.equal(owner.needsRelease, false);
  assert.equal(calls.filter(request => request.route === '/v1/disconnect').length, 2);
});

for (const retirement of ['cancel', 'deadline'])
  test(`${retirement} keeps a write uncertain and rejects late phases and observed success`, async t => {
    const { owner, handlers, calls, ready } = fixture(t);
    const { session } = await ready();
    const deadlines = captureDeadline(t);
    let control;
    let body;
    handlers.push(request => {
      body = request.body;
      return stream(
        new ReadableStream({
          start(value) {
            control = value;
          }
        })
      );
    });
    const phases = [];
    session.addEventListener('writephasechange', event => phases.push(event.detail));
    let interrupted;
    session.addEventListener('disconnect', event => (interrupted = event.detail));
    const pending = session.setDpi(2000, { confirm: true });
    await delay(0);
    const signal = calls.find(request => request.route === '/v1/write').signal;
    if (retirement === 'cancel') owner.cancel();
    else deadlines[0]();
    const reason = retirement === 'cancel' ? null : 'operation_timeout';
    assert.equal(owner.lastError, reason);
    assert.equal(signal.aborted, true);
    assert.equal(session.generation, null);
    assert.equal(session.revision, null);
    if (retirement === 'deadline') {
      assert.equal(interrupted.mayHaveChanged, true);
      assert.equal(interrupted.terminal, true);
    }
    control.enqueue(
      new TextEncoder().encode(
        JSON.stringify(frame(body, 'phase', { phase: 'sending' })) +
          '\n' +
          JSON.stringify(result(body)) +
          '\n'
      )
    );
    control.close();
    await assert.rejects(pending, cause => cause.mayHaveChanged === true && cause.terminal === true);
    assert.deepEqual(phases, []);
    assert.equal(owner.paired, false);
    assert.equal(owner.lastError, reason);
    assert.equal(session.generation, null);
    assert.equal(session.revision, null);
    assert.equal(calls.filter(request => request.route === '/v1/write').length, 1);
    await owner.disconnect();
    assert.equal(calls.filter(request => request.route === '/v1/disconnect').length, 1);
  });

test('lease expiry ends usability locally; pending bounded intentional read can finish after old lease', async t => {
  const { owner, handlers, ready } = fixture(t);
  const { session } = await ready();
  handlers.push(request =>
    json({
      protocol: 3,
      source: 'mock',
      generation: request.body.generation,
      operationId: request.body.operationId,
      observedRevision: '6'.repeat(32),
      state,
      expiresAt: expiry(30)
    })
  );
  await session.read();
  await delay(45);
  assert.equal(owner.paired, false);
  const f = fixture(t);
  const next = await f.ready();
  f.handlers.push(request =>
    json({
      protocol: 3,
      source: 'mock',
      generation: request.body.generation,
      operationId: request.body.operationId,
      observedRevision: '6'.repeat(32),
      state,
      expiresAt: expiry(30)
    })
  );
  await next.session.read();
  f.handlers.push(async request => {
    await delay(45);
    return json({
      protocol: 3,
      source: 'mock',
      generation: request.body.generation,
      operationId: request.body.operationId,
      observedRevision: '7'.repeat(32),
      state,
      expiresAt: expiry()
    });
  });
  assert.deepEqual(await next.session.read(), state);
  assert.equal(f.owner.paired, true);
});

for (const [label, reply] of [
  ['revoked-token 401', () => json({ error: 'invalid_session', message: 'Revoked' }, 401)],
  [
    'oversized body',
    () => new Response(' '.repeat(262145), { headers: { 'Content-Type': 'application/json' } })
  ]
])
  test(`release ${label} remains unconfirmed until an explicit successful retry`, async t => {
    const { owner, ready, handlers, calls } = fixture(t);
    const { session } = await ready();
    handlers.push(reply);
    await assert.rejects(session.disconnect());
    assert.equal(owner.paired, false);
    assert.equal(owner.needsRelease, true);
    assert.equal(calls.filter(x => x.route === '/v1/disconnect').length, 1);
    await session.disconnect();
    assert.equal(owner.needsRelease, false);
    assert.equal(calls.filter(x => x.route === '/v1/disconnect').length, 2);
  });

test('known HTTP write refusals prove this request sent no setting and require explicit observation refresh', async t => {
  const { owner, ready, handlers, calls } = fixture(t);
  const { session } = await ready();
  handlers.push(() => json({ error: 'stale_revision', message: 'safe' }, 409));
  await assert.rejects(
    session.setDpi(2000, { confirm: true }),
    cause => cause.code === 'stale' && !cause.mayHaveChanged && !cause.terminal
  );
  assert.equal(owner.paired, true);
  assert.equal(calls.filter(x => x.route === '/v1/write').length, 1);
  await assert.rejects(session.setDpi(2000, { confirm: true }), cause => cause.code === 'not-connected');
  await session.read();
  await session.setDpi(2000, { confirm: true });
  assert.equal(calls.filter(x => x.route === '/v1/write').length, 2);
});

test('already expired replies cannot reestablish paired usability or publish a settings observation', async t => {
  const { owner, handlers, calls } = fixture(t);
  handlers.push(() =>
    json({ protocol: 3, source: 'mock', sessionId: 'b'.repeat(64), expiresAt: expiry(-100) })
  );
  await assert.rejects(owner.pair('c'.repeat(64)), cause => cause.code === 'invalid_session');
  assert.equal(owner.paired, false);
  assert.equal(calls.at(-1).route, '/v1/disconnect');
  const f = fixture(t);
  const { session } = await f.ready();
  f.handlers.push(request =>
    json({
      protocol: 3,
      source: 'mock',
      generation: request.body.generation,
      operationId: request.body.operationId,
      observedRevision: '6'.repeat(32),
      state,
      expiresAt: expiry(-100)
    })
  );
  await assert.rejects(session.read(), cause => cause.code === 'invalid_session');
  assert.equal(f.owner.paired, false);
});

test('a real sending phase latches uncertainty on a terminal link error', async t => {
  const { ready, handlers } = fixture(t);
  const { session } = await ready();
  handlers.push(request =>
    stream(
      JSON.stringify(frame(request.body, 'phase', { phase: 'sending' })) +
        '\n' +
        JSON.stringify(
          frame(request.body, 'error', {
            error: {
              code: 'transport',
              category: 'link',
              message: 'Readback transport ended',
              mayHaveChanged: false,
              terminal: true
            },
            observedRevision: null,
            expiresAt: null
          })
        ) +
        '\n'
    )
  );
  await assert.rejects(
    session.setDpi(2000, { confirm: true }),
    cause => cause.code === 'transport' && cause.mayHaveChanged && cause.terminal
  );
});

for (const [label, status, value] of [
  ['unknown server failure', 500, { error: 'unexpected_failure', message: 'No operation result' }],
  ['internal server failure', 502, { error: 'internal_error', message: 'No operation result' }],
  ['missing refusal message', 409, { error: 'stale_revision', unexpected: true }],
  ['extra refusal field', 409, { error: 'stale_revision', message: 'Refused', unexpected: true }],
  ['wrong refusal status', 502, { error: 'invalid_body', message: 'Server error' }],
  ['invalid refusal message type', 409, { error: 'stale_revision', message: 42 }]
])
  test(`submitted write ${label} retires uncertain without retry`, async t => {
    const { owner, ready, handlers, calls } = fixture(t);
    const { session } = await ready();
    handlers.push(() => json(value, status));
    let interrupted;
    session.addEventListener('disconnect', event => {
      interrupted = event.detail;
    });
    await assert.rejects(
      session.setDpi(2000, { confirm: true }),
      cause => cause.mayHaveChanged === true && cause.terminal === true
    );
    assert.equal(owner.paired, false);
    assert.equal(interrupted.mayHaveChanged, true);
    assert.equal(calls.filter(request => request.route === '/v1/write').length, 1);
    assert.equal(calls.at(-1).route, '/v1/disconnect');
  });
for (const [code, status, deviceCode, terminal] of [
  ['invalid_body', 400, 'invalid-value', false],
  ['stale_generation', 409, 'stale', false],
  ['duplicate_operation', 409, 'rule-violation', false],
  ['operation_limit', 409, 'unavailable', true]
])
  test(`exact ${status} ${code} refusal preserves zero-I/O outcome`, async t => {
    const { owner, ready, handlers, calls } = fixture(t);
    const { session } = await ready();
    handlers.push(() => json({ error: code, message: 'Request refused before dispatch' }, status));
    await assert.rejects(
      session.setDpi(2000, { confirm: true }),
      cause => cause.code === deviceCode && cause.mayHaveChanged === false && cause.terminal === terminal
    );
    assert.equal(owner.paired, !terminal);
    assert.equal(calls.filter(request => request.route === '/v1/write').length, 1);
  });

const smartReelGroup = {
  id: 'scrollSmartReel',
  label: { zh: '智能滚轮', en: 'Smart Reel' },
  section: 'performance',
  fields: [
    { key: 'enabled', label: { zh: '启用', en: 'Enabled' }, kind: 'boolean', current: 1, options: [0, 1] }
  ]
};
const brightnessGroup = {
  id: 'overallBrightness',
  label: { zh: '亮度', en: 'Brightness' },
  section: 'lighting',
  fields: [
    {
      key: 'level',
      label: { zh: '亮度', en: 'Brightness' },
      kind: 'number',
      current: 127,
      min: 0,
      max: 255,
      step: 1
    }
  ]
};

test('Bridge accepts exactly two unique known Razer groups and the exact Smart Reel intent', () => {
  for (const groups of [
    [smartReelGroup],
    [brightnessGroup, smartReelGroup],
    [smartReelGroup, brightnessGroup]
  ])
    assert.equal(isNativeState({ ...state, settingGroups: groups }), true);
  for (const groups of [
    [smartReelGroup, smartReelGroup],
    [brightnessGroup, brightnessGroup],
    [brightnessGroup, smartReelGroup, brightnessGroup]
  ])
    assert.equal(isNativeState({ ...state, settingGroups: groups }), false);
  for (const mutate of [
    group => (group.id = 'other'),
    group => (group.section = 'lighting'),
    group => (group.fields[0].current = 2),
    group => (group.fields[0].current = true),
    group => (group.fields[0].options = [1]),
    group => (group.fields[0].options = [1, 0]),
    group => (group.fields[0].options = [0, 1, 1]),
    group => (group.fields[0].key = 'level'),
    group => (group.fields[0].kind = 'number'),
    group => (group.fields[0].min = 0),
    group => group.fields.push(group.fields[0]),
    group => (group.extra = 1)
  ]) {
    const malformed = structuredClone(smartReelGroup);
    mutate(malformed);
    assert.equal(isNativeState({ ...state, settingGroups: [malformed] }), false);
  }
  const receipt = {
    state,
    transition: {
      before: state,
      fromTarget: 'old',
      toTarget: 'new',
      intent: { kind: 'settingGroup', groupId: 'scrollSmartReel', values: { enabled: 1 } }
    }
  };
  assert.equal(isWriteResult(receipt), true);
  for (const values of [{ enabled: 2 }, { enabled: true }, { enabled: 1, other: 0 }, {}])
    assert.equal(
      isWriteResult({
        ...receipt,
        transition: { ...receipt.transition, intent: { ...receipt.transition.intent, values } }
      }),
      false
    );
});

test('Bridge Smart Reel values reject before fetch and exact writes preserve the known group receipt', async t => {
  const { ready, calls, handlers } = fixture(t),
    { session } = await ready();
  const before = calls.length;
  for (const values of [
    null,
    [],
    {},
    { enabled: 2 },
    { enabled: true },
    { enabled: '1' },
    { enabled: undefined },
    { enabled: 0.5 },
    { enabled: 1, other: 0 }
  ])
    await assert.rejects(
      session.setSettingGroup('scrollSmartReel', values, { confirm: true }),
      error => error.code === 'invalid-value'
    );
  await assert.rejects(
    session.setSettingGroup('scrollSmartReel', { enabled: 1 }),
    error => error.code === 'consent-required'
  );
  assert.equal(calls.length, before);
  handlers.push(request => {
    assert.equal(request.body.method, 'setSettingGroup');
    assert.deepEqual(request.body.args, { id: 'scrollSmartReel', values: { enabled: 1 } });
    const terminal = result(request.body);
    terminal.result = { state: { ...state, settingGroups: [brightnessGroup, smartReelGroup] } };
    return stream(JSON.stringify(terminal) + '\n');
  });
  const accepted = await session.setSettingGroup('scrollSmartReel', { enabled: 1 }, { confirm: true });
  assert.deepEqual(accepted.state.settingGroups, [brightnessGroup, smartReelGroup]);
  assert.equal(accepted.transition, undefined);
});
