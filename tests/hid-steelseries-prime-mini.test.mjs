import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { PrimeMiniDevice, primeMiniChannel, fixtureKind } from './helpers/steelseries-prime-mini-device.mjs';
import { AeroxDevice } from './helpers/steelseries-aerox-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const prime = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-mini-session.ts');
const registry = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const hid = await vite.ssrLoadModule('/lib/hid.ts');
const rival = await vite.ssrLoadModule('/lib/protocols/steelseries-session.ts');
const aerox = await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-session.ts');
const { canApplyHardwareCommand, canDispatchHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const consent = { confirm: true };
const session = (device, options = {}) => prime.createSteelSeriesPrimeMiniSession(device, { confirmRead: true, timeoutMs: 100, ...options });
const cycle = [0x90, 0xad, 0xac, 0xac, 0xac, 0xac, 0xac, 0xae, 0xab, 0xaa, 0x90];
const pairs = (...values) => values.map(x => ({ x, y: x }));
const delayTurn = () => new Promise(resolve => setImmediate(resolve));
function assertTwoSnapshots(rows) {
  assert.deepEqual(rows.map(bytes => bytes[0]), [...cycle, ...cycle]);
  for (let start = 0; start < rows.length; start += cycle.length) {
    assert.deepEqual(rows.slice(start + 2, start + 7).map(bytes => bytes[1]), [0, 1, 2, 3, 4]);
  }
}
function assertWriteWindows(device, start, command) {
  const rows = device.sent.slice(start), set = rows.findIndex(bytes => bytes[0] === command), save = rows.findIndex(bytes => bytes[0] === 0x11);
  assert.ok(set >= 0 && save > set);
  assertTwoSnapshots(rows.slice(0, set));
  assertTwoSnapshots(rows.slice(set + 1, save));
  assertTwoSnapshots(rows.slice(save + 1));
}

// These tests deliberately import no Prime Mini codec: expected bytes come from
// the native firmware contract, so matching encoder/decoder mistakes are visible.
test('Prime Mini formal registry uses exact exports and preserves existing SteelSeries factories', () => {
  const entry = registry.MOUSE_DRIVERS.find(row => row.id === 'steelseries-prime-mini');
  assert.ok(entry); assert.equal(entry.match, prime.matchSteelSeriesPrimeMiniAdapter); assert.equal(entry.create, prime.createSteelSeriesPrimeMiniSession);
  assert.deepEqual(entry.adapterIds, ['steelseries-prime-mini']); assert.ok(Object.isFrozen(entry));
  assert.equal(registry.MOUSE_DRIVERS.find(row => row.id === 'steelseries').create, rival.createSteelSeriesSession);
  assert.equal(registry.MOUSE_DRIVERS.find(row => row.id === 'steelseries-aerox3').create, aerox.createSteelSeriesAerox3Session);
  assert.equal(registry.resolveMouseDriver(new AeroxDevice()).driver.id, 'steelseries-aerox3');
  const d = new PrimeMiniDevice(); d.productName = 'arbitrary untrusted name';
  assert.equal(registry.resolveMouseDriver(d).driver.id, 'steelseries-prime-mini');
  assert.equal(hid.matchRuntimeAdapter(d).adapterId, 'steelseries-prime-mini');
  assert.equal(prime.matchSteelSeriesPrimeMiniAdapter(d).connection, 'wired');
  assert.equal(rival.matchSteelSeriesAdapter(d), null); assert.equal(aerox.matchSteelSeriesAerox3Adapter(d), null);
  assert.deepEqual(hid.prepareMouseChooserSelection([d]), [d]); assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0);
});

test('Prime Mini strict descriptor gate rejects bootloader, adjacent IDs and ambiguous report layouts before I/O', () => {
  const mutations = [
    d => d.vendorId = 0x1039, d => d.productId = 0x184e, d => d.productId = 0x184c,
    d => d.collections = [], d => d.collections.push(primeMiniChannel()), d => d.collections[0].usagePage = 0xff00,
    d => d.collections[0].usage = 2, d => d.collections[0].children.push(primeMiniChannel()),
    d => d.collections[0].inputReports[0].items[0].reportCount = 32,
    d => d.collections[0].outputReports[0].reportId = 1,
    d => d.collections[0].featureReports[0].items[0].reportCount = 513,
    d => d.collections[0].inputReports.push(d.collections[0].inputReports[0]),
    d => d.collections[0].inputReports[0].items = [null], d => d.collections[0].inputReports = [null],
    d => d.collections[0].children = undefined,
  ];
  for (const mutate of mutations) {
    const d = new PrimeMiniDevice(); mutate(d);
    assert.equal(prime.matchSteelSeriesPrimeMiniAdapter(d), null);
    assert.equal(registry.matchRuntimeAdapter(d), null); assert.throws(() => registry.createMouseSession(d, { confirmRead: true }));
    assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0);
  }
});

