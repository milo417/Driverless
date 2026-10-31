import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CONFIG_SIZE, SCALARS, controlRequest, memoryRequest, responseBytes, encodeDpi, decodeDpi,
  decodeConfig, encodeMacro, decodeMacro, encodeShortcut, decodeShortcut, planConfigEdits, validBlock,
} from '../lib/protocols/teevolution-controlhub-codec.ts';
import { ControlhubSession, TEEVOLUTION_MODELS } from '../lib/protocols/teevolution-controlhub-session.ts';
import { MemoryPort, seedImage, checksumBlock, checksumReport, waitForAbort } from './helpers/teevolution-controlhub-simulator.mjs';

const golden = JSON.parse(readFileSync(new URL('./fixtures/teevolution-controlhub-golden.json', import.meta.url)));
const model = TEEVOLUTION_MODELS.terraBkWh;
const scalar = (name, value) => ({ kind: 'scalar', name, value });
const errorCode = code => error => error?.code === code;
const make = (port = new MemoryPort(), options = {}) => ({ port,
  session: new ControlhubSession(port, model, { experimental: true, ...options }) });

test('source-derived request and DPI golden vectors', () => {
  assert.deepEqual([...memoryRequest(8, 0x123, 10)], golden.requestReadAt0123Length10);
  assert.deepEqual([...memoryRequest(7, 0xa9, 2, Uint8Array.of(8, 77))], golden.writeDebounce8);
  assert.deepEqual([...encodeDpi(400, 400, model)], golden.dpi400);
  assert.deepEqual([...encodeDpi(42000, 42000, model)], golden.dpi42000);
  assert.equal((controlRequest(1, Uint8Array.of(1, 2, 3, 4)).reduce((a, b) => a + b, 8) & 255), 85);
});

test('forbidden commands and out-of-bounds raw operations fail', () => {
  for (const command of [0, 2, 5, 6, 9, 11, 12, 13, 15, 16, 17, 255]) assert.throws(() => controlRequest(command));
  for (const [address, length] of [[-1, 1], [0, 0], [0, 11], [CONFIG_SIZE - 1, 2], [NaN, 1], [0.5, 1]]) {
    assert.throws(() => memoryRequest(8, address, length));
  }
  assert.throws(() => memoryRequest(9, 0, 1));
  assert.throws(() => memoryRequest(7, 0, 2, Uint8Array.of(1)));
  assert.throws(() => memoryRequest(8, 0, 1, Uint8Array.of(1)));
  assert.throws(() => controlRequest(1, new Uint8Array(3)));
  assert.throws(() => controlRequest(3, new Uint8Array(4)));
});

test('response parsing honors DataView and Uint8Array offsets', () => {
  const request = memoryRequest(8, 0x123, 2);
  const buffer = new Uint8Array(38).fill(0xdd);
  buffer.set([8, 0, 1, 0x23, 2, 17, 18, 0, 0, 0, 0, 0, 0, 0, 0, 252], 9);
  for (const data of [new DataView(buffer.buffer, 9, 16), buffer.subarray(9, 25)]) {
    const result = responseBytes(request, { reportId: 8, data });
    assert.deepEqual([...result.subarray(5, 7)], [17, 18]);
  }
});

for (const [name, mutate, code] of [
  ['wrong report id', r => { r.reportId = 7; }, 'REPORT_ID'],
  ['truncated', r => { r.data = r.data.slice(0, 15); }, 'REPORT_LENGTH'],
  ['oversized', r => { r.data = new Uint8Array(17); }, 'REPORT_LENGTH'],
  ['wrong command', r => { r.data[0] = 7; }, 'RESPONSE_COMMAND'],
  ['status one', r => { r.data[1] = 1; }, 'DEVICE_STATUS_1'],
  ['status 255', r => { r.data[1] = 255; }, 'DEVICE_STATUS_255'],
  ['wrong address', r => { r.data[3]++; }, 'RESPONSE_ADDRESS'],
  ['wrong length', r => { r.data[4]++; }, 'RESPONSE_LENGTH'],
  ['keyboard length bit', r => { r.data[4] |= 128; }, 'RESPONSE_LENGTH'],
]) test(`reject ${name}`, () => {
  const request = memoryRequest(8, 0x123, 2);
  const report = { reportId: 8, data: request.slice() };
  mutate(report);
  assert.throws(() => responseBytes(request, report), errorCode(code));
});

