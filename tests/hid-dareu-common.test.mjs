import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAREU_MOUSE_BUTTON_CODES, decodeDareuCommonAssignment as decode,
  encodeDareuCommonAssignment as encode, previewDareuMouseRemap as remap,
  equalDareuAssignments,
} from '../lib/protocols/dareu-common-codec.ts';
import { DareuCommonButtonSession } from '../lib/protocols/dareu-common-session.ts';
import { DareuCommonMemory, SYNTHETIC_DAREU_IDENTITY } from './helpers/dareu-common-fixture.mjs';

const raw = (id = 1, data = [1, 0, 0, 0, 0]) => ({ FunctionId: id, FunctonData: data });
const isCode = code => error => error?.code === code;
const tick = () => new Promise(resolve => setImmediate(resolve));
function setup(options = {}, memory = new DareuCommonMemory()) {
  const session = new DareuCommonButtonSession(memory.transport, {
    expectedIdentity: SYNTHETIC_DAREU_IDENTITY, keyIds: [1, 2, 3], ...options,
  });
  return { memory, session };
}

for (const [button, code] of Object.entries(DAREU_MOUSE_BUTTON_CODES)) {
  test(`common logical mouse mapping: ${button}`, () => {
    const value = decode(raw(1, [code, 0, 0, 0, 0]));
    assert.deepEqual(value.meaning, { kind: 'mouse-button', button });
    assert.deepEqual(encode(value), raw(1, [code, 0, 0, 0, 0]));
  });
}

for (const id of [3, 4, 6, 12, 31, 208, 255]) {
  test(`opaque logical function ${id} preserves all bytes`, () => {
    const input = raw(id, [0xff, 0, 0x80, 9, 0x5a]);
    const value = decode(input);
    assert.equal(value.meaning.kind, 'opaque');
    assert.deepEqual(encode(value), input);
  });
}

test('disabled records require an all-zero payload', () => {
  assert.equal(decode(raw(0, [0, 0, 0, 0, 0])).meaning.kind, 'disabled');
  assert.equal(decode(raw(0, [0, 0, 0, 0, 1])).meaning.kind, 'opaque');
});

for (const length of [0, 1, 4, 6, 16, 64]) {
  test(`reject logical length ${length}; this is not a HID report assertion`, () => {
    assert.throws(() => decode(raw(1, Array(length).fill(0))), isCode('LOGICAL_LENGTH'));
  });
}

for (const value of [-1, 256, 0.5, NaN, Infinity, '1', null, undefined]) {
  test(`reject invalid logical byte ${String(value)}`, () => {
    assert.throws(() => decode(raw(1, [1, 0, value, 0, 0])), isCode('LOGICAL_BYTE'));
  });
}

test('reject sparse and inherited byte arrays', () => {
  const sparse = [1, 0, , 0, 0];
  assert.throws(() => decode(raw(1, sparse)), isCode('LOGICAL_BYTE'));
  Object.setPrototypeOf(sparse, Object.assign(Object.create(Array.prototype), { 2: 0 }));
  assert.throws(() => decode(raw(1, sparse)), isCode('LOGICAL_BYTE'));
});

test('reject missing or inherited API record fields', () => {
  for (const value of [null, undefined, 1, {}, Object.create(raw()), raw(256), raw(-1), raw('1')]) {
    assert.throws(() => decode(value), error => ['LOGICAL_RECORD', 'LOGICAL_BYTE'].includes(error.code));
  }
});

test('input and returned arrays cannot mutate decoded state', () => {
  const data = new Uint8Array([1, 0, 0, 0, 0]);
  const value = decode(raw(1, data));
  data[0] = 5;
  assert.equal(value.data[0], 1);
  assert.throws(() => { value.data[0] = 4; }, TypeError);
  assert.throws(() => { value.meaning.button = 'forward'; }, TypeError);
});

test('volatile getters are read once per logical scalar', () => {
  let ids = 0;
  const input = { get FunctionId() { return ++ids === 1 ? 1 : 999; }, FunctonData: [1, 0, 0, 0, 0] };
  const result = decode(input);
  assert.equal(ids, 1);
  assert.equal(result.functionId, 1);
});

test('pure remap changes exactly one known byte', () => {
  const baseline = decode(raw());
  const after = remap(baseline, 'forward');
  assert.deepEqual(after.data, [5, 0, 0, 0, 0]);
  assert.deepEqual(baseline.data, [1, 0, 0, 0, 0]);
  assert.equal(after.functionId, baseline.functionId);
  assert.equal(equalDareuAssignments(baseline, after), false);
  assert.equal(equalDareuAssignments(baseline, remap(baseline, 'left')), true);
});