test('Prime Mini public factory requires explicit read consent before opening', async () => {
  const d = new PrimeMiniDevice(), s = hid.createMouseSession(d);
  try { await assert.rejects(s.connect(), /confirmation/); assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0); }
  finally { await s.disconnect(); assert.equal(d.closeCalls, 0); }
});

test('Prime Mini public connect uses full firmware selector and two complete independent snapshots', async () => {
  const d = new PrimeMiniDevice(), s = hid.createMouseSession(d, { confirmRead: true, timeoutMs: 100 });
  try {
    const state = await s.connect();
    assert.match(fixtureKind, /not a hardware capture/);
    assert.equal(state.adapterId, 'steelseries-prime-mini'); assert.equal(state.hardwareVerified, false); assert.equal(state.writeMode, 'experimental-device');
    assert.equal(state.telemetry.firmware, '1.0.11 +b30061bc');
    assert.equal(state.dpi.current, 800); assert.deepEqual([state.dpi.min, state.dpi.max, state.dpi.step], [50, 18000, 50]);
    assert.deepEqual(state.telemetry.dpiStages, pairs(400, 800, 1600)); assert.equal(state.activeDpiStage.current, 2); assert.equal(state.pollingRate.current, 1000);
    assert.equal(state.dpiTable.maxStages, 5); assert.equal(state.buttonActions.buttons.length, 5); assert.equal(state.macros, undefined);
    assert.deepEqual(d.sent[0], Uint8Array.from([0x90, 1, ...new Array(62).fill(0)])); assertTwoSnapshots(d.sent);
    assert.equal(d.writes().length, 0);
    state.telemetry.dpiStages[0].x = 18000; state.dpi.current = 18000;
    assert.equal((await s.read()).dpi.current, 800); assert.equal(d.units[0], 8);
  } finally { await s.disconnect(); }
});

for (const firmware of ['1.0.11', '1.0.11 +00000000', '1.0.12 +b30061bc']) test(`Prime Mini rejects unreviewed full firmware ${firmware}`, async () => {
  const d = new PrimeMiniDevice(); d.firmware = firmware; const s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try { await assert.rejects(s.connect(), /firmware/i); assert.equal(published, 0); assert.deepEqual(d.sent.map(bytes => bytes[0]), [0x90]); }
  finally { await s.disconnect(); }
});

test('Prime Mini DPI, active-stage and polling edits use literal native frames and all readback windows', async () => {
  const d = new PrimeMiniDevice(), s = session(d);
  try {
    await s.connect(); let start = d.sent.length;
    let state = await s.setDpiStage(1, 18000, consent); assert.equal(state.dpi.current, 800); assert.equal(d.units[0], 360);
    assert.deepEqual([...d.writes()[0].slice(0, 13)], [0x2d, 3, 1, 0x68, 1, 16, 0, 32, 0, 0xef, 0xbe, 0, 0]); assertWriteWindows(d, start, 0x2d);
    start = d.sent.length; state = await s.setActiveDpiStage(1, consent); assert.equal(state.dpi.current, 18000);
    assert.deepEqual([...d.sent[start + cycle.length * 2].slice(0, 4)], [0x2e, 0, 0, 0]); assertWriteWindows(d, start, 0x2e);
    start = d.sent.length; state = await s.setDpi(50, consent); assert.equal(state.dpi.current, 50); assertWriteWindows(d, start, 0x2d);
    start = d.sent.length; const command = { kind: 'dpiTable', stages: pairs(400, 800) };
    assert.equal(canApplyHardwareCommand(state, command), true); assert.equal(canDispatchHardwareCommand(state, s, command), true);
    state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500); assertWriteWindows(d, start, 0x2b);
    assert.deepEqual(d.units.slice(3), [0xbeef, 0]); assert.equal(d.count, 3);
    assert.deepEqual(d.writes().map(bytes => bytes[0]), [0x2d, 0x11, 0x2e, 0x11, 0x2d, 0x11, 0x2b, 0x11]);
  } finally { await s.disconnect(); }
});

