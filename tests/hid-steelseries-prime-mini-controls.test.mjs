import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { PrimeMiniDevice } from './helpers/steelseries-prime-mini-device.mjs';

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-mini-codec.ts');
const { createSteelSeriesPrimeMiniSession } = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-mini-session.ts');
const { canDispatchHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const consent = { confirm: true };
const pairs = (...values) => values.map(x => ({ x, y: x }));
const frame = (...values) => { const raw = new Uint8Array(64); raw.set(values); return raw; };
// Literal independent synthetic fixture from original native AA/2A callbacks,
// not a capture and not constructed by the production encoder. Deliberately
// includes unknown actions/parameters, non-default bottom key and wheel data.
const buttonBytes = [1, 0xa1, 0xb2, 0xc3, 0xd4, 0x51, 4, 5, 6, 7, 3, 8, 9, 10, 11, 4, 12, 13, 14, 15, 5, 16, 17, 18, 19, 0x62, 20, 21, 22, 23, 0x33, 24, 25, 26, 27, 0x71, 28, 29, 30, 31];
const tableBytes = () => frame(0xad, 3, 1, 8, 0, 16, 0, 32, 0, 0xef, 0xbe, 0, 0);
function device() { const d = new PrimeMiniDevice(); d.buttons = Uint8Array.from(buttonBytes); d.persisted = d.snapshot(); return d; }
async function withSession(run) {
  const d = device(), s = createSteelSeriesPrimeMiniSession(d, { confirmRead: true, timeoutMs: 100 });
  try { const state = await s.connect(); await run(d, s, state); } finally { await s.disconnect(); }
}
const cycle = [0x90, 0xad, 0xac, 0xac, 0xac, 0xac, 0xac, 0xae, 0xab, 0xaa, 0x90];
function windows(d, start, command) {
  const rows = d.sent.slice(start), set = rows.findIndex(row => row[0] === command), save = rows.findIndex(row => row[0] === 0x11);
  assert.deepEqual(rows.slice(0, set).map(row => row[0]), [...cycle, ...cycle]);
  assert.deepEqual(rows.slice(set + 1, save).map(row => row[0]), [...cycle, ...cycle]);
  assert.deepEqual(rows.slice(save + 1).map(row => row[0]), [...cycle, ...cycle]);
}

test('Prime Mini complete table codec preserves active and newly disabled opaque words', () => {
  assert.deepEqual(codec.primeMiniEditDpiTable(tableBytes(), pairs(50, 18000)), frame(0x2d, 2, 1, 1, 0, 0x68, 1, 32, 0, 0xef, 0xbe, 0, 0));
  assert.deepEqual(codec.primeMiniEditDpiTable(tableBytes(), pairs(100, 200, 300, 400, 500)), frame(0x2d, 5, 1, 2, 0, 4, 0, 6, 0, 8, 0, 10, 0));
  assert.deepEqual(tableBytes(), frame(0xad, 3, 1, 8, 0, 16, 0, 32, 0, 0xef, 0xbe, 0, 0));
});

test('Prime Mini complete table rejects active removal, sparse/nonlinked/invalid targets', () => {
  for (const stages of [[], pairs(400), pairs(1, 800), pairs(400, 18050), pairs(400, 801), pairs(400, NaN), Array(3), [{ x: 400, y: 800 }, { x: 800, y: 800 }], pairs(400, 800, 1600, 3200, 6400, 12800), null]) {
    assert.throws(() => codec.primeMiniEditDpiTable(tableBytes(), stages));
  }
});

test('Prime Mini AA validates exact 40-byte records and opcode-only edit preserves all other bytes', () => {
  const original = frame(0xaa, ...buttonBytes), expected = frame(0x2a, ...buttonBytes); expected[6] = 2;
  assert.deepEqual(codec.primeMiniRead('buttons'), frame(0xaa));
  assert.deepEqual(codec.primeMiniEditButton(original, 2, 'right'), expected);
  const decoded = codec.primeMiniDecodeButtons(original); assert.equal(decoded.records.length, 8);
  decoded.records[0][0] = 99; decoded.frame[1] = 99; assert.equal(original[1], 1);
  for (const mutate of [raw => raw[0] = 0xab, raw => raw[41] = 1]) {
    const bad = original.slice(); mutate(bad); assert.throws(() => codec.primeMiniDecodeButtons(bad));
  }
  assert.throws(() => codec.primeMiniDecodeButtons(original.slice(0, 41)));
  assert.deepEqual(codec.primeMiniValidateRequest(expected), expected);
  codec.primeMiniAcknowledgement(frame(0x2a), expected);
  assert.throws(() => codec.primeMiniAcknowledgement(frame(0x2a, 1), expected));
});

test('Prime Mini buttons reject bottom/wheel, unsupported actions and removal of final left click', () => {
  for (const id of [0, 6, 7, 8, 1.5, NaN]) assert.throws(() => codec.primeMiniEditButton(frame(0xaa, ...buttonBytes), id, 'left'));
  for (const action of ['disable', 'keyboard', 'macro', 'dpi-cycle', 'wheel-up', 'raw:51', '', null]) assert.throws(() => codec.primeMiniEditButton(frame(0xaa, ...buttonBytes), 2, action));
  assert.throws(() => codec.primeMiniEditButton(frame(0xaa, ...buttonBytes), 1, 'right'), /left-click/);
});

test('Prime Mini controls publish bounded capabilities and unknown current mappings without inventing defaults', { concurrency: true }, async () => withSession(async (d, s, state) => {
  assert.deepEqual(state.dpiTable, { min: 50, max: 18000, step: 50, minStages: 1, maxStages: 5, axes: 'linked' });
  assert.deepEqual(state.buttonActions.buttons.map(row => row.id), [1, 2, 3, 4, 5]);
  assert.equal(state.buttonActions.buttons[1].current, 'raw:51');
  assert.equal(state.buttonActions.actions.length, 5); assert.equal(state.macros, undefined);
  assert.deepEqual(state.telemetry.buttonAssignments[5], { id: 6, type: 0x62, data: [20, 21, 22, 23] });
  assert.equal(canDispatchHardwareCommand(state, s, { kind: 'buttonAction', button: 2, actionId: 'right' }), true);
  assert.equal(canDispatchHardwareCommand(state, s, { kind: 'buttonAction', button: 6, actionId: 'right' }), false);
  assert.equal(d.writes().length, 0);
}));

test('Prime Mini full table shrinks and expands with independent complete reads around save', { concurrency: true }, async () => withSession(async (d, s) => {
  let start = d.sent.length;
  let state = await s.setDpiTable(pairs(50, 18000), consent);
  assert.deepEqual(d.writes()[0], frame(0x2d, 2, 1, 1, 0, 0x68, 1, 32, 0, 0xef, 0xbe, 0, 0));
  assert.equal(state.activeDpiStage.current, 2); assert.equal(state.dpi.current, 18000); windows(d, start, 0x2d);
  assert.deepEqual([...d.buttons], buttonBytes);
  start = d.sent.length; state = await s.setDpiTable(pairs(100, 200, 300, 400, 500), consent);
  assert.deepEqual(d.units, [2, 4, 6, 8, 10]); assert.equal(d.count, 5); assert.equal(state.dpi.current, 200); windows(d, start, 0x2d);
  assert.deepEqual(d.persisted.buttons, buttonBytes);
}));

test('Prime Mini opcode-only physical mapping preserves all 39 other bytes and all DPI state', { concurrency: true }, async () => withSession(async (d, s) => {
  const start = d.sent.length, state = await s.setButtonAction(2, 'right', consent), expected = frame(0x2a, ...buttonBytes); expected[6] = 2;
  assert.deepEqual(d.writes()[0], expected); windows(d, start, 0x2a);
  assert.deepEqual([...d.buttons], [...expected.slice(1, 41)]); assert.deepEqual(d.units, [8, 16, 32, 0xbeef, 0]);
  assert.equal(state.buttonActions.buttons[1].current, 'right'); assert.equal(d.persisted.buttons[25], 0x62);
  // First add another left binding, then removing the original is bounded.
  await s.setButtonAction(3, 'left', consent); await s.setButtonAction(1, 'middle', consent);
  assert.equal(d.buttons[10], 1); assert.equal(d.buttons[0], 3);
}));

test('Prime Mini controls validate before I/O and unchanged tables/mappings never save', { concurrency: true }, async () => withSession(async (d, s) => {
  const start = d.sent.length;
  await assert.rejects(s.setDpiTable(pairs(400), consent), /active/);
  await assert.rejects(s.setDpiTable(pairs(400, 800)), /confirmation/);
  await assert.rejects(s.setButtonAction(2, 'right'), /confirmation/);
  await assert.rejects(s.setButtonAction(6, 'right', consent));
  await assert.rejects(s.setButtonAction(1, 'right', consent), /left-click/);
  assert.equal(d.sent.length, start);
  await s.setDpiTable(pairs(400, 800, 1600), consent); await s.setButtonAction(1, 'left', consent);
  assert.equal(d.writes().length, 0);
}));

for (const offset of [0, 4, 25, 29, 30, 39]) test(`Prime Mini stale AA byte ${offset} blocks every cross-field write`, { concurrency: true }, async () => withSession(async (d, s) => {
  d.buttons[offset] ^= 0x80;
  await assert.rejects(s.setDpiTable(pairs(400, 800), consent), /changed/); assert.equal(d.writes().length, 0);
  const start = d.sent.length; await assert.rejects(s.setButtonAction(2, 'right', consent), /Read/); assert.equal(d.sent.length, start);
}));

for (const command of [0x2a, 0x2d]) test(`Prime Mini controls ignored ${command.toString(16)} does not save or publish optimistic state`, { concurrency: true }, async () => withSession(async (d, s) => {
  d.ignoreSettings.add(command); let published = 0; s.addEventListener('statechange', () => published++);
  const operation = () => command === 0x2a ? s.setButtonAction(2, 'right', consent) : s.setDpiTable(pairs(400, 800), consent);
  await assert.rejects(operation(), /readback/); assert.equal(d.saveCalls, 0); assert.equal(published, 0);
  const start = d.sent.length; await assert.rejects(operation(), /Read/); assert.equal(d.sent.length, start);
  assert.ok((await s.read()).buttonActions);
}));

test('Prime Mini catches unrelated AA parameter corruption before saving a DPI table', { concurrency: true }, async () => withSession(async (d, s) => {
  d.onSend = request => { if (request[0] === 0x2d) d.buttons[39] ^= 1; };
  await assert.rejects(s.setDpiTable(pairs(400, 800), consent), /readback/); assert.equal(d.saveCalls, 0);
}));

test('Prime Mini post-save AA mismatch invalidates displayed state without rollback', { concurrency: true }, async () => withSession(async (d, s) => {
  d.onSend = request => { if (request[0] === 0x11) d.buttons[29] ^= 1; };
  await assert.rejects(s.setButtonAction(2, 'right', consent), /post-save/); assert.equal(d.saveCalls, 1);
  const start = d.sent.length; await assert.rejects(s.setDpiTable(pairs(400, 800), consent)); assert.equal(d.sent.length, start);
}));

test('Prime Mini malformed AA response closes session and prevents further writes', { concurrency: true }, async () => withSession(async (d, s) => {
  d.onReply = reply => { if (reply[0] === 0xaa) reply[41] = 1; };
  await assert.rejects(s.setButtonAction(2, 'right', consent), /padding/);
  assert.equal(d.writes().length, 0); assert.equal(d.opened, false);
  const start = d.sent.length; await assert.rejects(s.setButtonAction(2, 'right', consent)); assert.equal(d.sent.length, start);
}));

test('Prime Mini lost AA after button SET is an uncertain terminal write with no save or retry', { concurrency: true }, async () => withSession(async (d, s) => {
  let written = false;
  d.onSend = request => { if (request[0] === 0x2a) written = true; if (written && request[0] === 0xaa) return false; };
  await assert.rejects(s.setButtonAction(2, 'right', consent), /timed out/);
  assert.equal(d.buttons[5], 2); assert.equal(d.saveCalls, 0); assert.equal(d.opened, false);
  const start = d.sent.length; await assert.rejects(s.setButtonAction(2, 'right', consent)); assert.equal(d.sent.length, start);
}));

test('Prime Mini cancellation during button SET prevents save and closes the owned handle', { concurrency: true }, async () => withSession(async (d, s) => {
  d.onReply = reply => { if (reply[0] === 0x2a) { s.cancel(); return false; } };
  await assert.rejects(s.setButtonAction(2, 'right', consent), /cancel/);
  assert.equal(d.saveCalls, 0); assert.equal(d.closeCalls, 1);
}));
