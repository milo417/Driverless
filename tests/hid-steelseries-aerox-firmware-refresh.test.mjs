import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { AeroxDevice } from './helpers/steelseries-aerox-device.mjs';
const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const { createSteelSeriesAerox3Session } = await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-session.ts');
const consent = { confirm: true }, cycle = [0x90, 0xad, 0xac, 0xac, 0xac, 0xac, 0xac, 0xae, 0xab, 0xa3, 0xaa, 0xa6, 0x90];
// Original-source independent HID oracle:90 +16ASCII '1.0.22 +1922679c' +47zeroB.
// Expected cycles/SET opcodes are literal native facts; this suite imports no production codec.
const edits = [
  ['scalar', 0x2d, s => s.setDpi(1600, consent)],
  ['stage', 0x2d, s => s.setDpiStage(1, 200, consent)],
  ['table', 0x2d, s => s.setDpiTable([200, 400, 800].map(x => ({ x, y: x })), consent)],
  ['active', 0x2d, s => s.setActiveDpiStage(1, consent)],
  ['polling', 0x2b, s => s.setPollingRate(500, consent)],
  ['button', 0x2a, s => s.setButtonAction(2, 'mouse:middle', consent)],
  ['brightness', 0x23, s => s.setSettingGroup('steelseries-aerox3-brightness', { brightness: 30 }, consent)],
  ['reactive', 0x26, s => s.setSettingGroup('steelseries-aerox3-reactive', { enabled: 1, randomColor: 0, component1: 44, component2: 55, component3: 66 }, consent)],
];
const cases = [];
function add(name, run) {
  cases.push([name, async () => {
    const d = new AeroxDevice(), s = createSteelSeriesAerox3Session(d, { confirmRead: true, timeoutMs: 150 });
    try { await run(d, s); }
    finally { await s.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1); }
  }]);
}
for (const phase of ['initial-wrong-hash', 'before-read', 'repeat-connect', 'noop', 'before-set', 'version-only', 'other-version', 'after-set', 'after-save', 'cancel-firmware']) add(`fresh identity ${phase}`, async (d, s) => {
  const changed = phase === 'version-only' ? '1.0.22' : phase === 'other-version' ? '1.0.23 +1922679c' : '1.0.22 +1922679d';
  let published = 0; s.addEventListener('statechange', () => published++);
  if (phase === 'initial-wrong-hash') {
    d.firmware = changed; await assert.rejects(s.connect(), /firmware/); assert.equal(published, 0); assert.deepEqual(d.sent.map(row => row[0]), [0x90]); return;
  }
  await s.connect(); const start = published;
  if (phase === 'cancel-firmware') d.onSend = request => { if (request[0] === 0x90) { s.cancel(); return false; } };
  else if (phase === 'after-set' || phase === 'after-save') d.onSend = request => { if (request[0] === (phase === 'after-set' ? 0x2b : 0x11)) d.firmware = changed; };
  else d.firmware = changed;
  await assert.rejects(['before-read', 'cancel-firmware'].includes(phase) ? s.read() : phase === 'repeat-connect' ? s.connect() : s.setPollingRate(phase === 'noop' ? 1000 : 500, consent), /firmware|cancelled/);
  assert.equal(published, start); assert.deepEqual(d.writes().map(row => row[0]), phase === 'after-set' ? [0x2b] : phase === 'after-save' ? [0x2b, 0x11] : []);
});
for (const [name, command, edit] of edits) {
  add(`${name} preflight has a fresh full-build gate before SET`, async (d, s) => {
    await s.connect(); d.firmware = '1.0.22 +1922679d'; const start = d.sent.length;
    await assert.rejects(edit(s), /firmware/); assert.equal(d.writes().length, 0); assert.deepEqual(d.sent.slice(start).map(row => row[0]), [0x90]);
  });
  add(`${name} codec expectation survives the session-local firmware wrapper through SAVE`, async (d, s) => {
    await s.connect(); assert.deepEqual(d.sent.map(row => row[0]), [...cycle, ...cycle]);
    const before = d.snapshot(), start = d.sent.length; let published = 0; s.addEventListener('statechange', () => published++);
    const state = await edit(s), stable = [...cycle, ...cycle];
    assert.equal(state.telemetry.firmware, '1.0.22 +1922679c'); assert.equal(published, 1);
    assert.deepEqual(d.sent.slice(start).map(row => row[0]), [...stable, command, ...stable, 0x11, ...stable]);
    assert.deepEqual(d.persisted, d.snapshot());
    if (name !== 'button') assert.deepEqual(d.buttonBytes, before.buttons);
    if (name !== 'reactive') assert.deepEqual(d.reactiveBytes, before.reactive);
    if (!['scalar', 'stage', 'table', 'active'].includes(name)) assert.deepEqual(d.codes, before.table.codes);
    if (name !== 'brightness') assert.equal(d.brightness, before.brightness);
    for (const query of d.sent.filter(row => row[0] === 0x90)) assert.deepEqual([...query], [0x90, ...Array(63).fill(0)]);
  });
}
for (const boundary of [1, 2, 3, 4]) add(`firmware query ${boundary} cancellation stops publication and ignores late input`, async (d, s) => {
  await s.connect(); let queries = 0, published = 0; s.addEventListener('statechange', () => published++);
  d.onSend = request => { if (request[0] === 0x90 && ++queries === boundary) { s.cancel(); return false; } };
  await assert.rejects(s.read(), /cancelled/); const sent = d.sent.length;
  d.emitReply(new Uint8Array(64)); await assert.rejects(s.read()); assert.equal(d.sent.length, sent); assert.equal(published, 0); assert.equal(d.writes().length, 0);
});
for (const fault of ['tail-build', 'padding', 'short', 'wrong-echo', 'timeout']) add(`trailing firmware ${fault} is never replaced with cached identity`, async (d, s) => {
  await s.connect(); let queries = 0, published = 0; s.addEventListener('statechange', () => published++);
  d.onReply = (reply, request) => {
    if (request[0] !== 0x90 || ++queries !== 2) return;
    if (fault === 'tail-build') reply[16] = 'd'.charCodeAt(0);
    if (fault === 'padding') reply[63] = 1;
    if (fault === 'short') { d.emitReply(reply.slice(0, 63)); return false; }
    if (fault === 'wrong-echo') reply[0] = 0xad;
    if (fault === 'timeout') return false;
  };
  await assert.rejects(s.setPollingRate(500, consent)); assert.equal(published, 0); assert.equal(d.writes().length, 0);
});
add('firmware drift inside settings read prevents the trailing identity gate from publishing', async (d, s) => {
  d.onSend = request => { if (request[0] === 0xa6) d.firmware = '1.0.22 +1922679d'; };
  let published = 0; s.addEventListener('statechange', () => published++);
  await assert.rejects(s.connect(), /firmware/); assert.equal(published, 0); assert.deepEqual(d.sent.map(row => row[0]), cycle);
});
add('correct fresh firmware followed by malformed reactive GET cannot fall back to cached settings', async (d, s) => {
  await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
  d.onReply = (reply, request) => { if (request[0] === 0xa6) { d.emitReply(reply.slice(0, 6)); return false; } };
  await assert.rejects(s.setPollingRate(500, consent)); assert.equal(published, 0); assert.equal(d.writes().length, 0);
});
add('unchanged intent refreshes both complete cycles but sends neither SET nor SAVE', async (d, s) => {
  await s.connect(); const start = d.sent.length; await s.setPollingRate(1000, consent);
  assert.deepEqual(d.sent.slice(start).map(row => row[0]), [...cycle, ...cycle]); assert.equal(d.writes().length, 0);
});
test('Aerox original full firmware identity surrounds every complete settings observation', { concurrency: 6 }, async t => {
  await Promise.all(cases.map(([name, run]) => t.test(name, run)));
});