test('Prime Mini input and consent validation does zero I/O and unchanged settings never save', async () => {
  const d = new PrimeMiniDevice(), s = session(d);
  try {
    await s.connect(); const start = d.sent.length;
    await assert.rejects(s.setDpi(1600), /confirmation/);
    await assert.rejects(s.setDpi(1600, { confirm: false }), /confirmation/);
    for (const value of [0, 49, 51, 18001, NaN, '800']) await assert.rejects(s.setDpi(value, consent));
    for (const stage of [0, 4, 1.5, NaN]) { await assert.rejects(s.setDpiStage(stage, 800, consent)); await assert.rejects(s.setActiveDpiStage(stage, consent)); }
    for (const hz of [0, 2000, 8000, '500', NaN]) await assert.rejects(s.setPollingRate(hz, consent));
    assert.equal(d.sent.length, start);
    await s.setDpi(800, consent); await s.setDpiStage(1, 400, consent); await s.setActiveDpiStage(2, consent); await s.setPollingRate(1000, consent);
    assert.equal(d.writes().length, 0); assert.equal(d.saveCalls, 0);
  } finally { await s.disconnect(); }
});

test('Prime Mini queued writes keep their display snapshot and reject a stale second edit', async () => {
  const d = new PrimeMiniDevice(), s = session(d);
  try {
    await s.connect(); const results = await Promise.allSettled([s.setDpi(1600, consent), s.setPollingRate(500, consent)]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    assert.equal(d.poll, 1); assert.deepEqual(d.writes().map(bytes => bytes[0]), [0x2d, 0x11]);
    const sent = d.sent.length; await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.sent.length, sent);
    await s.read(); await s.setPollingRate(500, consent); assert.equal(d.poll, 2);
  } finally { await s.disconnect(); }
});

test('Prime Mini detects external changes since display and requires a fresh read before writing', async () => {
  const d = new PrimeMiniDevice(), s = session(d);
  try {
    await s.connect(); d.units[4] = 0xabcd;
    await assert.rejects(s.setDpi(1600, consent), /changed|display/i); assert.equal(d.writes().length, 0);
    const sent = d.sent.length; await assert.rejects(s.setDpi(1600, consent)); assert.equal(d.sent.length, sent);
    await s.read(); await s.setDpi(1600, consent); assert.equal(d.units[4], 0xabcd);
  } finally { await s.disconnect(); }
});

for (const command of [0x2d, 0x2e, 0x2b]) test(`Prime Mini ignored SET ${command.toString(16)} ACK cannot pass independent readback or trigger save`, async () => {
  const d = new PrimeMiniDevice(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.ignoreSettings.add(command);
    const pending = command === 0x2d ? s.setDpi(1600, consent) : command === 0x2e ? s.setActiveDpiStage(1, consent) : s.setPollingRate(500, consent);
    await assert.rejects(pending, /live readback/i); assert.equal(d.saveCalls, 0); assert.equal(published, 1);
    const sent = d.sent.length; await assert.rejects(s.setDpi(2000, consent)); assert.equal(d.sent.length, sent);
    await s.read(); assert.equal(published, 2);
  } finally { await s.disconnect(); }
});

test('Prime Mini post-save mismatch does not publish optimistic state', async () => {
  const d = new PrimeMiniDevice(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onReply = (_reply, request) => { if (request[0] === 0x11) d.poll = 2; };
    await assert.rejects(s.setDpi(1600, consent), /post-save/i); assert.equal(d.saveCalls, 1); assert.equal(published, 1);
    assert.equal((await s.read()).pollingRate.current, 500);
  } finally { await s.disconnect(); }
});

test('Prime Mini independent live readback never claims power-cycle persistence', async () => {
  const d = new PrimeMiniDevice(), s = session(d);
  try {
    await s.connect(); d.ignoreSave = true;
    const state = await s.setDpi(1600, consent); assert.equal(state.dpi.current, 1600); assert.equal(d.persisted.units[1], 16);
    assert.equal(state.hardwareVerified, false); assert.equal(Object.hasOwn(state, 'persistenceVerified'), false);
  } finally { await s.disconnect(); }
});

