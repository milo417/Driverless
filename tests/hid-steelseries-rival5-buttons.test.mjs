import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Rival5Device } from './helpers/steelseries-rival5-device.mjs';
const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-codec.ts');
const { createSteelSeriesRival5Session } = await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-session.ts');
const consent = { confirm: true }, actions = ['left', 'right', 'middle', 'button4', 'button5'];
const cycle = [0x90, 0xad, 0xac, 0xac, 0xac, 0xac, 0xac, 0xae, 0xab, 0xaa, 0x90];
const packet = (...prefix) => { const b = new Uint8Array(64); b.set(prefix); return b; };
const session = d => createSteelSeriesRival5Session(d, { confirmRead: true, timeoutMs: 150 });
// All expected native wire bytes below are literal/source-derived; the oracle imports no codec.
test('Rival5 own55B codec preserves nine physical+two wheel records and rejects truncated/cross-family frames', () => {
  assert.throws(() => { codec.RIVAL5_BUTTON_ACTIONS[2].code = 0x51; }, TypeError);
  assert.throws(() => { codec.RIVAL5_BUTTON_ACTIONS[3].label.en = 'Back'; }, TypeError);
  const raw = new Rival5Device().buttons; raw[5] = 1;
  const reply = packet(0xaa, ...raw), decoded = codec.rival5DecodeButtons(reply);
  assert.equal(decoded.records.length, 11); assert.deepEqual(decoded.records[8], raw.slice(40, 45));
  for (let button = 1; button <= 5; button++) for (let action = 1; action <= 5; action++) {
    const expected = packet(0x2a, ...raw); expected[1 + (button - 1) * 5] = action;
    const request = codec.rival5EditButton(reply, button, actions[action - 1]);
    assert.deepEqual(request, expected); assert.deepEqual(reply, packet(0xaa, ...raw));
    codec.rival5Acknowledgement(packet(0x2a), request);
    assert.deepEqual(codec.rival5ValidateRequest(request), expected);
  }
  for (const button of [0, 6, 9, 10, 11, -1, 1.5, NaN, '2']) assert.throws(() => codec.rival5EditButton(reply, button, 'left'));
  for (const action of ['back', 'forward', 'disable', 'keyboard', 'macro', 'dpi', '', 1, null]) assert.throws(() => codec.rival5EditButton(reply, 2, action));
  for (const index of [56, 63]) { const dirty = reply.slice(); dirty[index] = 1; assert.throws(() => codec.rival5DecodeButtons(dirty)); }
  for (const bad of [reply.slice(0, 56), packet(0xab, ...raw)]) assert.throws(() => codec.rival5DecodeButtons(bad));
  const unknown = reply.slice(); unknown[6] = 0x51; assert.throws(() => codec.rival5EditButton(unknown, 2, 'left'), /Current/);
  const stored = new Uint8Array(72); stored.set(reply, 4); assert.deepEqual(codec.rival5DecodeButtons(new DataView(stored.buffer, 4, 64)).frame, reply);
  assert.throws(() => codec.rival5Acknowledgement(packet(0x2a, 1), codec.rival5EditButton(reply, 2, 'middle')));
});