test('independent DPI axes, sensor limits and malformed values', () => {
  assert.deepEqual(decodeDpi(encodeDpi(42000, 800, model)), { x: 42000, y: 800 });
  for (const value of [0, 49, 75, 30050, 42100, NaN, Infinity]) assert.throws(() => encodeDpi(value, 800, model));
  assert.throws(() => encodeDpi(800, 800, { sensor: '3955', maxDpi: 60000 }));
  const bad = encodeDpi(800, 800, model); bad[3]++;
  assert.equal(decodeDpi(bad), null);
});

test('source field offsets and model data cannot be mutated', () => {
  assert.throws(() => { SCALARS.lod.address = 0x1234; }, TypeError);
  assert.throws(() => { model.mids.push(99); }, TypeError);
  const { session } = make();
  assert.throws(() => { session.model = { ...model, cid: 99 }; }, TypeError);
  assert.throws(() => { session.declaredBatch = 'batch2'; }, TypeError);
});

test('full decode retains corrupt and unknown values as opaque bytes', () => {
  const image = seedImage();
  const decoded = decodeConfig(image);
  assert.equal(decoded.reportRateHz, 1000);
  assert.equal(decoded.macros.length, 16);
  assert.equal(decoded.shortcuts.length, 16);
  image[0xa9 + 1]++;
  image.set(checksumBlock([10, 7, 0, 0]), 0x60);
  const after = decodeConfig(image);
  assert.equal(after.scalars.debounceCode, null);
  assert.equal(after.bindings[0], null);
  assert.throws(() => planConfigEdits(image, [scalar('debounceCode', 9)], model, 5), errorCode('INVALID_BASELINE_CHECKSUM'));
});

test('shortcut checksum, reverse release order, capacity and padding', () => {
  const encoded = encodeShortcut([{ type: 0, value: 4 }, { type: 1, value: 2 }]);
  const block = new Uint8Array(32).fill(0xad); block.set(encoded);
  assert.deepEqual(decodeShortcut(block), [{ type: 0, value: 4 }, { type: 1, value: 2 }]);
  assert.equal(block.at(-1), 0xad);
  assert.throws(() => encodeShortcut([]));
  assert.throws(() => encodeShortcut(Array(6).fill({ type: 0, value: 4 })));
  block[2]++;
  assert.equal(decodeShortcut(block), null);
});

test('macro golden body, UTF-8 bound, maximum events and unchanged padding', () => {
  const previous = seedImage().slice(0x300, 0x480);
  const macro = { name: 'A', events: [{ type: 0, value: 4, down: true, delay: 20 }, { type: 0, value: 4, down: false, delay: 20 }] };
  const encoded = encodeMacro(macro, previous);
  assert.deepEqual([...encoded.subarray(31)], golden.macroPressA20ReleaseA20);
  assert.deepEqual(encoded.subarray(2, 31), previous.subarray(2, 31));
  const full = previous.slice(); full.set(encoded);
  assert.deepEqual(decodeMacro(full), macro);
  const max = { name: '😀'.repeat(7), events: Array(70).fill(macro.events[0]) };
  assert.equal(encodeMacro(max, previous).length, 383);
  assert.throws(() => encodeMacro({ ...max, name: '😀'.repeat(8) }, previous));
  assert.throws(() => encodeMacro({ ...max, name: '\ud800' }, previous));
  assert.throws(() => encodeMacro({ ...max, events: Array(71).fill(macro.events[0]) }, previous));
  assert.throws(() => encodeMacro({ ...macro, events: [{ ...macro.events[0], delay: -1 }] }, previous));
});

