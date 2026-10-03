import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { test, after } from 'node:test';
import { buildInspector } from '../native/build.mjs';
import { startInspectorController } from '../native/controller.mjs';
import {
  isPairReply,
  isInspectionReply,
  isStateReply,
  isWriteFrame,
  isNativeState,
  isNativeSelection,
  isWriteResult,
  isDeviceError
} from '../shared/native-bridge-protocol.mjs';

const directory = await mkdtemp(join(tmpdir(), 'native-razer-controller-'));
const binary = buildInspector({ mock: true, outputDir: directory });
const protocolModule = join(directory, 'test-protocol.mjs');
buildSync({
  stdin: {
    contents: `export {createRazerSession} from './lib/protocols/razer-session'; export {getRazerCandidate} from './lib/protocols/razer-candidates'; export {razerChecksum} from './lib/protocols/razer-codec';`,
    resolveDir: resolve('.'),
    loader: 'ts'
  },
  bundle: true,
  outfile: protocolModule,
  platform: 'node',
  format: 'esm'
});
const { createRazerSession, getRazerCandidate, razerChecksum } = await import(
  pathToFileURL(protocolModule).href
);
after(() => rm(directory, { recursive: true, force: true }));
const origin = 'http://localhost:3000';
let counter = 0;
const operationId = () => (++counter).toString(16).padStart(32, '0');

