import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { MAX_STATE_BYTES, isNativeState, isWriteResult } from '../shared/native-bridge-protocol.mjs';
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
function fixture(
  t,
  { admittedCandidate = candidate, admittedSelection = selection, runtimeState = state } = {}
) {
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
      return json({ source: 'mock', candidates: [admittedCandidate], expiresAt: expiry() });
    if (route === '/v1/inspect')
      return json({
        source: 'mock',
        inspection: {
          ...inspection,
          candidate: Object.fromEntries(Object.entries(admittedCandidate).filter(([key]) => key !== 'id'))
        },
        selection: admittedSelection,
        expiresAt: expiry()
      });
    if (route === '/v1/connect' || route === '/v1/read')
      return json({
        protocol: 3,
        source: 'mock',
        generation: '3'.repeat(32),
        operationId: body.operationId,
        observedRevision: '5'.repeat(32),
        state: runtimeState,
        expiresAt: expiry()
      });
    if (route === '/v1/write')
      return stream(
        JSON.stringify({
          ...result(body),
          result: { state: { ...runtimeState, dpi: { ...runtimeState.dpi, current: 2000 } } }
        }) + '\n'
      );
    if (route === '/v1/disconnect') return json({ closed: true });
    throw Error('Unexpected route');
  });
  t.after(() => owner.cancel());
  async function admit() {
    await owner.pair('c'.repeat(64));
    await owner.list();
    const admitted = await owner.inspect(admittedCandidate);
    return owner.createSession(admitted.selection);
  }
  async function ready() {
    const session = await admit();
    return { session, initial: await session.connect() };
  }
  return { owner, calls, handlers, admit, ready };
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

const hidppState = {
  adapterId: 'logitech-hidpp20-wired',
  model: 'Device-reported G203 name',
  protocolVersion: '2.0',
  connection: 'wired',
  hardwareVerified: false,
  writeMode: 'experimental-volatile',
  dpi: { current: 1600, min: 200, max: 8000, step: 50, default: 800 },
  liftOffDistance: { current: 1, options: [1, 2, 3], levels: { 1: 'low', 2: 'medium', 3: 'high' } }
};
const hidppCandidate = { ...candidate, vendorId: 0x046d, productId: 0xc092 };
const hidppSelection = {
  ...selection,
  snapshot: { ...selection.snapshot, vendorId: 0x046d, productId: 0xc092, productName: 'G203 LIGHTSYNC' },
  adapter: {
    ...selection.adapter,
    adapterId: hidppState.adapterId,
    model: 'G203 LIGHTSYNC',
    vendorId: 0x046d,
    productId: 0xc092,
    writeMode: 'experimental-volatile'
  }
};
const hidppFixture = {
  admittedCandidate: hidppCandidate,
  admittedSelection: hidppSelection,
  runtimeState: hidppState
};

