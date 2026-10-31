import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Rival3Gen2Device } from './helpers/steelseries-rival3-gen2-device.mjs';
const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const { createSteelSeriesRival3Gen2Session } = await vite.ssrLoadModule('/lib/protocols/steelseries-rival3-gen2-session.ts');
const c = await vite.ssrLoadModule('/lib/protocols/steelseries-rival3-gen2-codec.ts');
const { canApplyHardwareValue } = await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const consent = { confirm: true };
const client = d => createSteelSeriesRival3Gen2Session(d, { confirmRead: true, timeoutMs: 100 });
// Independently transcribed native layout: 8 records, function byte then 4 opaque bytes.
const frame = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
const mapping = () => [1, 2, 3, 4, 5, 0x30, 0x31, 0x32].flatMap((fn, index) => [fn, 0x80 + index, 0x90 + index, 0xa0 + index, 0xb0 + index]);
const cycle = [0x90, 0xb4, 0xb3, 0xb3, 0xb3, 0xb3, 0xb3, 0xad, 0xae, 0xab, 0xaa, 0x90];
const checkStable = rows => assert.deepEqual(rows.map(row => row[0]), [...cycle, ...cycle]);

test('native AA/2A copies forty bytes; all 25 basic edits change only one function byte', () => {
  assert.deepEqual(c.rival3Gen2Read('mapping'), frame(0xaa));
  for (let button = 1; button <= 5; button++) for (let action = 1; action <= 5; action++) {
    const raw = mapping(); raw[button === 1 ? 5 : 0] = 1;
    const before = frame(0xaa, ...raw), expected = frame(0x2a, ...raw); expected[1 + (button - 1) * 5] = action;
    assert.deepEqual(c.rival3Gen2EditMapping(before, button, action), expected);
    assert.deepEqual(before, frame(0xaa, ...raw));
    assert.deepEqual(c.rival3Gen2ValidateRequest(expected), expected);
    c.rival3Gen2Acknowledgement(frame(0x2a), expected);
  }
  const raw = frame(0xaa, ...mapping()), storage = new Uint8Array(80).fill(99); storage.set(raw, 8);
  const copy = c.rival3Gen2DecodeMapping(new DataView(storage.buffer, 8, 64)); copy[2] = 0; assert.equal(storage[10], 0x80);
  for (const bad of [raw.slice(0, 41), frame(0x2a, ...mapping()), frame(0xaa, ...mapping(), 1)]) assert.throws(() => c.rival3Gen2DecodeMapping(bad));
  const dirty = frame(0x2a, ...mapping(), 1); assert.throws(() => c.rival3Gen2ValidateRequest(dirty));
  for (const bad of [frame(0x2a, 1), frame(0x2b), frame(0x2a, ...Array(62).fill(0), 1)]) assert.throws(() => c.rival3Gen2Acknowledgement(bad, frame(0x2a, ...mapping())));
});

test('native mapping rows publish only first-five basic editor actions and preserve all raw records', async () => {
  const d = new Rival3Gen2Device(); d.mapping[15] = 0xe7; const s = client(d);
  try {
    const state = await s.connect(); checkStable(d.sent);
    assert.deepEqual(state.buttonMappings.buttons.map(b => b.current), [1, 2, 3, 0xe7, 5]);
    assert.deepEqual(state.buttonMappings.buttons.map(b => b.options), [[1], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5], [], [1, 2, 3, 4, 5]]);
    assert.equal(state.telemetry.buttonAssignments.length, 8);
    assert.deepEqual(state.telemetry.buttonAssignments[3], { id: 4, type: 0xe7, data: [0x83, 0x93, 0xa3, 0xb3] });
    const before = [...d.mapping], n = d.sent.length;
    await assert.rejects(s.setButtonMapping(4, 1, consent)); assert.equal(d.sent.length, n);
    await s.setButtonMapping(2, 3, consent); assert.equal(d.mapping[5], 3);
    before[5] = 3; assert.deepEqual(d.mapping, before); assert.deepEqual(d.persistedMapping, before);
  } finally { await s.disconnect(); }
});