/** Test-only family device generates strict transcripts using the unchanged actual Razer session. */
class TranscriptMouse extends EventTarget {
  vendorId = 0x1532;
  opened = false;
  collections = [
    {
      usagePage: 1,
      usage: 2,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90 }] }]
    }
  ];
  brightness = 127;
  rows = [];
  constructor(pid) {
    super();
    this.productId = pid;
    this.productName = 'Strict synthetic protocol transcript';
    this.candidate = getRazerCandidate(this.vendorId, pid);
    this.rate = this.candidate.profile.polling === 'legacy' ? 1 : 8;
    this.table = new Uint8Array(38);
    this.table.set([1, 2, 2]);
    const view = new DataView(this.table.buffer);
    [
      [400, 800],
      [1600, 1200]
    ].forEach(([x, y], i) => {
      this.table[3 + i * 7] = i + 1;
      view.setUint16(4 + i * 7, x);
      view.setUint16(6 + i * 7, y);
    });
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id, bytes) {
    assert.equal(id, 0);
    this.last = Uint8Array.from(bytes);
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0);
    const q = this.last;
    const key = `${q[6]}:${q[7]}`;
    const offset = 3 + (this.table[1] - 1) * 7;
    let payload;
    switch (key) {
      case '4:133':
        payload = [q[8], ...this.table.slice(offset + 1, offset + 5), 0, 0];
        break;
      case '4:5':
        this.table.set(q.slice(9, 13), offset + 1);
        payload = Array(7).fill(0);
        break;
      case '4:134':
        payload = this.table;
        break;
      case '4:6': {
        const view = new DataView(q.buffer);
        this.table = new Uint8Array(38);
        this.table.set([1, q[9], q[10]]);
        const table = new DataView(this.table.buffer);
        for (let i = 0; i < q[10]; i++) {
          this.table[3 + i * 7] = i + 1;
          table.setUint16(4 + i * 7, view.getUint16(12 + i * 7));
          table.setUint16(6 + i * 7, view.getUint16(14 + i * 7));
        }
        payload = q.slice(8, 8 + q[5]);
        break;
      }
      case '0:133':
        payload = [this.rate];
        break;
      case '0:192':
        payload = [0, this.rate];
        break;
      case '0:5':
        this.rate = q[8];
        payload = [this.rate];
        break;
      case '0:64':
        this.rate = q[9];
        payload = q.slice(8, 10);
        break;
      case '15:132':
        payload = [0xab, 0xcd, this.brightness];
        break;
      case '15:4':
        this.brightness = q[10];
        payload = [0, 0, 0];
        break;
      case '0:129':
        payload = [1, 12];
        break;
      case '2:151':
        payload = [0xab, 0];
        break;
      default:
        assert.fail(`Unexpected actual session query ${key}`);
    }
    const response = Uint8Array.from(q);
    response[0] = 2;
    response.fill(0, 8, 88);
    response.set(payload, 8);
    response[88] = razerChecksum(response);
    this.rows.push(`${Buffer.from(q).toString('hex')} ${Buffer.from(response).toString('hex')}\n`);
    return new DataView(response.buffer);
  }
}
async function transcript(pid, work = async () => {}) {
  const mouse = new TranscriptMouse(pid);
  const session = createRazerSession(mouse, { hidApi: new EventTarget() });
  const originalTimer = globalThis.setTimeout;
  globalThis.setTimeout = (callback, ms, ...args) => originalTimer(callback, ms <= 31 ? 0 : ms, ...args);
  try {
    await session.connect();
    await work(session, mouse);
    await session.disconnect();
  } finally {
    globalThis.setTimeout = originalTimer;
  }
  return { text: mouse.rows.join(''), mouse };
}
async function controller(t, scenario = 'razer', transcriptText, options = {}) {
  const old = Object.fromEntries(
    ['INSPECTOR_FAKE_SCENARIO', 'INSPECTOR_FAKE_LOG', 'INSPECTOR_FAKE_TRANSCRIPT'].map(key => [
      key,
      process.env[key]
    ])
  );
  const log = join(directory, `calls-${++counter}.log`);
  const trace = join(directory, `trace-${counter}.txt`);
  process.env.INSPECTOR_FAKE_SCENARIO = scenario;
  process.env.INSPECTOR_FAKE_LOG = log;
  if (transcriptText !== undefined) {
    await writeFile(trace, transcriptText);
    process.env.INSPECTOR_FAKE_TRANSCRIPT = trace;
  } else delete process.env.INSPECTOR_FAKE_TRANSCRIPT;
  const server = await startInspectorController({
    origin,
    mode: 'mock',
    port: 0,
    workerPath: binary,
    ...options
  });
  t.after(async () => {
    await server.close();
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  return { ...server, log };
}
async function call(server, path, body, token, options = {}) {
  const response = await fetch(`${server.url}/v1/${path}`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: options.raw ?? JSON.stringify(body),
    signal: options.signal
  });
  if (options.stream) return response;
  return { status: response.status, body: await response.json() };
}
async function events(server) {
  try {
    return (await readFile(server.log, 'utf8')).trim().split('\n');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
const sends = async server =>
  (await events(server))
    .filter(line => line.startsWith('send:'))
    .map(line => Buffer.from(line.slice(5), 'hex'));
const settingSends = async server => (await sends(server)).filter(bytes => bytes[7] < 0x80);
async function pair(server) {
  const reply = await call(server, 'pair', { code: server.pairingCode });
  assert.equal(reply.status, 200);
  assert.ok(isPairReply(reply.body));
  return reply.body.sessionId;
}
async function select(server, token, pid = 0x0099) {
  const listed = await call(server, 'candidates', {}, token);
  assert.equal(listed.status, 200);
  const candidate = listed.body.candidates.find(item => item.productId === pid);
  const inspected = await call(server, 'inspect', { candidateId: candidate.id }, token);
  assert.equal(inspected.status, 200);
  assert.ok(isInspectionReply(inspected.body, candidate, 'mock'), JSON.stringify(inspected.body));
  return inspected.body;
}
async function connect(server, token, selection) {
  const op = operationId();
  const response = await call(
    server,
    'connect',
    { selectionId: selection.selectionId, operationId: op },
    token
  );
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.ok(isStateReply(response.body, 'mock', op));
  assert.equal(response.body.state.dpiControl, undefined);
  return response.body;
}
async function write(server, token, state, method, args, extra = {}) {
  const operation = extra.operationId ?? operationId();
  const response = await call(
    server,
    'write',
    {
      generation: state.generation,
      operationId: operation,
      observedRevision: state.observedRevision,
      confirm: true,
      method,
      args,
      ...extra
    },
    token,
    { stream: true }
  );
  const text = await response.text();
  if (!response.ok) return { status: response.status, body: JSON.parse(text), operation };
  assert.equal(response.headers.get('content-type'), 'application/x-ndjson; charset=utf-8');
  assert.ok(text.endsWith('\n'));
  const frames = text
    .trim()
    .split('\n')
    .map(line => JSON.parse(line));
  frames.forEach(frame =>
    assert.ok(isWriteFrame(frame, 'mock', state.generation, operation), JSON.stringify(frame))
  );
  assert.equal(frames.filter(frame => frame.type !== 'phase').length, 1);
  assert.notEqual(frames.at(-1).type, 'phase');
  return { status: 200, frames, terminal: frames.at(-1), operation };
}
async function eventually(predicate, text, budget = 2500) {
  const limit = Date.now() + budget;
  while (Date.now() < limit) {
    if (await predicate()) return;
    await delay(10);
  }
  assert.fail(text);
}

for (const pid of [0x0099, 0x00cb])
  test(`compiled fake ${pid.toString(16)} semantic settings use real phases, one SET and independent GET`, async t => {
    const trace = await transcript(pid, s =>
      s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true })
    );
    const server = await controller(t, 'razer', trace.text);
    const token = await pair(server);
    assert.equal((await settingSends(server)).length, 0);
    const observation = await select(server, token, pid);
    assert.equal((await sends(server)).length, 0, 'inspect/admission does not perform Feature I/O');
    assert.ok(observation.selection);
    assert.equal(Object.hasOwn(observation.selection.adapter, 'candidate'), false);
    const state = await connect(server, token, observation.selection);
    assert.equal(state.state.settingGroups[0].fields[0].current, 127);
    assert.equal((await settingSends(server)).length, 0, 'connect is GET-only');
    const result = await write(server, token, state, 'setSettingGroup', {
      id: 'overallBrightness',
      values: { level: 128 }
    });
    assert.equal(result.terminal.type, 'result');
    assert.deepEqual(
      result.frames.filter(frame => frame.type === 'phase').map(frame => frame.phase),
      ['checking', 'sending', 'verifying']
    );
    assert.equal(result.terminal.result.state.settingGroups[0].fields[0].current, 128);
    assert.equal((await settingSends(server)).length, 1);
    const actual = await sends(server);
    const setAt = actual.findIndex(bytes => bytes[6] === 15 && bytes[7] === 4);
    assert.equal(actual.slice(setAt + 1).filter(bytes => bytes[6] === 15 && bytes[7] === 132).length, 2);
    assert.notEqual(result.terminal.observedRevision, state.observedRevision);
    assert.equal(
      (
        await call(
          server,
          'write',
          {
            generation: state.generation,
            operationId: result.operation,
            observedRevision: result.terminal.observedRevision,
            confirm: true,
            method: 'setSettingGroup',
            args: { id: 'overallBrightness', values: { level: 129 } }
          },
          token
        )
      ).body.error,
      'duplicate_operation'
    );
    assert.equal((await settingSends(server)).length, 1);
    assert.deepEqual((await call(server, 'disconnect', {}, token)).body, { closed: true });
    assert.equal((await events(server)).at(-1), 'exit');
  });

test('missing consent, unknown operations, stale generation/revision and duplicate JSON keys issue zero I/O', async t => {
  const trace = await transcript(0x0099, s => s.read());
  const server = await controller(t, 'razer', trace.text);
  const token = await pair(server);
  const observed = await select(server, token);
  const state = await connect(server, token, observed.selection);
  const count = (await sends(server)).length;
  const body = {
    generation: state.generation,
    operationId: operationId(),
    observedRevision: state.observedRevision,
    confirm: true,
    method: 'setDpi',
    args: { value: 1200 }
  };
  for (const bad of [
    { ...body, confirm: false },
    { ...body, confirm: undefined },
    { ...body, method: 'sendFeatureReport' },
    { ...body, args: { value: 1200, raw: '00' } },
    { ...body, method: 'setSettingGroup', args: { id: 'rotation', values: { level: 1 } } }
  ])
    assert.equal((await call(server, 'write', bad, token)).body.error, 'invalid_body');
  assert.equal(
    (
      await call(server, 'write', body, token, {
        raw: JSON.stringify(body).replace('"confirm":true', '"confirm":false,"confirm":true')
      })
    ).body.error,
    'invalid_body'
  );
  assert.equal(
    (
      await call(server, 'write', body, token, {
        raw: JSON.stringify(body).replace('"value":1200', '"value":1100,"value":1200')
      })
    ).body.error,
    'invalid_body'
  );
  assert.equal(
    (await call(server, 'write', { ...body, generation: 'f'.repeat(32) }, token)).body.error,
    'stale_generation'
  );
  assert.equal(
    (await call(server, 'write', { ...body, observedRevision: 'f'.repeat(32) }, token)).body.error,
    'stale_revision'
  );
  assert.equal((await sends(server)).length, count);
  assert.equal(
    (await call(server, 'write', body, token)).body.error,
    'stale_revision',
    'rejected revision needs explicit Read'
  );
  const readId = operationId();
  const refreshed = await call(server, 'read', { generation: state.generation, operationId: readId }, token);
  assert.equal(refreshed.status, 200);
  assert.ok(isStateReply(refreshed.body, 'mock', readId, state.generation));
  assert.notEqual(refreshed.body.observedRevision, state.observedRevision);
});

test('brightness no-op retains real behavior and emits no sending/verifying or SET', async t => {
  const trace = await transcript(0x0099, s =>
    s.setSettingGroup('overallBrightness', { level: 127 }, { confirm: true })
  );
  const server = await controller(t, 'razer', trace.text);
  const token = await pair(server);
  const observed = await select(server, token);
  const state = await connect(server, token, observed.selection);
  const result = await write(server, token, state, 'setSettingGroup', {
    id: 'overallBrightness',
    values: { level: 127 }
  });
  assert.equal(result.terminal.type, 'result');
  assert.equal((await settingSends(server)).length, 0);
  assert.deepEqual(
    result.frames.filter(frame => frame.type === 'phase').map(frame => frame.phase),
    ['checking']
  );
});

test('descriptor refusal keeps local export; reopen drift sends no Feature call', async t => {
  for (const scenario of ['razer_descriptor_malformed', 'razer_descriptor_max']) {
    await t.test(scenario, async child => {
      const server = await controller(child, scenario);
      const token = await pair(server);
      const observed = await select(server, token);
      assert.equal(observed.selection, null);
      assert.equal(observed.admissionError.code, 'native_admission_failed');
      assert.ok(observed.inspection.descriptor.hex);
      assert.equal((await sends(server)).length, 0);
    });
  }
  await t.test('retained descriptor drift', async child => {
    const server = await controller(child, 'razer_descriptor_drift');
    const token = await pair(server);
    const observed = await select(server, token);
    const result = await call(
      server,
      'connect',
      { selectionId: observed.selection.selectionId, operationId: operationId() },
      token
    );
    assert.equal(result.status, 502);
    assert.equal(result.body.deviceError.terminal, true);
    assert.equal((await sends(server)).length, 0);
    assert.equal((await call(server, 'candidates', {}, token)).status, 401);
    assert.deepEqual(
      (await call(server, 'disconnect', {}, token)).body,
      { closed: true },
      'retired token confirms reap only via release receipt'
    );
  });
});

for (const scenario of ['razer_retained_open_stall', 'razer_send_stall', 'razer_receive_stall'])
  test(`blocked ${scenario} settles promptly and cleanup receipt confirms reaping`, async t => {
    const trace = await transcript(0x0099);
    const server = await controller(t, scenario, trace.text, { nativeCallTimeoutMs: 80 });
    const token = await pair(server);
    const observed = await select(server, token);
    const start = Date.now();
    const result = await call(
      server,
      'connect',
      { selectionId: observed.selection.selectionId, operationId: operationId() },
      token
    );
    assert.equal(result.status, 502);
    assert.equal(result.body.deviceError.terminal, true);
    assert.equal(result.body.deviceError.code, 'timeout');
    assert.ok(Date.now() - start < 2000);
    assert.equal((await call(server, 'candidates', {}, token)).status, 401);
    assert.deepEqual((await call(server, 'disconnect', {}, token)).body, { closed: true });
    assert.deepEqual(
      (await call(server, 'disconnect', {}, token)).body,
      { closed: true },
      'release retry is idempotent'
    );
    const replacement = await pair(server);
    assert.notEqual(replacement, token);
    assert.equal((await call(server, 'disconnect', {}, token)).status, 401);
  });

test('settled send timeout after real sending phase retains write uncertainty', async t => {
  const trace = await transcript(0x0099, s =>
    s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true })
  );
  const server = await controller(t, 'razer_setting_send_stall', trace.text, { nativeCallTimeoutMs: 80 });
  const token = await pair(server);
  const observed = await select(server, token);
  const state = await connect(server, token, observed.selection);
  const result = await write(server, token, state, 'setSettingGroup', {
    id: 'overallBrightness',
    values: { level: 128 }
  });
  assert.equal(result.terminal.type, 'error');
  assert.equal(result.terminal.error.terminal, true);
  assert.equal(result.terminal.error.mayHaveChanged, true);
  assert.ok(result.frames.some(frame => frame.type === 'phase' && frame.phase === 'sending'));
  assert.equal((await settingSends(server)).length, 1);
  assert.deepEqual((await call(server, 'disconnect', {}, token)).body, { closed: true });
});

