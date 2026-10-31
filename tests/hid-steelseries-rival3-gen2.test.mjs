import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Rival3Gen2Device, rival3Gen2Channel, fixtureKind } from './helpers/steelseries-rival3-gen2-device.mjs';
const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const api = await vite.ssrLoadModule('/lib/protocols/steelseries-rival3-gen2-session.ts');
const session = (device, options = {}) => api.createSteelSeriesRival3Gen2Session(device, { confirmRead: true, timeoutMs: 100, ...options });
const consent = { confirm: true };
const cycle = [0x90, 0xb4, 0xb3, 0xb3, 0xb3, 0xb3, 0xb3, 0xad, 0xae, 0xab, 0xaa, 0x90];
function snapshots(rows) {
  assert.deepEqual(rows.map(row => row[0]), [...cycle, ...cycle]);
  for (let i = 0; i < 2; i++) assert.deepEqual(rows.slice(i * cycle.length + 2, i * cycle.length + 7).map(row => row[1]), [0, 1, 2, 3, 4]);
}
function windows(device, start, command) {
  const rows = device.sent.slice(start), set = rows.findIndex(row => row[0] === command), save = rows.findIndex(row => row[0] === 0x11);
  assert.ok(set >= 0 && save > set); snapshots(rows.slice(0, set)); snapshots(rows.slice(set + 1, save)); snapshots(rows.slice(save + 1));
}
test('exact 1870 descriptor gate rejects bootloader, wireless, adjacent models and ambiguous layouts before I/O', () => {
  assert.equal(api.matchSteelSeriesRival3Gen2Adapter(new Rival3Gen2Device()).adapterId, 'steelseries-rival3-gen2');
  for (const mutate of [d => d.vendorId++, d => d.productId = 0x1871, d => d.productId = 0x184d, d => d.productId = 0x1824,
    d => d.collections = [], d => d.collections.push(rival3Gen2Channel()), d => d.collections[0].usagePage = 0xff00,
    d => d.collections[0].children.push(rival3Gen2Channel()), d => d.collections[0].inputReports[0].reportId = 1,
    d => d.collections[0].outputReports[0].items[0].reportCount = 65, d => d.collections[0].featureReports[0].items[0].reportCount = 64,
    d => d.collections[0].inputReports = [null], d => d.collections[0].children = undefined]) {
    const d = new Rival3Gen2Device(); mutate(d); assert.equal(api.matchSteelSeriesRival3Gen2Adapter(d), null); assert.throws(() => session(d)); assert.equal(d.openCalls, 0);
  }
});
test('read consent is required before opening', async () => {
  const d = new Rival3Gen2Device(), s = api.createSteelSeriesRival3Gen2Session(d);
  try { await assert.rejects(s.connect(), /confirmation/); assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0); } finally { await s.disconnect(); }
});
test('native full version GET plus two independent live XY snapshots publish real unequal axes', async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  try {
    const state = await s.connect(); assert.match(fixtureKind, /not a hardware capture/); assert.equal(state.hardwareVerified, false);
    assert.equal(state.telemetry.firmware, '1.1.6 +e57ff6a1'); assert.equal(state.telemetry.dpiX, 800); assert.equal(state.telemetry.dpiY, 1600);
    assert.deepEqual(state.telemetry.dpiStages, [{ x: 400, y: 800 }, { x: 800, y: 1600 }, { x: 1600, y: 3200 }]);
    assert.equal(state.dpi.current, 800); assert.equal(state.dpi.axes, 'x'); assert.deepEqual(state.dpi.stageAxes, { 1: 'x', 2: 'x', 3: 'x' }); assert.equal(state.activeDpiStage.current, 2); assert.equal(state.pollingRate.current, 1000);
    assert.deepEqual([...d.sent[0]], [0x90, ...Array(63).fill(0)]); snapshots(d.sent); assert.equal(d.writes().length, 0);
  } finally { await s.disconnect(); }
});
for (const firmware of ['1.1.6', '1.1.6 +00000000', '1.1.7 +e57ff6a1']) test(`unreviewed full firmware ${firmware} cannot publish state`, async () => {
  const d = new Rival3Gen2Device(); d.firmware = firmware; const s = session(d); let published = 0; s.addEventListener('statechange', () => published++);
  try { await assert.rejects(s.connect(), /firmware/i); assert.equal(published, 0); assert.deepEqual(d.sent.map(row => row[0]), [0x90]); } finally { await s.disconnect(); }
});
test('DPI/stage/polling writes preserve every other XY byte and require ACK, independent live GET, SAVE, GET', async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  try {
    await s.connect(); let start = d.sent.length;
    let state = await s.setDpiStage(1, 8500, consent); assert.equal(state.dpi.current, 800); windows(d, start, 0x34);
    assert.deepEqual([...d.writes()[0].slice(0, 13)], [0x34, 3, 1, 197, 18, 18, 36, 36, 73, 255, 0, 0, 254]);
    start = d.sent.length; state = await s.setActiveDpiStage(1, consent); assert.equal(state.dpi.current, 8500); windows(d, start, 0x2e);
    start = d.sent.length; state = await s.setDpi(2300, consent); assert.equal(state.telemetry.dpiX, 2300); assert.equal(state.telemetry.dpiY, 800); windows(d, start, 0x34);
    start = d.sent.length; state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500); windows(d, start, 0x2b);
    assert.deepEqual(d.units, [52, 18, 18, 36, 36, 73, 255, 0, 0, 254]); assert.equal(d.count, 3);
  } finally { await s.disconnect(); }
});
test('a scalar split-axis edit preserves Y and equal-axis stages stay coupled', async () => {
  const d = new Rival3Gen2Device(); d.units[4] = 36; d.units[5] = 36; const s = session(d);
  try {
    let state = await s.connect(); assert.deepEqual(state.dpi.stageAxes, { 1: 'x', 2: 'x', 3: 'xy' });
    state = await s.setDpi(2000, consent); assert.equal(state.telemetry.dpiX, 2000); assert.equal(state.telemetry.dpiY, 1600); assert.equal(state.dpi.axes, 'x');
    assert.deepEqual(d.units.slice(0, 6), [8, 18, 46, 36, 36, 36]);
    state = await s.setDpiStage(3, 2400, consent); assert.deepEqual(state.telemetry.dpiStages[2], { x: 2400, y: 2400 });
    assert.deepEqual(d.units.slice(4, 6), [55, 55]); assert.equal(state.dpi.stageAxes[3], 'xy');
  } finally { await s.disconnect(); }
});
test('invalid inputs and consent cause zero I/O, while no-op edits avoid SET and SAVE', async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  try {
    await s.connect(); const start = d.sent.length; await assert.rejects(s.setDpi(800), /confirmation/);
    for (const v of [50, 250, 8600, NaN, '800']) await assert.rejects(s.setDpi(v, consent));
    for (const v of [0, 4, 1.5]) await assert.rejects(s.setDpiStage(v, 800, consent));
    for (const v of [0, 2000, '500']) await assert.rejects(s.setPollingRate(v, consent)); assert.equal(d.sent.length, start);
    await s.setActiveDpiStage(2, consent); await s.setPollingRate(1000, consent); assert.equal(d.writes().length, 0);
  } finally { await s.disconnect(); }
});
test('queued edits and external disabled-axis changes reject stale display snapshots', async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  try {
    await s.connect(); const result = await Promise.allSettled([s.setDpi(1600, consent), s.setPollingRate(500, consent)]);
    assert.deepEqual(result.map(row => row.status), ['fulfilled', 'rejected']); assert.equal(d.poll, 1);
    await s.read(); d.units[9] = 253; const writes = d.writes().length;
    await assert.rejects(s.setDpi(1600, consent), /changed|display/i); assert.equal(d.writes().length, writes);
    await s.read(); await s.setDpi(1600, consent); assert.equal(d.units[9], 253);
  } finally { await s.disconnect(); }
});
for (const command of [0x34, 0x2e, 0x2b]) test(`ignored SET ${command.toString(16)} success-shaped ACK cannot trigger save`, async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  try {
    await s.connect(); d.ignoreSettings.add(command);
    const edit = command === 0x34 ? s.setDpi(1600, consent) : command === 0x2e ? s.setActiveDpiStage(1, consent) : s.setPollingRate(500, consent);
    await assert.rejects(edit, /live readback/i); assert.equal(d.saveCalls, 0);
    const sent = d.sent.length; await assert.rejects(s.setDpi(2000, consent)); assert.equal(d.sent.length, sent); await s.read();
  } finally { await s.disconnect(); }
});
test('post-save mismatch invalidates display and live GET never claims persisted state', async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  try {
    await s.connect(); d.onReply = (_reply, request) => { if (request[0] === 0x11) d.units[9] ^= 1; };
    await assert.rejects(s.setDpi(1600, consent), /post-save/i); assert.equal(d.saveCalls, 1); d.onReply = undefined;
    await s.read(); d.ignoreSave = true; const state = await s.setDpi(2000, consent); assert.equal(state.hardwareVerified, false); assert.equal(Object.hasOwn(state, 'persistenceVerified'), false);
    assert.equal(d.persisted.units[2], 36); assert.equal(d.units[2], 46);
  } finally { await s.disconnect(); }
});
for (const axis of [0, 1]) test(`unknown enabled axis ${axis} hides invented DPI and preserves raw XY during polling edits`, async () => {
  const d = new Rival3Gen2Device(); d.units[axis] = 0; const original = [...d.units], s = session(d);
  try { let state = await s.connect(); assert.equal(state.dpi, undefined); assert.equal(state.telemetry.dpiX, undefined); assert.equal(state.telemetry.dpiY, undefined);
    const sent = d.sent.length; await assert.rejects(s.setDpi(800, consent)); assert.equal(d.sent.length, sent);
    state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500); assert.deepEqual(d.units, original);
  } finally { await s.disconnect(); }
});
for (const fault of ['wrong-command', 'short', 'padding', 'xy-slot', 'slot-enabled', 'x-table', 'active', 'timeout', 'send-reject']) test(`${fault} read fault closes unsafe transport`, async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  d.onSend = request => { if (request[0] === 0xb4 && fault === 'send-reject') throw new Error('Synthetic send rejection'); };
  d.onReply = (reply, request) => {
    if (request[0] === 0x90 && fault === 'wrong-command') reply[0] = 0xb4;
    if (request[0] === 0x90 && fault === 'short') { d.emitReply(reply.slice(0, 32)); return false; }
    if (request[0] === 0xb4 && fault === 'padding') reply[63] = 1;
    if (request[0] === 0xb3 && fault === 'xy-slot') reply[3] ^= 1;
    if (request[0] === 0xb3 && fault === 'slot-enabled') reply[1] ^= 1;
    if (request[0] === 0xad && fault === 'x-table') reply[3] ^= 1;
    if (request[0] === 0xae && fault === 'active') reply[1] = 0;
    if (request[0] === 0xab && fault === 'timeout') return false;
  };
  try { await assert.rejects(s.connect()); const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent); assert.equal(d.writes().length, 0); }
  finally { await s.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1); }
});
for (const command of [0x34, 0x11]) test(`bad ${command.toString(16)} ACK is terminal`, async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  try { await s.connect(); d.onReply = (reply, request) => { if (request[0] === command) reply[1] = 1; };
    await assert.rejects(s.setDpi(1600, consent)); const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent); assert.equal(d.saveCalls, command === 0x11 ? 1 : 0);
  } finally { await s.disconnect(); }
});
test('cancel after SET prevents SAVE and closes the owned handle', async () => {
  const d = new Rival3Gen2Device(), s = session(d);
  try { await s.connect(); d.onSend = request => { if (request[0] === 0x34) { s.cancel(); return false; } }; await assert.rejects(s.setDpi(1600, consent), /cancelled/); assert.equal(d.saveCalls, 0); } finally { await s.disconnect(); assert.equal(d.opened, false); }
});
test('concurrent ownership cannot let a losing session close the owner handle', async () => {
  const d = new Rival3Gen2Device(), first = session(d), second = session(d);
  try { const result = await Promise.allSettled([first.connect(), second.connect()]); assert.deepEqual(result.map(row => row.status), ['fulfilled', 'rejected']); await second.disconnect(); assert.equal(d.closeCalls, 0); await first.read(); }
  finally { await first.disconnect(); await second.disconnect(); }
});
test('cancellation during delayed open closes the late handle exactly once', async () => {
  const d = new Rival3Gen2Device(); let release; d.onOpen = () => new Promise(resolve => { release = resolve; });
  const s = session(d), connecting = s.connect(); void connecting.catch(() => undefined); await new Promise(resolve => setImmediate(resolve)); s.cancel();
  try { release(); await assert.rejects(connecting, /cancelled/); await s.disconnect(); assert.equal(d.openCalls, 1); assert.equal(d.closeCalls, 1); assert.equal(d.opened, false); assert.equal(d.sent.length, 0); }
  finally { release?.(); await s.disconnect(); }
});
test('unplug invalidates state and returned states cannot rewrite the display snapshot', async () => {
  const d = new Rival3Gen2Device(), hidApi = new EventTarget(), s = session(d, { hidApi });
  try { const state = await s.connect(); state.telemetry.dpiStages[0].x = 8500; await s.setDpi(1600, consent); assert.equal(d.units[0], 8);
    hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device: d })); const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); }
});