test('single full mapping SET requires independent complete reads before SAVE and after SAVE', async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); const before = d.snapshot(), raw = [...d.mapping], start = d.sent.length;
    const state = await s.setButtonMapping(5, 2, consent);
    const rows = d.sent.slice(start), set = rows.findIndex(row => row[0] === 0x2a), save = rows.findIndex(row => row[0] === 0x11);
    checkStable(rows.slice(0, set)); checkStable(rows.slice(set + 1, save)); checkStable(rows.slice(save + 1));
    raw[20] = 2; assert.deepEqual(rows[set], frame(0x2a, ...raw)); assert.deepEqual(d.mapping, raw);
    assert.deepEqual(d.snapshot(), before); assert.deepEqual(d.persistedMapping, raw);
    assert.deepEqual(d.writes().map(row => row[0]), [0x2a, 0x11]); assert.equal(state.buttonMappings.buttons[4].current, 2);
  } finally { await s.disconnect(); }
});

test('consent, first-five integer scope, basic action range and last-primary guard fail before I/O', async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); const start = d.sent.length;
    await assert.rejects(s.setButtonMapping(2, 1));
    for (const button of [0, 6, 8, 1.5, NaN, '1']) await assert.rejects(s.setButtonMapping(button, 1, consent));
    for (const action of [0, 6, 0x30, 1.5, NaN, '1']) await assert.rejects(s.setButtonMapping(2, action, consent));
    await assert.rejects(s.setButtonMapping(1, 2, consent), /primary/); assert.equal(d.sent.length, start);
    await s.setButtonMapping(2, 1, consent); await s.setButtonMapping(1, 2, consent);
    assert.deepEqual(d.mapping.filter((_, index) => index % 5 === 0).slice(0, 5), [2, 1, 3, 4, 5]);
    const writes = d.writes().length; await s.setButtonMapping(1, 2, consent); assert.equal(d.writes().length, writes);
    d.mapping[5] = 2; const state = await s.read(); assert.deepEqual(state.buttonMappings.buttons[2].options, [3, 1]);
    assert.equal(canApplyHardwareValue(state, 'buttonMapping', 1, 3), true);
    assert.equal(canApplyHardwareValue(state, 'buttonMapping', 4, 3), false);
    const writesBeforeNoop = d.writes().length; await s.setButtonMapping(3, 3, consent); assert.equal(d.writes().length, writesBeforeNoop);
    const n = d.sent.length; await assert.rejects(s.setButtonMapping(3, 4, consent), /primary/); assert.equal(d.sent.length, n);
    await s.setButtonMapping(3, 1, consent); assert.equal(d.mapping[10], 1);
  } finally { await s.disconnect(); }
});

const setters = {
  scalar: s => s.setDpi(2000, consent), stage: s => s.setDpiStage(1, 2000, consent),
  table: s => s.setDpiTable([{ x: 200, y: 300 }, { x: 800, y: 1600 }, { x: 1600, y: 3200 }], consent),
  active: s => s.setActiveDpiStage(1, consent), polling: s => s.setPollingRate(500, consent),
  buttons: s => s.setButtonMapping(2, 3, consent),
};
for (const [name, edit] of Object.entries(setters)) test(`all ${name} snapshots reject stale opaque wheel bytes before any SET`, async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try { await s.connect(); d.mapping[39] ^= 1; await assert.rejects(edit(s), /changed since display/); assert.equal(d.writes().length, 0); }
  finally { await s.disconnect(); }
});
for (const [name, edit] of Object.entries(setters)) test(`all ${name} writes detect mapping collateral before SAVE`, async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); d.onReply = (_reply, request) => { if ([0x2a, 0x34, 0x2e, 0x2b].includes(request[0])) d.mapping[29] ^= 1; };
    await assert.rejects(edit(s), /live readback mismatch/); assert.equal(d.saveCalls, 0);
  } finally { await s.disconnect(); }
});
for (const fault of ['ignored-set', 'target-aux', 'peer', 'post-save']) test(`mapping ${fault} cannot publish optimistic success`, async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
    if (fault === 'ignored-set') d.ignoreSettings.add(0x2a);
    d.onReply = (_reply, request) => {
      if (request[0] === 0x2a && fault === 'target-aux') d.mapping[6] ^= 1;
      if (request[0] === 0x2a && fault === 'peer') d.mapping[35] ^= 1;
      if (request[0] === 0x11 && fault === 'post-save') d.mapping[39] ^= 1;
    };
    await assert.rejects(s.setButtonMapping(2, 3, consent), /readback mismatch/);
    assert.equal(published, 0); assert.equal(d.saveCalls, fault === 'post-save' ? 1 : 0);
  } finally { await s.disconnect(); }
});