test('stream abort revokes promptly and cannot publish or replay the pending write', async t => {
  const trace = await transcript(0x0099, s =>
    s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true })
  );
  const server = await controller(t, 'razer_setting_send_stall', trace.text);
  const token = await pair(server);
  const observed = await select(server, token);
  const state = await connect(server, token, observed.selection);
  const abort = new AbortController();
  const op = operationId();
  const response = await call(
    server,
    'write',
    {
      generation: state.generation,
      operationId: op,
      observedRevision: state.observedRevision,
      confirm: true,
      method: 'setSettingGroup',
      args: { id: 'overallBrightness', values: { level: 128 } }
    },
    token,
    { stream: true, signal: abort.signal }
  );
  await eventually(async () => (await settingSends(server)).length === 1, 'semantic SET did not start');
  abort.abort();
  await assert.rejects(response.text(), { name: 'AbortError' });
  await eventually(
    async () =>
      (await call(server, 'read', { generation: state.generation, operationId: operationId() }, token))
        .status === 401,
    'aborted owner remained usable'
  );
  assert.deepEqual((await call(server, 'disconnect', {}, token)).body, { closed: true });
  assert.equal((await settingSends(server)).length, 1);
});

test('lease expires idle, but active semantic work is bounded by its own whole deadline', async t => {
  const trace = await transcript(0x0099);
  const server = await controller(t, 'razer', trace.text, { idleTimeoutMs: 70 });
  const token = await pair(server);
  const observed = await select(server, token);
  const state = await connect(server, token, observed.selection);
  assert.ok(Date.parse(state.expiresAt) > Date.now());
  await delay(100);
  assert.equal(
    (await call(server, 'read', { generation: state.generation, operationId: operationId() }, token)).status,
    401
  );
  assert.deepEqual((await call(server, 'disconnect', {}, token)).body, { closed: true });
});

