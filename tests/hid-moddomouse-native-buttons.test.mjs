import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { ModdoNativeButtonsDevice, fixtureKind } from './helpers/moddomouse-native-buttons-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const native = await vite.ssrLoadModule('/lib/protocols/moddomouse-native-session.ts');
const consent = { confirm: true }, cycle = [3, 2, 13, 10, 3, 3, 2, 13, 10, 3];
const session = (d, options = {}) => native.createModdoNativeSession(d, { confirmRead: true, timeoutMs: 100, ...options });
const turn = () => new Promise(resolve => setImmediate(resolve));
test('Moddo button fixture identifies independent synthetic evidence', () => assert.match(fixtureKind, /not a hardware capture/));

test('Moddo physical rows use wire order and expose only source-qualified keyboard actions', async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d);
  try {
    const state = await s.connect();
    assert.deepEqual(state.buttonMappings.buttons.map(row => [row.id, row.current]), [[1, 1], [2, 2], [3, 3], [4, 4], [5, 5]]);
    assert.deepEqual(state.buttonMappings.buttons[0].options, [1]);
    for (const row of state.buttonMappings.buttons.slice(1)) assert.deepEqual(row.options, [1, 2, 3, 4, 5]);
    assert.deepEqual(state.buttonActions.buttons.map(row => row.current), ['primary', 'secondary', 'middle', 'backward', 'forward']);
    assert.equal(state.buttonActions.keyboard.usages.length, 93); assert.equal(state.buttonActions.keyboard.modifierMask, 255);
    assert.equal(state.macros, undefined);
    assert.equal(typeof s.setKeyboardBinding, 'function'); assert.equal(s.setMacro, undefined);
    state.buttonMappings.buttons[1].options.length = 0;
    assert.deepEqual((await s.read()).buttonMappings.buttons[1].options, [1, 2, 3, 4, 5]);
  } finally { await s.disconnect(); }
});

for (let slot = 0; slot < 5; slot++) for (let action = 1; action <= 5; action++) test(`Moddo mouse action${action} at physical slot${slot + 1} preserves all peer/raw images and clears target keys`, async () => {
  const d = new ModdoNativeButtonsDevice(); d.reports.get(13)[4] = 0; d.reports.get(13)[slot] = action % 5;
  const s = session(d), before = new Map([...d.reports].map(([id, bytes]) => [id, bytes.slice()]));
  try {
    await s.connect(); const start = d.events.length;
    const state = await s.setButtonMapping(slot + 1, action, consent);
    const expected = before.get(13).slice(); expected[slot] = action - 1; expected[5 + slot * 2] = 0; expected[6 + slot * 2] = 0;
    assert.deepEqual(d.reports.get(13), expected);
    for (const id of [2, 3, 10]) assert.deepEqual(d.reports.get(id), before.get(id));
    const rows = d.events.slice(start), set = rows.findIndex(row => row.kind === 'set');
    assert.deepEqual(rows.slice(0, set).map(row => row.id), cycle);
    assert.equal(rows[set].id, 13); assert.equal(rows[set].bytes.length, 15); assert.deepEqual(rows[set].bytes, expected);
    assert.deepEqual(rows.slice(set + 1).map(row => row.id), cycle); assert.equal(d.writes.length, 1);
    assert.equal(state.buttonMappings.buttons.find(row => row.id === slot + 1).current, action);
  } finally { await s.disconnect(); }
});

test('Moddo unknown and keyboard peers stay hidden and preserve every raw option/key byte', async () => {
  const d = new ModdoNativeButtonsDevice(); d.reports.get(13).set([0, 5, 201, 3, 4]);
  const s = session(d), original = d.reports.get(13).slice();
  try {
    const state = await s.connect(); assert.deepEqual(state.buttonMappings.buttons.map(row => row.id), [1, 4, 5]);
    await assert.rejects(s.setButtonMapping(2, 1, consent), /unsupported/i);
    await assert.rejects(s.setButtonMapping(3, 1, consent), /unsupported/i);
    const next = await s.setButtonMapping(4, 5, consent), expected = original.slice(); expected[3] = 4; expected[11] = 0; expected[12] = 0;
    assert.deepEqual(d.reports.get(13), expected); assert.deepEqual(next.buttonMappings.buttons.map(row => row.id), [1, 4, 5]);
    assert.equal(d.writes.length, 1);
  } finally { await s.disconnect(); }
});

test('Moddo no-primary image only permits restoring primary on known mouse rows', async () => {
  const d = new ModdoNativeButtonsDevice(); d.reports.get(13).set([5, 1, 201, 3, 4]); const s = session(d);
  try {
    const state = await s.connect(); for (const row of state.buttonMappings.buttons) assert.deepEqual(row.options, [row.current, 1]);
    await assert.rejects(s.setButtonMapping(4, 3, consent));
    assert.equal((await s.setButtonMapping(4, 1, consent)).buttonMappings.buttons.find(row => row.id === 4).current, 1);
  } finally { await s.disconnect(); }
});