test('edit planner rejects unknown, overlapping and invalid configuration changes', () => {
  const image = seedImage();
  for (const edits of [
    [{ kind: 'reset' }], [scalar('notAField', 1)], [scalar('dpiCount', 1)],
    [scalar('lod', 2), scalar('lod', 3)], [{ kind: 'dpi', slot: 8, x: 800, y: 800 }],
    [{ kind: 'binding', slot: 0, type: 10, parameter: 800 }],
    [{ kind: 'dpiColor', slot: 0, rgb: [-1, 0, 0] }],
  ]) assert.throws(() => planConfigEdits(image, edits, model, 5));
  image[0x100] = 255;
  assert.throws(() => planConfigEdits(image, [{ kind: 'shortcut', slot: 0, keys: [{ type: 0, value: 4 }] }], model, 5));
  image[0x300] = 255;
  assert.throws(() => planConfigEdits(image, [{ kind: 'macro', slot: 0, macro: { name: 'A', events: [] } }], model, 5));
});

test('all report rate limits and sensor mode contexts are explicit', () => {
  const image = seedImage();
  for (const [type, max] of [[0, 1000], [1, 4000], [2, 1000], [3, 8000], [4, 2000], [5, 8000]]) {
    assert.doesNotThrow(() => planConfigEdits(image, [scalar('reportRate', max)], model, type));
    if (max < 8000) assert.throws(() => planConfigEdits(image, [scalar('reportRate', 8000)], model, type));
  }
  assert.throws(() => planConfigEdits(image, [scalar('reportRate', 1500)], model, 5));
  assert.throws(() => planConfigEdits(image, [scalar('sensorMode', 1)], model, 3));
  assert.throws(() => planConfigEdits(image, [scalar('reportRate', 2000), scalar('sensorMode', 1)], model, 5));
});

test('snapshot uses two complete reads with zero writes and serialized port traffic', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  assert.equal(snapshot.image.length, CONFIG_SIZE);
  assert.equal(port.reads.length, 2 * Math.ceil(CONFIG_SIZE / 10));
  assert.equal(port.writes.length, 0);
  assert.equal(port.maxPending, 1);
  assert.equal(snapshot.identity.declaredBatch, 'unresolved');
  assert.equal(session.state, 'ready');
});

test('multi-feature batch independently reads writes and preserves every other byte', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  const baseline = port.image.slice();
  const edits = [scalar('reportRate', 4000), scalar('motionSync', 1), scalar('lod', 3), scalar('debounceCode', 9),
    { kind: 'dpi', slot: 2, x: 42000, y: 800 }, { kind: 'dpiColor', slot: 2, rgb: [12, 34, 56] },
    { kind: 'shortcut', slot: 1, keys: [{ type: 0, value: 5 }, { type: 1, value: 2 }] },
    { kind: 'macro', slot: 2, macro: { name: 'New', events: [{ type: 0, value: 7, down: true, delay: 100 }] } },
    { kind: 'binding', slot: 1, type: 5, parameter: 0 }, { kind: 'binding', slot: 2, type: 6, parameter: 1 }];
  const plan = planConfigEdits(baseline, edits, model, 5);
  const after = await session.applyEdits(snapshot, edits);
  assert.deepEqual(port.image, plan.image);
  assert.deepEqual(after.image, plan.image);
  assert.equal(session.lastMutation.complete, true);
  assert.equal(session.lastMutation.attemptedChunks, port.writes.length);
  assert.equal(session.lastMutation.independentlyVerifiedChunks, port.writes.length);
  for (const write of port.writes) {
    const next = port.calls[write.index + 1];
    assert.equal(next.command, 8);
    assert.equal(next.address, write.address);
    assert.equal(next.length, write.length);
  }
  const changed = new Set(plan.patches.flatMap(p => Array.from({ length: p.after.length }, (_, i) => p.address + i)));
  for (let i = 0; i < CONFIG_SIZE; i++) if (!changed.has(i)) assert.equal(after.image[i], baseline[i]);
});

test('no-op rereads fresh state without writing and exposed byte mutations cannot alter baseline', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  const original = port.image.slice();
  snapshot.image.fill(0);
  snapshot.decoded.scalars.lod = 255;
  const after = await session.applyEdits(snapshot, [scalar('lod', 1)]);
  assert.deepEqual(after.image, original);
  assert.equal(port.writes.length, 0);
  assert.equal(session.lastMutation.complete, true);
});