test('whole operation budget is fixed across successful native calls', async t => {
  const trace = await transcript(0x0099);
  const server = await controller(t, 'razer', trace.text, { semanticOperationTimeoutMs: 110 });
  const token = await pair(server);
  const observed = await select(server, token);
  const result = await call(
    server,
    'connect',
    { selectionId: observed.selection.selectionId, operationId: operationId() },
    token
  );
  assert.equal(result.status, 502);
  assert.equal(result.body.deviceError.code, 'timeout');
  assert.ok((await sends(server)).length > 1);
  assert.deepEqual((await call(server, 'disconnect', {}, token)).body, { closed: true });
});

test('wire structure refuses malformed states, metadata, errors, and unsupported future DPI port', () => {
  const state = {
    adapterId: 'razer-test',
    model: 'Basilisk',
    protocolVersion: 'Razer 90-byte Feature',
    connection: 'wired',
    hardwareVerified: false,
    identityVerified: false,
    writeMode: 'experimental-device',
    evidenceLevel: 'source-reviewed-synthetic-tested',
    telemetry: {}
  };
  assert.ok(isNativeState(state));
  for (const bad of [
    { ...state, dpiControl: {} },
    { ...state, telemetry: 'x' },
    { ...state, dpiTable: 42 },
    { ...state, settingGroups: [{ id: 'overallBrightness' }] },
    { ...state, telemetry: { dpiStages: [null] } },
    { ...state, featureIssues: [{ feature: 'lighting' }] }
  ])
    assert.equal(isNativeState(bad), false);
  assert.equal(
    isNativeSelection({
      selectionId: operationId(),
      snapshot: { vendorId: 0x1532, productId: 0x0099, productName: 'Test', collections: [42] },
      adapter: {}
    }),
    false
  );
  assert.equal(
    isWriteResult({ state, transition: { intent: {}, before: state, fromTarget: 'a', toTarget: 'b' } }),
    false
  );
  assert.equal(
    isDeviceError({
      code: 'stale',
      category: 'request',
      message: '',
      mayHaveChanged: false,
      terminal: false,
      params: { value: [] }
    }),
    false
  );
});