for (const unknown of [0, 0xffff]) test(`Prime Mini invalid enabled DPI ${unknown} hides invented telemetry and preserves raw values`, async () => {
  const d = new PrimeMiniDevice(); d.units[0] = unknown; const original = [...d.units], s = session(d);
  try {
    let state = await s.connect(); assert.equal(state.dpi, undefined); assert.equal(state.activeDpiStage, undefined); assert.equal(state.pollingRate.current, 1000);
    assert.equal(state.telemetry.dpiX, undefined); assert.equal(state.telemetry.dpiY, undefined); assert.equal(state.telemetry.dpiStages, undefined);
    const sent = d.sent.length; await assert.rejects(s.setDpi(1600, consent)); await assert.rejects(s.setDpiStage(1, 400, consent)); await assert.rejects(s.setActiveDpiStage(1, consent)); assert.equal(d.sent.length, sent);
    state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500); assert.deepEqual(d.units, original);
    assert.equal(state.telemetry.dpiStages, undefined);
    d.units[0] = 8; state = await s.read(); assert.equal(state.dpi.current, 800);
  } finally { await s.disconnect(); }
});

test('Prime Mini unknown polling selector hides polling alone and preserves it during DPI edits', async () => {
  const d = new PrimeMiniDevice(); d.poll = 9; const s = session(d);
  try {
    let state = await s.connect(); assert.equal(state.pollingRate, undefined); assert.equal(state.dpi.current, 800);
    const sent = d.sent.length; await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.sent.length, sent);
    state = await s.setDpi(1600, consent); assert.equal(state.dpi.current, 1600); assert.equal(d.poll, 9);
    d.poll = 1; assert.equal((await s.read()).pollingRate.current, 1000);
  } finally { await s.disconnect(); }
});

for (const fault of ['wrong-command', 'short', 'padding', 'slot-value', 'slot-enabled', 'active', 'timeout', 'send-reject']) test(`Prime Mini ${fault} response closes unsafe transport and prevents further traffic`, async () => {
  const d = new PrimeMiniDevice(), s = session(d);
  d.onSend = request => { if (fault === 'send-reject' && request[0] === 0xad) throw new Error('Synthetic send rejection'); };
  d.onReply = (reply, request) => {
    if (request[0] === 0x90 && fault === 'wrong-command') reply[0] = 0xad;
    if (request[0] === 0x90 && fault === 'short') { d.emitReply(reply.slice(0, 32)); return false; }
    if (request[0] === 0xad && fault === 'padding') reply[63] = 1;
    if (request[0] === 0xac && fault === 'slot-value') reply[2] ^= 1;
    if (request[0] === 0xac && fault === 'slot-enabled') reply[1] ^= 1;
    if (request[0] === 0xae && fault === 'active') reply[1] = 0;
    if (request[0] === 0xab && fault === 'timeout') return false;
  };
  try {
    await assert.rejects(s.connect()); const sent = d.sent.length;
    await assert.rejects(s.read()); assert.equal(d.sent.length, sent); assert.equal(d.writes().length, 0);
  } finally { await s.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1); }
});

for (const command of [0x2d, 0x11]) test(`Prime Mini failure status on ${command.toString(16)} ACK is terminal`, async () => {
  const d = new PrimeMiniDevice(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onReply = (reply, request) => { if (request[0] === command) reply[1] = 1; };
    await assert.rejects(s.setDpi(1600, consent)); assert.equal(published, 1); assert.equal(d.saveCalls, command === 0x11 ? 1 : 0);
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); assert.equal(d.opened, false); }
});

test('Prime Mini unstable independent snapshots publish nothing and allow a deliberate reread', async () => {
  const d = new PrimeMiniDevice(), s = session(d); let published = 0, tables = 0;
  s.addEventListener('statechange', () => published++);
  d.onSend = request => { if (request[0] === 0xad && ++tables === 2) d.units[0] = 9; };
  try {
    await assert.rejects(s.connect(), /changed|read/i); assert.equal(published, 0); assert.equal(d.writes().length, 0);
    assert.equal((await s.read()).telemetry.dpiStages[0].x, 450);
  } finally { await s.disconnect(); }
});

for (const fault of ['foreign-device', 'wrong-report-id', 'unsolicited', 'unplug']) test(`Prime Mini ${fault} event invalidates the session`, async () => {
  const d = new PrimeMiniDevice(), api = new EventTarget(), s = session(d, { hidApi: api });
  try {
    await s.connect();
    if (fault === 'unplug') {
      api.dispatchEvent(Object.assign(new Event('disconnect'), { device: new PrimeMiniDevice() }));
      await s.read(); // Unrelated disconnects must be ignored.
      api.dispatchEvent(Object.assign(new Event('disconnect'), { device: d }));
    } else if (fault === 'unsolicited') d.emitReply(new Uint8Array(64));
    else {
      d.onReply = (reply, request) => {
        if (request[0] === 0xad) { d.emitReply(reply, fault === 'wrong-report-id' ? 1 : 0, fault === 'foreign-device' ? new PrimeMiniDevice() : d); return false; }
      };
      await assert.rejects(s.read());
    }
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); assert.equal(d.opened, false); }
});