test('changing mapping inside the two-round read is never accepted', async () => {
  const d = new Rival3Gen2Device(), s = client(d); let reads = 0, published = 0;
  d.onReply = (_reply, request) => { if (request[0] === 0xaa && ++reads === 1) d.mapping[1] ^= 1; };
  s.addEventListener('statechange', () => published++);
  try { await assert.rejects(s.connect(), /changed during read/); assert.equal(published, 0); assert.equal(d.writes().length, 0); }
  finally { await s.disconnect(); }
});

test('queued button edits cannot overwrite the first committed displayed snapshot', async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); const first = s.setButtonMapping(2, 3, consent), second = s.setButtonMapping(3, 4, consent); void second.catch(() => undefined);
    await first; await assert.rejects(second, /changed since display/); assert.equal(d.mapping[5], 3); assert.equal(d.mapping[10], 3); assert.equal(d.saveCalls, 1);
  } finally { await s.disconnect(); }
});

for (const operation of ['connect', 'read', 'write']) test(`synchronous statechange cancel rejects ${operation} completion`, async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    if (operation !== 'connect') await s.connect();
    s.addEventListener('statechange', () => s.cancel(), { once: true });
    await assert.rejects(operation === 'connect' ? s.connect() : operation === 'read' ? s.read() : s.setButtonMapping(2, 3, consent), /cancelled/);
    await s.disconnect(); assert.equal(d.closeCalls, 1); assert.equal(d.opened, false);
  } finally { await s.disconnect(); }
});

for (const fault of ['short', 'padding', 'wrong-command']) test(`AA ${fault} reply cannot publish mappings`, async () => {
  const d = new Rival3Gen2Device(), s = client(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  d.onReply = (reply, request) => {
    if (request[0] !== 0xaa) return;
    if (fault === 'short') { d.emitReply(reply.slice(0, 41)); return false; }
    if (fault === 'padding') reply[41] = 1;
    if (fault === 'wrong-command') reply[0] = 0xab;
  };
  try { await assert.rejects(s.connect()); assert.equal(published, 0); assert.equal(d.writes().length, 0); }
  finally { await s.disconnect(); }
});

for (const fault of ['nonzero-ack', 'wrong-ack', 'cancel']) test(`2A ${fault} cannot proceed to SAVE`, async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
    d.onReply = (reply, request) => { if (request[0] === 0x2a) {
      if (fault === 'nonzero-ack') reply[1] = 1;
      if (fault === 'wrong-ack') reply[0] = 0x2b;
      if (fault === 'cancel') { s.cancel(); return false; }
    } };
    await assert.rejects(s.setButtonMapping(2, 3, consent)); assert.equal(d.saveCalls, 0); assert.equal(published, 0);
  } finally { await s.disconnect(); }
});

test('successful scalar, stage, table, active and polling edits preserve every mapping byte', async () => {
  const d = new Rival3Gen2Device(), s = client(d); d.mapping[35] = 0xee;
  try {
    await s.connect(); const before = [...d.mapping];
    for (const [name, edit] of Object.entries(setters)) {
      if (name === 'buttons') continue;
      await edit(s); assert.deepEqual(d.mapping, before); assert.deepEqual(d.persistedMapping, before);
    }
    assert.equal(d.sent.some(row => row[0] === 0x2a), false);
  } finally { await s.disconnect(); }
});