test('blocked retained close denies replacement owner until confirmed process exit', async t => {
  const trace = await transcript(0x0099);
  const server = await controller(t, 'razer_retained_close_stall', trace.text);
  const token = await pair(server);
  const observed = await select(server, token);
  await connect(server, token, observed.selection);
  const closing = call(server, 'disconnect', {}, token);
  await eventually(
    async () => (await events(server)).filter(event => event === 'close').length === 2,
    'retained close did not start'
  );
  assert.equal((await call(server, 'pair', { code: server.pairingCode })).body.error, 'operation_busy');
  assert.equal((await call(server, 'candidates', {}, token)).status, 401);
  assert.deepEqual((await closing).body, { closed: true });
  assert.deepEqual((await call(server, 'disconnect', {}, token)).body, { closed: true });
  assert.notEqual(await pair(server), token);
});

test('a future unsupported session read shape retires the generation after real GETs', async t => {
  const fixture = join(directory, 'future-runtime');
  await mkdir(fixture);
  const worker = join(fixture, 'inspector-mock');
  await copyFile(binary, worker);
  const actualRuntime = pathToFileURL(join(directory, 'runtime.mjs')).href;
  await writeFile(
    join(fixture, 'runtime.mjs'),
    `export * from ${JSON.stringify(actualRuntime)}; import {createNativeMouseSession as real} from ${JSON.stringify(actualRuntime)}; export function createNativeMouseSession(...args) { const value = real(...args); const read = value.session.read.bind(value.session); value.session.read = async () => ({ ...await read(), dpiControl: {} }); return value; }`
  );
  const trace = await transcript(0x0099, s => s.read());
  const server = await controller(t, 'razer', trace.text, { workerPath: worker });
  const token = await pair(server);
  const observed = await select(server, token);
  const state = await connect(server, token, observed.selection);
  const result = await call(
    server,
    'read',
    { generation: state.generation, operationId: operationId() },
    token
  );
  assert.equal(result.status, 502);
  assert.equal(result.body.deviceError.terminal, true);
  assert.equal((await call(server, 'candidates', {}, token)).status, 401);
  assert.equal((await settingSends(server)).length, 0);
  assert.equal(
    (await sends(server)).length,
    trace.mouse.rows.length,
    'future-shape refusal follows every actual connect/read GET'
  );
  assert.deepEqual((await call(server, 'disconnect', {}, token)).body, { closed: true });
});