test('context checks schema family and adapter while no-context callers retain the bounded union', () => {
  const spoofedRazer = { ...state, adapterId: hidppState.adapterId };
  for (const runtime of [state, hidppState, spoofedRazer]) assert.equal(isNativeState(runtime), true);
  assert.equal(isNativeState(state, selection), true);
  assert.equal(isNativeState(hidppState, hidppSelection), true);
  assert.equal(isNativeState(hidppState, selection), false);
  assert.equal(isNativeState(spoofedRazer, hidppSelection), false);
  assert.equal(isNativeState({ ...state, adapterId: 'other-razer-adapter' }, selection), false);
  // Even matching adapter text cannot admit the other schema family.
  assert.equal(
    isNativeState(hidppState, { snapshot: selection.snapshot, adapter: { adapterId: hidppState.adapterId } }),
    false
  );
  for (const runtime of [state, hidppState])
    assert.equal(
      isNativeState(runtime, { snapshot: { vendorId: 0x24ae }, adapter: { adapterId: runtime.adapterId } }),
      false
    );
  for (const malformed of [
    null,
    {},
    { ...state, dpiControl: {} },
    { ...hidppState, protocolVersion: 'bad' }
  ]) {
    assert.equal(isNativeState(malformed), false);
    assert.equal(isNativeState(malformed, selection), false);
    assert.equal(isNativeState(malformed, hidppSelection), false);
  }
  const bounded = {
    ...state,
    featureIssues: Array.from({ length: 59 }, () => ({ feature: 'dpi', message: 'x'.repeat(2048) }))
  };
  const excess = new TextEncoder().encode(JSON.stringify(bounded)).length - MAX_STATE_BYTES;
  assert.ok(excess > 0 && excess < 2048);
  bounded.featureIssues.at(-1).message = 'x'.repeat(2048 - excess);
  assert.equal(new TextEncoder().encode(JSON.stringify(bounded)).length, MAX_STATE_BYTES);
  for (const context of [undefined, selection]) {
    assert.equal(isNativeState(bounded, context), true);
    const tooLarge = structuredClone(bounded);
    tooLarge.featureIssues.at(-1).message += 'x';
    assert.equal(isNativeState(tooLarge, context), false);
  }
  assert.equal(
    isNativeState(
      { ...hidppState, dpi: { ...hidppState.dpi, values: Array(4097).fill(200) } },
      hidppSelection
    ),
    false
  );
});

for (const [label, options, invalidState] of [
  ['Razer receives HID++', {}, hidppState],
  [
    'HID++ receives Razer with its matching adapter',
    hidppFixture,
    { ...state, adapterId: hidppState.adapterId }
  ],
  ['Razer receives wrong adapter in its own family', {}, { ...state, adapterId: 'other-razer-adapter' }]
])
  for (const stage of ['connect', 'read', 'write', 'transition-before'])
    test(`${stage} rejects ${label} before revision acceptance and releases once`, async t => {
      const { owner, admit, handlers, calls } = fixture(t, options);
      const session = await admit();
      const accepted = [];
      const accept = session.accept;
      t.mock.method(session, 'accept', function (generation, revision) {
        accepted.push({ generation, revision });
        return accept.call(this, generation, revision);
      });
      if (stage !== 'connect') await session.connect();
      const previousAccepts = accepted.length;
      const write = stage === 'write' || stage === 'transition-before';
      let interrupted;
      session.addEventListener('disconnect', event => (interrupted = event.detail));
      handlers.push(request => {
        if (!write)
          return json({
            protocol: 3,
            source: 'mock',
            generation: '3'.repeat(32),
            operationId: request.body.operationId,
            observedRevision: '6'.repeat(32),
            state: invalidState,
            expiresAt: expiry()
          });
        const terminal = result(request.body);
        terminal.result.state = stage === 'write' ? invalidState : (options.runtimeState ?? state);
        if (stage === 'transition-before')
          terminal.result.transition = {
            intent: { kind: 'scalar', setting: 'dpi', value: 2000 },
            before: invalidState,
            fromTarget: 'old',
            toTarget: 'new'
          };
        return stream(JSON.stringify(terminal) + '\n');
      });
      const pending = write
        ? session.setDpi(2000, { confirm: true })
        : stage === 'connect'
          ? session.connect()
          : session.read();
      await assert.rejects(pending, cause =>
        write ? cause.mayHaveChanged === true && cause.terminal === true : cause.code === 'invalid_response'
      );
      assert.equal(owner.lastError, 'invalid_response');
      assert.equal(owner.paired, false);
      assert.equal(session.generation, null);
      assert.equal(session.revision, null);
      assert.equal(accepted.length, previousAccepts);
      assert.equal(interrupted.mayHaveChanged, write);
      assert.equal(interrupted.terminal, true);
      assert.equal(calls.filter(request => request.route === '/v1/write').length, write ? 1 : 0);
      await owner.disconnect();
      assert.equal(calls.filter(request => request.route === '/v1/disconnect').length, 1);
      await assert.rejects(session.read(), cause => cause.code === 'invalid_session');
      if (write)
        await assert.rejects(
          session.setDpi(2000, { confirm: true }),
          cause => cause.code === 'not-connected'
        );
      assert.equal(calls.filter(request => request.route === '/v1/write').length, write ? 1 : 0);
    });

