import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  decodeMm710Dpi, decodeMm710Snapshot, encodeMm710Axis, mm710Prelude,
  mm710Read, mm710Reply, planMm710Edit, sameMm710Frames,
} from '../lib/protocols/coolermaster-mm710-codec.ts';
import {
  ExperimentalMm710Session, Mm710ConflictError, Mm710WriteUncertainError,
} from '../lib/protocols/coolermaster-mm710-session.ts';
import { CoolerMasterMm710MemoryDevice as Device, MM710_SYNTHETIC_STAGES } from './helpers/coolermaster-mm710-memory.mjs';

const vectors = JSON.parse(readFileSync(new URL('./fixtures/coolermaster-mm710-native-vectors.json', import.meta.url), 'utf8'));
const yes = { confirm: true };
const sessions = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hex = bytes => Buffer.from(bytes).toString('hex');
const plainStages = dpi => dpi.stages.map(({ index, enabled, x, y }) => ({ index, enabled, x, y }));
const clone = value => structuredClone(value);
function session(device, timeout) {
  const result = new ExperimentalMm710Session(device, timeout);
  sessions.push(result);
  return result;
}
async function connected(device = new Device(), timeout) {
  const s = session(device, timeout);
  return { d: device, s, state: await s.read() };
}
function predictedFrames(frames, writes) {
  const result = clone(frames);
  for (const { block, request } of writes) {
    result[block] = request.slice();
    result[block][0] = 0x52;
  }
  return result;
}
function changedOffsets(a, b) {
  return Array.from(a.keys()).filter(index => a[index] !== b[index]);
}
after(() => { for (const s of sessions) s.close(); });