test('existing family stale preflight keeps owner but forbids writes until fresh Read', async t => {
  const trace = await transcript(0x0099, async (session, mouse) => {
    mouse.brightness = 126;
    await assert.rejects(session.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true }));
    await session.read();
  });
  const server = await controller(t, 'razer', trace.text);
  const token = await pair(server);
  const observed = await select(server, token);
  const state = await connect(server, token, observed.selection);
  const result = await write(server, token, state, 'setSettingGroup', {
    id: 'overallBrightness',
    values: { level: 128 }
  });
  assert.equal(result.terminal.type, 'error');
  assert.equal(result.terminal.error.code, 'stale');
  assert.equal(result.terminal.error.mayHaveChanged, false);
  assert.equal(result.terminal.error.terminal, false);
  assert.equal(result.terminal.observedRevision, null);
  assert.equal((await settingSends(server)).length, 0);
  const count = (await sends(server)).length;
  assert.equal((await write(server, token, state, 'setDpi', { value: 1200 })).body.error, 'stale_revision');
  assert.equal((await sends(server)).length, count);
  const op = operationId();
  const fresh = await call(server, 'read', { generation: state.generation, operationId: op }, token);
  assert.equal(fresh.status, 200);
  assert.ok(isStateReply(fresh.body, 'mock', op, state.generation));
});