for (const [label, options] of [
  ['Razer read-only degradation', { runtimeState: { ...state, writeMode: 'read-only' } }],
  ['HID++ device-reported model', hidppFixture]
])
  test(`connect/read/write accept legitimate ${label} without identity-text mirroring`, async t => {
    const { owner, ready, handlers } = fixture(t, options);
    const { session, initial } = await ready();
    assert.deepEqual(initial, options.runtimeState);
    assert.deepEqual(await session.read(), options.runtimeState);
    handlers.push(request => {
      const terminal = result(request.body);
      terminal.result.state = options.runtimeState;
      terminal.result.transition = {
        intent: { kind: 'scalar', setting: 'dpi', value: 2000 },
        before: options.runtimeState,
        fromTarget: 'old',
        toTarget: 'new'
      };
      return stream(JSON.stringify(terminal) + '\n');
    });
    const accepted = await session.setDpi(2000, { confirm: true });
    assert.deepEqual(accepted.state, options.runtimeState);
    assert.deepEqual(accepted.transition.before, options.runtimeState);
    assert.equal(session.revision, '4'.repeat(32));
    assert.equal(owner.paired, true);
  });

test('contradictory write terminal is rejected only after clean EOF and never accepted', async t => {
  const { ready, owner, calls, handlers } = fixture(t);
  const { session } = await ready();
  let control, body;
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
  let settled = false;
  const pending = session.setDpi(2000, { confirm: true }).finally(() => (settled = true));
  const rejection = assert.rejects(pending, cause => cause.mayHaveChanged && cause.terminal);
  await delay(0);
  const terminal = result(body);
  terminal.result.state = hidppState;
  control.enqueue(new TextEncoder().encode(JSON.stringify(terminal) + '\n'));
  await delay(0);
  assert.equal(settled, false);
  assert.equal(owner.paired, true);
  assert.equal(session.revision, '5'.repeat(32));
  control.close();
  await rejection;
  assert.equal(owner.lastError, 'invalid_response');
  assert.equal(session.revision, null);
  await owner.disconnect();
  assert.equal(calls.filter(request => request.route === '/v1/write').length, 1);
  assert.equal(calls.filter(request => request.route === '/v1/disconnect').length, 1);
});

test('Razer canonical firmware survives state, correlated reply, write result and memory client boundaries', async t => {
  const { isStateReply, isWriteFrame } = await import('../shared/native-bridge-protocol.mjs');
  for (const firmware of ['0.0', '1.12', '255.255', '0.255', '255.0']) {
    const observed = { ...state, telemetry: { ...state.telemetry, firmware } };
    assert.equal(isNativeState(observed, selection), true);
    assert.equal(isNativeState(observed, hidppSelection), false);
    assert.equal(isWriteResult({ state: observed }), true);
    const generation = '3'.repeat(32),
      operationId = '9'.repeat(32);
    assert.equal(
      isStateReply(
        {
          protocol: 3,
          source: 'mock',
          generation,
          operationId,
          state: observed,
          observedRevision: '5'.repeat(32),
          expiresAt: expiry()
        },
        'mock',
        operationId,
        generation
      ),
      true
    );
    assert.equal(
      isWriteFrame(
        {
          protocol: 3,
          source: 'mock',
          generation,
          operationId,
          type: 'result',
          result: { state: observed },
          observedRevision: '5'.repeat(32),
          expiresAt: expiry()
        },
        'mock',
        generation,
        operationId
      ),
      true
    );
    const { ready } = fixture(t, { runtimeState: observed });
    const { session } = await ready();
    assert.equal((await session.read()).telemetry.firmware, firmware);
  }
  for (const firmware of [
    'v1.12',
    '01.12',
    '1.012',
    '1.12\n',
    '1.12\r',
    ' 1.12',
    '1.12 ',
    '1.12\0',
    '+1.12',
    '-1.12',
    '1e1.12',
    '1.2.3',
    '256.0',
    '0.256',
    '',
    '1.',
    '.1',
    1,
    [],
    {},
    null
  ]) {
    const bad = { ...state, telemetry: { ...state.telemetry, firmware } };
    assert.equal(isNativeState(bad), false, JSON.stringify(firmware));
    assert.equal(isWriteResult({ state: bad }), false);
  }
  assert.equal(isNativeState({ ...state, telemetry: { firmware: '1.12', extra: 0 } }), false);
  assert.equal(isNativeState(hidppState, hidppSelection), true);
  assert.equal(
    isNativeState({ ...hidppState, telemetry: { dpiX: 1600, dpiY: 1600, firmware: '1.12' } }),
    false
  );
});