test('forged and stale snapshot references cannot write', async () => {
  const { port, session } = make();
  const a = await session.readSnapshot();
  await assert.rejects(session.applyEdits({ ...a }, [scalar('lod', 2)]), errorCode('STALE_SNAPSHOT'));
  await session.readSnapshot();
  await assert.rejects(session.applyEdits(a, []), errorCode('STALE_SNAPSHOT'));
  assert.equal(port.writes.length, 0);
});

test('fresh pre-write comparison detects unrelated configuration changes', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  port.image[0xfe] ^= 1;
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), errorCode('CONFIG_CHANGED'));
  assert.equal(port.writes.length, 0);
  assert.equal(session.state, 'stale');
  assert.equal(session.currentSnapshot, null);
});

test('request echo ACK without persistence fails independent readback and can recover', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  port.persistWrites = false;
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), errorCode('WRITE_READBACK'));
  assert.deepEqual(session.lastMutation, { attemptedChunks: 1, independentlyVerifiedChunks: 0, complete: false, reason: 'WRITE_READBACK' });
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), errorCode('STALE_SNAPSHOT'));
  port.persistWrites = true;
  const refreshed = await session.readSnapshot();
  const result = await session.applyEdits(refreshed, [scalar('lod', 2)]);
  assert.equal(result.decoded.scalars.lod, 2);
});

for (const [name, change] of [
  ['profile', p => p.profile++], ['firmware', p => p.version[1]++], ['radio address', p => p.radioAddress[0]++],
]) test(`identity ${name} changes stop before a write`, async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  change(port);
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), errorCode('IDENTITY_CHANGED'));
  assert.equal(port.writes.length, 0);
});

test('torn full read and identity transition mid-read never publish a snapshot', async () => {
  for (const identity of [false, true]) {
    const { port, session } = make();
    let changed = false;
    port.after = (call, response, p) => {
      if (!changed && call.command === 8) {
        changed = true;
        if (identity) p.profile++; else p.image[0] ^= 1;
      }
      return response;
    };
    await assert.rejects(session.readSnapshot(), errorCode(identity ? 'IDENTITY_CHANGED' : 'UNSTABLE_CONFIG'));
    assert.equal(session.currentSnapshot, null);
    assert.equal(port.writes.length, 0);
  }
});

test('per-chunk precondition stops a write after a concurrent local edit', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  port.before = (call, p) => { if (call.command === 8 && call.address === 10 && call.length === 2) p.image[10] ^= 1; };
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), errorCode('WRITE_PRECONDITION'));
  assert.equal(port.writes.length, 0);
});

test('unexpected untouched-byte changes after writing fail final full readback', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  port.after = (call, response, p) => { if (call.command === 7) p.image[0xfe] ^= 1; return response; };
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), errorCode('FINAL_CONFIG_MISMATCH'));
  assert.equal(session.lastMutation.complete, false);
  assert.equal(session.currentSnapshot, null);
});

test('partial macro write stops without rollback, preserves failure receipt, and supports fresh read', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  const baseline = port.image.slice();
  let writes = 0;
  port.before = call => { if (call.command === 7 && ++writes === 2) throw new Error('injected disconnect'); };
  const macro = { name: 'Changed macro', events: Array(10).fill({ type: 0, value: 7, down: true, delay: 30 }) };
  await assert.rejects(session.applyEdits(snapshot, [{ kind: 'macro', slot: 0, macro }]), /injected disconnect/);
  assert.equal(port.writes.length, 2);
  assert.equal(session.lastMutation.attemptedChunks, 2);
  assert.equal(session.lastMutation.independentlyVerifiedChunks, 1);
  assert.equal(session.lastMutation.complete, false);
  assert.notDeepEqual(port.image, baseline);
  assert.equal(session.currentSnapshot, null);
  port.before = null;
  const refreshed = await session.readSnapshot();
  assert.deepEqual(refreshed.image, port.image);
  assert.equal(port.writes.length, 2);
});