test('native semantic DPI/stage/active-stage/polling methods reuse their actual legacy writers', async t => {
  const actions = [
    ['setDpi', { value: 1200 }],
    ['setDpiStage', { stage: 1, value: 1000 }],
    ['setActiveDpiStage', { stage: 1 }],
    ['setPollingRate', { value: 500 }]
  ];
  const trace = await transcript(0x0099, async session => {
    await session.setDpi(1200, { confirm: true });
    await session.setDpiStage(1, 1000, { confirm: true });
    await session.setActiveDpiStage(1, { confirm: true });
    await session.setPollingRate(500, { confirm: true });
    await assert.rejects(session.setDpiTable([{ x: 400, y: 500 }], { confirm: true }));
  });
  const server = await controller(t, 'razer', trace.text);
  const token = await pair(server);
  const observed = await select(server, token);
  let state = await connect(server, token, observed.selection);
  for (const [method, args] of actions) {
    const result = await write(server, token, state, method, args);
    assert.equal(result.terminal.type, 'result', JSON.stringify(result));
    state = {
      ...state,
      state: result.terminal.result.state,
      observedRevision: result.terminal.observedRevision
    };
  }
  assert.equal(state.state.dpi.current, 1000);
  assert.equal(state.state.activeDpiStage.current, 1);
  assert.equal(state.state.pollingRate.current, 500);
  const count = (await sends(server)).length;
  const unavailable = await write(server, token, state, 'setDpiTable', { stages: [{ x: 400, y: 500 }] });
  assert.equal(unavailable.terminal.type, 'error');
  assert.equal(unavailable.terminal.error.code, 'unavailable');
  assert.equal((await sends(server)).length, count);
  assert.equal((await settingSends(server)).length, 4);
});

test('missing Razer LOD setter returns nonterminal unavailable without any extra Feature I/O', async t => {
  const trace = await transcript(0x0099);
  const server = await controller(t, 'razer', trace.text);
  const token = await pair(server);
  const observed = await select(server, token);
  const state = await connect(server, token, observed.selection);
  const before = await sends(server);
  const result = await write(server, token, state, 'setLiftOffDistance', { value: 1 });
  assert.equal(result.terminal.type, 'error');
  assert.equal(result.terminal.error.code, 'unavailable');
  assert.equal(result.terminal.error.terminal, false);
  assert.equal(result.terminal.error.mayHaveChanged, false);
  assert.equal(result.frames.length, 1);
  assert.deepEqual(await sends(server), before);
  assert.equal(result.terminal.observedRevision, state.observedRevision);
});