for (const button of ['constructor', '__proto__', 'toString', 'unknown', 1]) {
  test(`reject non-owned button name ${String(button)}`, () => {
    assert.throws(() => remap(decode(raw()), button), isCode('BUTTON'));
  });
}

test('opaque, disabled and noncanonical mouse records cannot be changed', () => {
  for (const value of [raw(208), raw(0, [0, 0, 0, 0, 0]), raw(1, [1, 0, 0, 0, 9]), raw(1, [6, 0, 0, 0, 0])]) {
    assert.throws(() => remap(decode(value), 'right'), isCode('OPAQUE_BASELINE'));
  }
});

test('wheel direction conflict remains opaque and uneditable', () => {
  const value = decode(raw(4, [255, 0, 0, 0, 0]));
  assert.equal(value.meaning.kind, 'opaque');
  assert.throws(() => remap(value, 'left'), isCode('OPAQUE_BASELINE'));
});

test('refresh reads the complete explicit table twice, with identity/profile brackets', async () => {
  const { memory, session } = setup();
  const snapshot = await session.refresh();
  assert.equal(snapshot.scope, 'synthetic-common-button-table');
  assert.equal(snapshot.rows.length, 6);
  assert.equal(memory.trace.length, 20);
  assert.equal(memory.trace.filter(q => q.operation === 'identity').length, 4);
  assert.equal(memory.trace.filter(q => q.operation === 'active-profile').length, 4);
  assert.equal(memory.trace.filter(q => q.operation === 'button-assignment').length, 12);
  assert.equal(snapshot.rows[1].assignment.meaning.kind, 'opaque');
  assert.deepEqual(snapshot.rows[1].assignment.data, [0xa1, 1, 1, 0xb2, 0xc3]);
  assert.equal(session.status.state, 'ready');
  session.close();
});

test('snapshot, identity, rows and assignments are frozen', async () => {
  const { session } = setup();
  const snapshot = await session.refresh();
  for (const value of [snapshot, snapshot.identity, snapshot.rows, snapshot.rows[0], snapshot.rows[0].assignment]) {
    assert.ok(Object.isFrozen(value));
  }
  assert.throws(() => { snapshot.rows[0].assignment.data[0] = 4; }, TypeError);
  session.close();
});

test('fresh comparison supersedes old snapshots without skipping independent reads', async () => {
  const { memory, session } = setup();
  const first = await session.refresh();
  const second = await session.verifyUnchanged(first);
  assert.equal(memory.trace.length, 40);
  assert.ok(second.revision > first.revision);
  await assert.rejects(session.verifyUnchanged(first), isCode('SNAPSHOT'));
  assert.equal(memory.trace.length, 40);
  session.close();
});

test('forged and cross-instance snapshots are rejected without reads', async () => {
  const a = setup();
  const b = setup();
  const first = await a.session.refresh();
  await b.session.refresh();
  await assert.rejects(b.session.verifyUnchanged(first), isCode('SNAPSHOT'));
  await assert.rejects(a.session.verifyUnchanged({ ...first }), isCode('SNAPSHOT'));
  assert.equal(a.memory.trace.length, 20);
  assert.equal(b.memory.trace.length, 20);
  a.session.close(); b.session.close();
});

test('transport binding is exclusive and cannot be recycled after close', () => {
  const { memory, session } = setup();
  assert.throws(() => setup({}, memory), isCode('TRANSPORT_BOUND'));
  session.close();
  assert.throws(() => setup({}, memory), isCode('TRANSPORT_BOUND'));
});

for (const time of [101, -1]) {
  test(`host freshness rejects expired or backwards clock ${time}`, async () => {
    let now = 0;
    const { memory, session } = setup({ now: () => now, maxAgeMs: 100 });
    const snapshot = await session.refresh();
    now = time;
    await assert.rejects(session.verifyUnchanged(snapshot), isCode('STALE'));
    assert.equal(memory.trace.length, 20);
    assert.equal(session.status.state, 'idle');
    session.close();
  });
}

test('external unknown-byte change invalidates the entire logical table', async () => {
  const { memory, session } = setup();
  const first = await session.refresh();
  memory.setRaw(1, 3, 1, raw(208, [0xa1, 3, 1, 0xb2, 0xc4]));
  await assert.rejects(session.verifyUnchanged(first), isCode('STALE'));
  assert.equal(memory.trace.length, 40);
  assert.equal(session.status.state, 'idle');
  const second = await session.refresh();
  assert.equal(second.rows.at(-1).assignment.data[4], 0xc4);
  session.close();
});

test('profile changes across stable captures are detected', async () => {
  const { memory, session } = setup();
  const first = await session.refresh();
  memory.profileId = 2;
  await assert.rejects(session.verifyUnchanged(first), isCode('STALE'));
  session.close();
});

