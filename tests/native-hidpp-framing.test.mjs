import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, chmod, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { test, after } from 'node:test';
import { buildInspector } from '../native/build.mjs';
import { startInspectorController } from '../native/controller.mjs';
const directory = await mkdtemp(join(tmpdir(), 'native-hidpp-framing-'));
buildInspector({ mock: true, outputDir: directory });
const worker = join(directory, 'worker.mjs');
await writeFile(
  worker,
  `#!${process.execPath}\n` +
    (await readFile(new URL('./fixtures/native-hidpp-ipc-worker.mjs', import.meta.url), 'utf8'))
);
await chmod(worker, 0o700);
after(() => rm(directory, { recursive: true, force: true }));
const origin = 'http://localhost:3000';
async function controller(t, mode, options = {}) {
  const envKeys = ['HIDPP_IPC_FIXTURE', 'HIDPP_IPC_MODE', 'HIDPP_IPC_PID'];
  const old = envKeys.map(key => process.env[key]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  const real = globalThis.crypto;
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      randomUUID: real.randomUUID.bind(real),
      getRandomValues: bytes => (bytes.length === 1 ? bytes.fill(0x5a) : real.getRandomValues(bytes))
    }
  });
  process.env.HIDPP_IPC_FIXTURE = resolve('tests/fixtures/native-hidpp-transport.json');
  process.env.HIDPP_IPC_MODE = mode;
  const pidPath = join(directory, `${mode}.pid`);
  process.env.HIDPP_IPC_PID = pidPath;
  const server = await startInspectorController({
    origin,
    mode: 'mock',
    port: 0,
    workerPath: worker,
    nativeCallTimeoutMs: 150,
    ...options
  });
  let token;
  const request = async (path, body) => {
    const response = await fetch(server.url + '/v1/' + path, {
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {})
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000)
    });
    return {
      status: response.status,
      body: response.headers.get('Content-Type')?.includes('ndjson')
        ? {
            frames: (await response.text())
              .trim()
              .split('\n')
              .map(line => JSON.parse(line))
          }
        : await response.json()
    };
  };
  t.after(async () => {
    await server.close();
    const pid = Number(await readFile(pidPath, 'utf8'));
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    Object.defineProperty(globalThis, 'crypto', previous);
    envKeys.forEach((key, i) =>
      old[i] === undefined ? delete process.env[key] : (process.env[key] = old[i])
    );
  });
  token = (await request('pair', { code: server.pairingCode })).body.sessionId;
  const candidate = (await request('candidates', {})).body.candidates[0];
  const selected = (await request('inspect', { candidateId: candidate.id })).body.selection;
  assert.ok(selected);
  return { request, selected };
}
for (const mode of ['coalesced', 'after', 'fragmented', 'unrelated', 'late-header', 'burst', 'burst-split'])
  test(`one IPC parser accepts ${mode} Input/reply framing with unchanged session correlation`, async t => {
    const { request, selected } = await controller(t, mode);
    const result = await request('connect', {
      selectionId: selected.selectionId,
      operationId: 'b'.repeat(32)
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(result.body.state.dpi.current, 800);
    assert.equal(result.body.state.pollingRate.current, 1000);
    assert.equal((await request('disconnect', {})).body.closed, true);
  });
for (const mode of ['prearm', 'badlength', 'fault-then-ack', 'capacity', 'ackblocked', 'scheduled-fault'])
  test(`${mode} retires owner, discards later ACK/Input, and actually reaps child`, async t => {
    const { request, selected } = await controller(t, mode);
    const start = performance.now();
    const result = await request('connect', {
      selectionId: selected.selectionId,
      operationId: 'b'.repeat(32)
    });
    assert.notEqual(result.status, 200);
    assert.equal(result.body.deviceError.terminal, true);
    if (mode === 'capacity')
      assert.equal(
        result.body.deviceError.code,
        'protocol',
        'actual queue capacity rejection, not missing-ACK timeout'
      );
    if (mode === 'ackblocked') {
      assert.equal(result.body.deviceError.code, 'timeout');
      assert.ok(performance.now() - start < 1000);
    }
    assert.equal(
      (await request('read', { generation: 'c'.repeat(32), operationId: 'd'.repeat(32) })).status,
      401
    );
    assert.equal((await request('disconnect', {})).body.closed, true);
  });
test('idle legal Input never renews the semantic owner lease', async t => {
  const { request, selected } = await controller(t, 'idle-input', { idleTimeoutMs: 80 });
  const result = await request('connect', { selectionId: selected.selectionId, operationId: 'b'.repeat(32) });
  assert.equal(result.status, 200);
  await delay(140);
  assert.equal(
    (await request('read', { generation: result.body.generation, operationId: 'd'.repeat(32) })).status,
    401
  );
  assert.equal((await request('disconnect', {})).body.closed, true);
});

test('missing optional HID++ setter reports unavailable without TypeError or extra native I/O', async t => {
  const { request, selected } = await controller(t, 'coalesced');
  const connected = await request('connect', {
    selectionId: selected.selectionId,
    operationId: 'b'.repeat(32)
  });
  assert.equal(connected.status, 200);
  const result = await request('write', {
    generation: connected.body.generation,
    operationId: 'c'.repeat(32),
    observedRevision: connected.body.observedRevision,
    confirm: true,
    method: 'setDpiStage',
    args: { stage: 1, value: 1600 }
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.frames.length, 1, 'no fabricated phase or protocol preflight');
  const frame = result.body.frames[0];
  assert.equal(frame.type, 'error');
  assert.equal(frame.error.code, 'unavailable');
  assert.equal(frame.error.terminal, false);
  assert.equal(frame.error.mayHaveChanged, false);
  assert.equal(frame.observedRevision, connected.body.observedRevision);
  assert.equal((await request('disconnect', {})).body.closed, true);
});