test('Prime Mini cancellation after SET prevents save and all later traffic', async () => {
  const d = new PrimeMiniDevice(), s = session(d);
  try {
    await s.connect(); d.onSend = request => { if (request[0] === 0x2d) { s.cancel(); return false; } };
    await assert.rejects(s.setDpi(1600, consent), /cancelled/i); assert.equal(d.saveCalls, 0);
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); }
});

test('Prime Mini concurrent ownership stops a losing session from closing the owner handle', async () => {
  const d = new PrimeMiniDevice(), first = session(d), second = session(d);
  try {
    const results = await Promise.allSettled([first.connect(), second.connect()]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    await second.disconnect(); assert.equal(d.closeCalls, 0); assert.equal(d.opened, true); await first.read();
  } finally { await first.disconnect(); await second.disconnect(); }
});

test('Prime Mini cancellation during open retains reservation until the late handle closes', async () => {
  const d = new PrimeMiniDevice(); let release;
  d.onOpen = () => new Promise(resolve => { release = resolve; });
  const first = session(d), connecting = first.connect(); void connecting.catch(() => undefined);
  await delayTurn(); first.cancel();
  const second = session(d);
  try {
    await assert.rejects(second.connect()); await second.disconnect(); assert.equal(d.closeCalls, 0);
    release(); await assert.rejects(connecting, /cancelled/i); await first.disconnect();
    assert.equal(d.opened, false); assert.equal(d.openCalls, 1); assert.equal(d.closeCalls, 1); assert.equal(d.sent.length, 0);
  } finally { release?.(); await first.disconnect(); await second.disconnect(); }
});

test('Prime Mini failed close remains owned and explicitly retryable', async () => {
  const d = new PrimeMiniDevice(), first = session(d);
  await first.connect(); d.onClose = () => { throw new Error('Synthetic close rejected'); };
  await assert.rejects(first.disconnect(), /close/i); assert.equal(d.opened, true);
  const second = session(d);
  try {
    await assert.rejects(second.connect()); await second.disconnect(); assert.equal(d.openCalls, 1); assert.equal(d.opened, true);
    d.onClose = undefined; await first.disconnect(); assert.equal(d.opened, false);
    const third = session(d); try { await third.connect(); } finally { await third.disconnect(); }
  } finally { d.onClose = undefined; await first.disconnect(); await second.disconnect(); }
});

test('Prime Mini mutating returned and event states cannot rewrite the saved display snapshot', async () => {
  const d = new PrimeMiniDevice(), s = session(d);
  s.addEventListener('statechange', event => {
    event.detail.telemetry.dpiStages[0].x = 18000;
    event.detail.pollingRate.current = 125;
  });
  try {
    const initial = await s.connect(); initial.telemetry.dpiStages[1].x = 50; initial.activeDpiStage.current = 3;
    const state = await s.setDpi(1600, consent);
    assert.equal(state.dpi.current, 1600); assert.equal(state.activeDpiStage.current, 2); assert.equal(state.pollingRate.current, 1000);
    assert.deepEqual(d.units, [8, 32, 32, 0xbeef, 0]);
  } finally { await s.disconnect(); }
});

test('Prime Mini pending close retains ownership after timeout and does not create a second close attempt', async () => {
  const d = new PrimeMiniDevice(), first = session(d); await first.connect(); let release;
  d.onClose = () => new Promise(resolve => { release = resolve; });
  try {
    await assert.rejects(first.disconnect(), /timed out/i); assert.equal(d.opened, true); assert.equal(d.closeCalls, 1);
    const second = session(d); try { await assert.rejects(second.connect()); await second.disconnect(); } finally { await second.disconnect(); }
    assert.equal(d.openCalls, 1); assert.equal(d.closeCalls, 1);
    release(); await first.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1);
  } finally { release?.(); d.onClose = undefined; await first.disconnect(); }
});

test('Prime Mini rejected open leaves no traffic and releases its reservation', async () => {
  const d = new PrimeMiniDevice(); d.onOpen = () => { throw new Error('Synthetic open rejection'); }; const first = session(d);
  try { await assert.rejects(first.connect(), /open/i); assert.equal(d.sent.length, 0); }
  finally { await first.disconnect(); }
  d.onOpen = undefined; const second = session(d);
  try { await second.connect(); assert.equal(d.openCalls, 2); } finally { await second.disconnect(); }
});