test('profile changes within one bracket reject the capture', async () => {
  const { memory, session } = setup();
  memory.before = (_, count) => { if (count === 9) memory.profileId = 2; };
  await assert.rejects(session.refresh(), isCode('UNSTABLE'));
  assert.equal(session.status.state, 'idle');
  session.close();
});

test('table changes between the two rounds reject the capture', async () => {
  const { memory, session } = setup();
  memory.before = (_, count) => { if (count === 11) memory.setRaw(1, 1, 0, raw(1, [5, 0, 0, 0, 0])); };
  await assert.rejects(session.refresh(), isCode('UNSTABLE'));
  session.close();
});

for (const [field, value] of Object.entries({ deviceType: 1, fwType: 2, pid: 0xeeef, firmware: 0x1235,
  targetId: 1, wirelessFlag: 1, connectionEpoch: 'synthetic-epoch-2' })) {
  test(`pinned synthetic identity rejects changed ${field}`, async () => {
    const { memory, session } = setup();
    memory.identity[field] = value;
    await assert.rejects(session.refresh(), isCode('IDENTITY'));
    assert.equal(session.status.state, 'closed');
  });
}

for (const [name, mutate] of [
  ['wrong tag', reply => { reply.syntheticTag = {}; }],
  ['ACK', reply => { reply.kind = 'ack'; }],
  ['request echo', reply => { reply.kind = 'request-echo'; }],
  ['wrong operation', reply => { reply.operation = 'active-profile'; }],
  ['wrong profile', reply => { reply.profileId = 2; }],
  ['wrong key', reply => { reply.keyId = 9; }],
  ['wrong layer', reply => { reply.layer = 1; }],
]) {
  test(`synthetic correlation rejects ${name}`, async () => {
    const { memory, session } = setup();
    memory.after = (reply, request) => { if (request.operation === 'button-assignment' && request.layer === 0) mutate(reply); };
    await assert.rejects(session.refresh(), isCode('SYNTHETIC_CORRELATION'));
    assert.equal(session.status.state, 'closed');
  });
}

test('a previously returned GET envelope cannot satisfy a later request', async () => {
  const { memory, session } = setup();
  let old;
  memory.after = reply => { if (!old) { old = reply; return reply; } return old; };
  await assert.rejects(session.refresh(), isCode('SYNTHETIC_CORRELATION'));
});

test('truncated logical data is rejected during capture', async () => {
  const { memory, session } = setup();
  memory.setRaw(1, 2, 0, raw(1, [1, 0, 0, 0]));
  await assert.rejects(session.refresh(), isCode('LOGICAL_LENGTH'));
  assert.equal(session.status.state, 'closed');
});

test('missing logical result is not replaced by defaults', async () => {
  const { memory, session } = setup();
  memory.rows.delete('1:2:0');
  await assert.rejects(session.refresh(), isCode('LOGICAL_RECORD'));
});

test('invalid active profile is rejected', async () => {
  const { memory, session } = setup();
  memory.profileId = 0;
  await assert.rejects(session.refresh(), isCode('PROFILE'));
});

test('transport failure closes the session without publishing a table', async () => {
  const { memory, session } = setup();
  memory.before = (_, count) => { if (count === 5) throw Error('Synthetic disconnected'); };
  await assert.rejects(session.refresh(), /Synthetic disconnected/);
  assert.equal(session.status.state, 'closed');
  assert.equal(session.status.pendingReads, 0);
});

test('concurrent requests are rejected while a read is outstanding', async () => {
  const { memory, session } = setup();
  const gate = memory.pauseNext();
  const first = session.refresh();
  await gate.paused;
  await assert.rejects(session.refresh(), isCode('BUSY'));
  assert.equal(memory.trace.length, 1);
  assert.equal(session.status.pendingReads, 1);
  gate.release();
  await first;
  session.close();
});

test('close cancels publication while the unresolved transport stays bound', async () => {
  const { memory, session } = setup();
  const gate = memory.pauseNext();
  const pending = session.refresh();
  await gate.paused;
  session.close();
  await assert.rejects(pending, isCode('CLOSED'));
  assert.equal(session.status.pendingReads, 1);
  assert.throws(() => setup({}, memory), isCode('TRANSPORT_BOUND'));
  gate.release();
  await tick();
  assert.equal(session.status.pendingReads, 0);
  assert.equal(memory.trace.length, 1);
  assert.equal(session.status.state, 'closed');
});