test('HID++ firmware has a bounded local grammar and unique polling/sensor read issues through native boundaries', async t => {
  const { isStateReply, isWriteFrame } = await import('../shared/native-bridge-protocol.mjs');
  for (const firmware of ['ABC 12.34.B5678', 'aBc 34.56.B0000', 'XYZ 00.00.B0000']) {
    const observed = { ...hidppState, telemetry: { dpiX: 800, dpiY: 1200, firmware } };
    assert.equal(isNativeState(observed, hidppSelection), true);
    assert.equal(isNativeState(observed, selection), false);
    assert.equal(isNativeState({ ...state, telemetry: { firmware } }), false, 'Razer grammar unchanged');
    assert.equal(isWriteResult({ state: observed }), true);
    const generation = '3'.repeat(32),
      operationId = '9'.repeat(32);
    assert.equal(
      isStateReply(
        {
          protocol: 3,
          source: 'mock',
          generation,
          operationId,
          state: observed,
          observedRevision: '5'.repeat(32),
          expiresAt: expiry()
        },
        'mock',
        operationId,
        generation
      ),
      true
    );
    assert.equal(
      isWriteFrame(
        {
          protocol: 3,
          source: 'mock',
          generation,
          operationId,
          type: 'result',
          result: { state: observed },
          observedRevision: '5'.repeat(32),
          expiresAt: expiry()
        },
        'mock',
        generation,
        operationId
      ),
      true
    );
    const { ready } = fixture(t, { ...hidppFixture, runtimeState: observed });
    assert.equal((await (await ready()).session.read()).telemetry.firmware, firmware);
  }
  for (const firmware of [
    '',
    '1.12',
    'ABC 1.34.B5678',
    'ABC 12.3.B5678',
    'ABC 12.34.B567',
    'ABC 12.34.B56789',
    'ABC 12.34.b5678',
    'ABC 12.34.B56AF',
    'AB1 12.34.B5678',
    'ABC 12.34.B5678\n',
    'ABC 12.34.B5678\u0000',
    123,
    null
  ])
    assert.equal(isNativeState({ ...hidppState, telemetry: { firmware } }), false, JSON.stringify(firmware));
  for (const telemetry of [
    { firmware: 'ABC 12.34.B5678', extra: 0 },
    { firmware: 'ABC 12.34.B5678', dpiX: 1.5 },
    { serial: 'private' }
  ])
    assert.equal(isNativeState({ ...hidppState, telemetry }), false);
  const sensor = { feature: 'sensor', kind: 'read', message: 'Firmware unavailable.' },
    polling = { feature: 'polling-rate', message: 'Rate unavailable.' };
  for (const featureIssues of [[sensor], [polling, sensor], [sensor, polling]])
    assert.equal(isNativeState({ ...hidppState, featureIssues }), true);
  for (const featureIssues of [
    [sensor, sensor],
    [polling, polling],
    [sensor, polling, sensor],
    [{ ...sensor, kind: undefined }],
    [{ ...sensor, kind: 'limitation', label: { zh: '固件', en: 'Firmware' } }],
    [{ ...sensor, extra: 1 }],
    [{ ...sensor, feature: 'power' }]
  ])
    assert.equal(isNativeState({ ...hidppState, featureIssues }), false);
});