for (const [button, action] of [[0, 1], [6, 1], [1.5, 1], [NaN, 1], [Infinity, 1], [2, 0], [2, 6], [2, 1.5], [2, NaN], [2, Infinity], ['2', 1], [2, '1']]) test(`Moddo rejects invalid button/action ${String(button)}/${String(action)} before traffic`, async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d);
  try { await s.connect(); const start = d.events.length; await assert.rejects(s.setButtonMapping(button, action, consent)); assert.equal(d.events.length, start); }
  finally { await s.disconnect(); }
});
test('Moddo rejects missing consent, pre-read edits and last-primary removal without SET', async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d);
  try {
    await assert.rejects(s.setButtonMapping(2, 1, consent)); await s.connect(); const start = d.events.length;
    await assert.rejects(s.setButtonMapping(2, 1)); await assert.rejects(s.setButtonMapping(1, 2, consent));
    assert.equal(d.events.length, start); assert.equal(d.writes.length, 0);
  } finally { await s.disconnect(); }
});
for (const offset of [0, 4]) test(`Moddo click editing retains major1 gate at version offset${offset}`, async () => {
  for (const major of [0, 2, 255]) {
    const d = new ModdoNativeButtonsDevice(); d.reports.get(3)[offset] = major; const s = session(d);
    try { const state = await s.connect(); assert.equal(state.buttonMappings, undefined); await assert.rejects(s.setButtonMapping(2, 1, consent)); assert.equal(d.writes.length, 0); }
    finally { await s.disconnect(); }
  }
});
for (const id of [2, 3, 10, 13]) test(`Moddo preflight rejects stale full Feature${id} image before SET13`, async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d);
  try { await s.connect(); const bytes = d.reports.get(id); bytes[bytes.length - 1] ^= id === 3 ? 2 : 1; await assert.rejects(s.setButtonMapping(2, 1, consent), /changed|stale/i); assert.equal(d.writes.length, 0); }
  finally { await s.disconnect(); }
});
for (const id of [2, 3, 10, 13]) test(`Moddo independent GET rejects changed peer Feature${id} after SET13`, async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d);
  try { await s.connect(); d.onWrite = () => { const bytes = d.reports.get(id); bytes[bytes.length - 1] ^= id === 3 ? 2 : 1; }; await assert.rejects(s.setButtonMapping(2, 1, consent), /mismatch/i); assert.equal(d.writes.length, 1); await assert.rejects(s.read()); }
  finally { await s.disconnect(); }
});
test('Moddo ignores ACK-only success and never retries or rolls back SET13', async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d); d.ackOnly = true;
  try { await s.connect(); await assert.rejects(s.setButtonMapping(2, 1, consent), /readback mismatch/i); assert.equal(d.writes.length, 1); await assert.rejects(s.setButtonMapping(2, 1, consent)); assert.equal(d.writes.length, 1); }
  finally { await s.disconnect(); }
});
test('Moddo uncertain SET13 terminates before readback with no retry', async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d);
  try { await s.connect(); d.onWrite = () => { throw new Error('uncertain SET'); }; await assert.rejects(s.setButtonMapping(2, 1, consent), /uncertain/); assert.equal(d.writes.length, 1); assert.equal(d.events.at(-1).kind, 'set'); await assert.rejects(s.read()); }
  finally { await s.disconnect(); }
});
test('Moddo no-op requires clean target key parameters and still independently reads full snapshot', async () => {
  const d = new ModdoNativeButtonsDevice(); d.reports.get(13)[7] = 0; d.reports.get(13)[8] = 0; const s = session(d);
  try { await s.connect(); const start = d.events.length; await s.setButtonMapping(2, 2, consent); assert.deepEqual(d.events.slice(start).map(row => row.id), cycle); assert.equal(d.writes.length, 0); }
  finally { await s.disconnect(); }
});
test('Moddo queued stale intent cannot overwrite an earlier click edit', async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d);
  try { await s.connect(); const first = s.setButtonMapping(2, 1, consent), second = s.setButtonMapping(3, 4, consent); const results = await Promise.allSettled([first, second]); assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected'); assert.equal(d.writes.length, 1); }
  finally { await s.disconnect(); }
});
for (const operation of ['connect', 'read', 'write', 'noop']) test(`Moddo ${operation} rejects synchronous publish-listener cancellation`, async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d);
  try {
    if (operation !== 'connect') await s.connect();
    if (operation === 'noop') { d.reports.get(13)[7] = 0; d.reports.get(13)[8] = 0; await s.read(); }
    s.addEventListener('statechange', () => s.cancel(), { once: true });
    await assert.rejects(operation === 'connect' ? s.connect() : operation === 'read' ? s.read() : s.setButtonMapping(2, operation === 'noop' ? 2 : 1, consent), /cancelled/i);
    assert.equal(d.writes.length, operation === 'write' ? 1 : 0); await assert.rejects(s.read());
  } finally { await s.disconnect(); }
});
test('Moddo cancellation while SET13 is pending never publishes readback', async () => {
  const d = new ModdoNativeButtonsDevice(), s = session(d); let release, started;
  const entered = new Promise(resolve => started = resolve), pending = new Promise(resolve => release = resolve); let published = 0;
  try {
    await s.connect(); s.addEventListener('statechange', () => published++); d.onWrite = async () => { started(); await pending; };
    const write = s.setButtonMapping(2, 1, consent); await entered; s.cancel(); release(); await assert.rejects(write, /cancelled/i); await turn();
    assert.equal(published, 0); assert.equal(d.writes.length, 1); assert.equal(d.events.at(-1).kind, 'set');
  } finally { release?.(); await s.disconnect(); }
});

test('Moddo mouse option with nonzero target key bytes is opaque and never rewritten', async () => {
  const d = new ModdoNativeButtonsDevice(); d.reports.get(13).set([0xa1, 0xb2], 7); const s = session(d), original = d.reports.get(13).slice();
  try { const state = await s.connect(); assert.match(state.buttonActions.buttons[1].current, /^raw:/); assert.deepEqual(state.buttonActions.buttons[1].options, []);
    const start = d.events.length; await assert.rejects(s.setButtonMapping(2, 2, consent)); await assert.rejects(s.setButtonAction(2, 'primary', consent));
    await assert.rejects(s.setKeyboardBinding(2, { usage: 0x04, modifiers: 1 }, consent));
    assert.deepEqual(d.reports.get(13), original); assert.equal(d.events.length, start); assert.equal(d.writes.length, 0); }
  finally { await s.disconnect(); }
});