test('timeout invalidates cache and quiesced recovery works without retrying a write', async () => {
  const { port, session } = make(new MemoryPort(), { timeoutMs: 20 });
  port.before = (_call, _port, signal) => waitForAbort(signal);
  await assert.rejects(session.readSnapshot(), errorCode('TIMEOUT'));
  assert.equal(session.state, 'stale');
  assert.equal(port.writes.length, 0);
  port.before = null;
  assert.equal((await session.readSnapshot()).image.length, CONFIG_SIZE);
  assert.equal(port.pending, 0);
});

test('external cancellation and close release work without leaving a valid cache', async () => {
  for (const close of [false, true]) {
    const { port, session } = make();
    const abort = new AbortController();
    let entered;
    const started = new Promise(resolve => { entered = resolve; });
    port.before = async (_call, _port, signal) => { entered(); await waitForAbort(signal); };
    const pending = session.readSnapshot(abort.signal);
    await started;
    if (close) session.close(); else abort.abort();
    await assert.rejects(pending, errorCode('ABORTED'));
    assert.equal(session.state, close ? 'closed' : 'stale');
    assert.equal(session.currentSnapshot, null);
    assert.equal(port.writes.length, 0);
  }
});

test('concurrent operation rejects BUSY and never overlaps transport requests', async () => {
  const { port, session } = make();
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  port.onQuiesce = async () => { entered(); await gate; };
  const pending = session.readSnapshot();
  await started;
  await assert.rejects(session.readSnapshot(), errorCode('BUSY'));
  release();
  await pending;
  assert.equal(port.maxPending, 1);
});

test('quiesce failure creates an incomplete mutation receipt before any write', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  port.onQuiesce = async () => { throw new Error('cannot drain old responses'); };
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), /cannot drain/);
  assert.deepEqual(session.lastMutation, { attemptedChunks: 0, independentlyVerifiedChunks: 0, complete: false, reason: 'TRANSPORT_FAILURE' });
  assert.equal(session.state, 'stale');
  assert.equal(port.writes.length, 0);
});

test('wrong CID, MID, endpoint type and offline device have no admitted snapshot', async () => {
  for (const options of [{ cid: 13 }, { mid: 5 }, { connectionType: 3 }]) {
    const { port, session } = make(new MemoryPort(options));
    await assert.rejects(session.readSnapshot());
    assert.equal(port.writes.length, 0);
  }
  const { port, session } = make(); port.online = false;
  await assert.rejects(session.readSnapshot(), errorCode('DEVICE_OFFLINE'));
  assert.throws(() => make(new MemoryPort({ descriptor: { vendorId: 0x25a7, productId: 0xfa7b } })), errorCode('MODEL_ENDPOINT'));
});

test('battery status remains raw, invalidates stale configuration, and rejects invalid values', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  const status = await session.readStatus();
  assert.equal(status.batteryPercent, 75);
  assert.equal(status.voltageRaw, 4000);
  assert.equal(session.currentSnapshot, null);
  await assert.rejects(session.applyEdits(snapshot, []), errorCode('STALE_SNAPSHOT'));
  port.after = (call, report) => { if (call.command === 4) { report.data[5] = 101; report.data = checksumReport(report.data); } return report; };
  await assert.rejects(session.readStatus(), errorCode('BATTERY_RANGE'));
});

test('GN/OR package MID set and declared firmware batch stay separate', async () => {
  const port = new MemoryPort({ mid: 5 });
  const session = new ControlhubSession(port, TEEVOLUTION_MODELS.terraGnOrPackage, { experimental: true, declaredBatch: 'batch2' });
  const snapshot = await session.readSnapshot();
  assert.equal(snapshot.identity.mid, 5);
  assert.equal(snapshot.identity.declaredBatch, 'batch2');
  assert.equal(snapshot.identity.firmwareBytes, '0218');
  assert.equal(port.writes.length, 0);
});