test('static-derived vectors are explicitly synthetic', () => {
  assert.equal(vectors.hardwareCapture, false);
  assert.equal(vectors.vendorCodeExecuted, false);
  assert.equal(hex(mm710Prelude()), '4180' + '00'.repeat(62));
});
for (const [block, prefix] of Object.entries(vectors.reads)) {
  test(`codec ${block}: exact request and complete offset-view reply`, () => {
    const request = mm710Read(block);
    assert.equal(hex(request), prefix + '00'.repeat(62));
    const container = new Uint8Array(80);
    container.set(new Device().frames()[block], 7);
    const reply = mm710Reply(new DataView(container.buffer, 7, 64), block);
    assert.deepEqual(reply, container.slice(7, 71));
    reply[10] ^= 255;
    assert.notEqual(reply[10], container[17]);
    for (const length of [0, 1, 2, 4, 31, 63, 65]) {
      const short = new Uint8Array(length); short.set(request.subarray(0, Math.min(length, 2)));
      assert.throws(() => mm710Reply(short, block), /Incomplete/);
    }
    const wrong = request.slice(); wrong[0] = 0x51;
    assert.throws(() => mm710Reply(wrong, block), /mismatched/);
  });
}
for (const vector of vectors.axisVectors) {
  test(`codec DPI ${vector.dpi}: exact axis encoding`, () => {
    assert.deepEqual(encodeMm710Axis(vector.dpi), { code: vector.code, doubled: vector.doubled });
  });
}
test('codec rejects rounding, overflow and non-numeric DPI inputs', () => {
  for (const value of [0, 100, 199, 201, 16001, 16100, 32001, 64000, NaN, Infinity, -1, 200.5, '800']) {
    assert.throws(() => encodeMm710Axis(value));
  }
});
test('codec matches the saved seven-stage native-derived literal', () => {
  const frames = new Device().frames();
  frames.performance = mm710Read('performance');
  frames.order = mm710Read('order');
  frames.performance[5] = 7;
  frames.performance.fill(7, 6, 20);
  frames.performance.set([2, 10, 16], 28);
  frames.order.set([0, 1, 2, 3, 4, 5, 6], 4);
  const edit = { kind: 'dpi', activeStage: 2, stages: vectors.sevenStageSet.dpi.map((dpi, index) => ({ index, x: dpi, y: dpi })) };
  const plan = planMm710Edit(frames, edit);
  assert.equal(plan.writes.length, 1);
  assert.equal(hex(plan.writes[0].request), vectors.sevenStageSet.hex);
});
test('codec decodes independent axes and retains all disabled stages', () => {
  const state = decodeMm710Snapshot(new Device().frames());
  assert.deepEqual(plainStages(state.dpi), MM710_SYNTHETIC_STAGES);
  assert.equal(state.dpi.activeStage, 2);
  assert.equal(state.dpi.enabledCount, 4);
});
test('codec covers every representable DPI input on each axis', () => {
  const frames = new Device().frames();
  let count = 0;
  for (let dpi = 200; dpi <= 32000; dpi += dpi < 16000 ? 100 : 200) {
    for (const axis of ['x', 'y']) {
      const plan = planMm710Edit(frames, { kind: 'dpi', stages: [{ index: 0, [axis]: dpi }] });
      const state = decodeMm710Snapshot(predictedFrames(frames, plan.writes));
      assert.equal(state.dpi.stages[0][axis], dpi);
      assert.equal(state.dpi.stages[0][axis === 'x' ? 'y' : 'x'], axis === 'x' ? 500 : 400);
      count++;
    }
  }
  assert.equal(count, 478);
});
test('codec covers all 127 nonempty enabled masks without losing stage identity', () => {
  const frames = new Device().frames();
  const original = clone(frames);
  for (let mask = 1; mask < 128; mask++) {
    const stages = Array.from({ length: 7 }, (_, index) => ({ index, enabled: Boolean(mask & (1 << index)) }));
    const activeStage = stages.find(stage => stage.enabled).index;
    const plan = planMm710Edit(frames, { kind: 'dpi', stages, activeStage });
    const state = decodeMm710Snapshot(predictedFrames(frames, plan.writes));
    assert.deepEqual(state.dpi.order, [...stages.filter(s => s.enabled), ...stages.filter(s => !s.enabled)].map(s => s.index));
    assert.deepEqual(plainStages(state.dpi), MM710_SYNTHETIC_STAGES.map((s, index) => ({ ...s, enabled: stages[index].enabled })));
    assert.equal(state.dpi.activeStage, activeStage);
  }
  assert.deepEqual(frames, original);
});
function* permutations(values) {
  if (!values.length) { yield []; return; }
  for (let i = 0; i < values.length; i++) {
    for (const rest of permutations(values.filter((_, index) => index !== i))) yield [values[i], ...rest];
  }
}
test('codec covers all 5040 stage permutations and keeps an unchanged order', () => {
  const seed = new Device().frames();
  const raw = decodeMm710Snapshot(seed).dpi.stages;
  let count = 0;
  for (const order of permutations([0, 1, 2, 3, 4, 5, 6])) {
    const frames = clone(seed);
    frames.order.set(order, 4);
    frames.performance[5] = 7;
    frames.performance[4] = order.indexOf(2);
    order.forEach((id, packed) => {
      frames.performance[6 + packed] = raw[id].rawY;
      frames.performance[13 + packed] = raw[id].rawX;
      frames.performance[20 + packed] = raw[id].rawScale;
    });
    const plan = planMm710Edit(frames, { kind: 'dpi', stages: [{ index: 5, y: 200 }] });
    assert.deepEqual(plan.writes.map(w => w.block), ['performance']);
    const state = decodeMm710Snapshot(predictedFrames(frames, plan.writes));
    assert.deepEqual(state.dpi.order, order);
    assert.equal(state.dpi.activeStage, 2);
    assert.deepEqual(state.dpi.stages.map(s => [s.x, s.y]), MM710_SYNTHETIC_STAGES.map(s => [s.x, s.index === 5 ? 200 : s.y]));
    count++;
  }
  assert.equal(count, 5040);
});
test('codec active selection changes only the opcode and packed index', () => {
  const frames = new Device().frames();
  const [{ request }] = planMm710Edit(frames, { kind: 'dpi', activeStage: 6 }).writes;
  assert.deepEqual(changedOffsets(frames.performance, request), [0, 4]);
  assert.equal(request[4], 3);
});
test('codec retains unknown disabled scale, angle, flags, zero thresholds and tails', () => {
  const frames = new Device().frames();
  frames.performance[26] = 0xa2;
  const before = clone(frames);
  const plan = planMm710Edit(frames, { kind: 'dpi', stages: [{ index: 3, enabled: true }, { index: 6, enabled: false }] });
  assert.deepEqual(plan.writes.map(w => w.block), ['order', 'performance']);
  const result = predictedFrames(frames, plan.writes);
  const state = decodeMm710Snapshot(result);
  assert.equal(state.dpi.stages[5].rawScale, 0xa2);
  assert.deepEqual(result.performance.slice(27), before.performance.slice(27));
  assert.deepEqual(result.performance.slice(2, 4), before.performance.slice(2, 4));
  assert.deepEqual(result.order.slice(11), before.order.slice(11));
  assert.deepEqual(frames, before);
});
test('codec refuses unknown scale edits but permits repairing a known-scale disabled stage', () => {
  const frames = new Device().frames();
  frames.performance[24] = 0xa2;
  assert.throws(() => planMm710Edit(frames, { kind: 'dpi', stages: [{ index: 1, x: 800 }] }), /Unknown scale/);
  frames.performance[24] = 0;
  frames.performance[10] = 0;
  frames.performance[17] = 0;
  const plan = planMm710Edit(frames, { kind: 'dpi', stages: [{ index: 1, x: 400, y: 500, enabled: true }], activeStage: 1 });
  const state = decodeMm710Snapshot(predictedFrames(frames, plan.writes));
  assert.equal(state.dpi.activeStage, 1);
  assert.equal(state.dpi.stages[1].canonical, true);
});
test('codec legacy sentinel is diagnostic and never silently converted', () => {
  const frames = new Device().frames();
  frames.order.fill(255, 4, 11);
  const state = decodeMm710Snapshot(frames);
  assert.equal(state.dpi.legacyOrder, true);
  assert.equal(state.dpi.enabledCount, 7);
  assert.deepEqual(state.dpi.order, [0, 1, 2, 3, 4, 5, 6]);
  assert.throws(() => planMm710Edit(frames, { kind: 'dpi', activeStage: 0 }), /Legacy/);
  assert.equal(planMm710Edit(frames, { kind: 'polling', hz: 500 }).writes.length, 1);
});
for (const corrupt of ['duplicate', 'out-of-range', 'zero-count', 'excess-count', 'disabled-active']) {
  test(`codec malformed DPI ${corrupt} stays unavailable without losing opaque frames`, () => {
    const frames = new Device().frames();
    if (corrupt === 'duplicate') frames.order[5] = frames.order[4];
    if (corrupt === 'out-of-range') frames.order[7] = 255;
    if (corrupt === 'zero-count') frames.performance[5] = 0;
    if (corrupt === 'excess-count') frames.performance[5] = 8;
    if (corrupt === 'disabled-active') frames.performance[4] = 4;
    const state = decodeMm710Snapshot(frames);
    assert.equal(state.dpi, null);
    assert.ok(state.dpiIssue);
    assert.deepEqual(state.frames, frames);
    assert.throws(() => planMm710Edit(frames, { kind: 'dpi', activeStage: 0 }));
    assert.equal(planMm710Edit(frames, { kind: 'polling', hz: 500 }).writes[0].block, 'polling');
  });
}
for (const { hz, code } of vectors.pollingVectors) {
  test(`codec ${hz} Hz preserves the polling block`, () => {
    const frames = new Device().frames();
    frames.polling[4] = 255;
    const [step] = planMm710Edit(frames, { kind: 'polling', hz }).writes;
    assert.equal(step.request[4], code);
    assert.deepEqual(changedOffsets(frames.polling, step.request), [0, 4]);
  });
}
test('codec invalid edits fail before producing any partial plan', () => {
  const frames = new Device().frames();
  const before = clone(frames);
  for (const edit of [
    { kind: 'dpi', activeStage: 1 }, { kind: 'dpi', activeStage: 7 },
    { kind: 'dpi', stages: [{ index: 2, enabled: false }] },
    { kind: 'dpi', stages: [{ index: 0, enabled: 1 }] },
    { kind: 'dpi', stages: [{ index: 0 }, { index: 0 }] },
    { kind: 'dpi', stages: [{ index: -1, x: 800 }] },
    { kind: 'dpi', stages: [{ index: 0, z: 100 }] },
    { kind: 'dpi', stages: 'all' }, { kind: 'dpi', hostPointerSpeed: 7 },
    { kind: 'profile', profile: 5 }, { kind: 'profile', profile: '1' },
    { kind: 'polling', hz: 2000 }, { kind: 'polling', hz: NaN },
    { kind: 'button-response', code: 0 }, { kind: 'button-response', code: 9 },
    { kind: 'save' }, null,
  ]) assert.throws(() => planMm710Edit(frames, edit));
  assert.deepEqual(frames, before);
});