const cases = [];
function add(name, run) { cases.push([name, async () => { const d = new Rival5Device(), s = session(d); try { await run(d, s); } finally { await s.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1); } }]); }
add('neutral original B1..B5 labels, basic action labels and detached raw telemetry', async (d, s) => {
  const state = await s.connect(); assert.deepEqual(d.sent.map(b => b[0]), [...cycle, ...cycle]);
  assert.deepEqual(state.buttonActions.buttons.map(b => b.label.en), ['Button B1', 'Button B2', 'Button B3', 'Button B4', 'Button B5']);
  assert.deepEqual(state.buttonActions.actions.map(a => a.id), actions);
  assert.equal(state.buttonActions.actions[3].label.en, 'Mouse button 4'); assert.equal(state.buttonActions.actions[4].label.en, 'Mouse button 5');
  assert.deepEqual(state.buttonActions.buttons[0].options, ['left']); assert.deepEqual(state.buttonActions.buttons[1].options, actions);
  assert.equal(state.telemetry.buttonAssignments.length, 11); assert.deepEqual(state.telemetry.buttonAssignments[8], { id: 9, type: 0x30, data: [11, 12, 13, 14] });
  assert.equal(state.macros, undefined); assert.equal(state.buttonMappings, undefined);
  const original = d.buttons.slice(); state.buttonActions.buttons[1].current = 'left'; state.telemetry.buttonAssignments[5].data[0] = 0;
  s.addEventListener('statechange', e => { e.detail.buttonActions.buttons[0].options.length = 0; e.detail.telemetry.buttonAssignments[10].data[0] = 0; });
  await s.setButtonAction(2, 'middle', consent); original[5] = 3; assert.deepEqual(d.buttons, original);
});
add('single function byte SET with complete fresh preflight/live/preSAVE/postSAVE cycles', async (d, s) => {
  await s.connect(); const original = d.buttons.slice(), before = d.snapshot(), start = d.sent.length;
  const result = await s.setButtonAction(2, 'middle', consent); const expected = original.slice(); expected[5] = 3;
  assert.deepEqual(d.buttons, expected); assert.deepEqual(d.persisted.buttons, [...expected]);
  assert.deepEqual(d.writes().map(b => b[0]), [0x2a, 0x11]); assert.deepEqual(d.writes()[0], packet(0x2a, ...expected));
  assert.deepEqual(d.sent.slice(start).map(b => b[0]), [...cycle, ...cycle, 0x2a, ...cycle, ...cycle, 0x11, ...cycle, ...cycle]);
  assert.equal(result.buttonActions.buttons[1].current, 'middle'); delete before.buttons; const after = d.snapshot(); delete after.buttons; assert.deepEqual(after, before);
});
add('consent/range/action/current validation is synchronous and primary-click protection permits moving primary', async (d, s) => {
  await s.connect(); const start = d.sent.length;
  await assert.rejects(s.setButtonAction(2, 'middle'), /confirmation/);
  for (const button of [0, 6, 9, 10, 11, -1, 1.5, NaN, '2']) await assert.rejects(s.setButtonAction(button, 'left', consent));
  for (const action of ['back', 'forward', 'disable', 'macro', '', 1, null]) await assert.rejects(s.setButtonAction(2, action, consent));
  await assert.rejects(s.setButtonAction(1, 'right', consent), /primary/); assert.equal(d.sent.length, start);
  await s.setButtonAction(2, 'left', consent); const moved = await s.setButtonAction(1, 'right', consent);
  assert.deepEqual(moved.buttonActions.buttons.map(b => b.current), ['right', 'left', 'middle', 'button4', 'button5']);
});
add('no-op performs complete fresh checks without SET/SAVE and preserves opaque bytes', async (d, s) => {
  await s.connect(); const raw = d.buttons.slice(), start = d.sent.length;
  await s.setButtonAction(2, 'right', consent); assert.deepEqual(d.sent.slice(start).map(b => b[0]), [...cycle, ...cycle]);
  assert.equal(d.writes().length, 0); assert.deepEqual(d.buttons, raw);
});
add('unknown current action disables only its slot and preserves all raw data through other controls', async (d, s) => {
  d.buttons[5] = 0x51; const original = d.buttons.slice(); let state = await s.connect();
  assert.equal(state.buttonActions.buttons[1].current, 'raw:51'); assert.deepEqual(state.buttonActions.buttons[1].options, []);
  assert.equal(state.buttonActions.buttons[2].options.length, 5); assert.ok(state.featureIssues.some(i => i.feature === 'buttons'));
  const start = d.sent.length; await assert.rejects(s.setButtonAction(2, 'left', consent), /Current/); assert.equal(d.sent.length, start);
  state = await s.setDpi(1600, consent); assert.equal(state.dpi.current, 1600); assert.deepEqual(d.buttons, original);
  await s.setButtonAction(3, 'button4', consent); original[10] = 4; assert.deepEqual(d.buttons, original);
});
add('queued edits retain the displayed55B baseline and cannot overwrite a first completed edit', async (d, s) => {
  await s.connect(); const results = await Promise.allSettled([s.setButtonAction(2, 'middle', consent), s.setButtonAction(3, 'button4', consent)]);
  assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected'); assert.deepEqual(d.writes().map(b => b[0]), [0x2a, 0x11]);
  const start = d.sent.length; await assert.rejects(s.setButtonAction(3, 'button4', consent), /read/i); assert.equal(d.sent.length, start);
  await s.read(); await s.setButtonAction(3, 'button4', consent); assert.equal(d.buttons[10], 4);
});
for (const index of [1, 26, 39, 44, 49, 54]) add(`external opaque byte${index} prevents all writes and requires reread`, async (d, s) => {
  await s.connect(); d.buttons[index] ^= 1; await assert.rejects(s.setButtonAction(2, 'middle', consent), /changed/i); assert.equal(d.writes().length, 0);
  const start = d.sent.length; await assert.rejects(s.setButtonAction(2, 'middle', consent), /read/i); assert.equal(d.sent.length, start);
  await s.read(); await s.setButtonAction(2, 'middle', consent); assert.equal(d.saveCalls, 1);
});
for (const [name, edit] of [
  ['scalar', s => s.setDpi(1600, consent)], ['stage', s => s.setDpiStage(1, 800, consent)],
  ['table', s => s.setDpiTable([{ x: 400, y: 400 }, { x: 800, y: 800 }, { x: 2000, y: 2000 }], consent)],
  ['active', s => s.setActiveDpiStage(1, consent)], ['polling', s => s.setPollingRate(500, consent)],
]) add(`${name} editor includes every55B peer in stale preflight`, async (d, s) => {
  await s.connect(); d.buttons[54] ^= 1; await assert.rejects(edit(s), /changed/i); assert.equal(d.writes().length, 0);
});
for (const index of [1, 26, 44, 49, 54]) add(`collateral byte${index} after SET blocks SAVE and refreshes before retry`, async (d, s) => {
  await s.connect(); d.onReply = (_reply, request) => { if (request[0] === 0x2a) d.buttons[index] ^= 1; };
  await assert.rejects(s.setButtonAction(2, 'middle', consent), /readback/i); assert.equal(d.saveCalls, 0); assert.deepEqual(d.writes().map(b => b[0]), [0x2a]);
  const start = d.sent.length; await assert.rejects(s.setButtonAction(2, 'right', consent), /read/i); assert.equal(d.sent.length, start);
});
for (const fault of ['ignored', 'dpi', 'polling', 'after-save']) add(`${fault} independent readback failure never publishes optimistic state`, async (d, s) => {
  await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
  if (fault === 'ignored') d.ignoreSettings.add(0x2a);
  else d.onReply = (_reply, request) => { if (request[0] === (fault === 'after-save' ? 0x11 : 0x2a)) { if (fault === 'dpi') d.codes[4] ^= 1; else if (fault === 'polling') d.poll = 2; else d.buttons[54] ^= 1; } };
  await assert.rejects(s.setButtonAction(2, 'middle', consent), /readback/i); assert.equal(published, 0); assert.equal(d.saveCalls, fault === 'after-save' ? 1 : 0);
});
for (const fault of ['short', 'padding', 'wrong-command', 'timeout', 'SET-ACK']) add(`malformed ${fault} mapping traffic is terminal`, async (d, s) => {
  await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
  d.onReply = (reply, request) => {
    if (fault === 'SET-ACK') { if (request[0] === 0x2a) reply[1] = 1; return; }
    if (request[0] !== 0xaa) return;
    if (fault === 'short') { d.emitReply(reply.slice(0, 41)); return false; }
    if (fault === 'timeout') return false;
    if (fault === 'padding') reply[56] = 1;
    if (fault === 'wrong-command') reply[0] = 0xab;
  };
  await assert.rejects(s.setButtonAction(2, 'middle', consent)); assert.equal(published, 0); assert.equal(d.saveCalls, 0);
  const start = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, start);
});
add('cancel after mapping SET prevents SAVE and late publication', async (d, s) => {
  await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
  d.onSend = request => { if (request[0] === 0x2a) { s.cancel(); return false; } };
  await assert.rejects(s.setButtonAction(2, 'middle', consent), /cancelled/i); assert.equal(d.saveCalls, 0); assert.equal(published, 0);
  const start = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, start);
});
add('mapping read is inside both fresh full-firmware gates', async (d, s) => {
  await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
  d.onSend = request => { if (request[0] === 0xaa) d.firmware = '1.0.16 +00000000'; };
  await assert.rejects(s.setButtonAction(2, 'middle', consent), /firmware/i); assert.equal(d.writes().length, 0); assert.equal(published, 0);
});
test('Rival5 source-numbered first-five button lifecycle and preservation', { concurrency: 8 }, async t => {
  await Promise.all(cases.map(([name, run]) => t.test(name, run)));
});