test('session limits shortcuts to the desktop-confirmed three-key boundary', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  const edit = { kind: 'shortcut', slot: 0, keys: Array(4).fill({ type: 0, value: 4 }) };
  await assert.rejects(session.applyEdits(snapshot, [edit]), errorCode('DESKTOP_SHORTCUT_LIMIT'));
  assert.equal(port.writes.length, 0);
  const result = await session.applyEdits(snapshot, [{ ...edit, keys: edit.keys.slice(0, 3) }]);
  assert.equal(result.decoded.shortcuts[0].length, 3);
});

test('connection replacement during a read invalidates the operation', async () => {
  const { port, session } = make();
  port.after = (call, report, p) => {
    if (call.command === 8) p.descriptor.connectionKey = 'replacement';
    return report;
  };
  await assert.rejects(session.readSnapshot(), errorCode('CONNECTION_CHANGED'));
  assert.equal(session.currentSnapshot, null);
  assert.equal(port.writes.length, 0);
});

test('late replies after timeout are ignored and undrained ports cannot restart', async () => {
  const { port, session } = make(new MemoryPort(), { timeoutMs: 20 });
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  port.after = async (_call, report) => { await gate; return report; };
  await assert.rejects(session.readSnapshot(), errorCode('TIMEOUT'));
  assert.equal(port.pending, 1);
  await assert.rejects(session.readSnapshot(), /old exchange must settle/);
  assert.equal(session.currentSnapshot, null);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(port.pending, 0);
  assert.equal(session.currentSnapshot, null);
  port.after = null;
  assert.equal((await session.readSnapshot()).image.length, CONFIG_SIZE);
});

test('a failing write status stops even if memory changed before the response', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  port.after = (call, report) => { if (call.command === 7) report.data[1] = 1; return report; };
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), errorCode('DEVICE_STATUS_1'));
  assert.equal(port.image[10], 2);
  assert.equal(session.lastMutation.complete, false);
  assert.equal(session.lastMutation.independentlyVerifiedChunks, 0);
  assert.equal(session.currentSnapshot, null);
});

test('endpoint replacement in the final identity reply cannot publish a snapshot', async () => {
  const { port, session } = make();
  let profiles = 0;
  port.after = (call, report, p) => {
    if (call.command === 14 && ++profiles === 3) p.descriptor.connectionKey = 'replaced-at-final-reply';
    return report;
  };
  await assert.rejects(session.readSnapshot(), errorCode('CONNECTION_CHANGED'));
  assert.equal(session.state, 'stale');
  assert.equal(session.currentSnapshot, null);
  assert.equal(port.writes.length, 0);
});

test('cancellation during final reply decoding cannot reopen a closed session', async () => {
  for (const close of [false, true]) {
    const { port, session } = make();
    const abort = new AbortController();
    let profiles = 0;
    port.after = (call, report) => {
      if (call.command === 14 && ++profiles === 3) {
        const data = report.data;
        Object.defineProperty(report, 'data', { get() {
          if (close) session.close(); else abort.abort();
          return data;
        } });
      }
      return report;
    };
    await assert.rejects(session.readSnapshot(abort.signal), errorCode('ABORTED'));
    assert.equal(session.state, close ? 'closed' : 'stale');
    assert.equal(session.currentSnapshot, null);
    assert.equal(port.pending, 0);
    assert.equal(port.writes.length, 0);
  }
});

test('opaque DPI-lock binding cannot be replaced through an ordinary binding edit', async () => {
  const { port, session } = make();
  port.image.set(checksumBlock([10, 7, 0, 0]), 0x60);
  const snapshot = await session.readSnapshot();
  const before = port.image.slice();
  const calls = port.calls.length;
  await assert.rejects(session.applyEdits(snapshot, [{ kind: 'binding', slot: 0, type: 1, parameter: 1 }]), errorCode('UNKNOWN_BINDING'));
  assert.deepEqual(port.image, before);
  assert.equal(port.calls.length, calls);
  assert.equal(port.writes.length, 0);
});