test('synthetic read uses two complete bracketed reads and isolates returned state', async () => {
  const { d, s, state } = await connected();
  assert.equal(d.sends.length, 13);
  assert.equal(d.sends.filter(q => q[0] === 0x52 && q[1] === 0).length, 4);
  assert.equal(d.maxPending, 1);
  assert.deepEqual(plainStages(state.dpi), MM710_SYNTHETIC_STAGES);
  state.frames.performance.fill(0);
  state.dpi.stages[0].x = 9999;
  assert.equal(s.snapshot.dpi.stages[0].x, 400);
  assert.equal(sameMm710Frames(s.snapshot.frames, d.frames()), true);
});
test('synthetic writes require explicit confirmation, a read and valid input before I/O', async () => {
  const d = new Device(); const s = session(d);
  await assert.rejects(s.edit({ kind: 'polling', hz: 500 }, yes), /complete read/);
  assert.equal(d.sends.length, 0);
  await s.read(); const count = d.sends.length;
  await assert.rejects(s.edit({ kind: 'polling', hz: 500 }), /confirmation/);
  await assert.rejects(s.edit({ kind: 'dpi', stages: [{ index: 0, x: 16100 }] }, yes), /grid/);
  assert.equal(d.sends.length, count);
  assert.ok(s.snapshot);
});
for (const { hz } of vectors.pollingVectors) {
  test(`synthetic ${hz} Hz requires fresh GET and preserves all profile banks`, async () => {
    const { d, s } = await connected(); const before = clone(d.banks);
    const result = await s.edit({ kind: 'polling', hz }, yes);
    assert.equal(result.pollingHz, hz);
    assert.equal(d.writes().length, hz === 1000 ? 0 : 1);
    assert.deepEqual(d.banks.slice(1), before.slice(1));
    for (const key of ['performance', 'order', 'buttons']) assert.deepEqual(d.banks[0][key], before[0][key]);
    assert.deepEqual(result.frames, d.frames());
    if (hz !== 1000) {
      const lastSet = d.sends.findLastIndex(q => q[0] === 0x51);
      assert.ok(d.sends.slice(lastSet + 1).some(q => q[0] === 0x52 && q[1] === 0xf0));
    }
  });
}
test('synthetic disabled-axis edit and active selection retain every other field', async () => {
  const { d, s } = await connected(); const before = d.frames();
  const result = await s.edit({ kind: 'dpi', stages: [{ index: 1, x: 16200, y: 32000 }] }, yes);
  assert.equal(result.dpi.stages[1].enabled, false);
  assert.deepEqual([result.dpi.stages[1].x, result.dpi.stages[1].y], [16200, 32000]);
  assert.equal(result.dpi.activeStage, 2);
  assert.deepEqual(result.frames.performance.slice(27), before.performance.slice(27));
  assert.deepEqual(result.frames.order, before.order);
  const active = await s.edit({ kind: 'dpi', activeStage: 6 }, yes);
  assert.equal(active.dpi.activeStage, 6);
  assert.equal(d.writes().length, 2);
});
test('synthetic enable changes use the native order/performance pair with intermediate GET', async () => {
  const { d, s } = await connected();
  const result = await s.edit({ kind: 'dpi', stages: [{ index: 1, enabled: true }, { index: 6, enabled: false }] }, yes);
  assert.deepEqual(d.writes().map(q => q[1]), [0x9b, 0x40]);
  const setIndices = d.sends.map((q, i) => q[0] === 0x51 ? i : -1).filter(i => i >= 0);
  assert.ok(d.sends.slice(setIndices[0] + 1, setIndices[1]).some(q => q[0] === 0x52 && q[1] === 0x9b));
  assert.deepEqual(result.dpi.order, [0, 1, 2, 4, 3, 5, 6]);
  assert.equal(result.dpi.activeStage, 2);
  assert.equal(d.maxPending, 1);
});
for (let code = 1; code <= 8; code++) {
  test(`synthetic button raw code ${code} preserves R[12] and unknown bytes`, async () => {
    const { d, s } = await connected(); const before = d.frames();
    const result = await s.edit({ kind: 'button-response', code }, yes);
    assert.equal(result.buttonResponseCode, code);
    assert.equal(result.frames.buttons[12], before.buttons[12]);
    assert.deepEqual(changedOffsets(before.buttons, result.frames.buttons), code === 3 ? [] : [16]);
  });
}
for (let profile = 0; profile < 5; profile++) {
  test(`synthetic profile ${profile} is read independently after selection`, async () => {
    const { d, s } = await connected(); const before = clone(d.banks);
    const result = await s.edit({ kind: 'profile', profile }, yes);
    assert.equal(result.profile, profile);
    assert.deepEqual(result.frames, d.frames());
    assert.deepEqual(d.banks, before);
    assert.equal(d.writes().length, profile === 0 ? 0 : 1);
  });
}
test('synthetic edit after profile switch affects only the selected bank', async () => {
  const { d, s } = await connected(); const before = clone(d.banks);
  await s.edit({ kind: 'profile', profile: 3 }, yes);
  const result = await s.edit({ kind: 'dpi', stages: [{ index: 0, y: 2200 }] }, yes);
  assert.equal(result.profile, 3);
  assert.equal(result.dpi.stages[0].y, 2200);
  for (const id of [0, 1, 2, 4]) assert.deepEqual(d.banks[id], before[id]);
});
for (const field of ['hidden', 'disabled', 'profile']) {
  test(`synthetic precommit conflict on ${field} sends no SET`, async () => {
    const { d, s } = await connected();
    if (field === 'hidden') d.banks[0].buttons[61] ^= 1;
    if (field === 'disabled') d.banks[0].performance[19] ^= 1;
    if (field === 'profile') d.profile = 4;
    await assert.rejects(s.edit({ kind: 'polling', hz: 500 }, yes), Mm710ConflictError);
    assert.equal(d.writes().length, 0);
    assert.equal(s.snapshot, null);
    assert.equal(s.closed, false);
    await s.read();
    assert.ok(s.snapshot);
  });
}
for (const [block, prefix] of Object.entries(vectors.reads)) {
  test(`synthetic short ${block} GET closes the experimental transport`, async () => {
    const d = new Device(); const s = session(d);
    d.transformReply = (q, r) => q[0] === 0x52 && q[1] === parseInt(prefix.slice(2), 16) ? r.slice(0, 63) : r;
    await assert.rejects(s.read(), /Incomplete/);
    assert.equal(s.snapshot, null);
    assert.equal(s.closed, true);
    assert.equal(d.writes().length, 0);
  });
}
for (const kind of ['polling', 'buttons', 'profile']) {
  test(`synthetic ignored ${kind} SET plus echoed request never confirms success`, async () => {
    const { d, s } = await connected(); d.ignoreWrites = true;
    d.transformReply = (q, r) => q[0] === 0x51 ? q : r;
    const edit = kind === 'polling' ? { kind, hz: 500 } : kind === 'buttons' ? { kind: 'button-response', code: 7 } : { kind, profile: 2 };
    await assert.rejects(s.edit(edit, yes), error => error instanceof Mm710WriteUncertainError && error.attemptedWrites === 1);
    assert.equal(s.snapshot, null);
    assert.equal(d.writes().length, 1);
    assert.equal(s.closed, true);
    await assert.rejects(s.read(), /closed/);
  });
}
for (const ignored of [0x9b, 0x40]) {
  test(`synthetic ignored paired SET ${ignored.toString(16)} stops without rollback or retry`, async () => {
    const { d, s } = await connected(); d.ignoredBlocks.add(ignored);
    await assert.rejects(s.edit({ kind: 'dpi', stages: [{ index: 1, enabled: true }] }, yes), Mm710WriteUncertainError);
    assert.equal(d.writes().length, ignored === 0x9b ? 1 : 2);
    assert.equal(s.snapshot, null);
    assert.equal(s.closed, true);
  });
}
for (const fault of ['hidden', 'profile', 'bad-ack', 'set-as-get']) {
  test(`synthetic postwrite ${fault} leaves no confirmed cached state`, async () => {
    const { d, s } = await connected();
    d.onWrite = () => {
      if (fault === 'hidden') d.banks[0].performance[61] ^= 1;
      if (fault === 'profile') d.profile = 1;
    };
    d.transformReply = (q, r) => {
      if (fault === 'bad-ack' && q[0] === 0x51) return Uint8Array.of(0x52, q[1]);
      if (fault === 'set-as-get' && d.writes().length && q[0] === 0x52 && q[1] === 0xf0) return d.writes()[0];
      return r;
    };
    await assert.rejects(s.edit({ kind: 'polling', hz: 500 }, yes), Mm710WriteUncertainError);
    assert.equal(d.writes().length, 1);
    assert.equal(s.snapshot, null);
  });
}
test('synthetic profile race immediately before SET is detected', async () => {
  const { d, s } = await connected(); let profileReads = 0;
  d.before = q => { if (q[0] === 0x52 && q[1] === 0 && ++profileReads === 5) d.profile = 1; };
  await assert.rejects(s.edit({ kind: 'polling', hz: 500 }, yes), /Profile changed before/);
  assert.equal(d.writes().length, 0);
  assert.equal(s.snapshot, null);
});
test('synthetic same-profile torn snapshot is rejected without retry', async () => {
  const d = new Device(); const s = session(d); let reads = 0;
  d.before = q => { if (q[0] === 0x52 && q[1] === 0x40 && ++reads === 2) d.banks[0].performance[62] ^= 1; };
  await assert.rejects(s.read(), /between complete reads/);
  assert.equal(s.snapshot, null);
  assert.equal(d.writes().length, 0);
  assert.equal(reads, 2);
});
test('synthetic malformed DPI stays read-only while the independent polling block works', async () => {
  const d = new Device(); d.banks[0].order[5] = d.banks[0].order[4];
  const { s, state } = await connected(d);
  assert.equal(state.dpi, null);
  const before = d.frames();
  const result = await s.edit({ kind: 'polling', hz: 500 }, yes);
  assert.equal(result.pollingHz, 500);
  assert.equal(result.dpi, null);
  assert.deepEqual(result.frames.order, before.order);
});
test('synthetic caller mutation cannot change an in-flight plan', async () => {
  const { d, s } = await connected();
  d.before = () => sleep(1);
  const edit = { kind: 'polling', hz: 500 };
  const pending = s.edit(edit, yes);
  edit.hz = 125;
  assert.equal((await pending).pollingHz, 500);
});
test('synthetic overlapping calls are rejected with only one pending exchange', async () => {
  const d = new Device(); const s = session(d);
  let release; const gate = new Promise(resolve => { release = resolve; });
  d.before = () => gate;
  const first = s.read();
  await assert.rejects(s.read(), /already in progress/);
  release();
  await first;
  assert.equal(d.maxPending, 1);
});
test('synthetic late GET after timeout cannot revive the closed session', async () => {
  const d = new Device(); const s = session(d, 20);
  d.ignoreAbort = true;
  d.before = () => sleep(80);
  await assert.rejects(s.read(), /timeout/);
  await sleep(100);
  assert.equal(s.snapshot, null);
  assert.equal(s.closed, true);
  assert.equal(d.sends.length, 1);
  assert.equal(d.pending, 0);
});
test('synthetic late SET can mutate modeled hardware while the result remains uncertain', async () => {
  const { d, s } = await connected(new Device(), 20);
  d.ignoreAbort = true;
  d.before = q => q[0] === 0x51 ? sleep(80) : undefined;
  await assert.rejects(s.edit({ kind: 'polling', hz: 500 }, yes), Mm710WriteUncertainError);
  await sleep(100);
  assert.equal(d.banks[0].polling[4], 2);
  assert.equal(s.snapshot, null);
  assert.equal(s.closed, true);
  assert.equal(d.writes().length, 1);
});
test('synthetic disconnect cancels a pending operation even when transport ignores abort', async () => {
  const d = new Device(); const s = session(d);
  d.ignoreAbort = true; d.before = () => sleep(60);
  const pending = s.read();
  await sleep(1); s.close();
  await assert.rejects(pending, /closed/);
  await sleep(80);
  assert.equal(s.snapshot, null);
  assert.equal(d.closeCalls, 1);
  assert.equal(d.sends.length, 1);
});
test('synthetic sequence excludes persistence, firmware and host-OS operations', async () => {
  const { d, s } = await connected();
  await s.edit({ kind: 'dpi', stages: [{ index: 0, x: 2200 }] }, yes);
  await s.edit({ kind: 'button-response', code: 8 }, yes);
  await s.edit({ kind: 'profile', profile: 4 }, yes);
  assert.ok(d.sends.every(q => q[0] === 0x41 ? q[1] === 0x80 : [0x51, 0x52].includes(q[0]) && [0, 0x40, 0x9b, 0xf0, 0x10].includes(q[1])));
});