test('timeout closes the epoch and ignores the late response', async () => {
  const { memory, session } = setup({ timeoutMs: 15 });
  const gate = memory.pauseNext();
  const pending = session.refresh();
  await gate.paused;
  await assert.rejects(pending, isCode('TIMEOUT'));
  assert.equal(session.status.pendingReads, 1);
  await assert.rejects(session.refresh(), isCode('CLOSED'));
  assert.throws(() => setup({}, memory), isCode('TRANSPORT_BOUND'));
  gate.release();
  await tick();
  assert.equal(session.status.pendingReads, 0);
  assert.equal(memory.trace.length, 1);
});

test('close during the final identity result prevents publication', async () => {
  const { memory, session } = setup();
  memory.after = (_, __, count) => { if (count === 20) session.close(); };
  await assert.rejects(session.refresh(), isCode('CLOSED'));
  assert.equal(session.status.state, 'closed');
});

test('close inside the final host-clock callback prevents publication', async () => {
  let session;
  ({ session } = setup({ now: () => { session.close(); return 0; } }));
  await assert.rejects(session.refresh(), isCode('CLOSED'));
  assert.equal(session.status.state, 'closed');
});

test('invalid host clock cannot publish a ready table', async () => {
  const { session } = setup({ now: () => NaN });
  await assert.rejects(session.refresh(), isCode('CLOCK'));
  assert.equal(session.status.state, 'closed');
});

test('memory preview performs complete fresh GETs and never changes stored data', async () => {
  const { memory, session } = setup();
  const snapshot = await session.refresh();
  const oldRows = structuredClone([...memory.rows]);
  const preview = await session.previewMouseRemap(snapshot, 1, 0, 'forward');
  assert.equal(preview.kind, 'pure-memory-preview');
  assert.equal(preview.writes, 0);
  assert.deepEqual(preview.after.data, [5, 0, 0, 0, 0]);
  assert.equal(preview.snapshot.rows[0].assignment.data[0], 1);
  assert.deepEqual([...memory.rows], oldRows);
  assert.equal(memory.trace.length, 40);
  assert.ok(memory.trace.every(row => ['identity', 'active-profile', 'button-assignment'].includes(row.operation)));
  session.close();
});

test('no-op previews still read the full logical table independently', async () => {
  const { memory, session } = setup();
  const snapshot = await session.refresh();
  const result = await session.previewMouseRemap(snapshot, 1, 0, 'left');
  assert.deepEqual(result.before, result.after);
  assert.equal(memory.trace.length, 40);
  session.close();
});

test('preview rejects external change in an unrelated configured row', async () => {
  const { memory, session } = setup();
  const snapshot = await session.refresh();
  memory.setRaw(1, 3, 1, raw(208, [0xa1, 3, 1, 0xb2, 0xc4]));
  await assert.rejects(session.previewMouseRemap(snapshot, 1, 0, 'forward'), isCode('STALE'));
  assert.deepEqual(memory.getRaw(1, 1, 0), raw());
  session.close();
});

test('invalid or opaque preview targets cause no extra reads', async () => {
  const { memory, session } = setup();
  const snapshot = await session.refresh();
  await assert.rejects(session.previewMouseRemap(snapshot, 19, 0, 'forward'), isCode('KEY'));
  await assert.rejects(session.previewMouseRemap(snapshot, 1, 2, 'forward'), isCode('KEY'));
  await assert.rejects(session.previewMouseRemap(snapshot, 1, 1, 'forward'), isCode('OPAQUE_BASELINE'));
  await assert.rejects(session.previewMouseRemap(snapshot, 1, 0, 'constructor'), isCode('BUTTON'));
  assert.equal(memory.trace.length, 20);
  session.close();
});

test('all write requests are denied locally without an ACK or SET path', async () => {
  const { memory, session } = setup();
  const snapshot = await session.refresh();
  await assert.rejects(session.write(snapshot, 1, 0, 'forward'), isCode('READ_ONLY'));
  assert.equal(memory.trace.length, 20);
  assert.equal(session.status.state, 'ready');
  session.close();
  await assert.rejects(session.write(), isCode('READ_ONLY'));
});

test('non-synthetic transports cannot be admitted', () => {
  assert.throws(() => new DareuCommonButtonSession({ scope: 'hardware', exchange() {} }, {
    expectedIdentity: SYNTHETIC_DAREU_IDENTITY, keyIds: [1],
  }), isCode('SYNTHETIC_ONLY'));
});

for (const keys of [[], [0], [20], [1, 1], [1, , 3]]) {
  test(`reject invalid explicit key list ${JSON.stringify(keys)}`, () => {
    assert.throws(() => setup({ keyIds: keys }), isCode('KEYS'));
  });
}

for (const options of [{ timeoutMs: 0 }, { timeoutMs: Infinity }, { maxAgeMs: -1 }]) {
  test(`reject invalid host timing ${JSON.stringify(options)}`, () => {
    assert.throws(() => setup(options), isCode('HOST_TIMING'));
  });
}