test('remaining confirmed scalar fields round trip without normalizing other bytes', async () => {
  const { port, session } = make();
  const snapshot = await session.readSnapshot();
  const values = { dpiCount: 8, currentDpi: 7, dpiEffectMode: 2, dpiBrightnessCode: 35,
    dpiSpeedCode: 9, dpiEffectEnabled: 0, sleepCode: 12, angleSnap: 1, ripple: 1,
    performanceEnabled: 1, performanceTimeCode: 10, sensorMode: 1 };
  const before = port.image.slice();
  const result = await session.applyEdits(snapshot, Object.entries(values).map(([name, value]) => scalar(name, value)));
  const changed = new Set(Object.keys(values).flatMap(name => [SCALARS[name].address, SCALARS[name].address + 1]));
  for (const [name, value] of Object.entries(values)) assert.equal(result.decoded.scalars[name], value);
  for (let i = 0; i < CONFIG_SIZE; i++) if (!changed.has(i)) assert.equal(result.image[i], before[i]);
  assert.equal(session.state, 'ready');
  assert.equal(session.currentSnapshot, result);
  assert.equal(session.lastMutation.complete, true);
  assert.equal(port.maxPending, 1);
});

test('original-native input checksum golden vectors include report ID8 separately', () => {
  const memory = Uint8Array.from(golden.responseReadAt0123Length2);
  const version = Uint8Array.from(golden.responseVersion0221);
  assert.equal((8 + memory.reduce((total, byte) => total + byte, 0)) & 255, 0x55);
  assert.equal((8 + version.reduce((total, byte) => total + byte, 0)) & 255, 0x55);
  assert.deepEqual(responseBytes(memoryRequest(8, 0x123, 2), { reportId: 8, data: memory }), memory);
  assert.deepEqual(responseBytes(controlRequest(18), { reportId: 8, data: version }), version);
  assert.deepEqual([...checksumReport(memory)], golden.responseReadAt0123Length2);
  const withoutId = memory.slice(); withoutId[15] = 4;
  assert.throws(() => responseBytes(memoryRequest(8, 0x123, 2), { reportId: 8, data: withoutId }), errorCode('RESPONSE_CHECKSUM'));
});

test('every single-byte damaged native input is rejected, including reserved data and checksum', () => {
  const request = memoryRequest(8, 0x123, 2);
  for (let index = 0; index < 16; index++) {
    const data = Uint8Array.from(golden.responseReadAt0123Length2); data[index] ^= 1;
    assert.throws(() => responseBytes(request, { reportId: 8, data }), index >= 5 ? errorCode('RESPONSE_CHECKSUM') : undefined, `byte ${index}`);
  }
  const accepted = responseBytes(request, { reportId: 8, data: Uint8Array.from(golden.responseReadAt0123Length2) });
  accepted[5] = 255;
  assert.deepEqual(golden.responseReadAt0123Length2.slice(5, 7), [17, 18]);
});

for (const command of [1, 3, 4, 8, 14, 18]) test(`checksum corruption in command${command} cannot publish a snapshot/status`, async () => {
  const { port, session } = make();
  port.after = (call, report) => { if (call.command === command) report.data[15] ^= 1; return report; };
  await assert.rejects(command === 4 ? session.readStatus() : session.readSnapshot(), errorCode('RESPONSE_CHECKSUM'));
  assert.equal(session.currentSnapshot, null); assert.equal(session.state, 'stale'); assert.equal(port.writes.length, 0);
});

test('checksum-damaged write ACK records uncertain mutation and requires fresh injected reads', async () => {
  const { port, session } = make(); const snapshot = await session.readSnapshot();
  port.after = (call, report) => { if (call.command === 7) report.data[15] ^= 1; return report; };
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 2)]), errorCode('RESPONSE_CHECKSUM'));
  assert.equal(port.image[10], 2); assert.equal(port.writes.length, 1);
  assert.equal(session.lastMutation.attemptedChunks, 1); assert.equal(session.lastMutation.independentlyVerifiedChunks, 0);
  assert.equal(session.currentSnapshot, null); assert.equal(session.state, 'stale');
  await assert.rejects(session.applyEdits(snapshot, [scalar('lod', 3)]), errorCode('STALE_SNAPSHOT'));
  assert.equal(port.writes.length, 1); port.after = null;
  assert.equal((await session.readSnapshot()).decoded.scalars.lod, 2);
});