test('regression: an equal DPI edit preserves a readable alternative scale encoding', () => {
  const frames = new Device().frames();
  frames.performance[13] = 3;
  frames.performance[20] = 1;
  assert.equal(decodeMm710Snapshot(frames).dpi.stages[0].x, 800);
  assert.equal(planMm710Edit(frames, { kind: 'dpi', stages: [{ index: 0, x: 800 }] }).writes.length, 0);
});
test('regression: profile-zero GET request echoes cannot confirm ignored selection', async () => {
  const d = new Device(); d.profile = 2; d.profileFrame = mm710Read('profile');
  const { s } = await connected(d);
  d.ignoreWrites = true;
  d.transformReply = (q, r) => d.writes().length && q[0] === 0x52 ? q.slice() : r;
  await assert.rejects(s.edit({ kind: 'profile', profile: 0 }, yes), Mm710WriteUncertainError);
  assert.equal(d.profile, 2);
  assert.equal(s.snapshot, null);
});
test('regression: immediate close prevents a not-yet-dispatched exchange', async () => {
  const d = new Device(); const s = session(d);
  const pending = s.read();
  s.close();
  await assert.rejects(pending, /closed/);
  assert.equal(d.sends.length, 0);
});

test('regression: equal Y DPI preserves its alternative scale encoding', () => {
  const frames = new Device().frames();
  frames.performance[6] = 3;
  frames.performance[20] = 0x10;
  assert.equal(decodeMm710Snapshot(frames).dpi.stages[0].y, 800);
  assert.equal(planMm710Edit(frames, { kind: 'dpi', stages: [{ index: 0, y: 800 }] }).writes.length, 0);
});
test('synthetic profile selection requires an interpretable target bank', async () => {
  const { d, s } = await connected();
  d.banks[3].order[5] = d.banks[3].order[4];
  await assert.rejects(s.edit({ kind: 'profile', profile: 3 }, yes), Mm710WriteUncertainError);
  assert.equal(d.profile, 3);
  assert.equal(s.snapshot, null);
  assert.equal(d.writes().length, 1);
});
test('synthetic close cannot be undone by late read publication across microtask boundaries', async () => {
  for (let depth = 0; depth < 19; depth++) {
    const d = new Device(); const s = session(d); let profileReads = 0;
    d.transformReply = (q, r) => {
      if (q[0] === 0x52 && q[1] === 0 && ++profileReads === 4) {
        const schedule = remaining => queueMicrotask(() => remaining ? schedule(remaining - 1) : s.close());
        schedule(depth);
      }
      return r;
    };
    await s.read().catch(() => {});
    await sleep(0);
    assert.equal(s.closed, true);
    assert.equal(s.snapshot, null, `close depth ${depth}`);
  }
});
test('synthetic close failure is retained without reviving state', async () => {
  const { d, s } = await connected();
  d.close = () => { throw new Error('synthetic close failure'); };
  s.close();
  assert.match(s.closeFailure.message, /synthetic close failure/);
  assert.equal(s.closed, true);
  assert.equal(s.snapshot, null);
});
