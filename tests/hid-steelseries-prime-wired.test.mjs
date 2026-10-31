import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { PrimeWiredDevice, primeWiredChannel, fixtureKind } from './helpers/steelseries-prime-wired-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const prime = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-wired-session.ts');
const consent = { confirm: true };
const session = (device, options = {}) => prime.createSteelSeriesPrimeWiredSession(device, { confirmRead: true, timeoutMs: 100, ...options });
const cycle = [0x90, 0xe1, 0xd3, 0xd3, 0xd3, 0xd3, 0xd3, 0xe6, 0xdd, 0x90];
const pairs = (...values) => values.map(x => ({ x, y: x }));
const delayTurn = () => new Promise(resolve => setImmediate(resolve));
function assertTwoSnapshots(rows) {
  assert.deepEqual(rows.map(bytes => bytes[0]), [...cycle, ...cycle]);
  for (let start = 0; start < rows.length; start += cycle.length) {
    assert.deepEqual(rows.slice(start + 2, start + 7).map(bytes => bytes[1]), [0, 1, 2, 3, 4]);
  }
}
function assertWriteWindows(device, start, command) {
  const rows = device.sent.slice(start), set = rows.findIndex(bytes => bytes[0] === command), save = rows.findIndex(bytes => bytes[0] === 0x59);
  assert.ok(set >= 0 && save > set);
  assertTwoSnapshots(rows.slice(0, set));
  assertTwoSnapshots(rows.slice(set + 1, save));
  assertTwoSnapshots(rows.slice(save + 1));
}

// These tests deliberately import no Prime codec: expected bytes come from
// the native firmware contract, so matching encoder/decoder mistakes are visible.
test('Prime strict descriptor gate rejects bootloader, adjacent IDs and ambiguous report layouts before I/O', () => {
  const mutations = [
    d => d.vendorId = 0x1039, d => d.productId = 0x182f, d => d.productId = 0x182a,
    d => d.collections = [], d => d.collections.push(primeWiredChannel()), d => d.collections[0].usagePage = 0xff00,
    d => d.collections[0].usage = 2, d => d.collections[0].children.push(primeWiredChannel()),
    d => d.collections[0].inputReports[0].items[0].reportCount = 32,
    d => d.collections[0].outputReports[0].reportId = 1,
    d => d.collections[0].featureReports[0].items[0].reportCount = 513,
    d => d.collections[0].inputReports.push(d.collections[0].inputReports[0]),
    d => d.collections[0].inputReports[0].items = [null], d => d.collections[0].inputReports = [null],
    d => d.collections[0].children = undefined,
  ];
  for (const mutate of mutations) {
    const d = new PrimeWiredDevice(); mutate(d);
    assert.equal(prime.matchSteelSeriesPrimeWiredAdapter(d), null);
    assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0);
  }
});

test('Prime public factory requires explicit read consent before opening', async () => {
  const d = new PrimeWiredDevice(), s = prime.createSteelSeriesPrimeWiredSession(d);
  try { await assert.rejects(s.connect(), /confirmation/); assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0); }
  finally { await s.disconnect(); assert.equal(d.closeCalls, 0); }
});

test('Prime public connect uses full firmware selector and two complete independent snapshots', async () => {
  const d = new PrimeWiredDevice(), s = prime.createSteelSeriesPrimeWiredSession(d, { confirmRead: true, timeoutMs: 100 });
  try {
    const state = await s.connect();
    assert.match(fixtureKind, /not a hardware capture/);
    assert.equal(state.adapterId, 'steelseries-prime-wired'); assert.equal(state.hardwareVerified, false); assert.equal(state.writeMode, 'experimental-device');
    assert.equal(state.telemetry.firmware, '1.0.15+4244c08');
    assert.equal(state.dpi.current, 800); assert.deepEqual([state.dpi.min, state.dpi.max, state.dpi.step], [50, 18000, 50]);
    assert.deepEqual(state.telemetry.dpiStages, pairs(400, 800, 1600)); assert.equal(state.activeDpiStage.current, 2); assert.equal(state.pollingRate.current, 1000);
    assert.deepEqual(state.dpiTable, { min: 50, max: 18000, step: 50, minStages: 1, maxStages: 5, axes: 'linked' }); assert.equal(state.buttonActions, undefined); assert.equal(state.macros, undefined);
    assert.deepEqual(d.sent[0], Uint8Array.from([0x90, 0, ...new Array(62).fill(0)])); assertTwoSnapshots(d.sent);
    assert.equal(d.writes().length, 0);
    state.telemetry.dpiStages[0].x = 18000; state.dpi.current = 18000;
    assert.equal((await s.read()).dpi.current, 800); assert.equal(d.units[0], 8);
  } finally { await s.disconnect(); }
});

for (const firmware of ['1.0.11', '1.0.11 +00000000', '1.0.12 +b30061bc']) test(`Prime rejects unreviewed full firmware ${firmware}`, async () => {
  const d = new PrimeWiredDevice(); d.firmware = firmware; const s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try { await assert.rejects(s.connect(), /firmware/i); assert.equal(published, 0); assert.deepEqual(d.sent.map(bytes => bytes[0]), [0x90]); }
  finally { await s.disconnect(); }
});

test('Prime DPI, active-stage and polling edits use literal native frames and all readback windows', async () => {
  const d = new PrimeWiredDevice(), s = session(d);
  try {
    await s.connect(); let start = d.sent.length;
    let state = await s.setDpiStage(1, 18000, consent); assert.equal(state.dpi.current, 800); assert.equal(d.units[0], 360);
    assert.deepEqual([...d.writes()[0].slice(0, 13)], [0x61, 3, 1, 0x68, 1, 16, 0, 32, 0, 0xef, 0xbe, 0, 0]); assertWriteWindows(d, start, 0x61);
    start = d.sent.length; state = await s.setActiveDpiStage(1, consent); assert.equal(state.dpi.current, 18000);
    assert.deepEqual([...d.sent[start + cycle.length * 2].slice(0, 4)], [0x66, 0, 0, 0]); assertWriteWindows(d, start, 0x66);
    start = d.sent.length; state = await s.setDpi(50, consent); assert.equal(state.dpi.current, 50); assertWriteWindows(d, start, 0x61);
    start = d.sent.length;
    state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500); assertWriteWindows(d, start, 0x5d);
    assert.deepEqual(d.units.slice(3), [0xbeef, 0]); assert.equal(d.count, 3);
    assert.deepEqual(d.writes().map(bytes => bytes[0]), [0x61, 0x59, 0x66, 0x59, 0x61, 0x59, 0x5d, 0x59]);
  } finally { await s.disconnect(); }
});

test('Prime input and consent validation does zero I/O and unchanged settings never save', async () => {
  const d = new PrimeWiredDevice(), s = session(d);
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

test('Prime queued writes keep their display snapshot and reject a stale second edit', async () => {
  const d = new PrimeWiredDevice(), s = session(d);
  try {
    await s.connect(); const results = await Promise.allSettled([s.setDpi(1600, consent), s.setPollingRate(500, consent)]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    assert.equal(d.poll, 1); assert.deepEqual(d.writes().map(bytes => bytes[0]), [0x61, 0x59]);
    const sent = d.sent.length; await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.sent.length, sent);
    await s.read(); await s.setPollingRate(500, consent); assert.equal(d.poll, 2);
  } finally { await s.disconnect(); }
});

test('Prime detects external changes since display and requires a fresh read before writing', async () => {
  const d = new PrimeWiredDevice(), s = session(d);
  try {
    await s.connect(); d.units[4] = 0xddcd;
    await assert.rejects(s.setDpi(1600, consent), /changed|display/i); assert.equal(d.writes().length, 0);
    const sent = d.sent.length; await assert.rejects(s.setDpi(1600, consent)); assert.equal(d.sent.length, sent);
    await s.read(); await s.setDpi(1600, consent); assert.equal(d.units[4], 0xddcd);
  } finally { await s.disconnect(); }
});

for (const command of [0x61, 0x66, 0x5d]) test(`Prime ignored SET ${command.toString(16)} ACK cannot pass independent readback or trigger save`, async () => {
  const d = new PrimeWiredDevice(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.ignoreSettings.add(command);
    const pending = command === 0x61 ? s.setDpi(1600, consent) : command === 0x66 ? s.setActiveDpiStage(1, consent) : s.setPollingRate(500, consent);
    await assert.rejects(pending, /live readback/i); assert.equal(d.saveCalls, 0); assert.equal(published, 1);
    const sent = d.sent.length; await assert.rejects(s.setDpi(2000, consent)); assert.equal(d.sent.length, sent);
    await s.read(); assert.equal(published, 2);
  } finally { await s.disconnect(); }
});

test('Prime post-save mismatch does not publish optimistic state', async () => {
  const d = new PrimeWiredDevice(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onReply = (_reply, request) => { if (request[0] === 0x59) d.poll = 2; };
    await assert.rejects(s.setDpi(1600, consent), /post-save/i); assert.equal(d.saveCalls, 1); assert.equal(published, 1);
    assert.equal((await s.read()).pollingRate.current, 500);
  } finally { await s.disconnect(); }
});

test('Prime independent live readback never claims power-cycle persistence', async () => {
  const d = new PrimeWiredDevice(), s = session(d);
  try {
    await s.connect(); d.ignoreSave = true;
    const state = await s.setDpi(1600, consent); assert.equal(state.dpi.current, 1600); assert.equal(d.persisted.units[1], 16);
    assert.equal(state.hardwareVerified, false); assert.equal(Object.hasOwn(state, 'persistenceVerified'), false);
  } finally { await s.disconnect(); }
});

for (const unknown of [0, 0xffff]) test(`Prime invalid enabled DPI ${unknown} hides invented telemetry and preserves raw values`, async () => {
  const d = new PrimeWiredDevice(); d.units[0] = unknown; const original = [...d.units], s = session(d);
  try {
    let state = await s.connect(); assert.equal(state.dpi, undefined); assert.equal(state.activeDpiStage, undefined); assert.equal(state.pollingRate.current, 1000);
    assert.equal(state.telemetry.dpiX, undefined); assert.equal(state.telemetry.dpiY, undefined); assert.equal(state.telemetry.dpiStages, undefined);
    const sent = d.sent.length; await assert.rejects(s.setDpi(1600, consent)); await assert.rejects(s.setDpiStage(1, 400, consent)); await assert.rejects(s.setActiveDpiStage(1, consent)); assert.equal(d.sent.length, sent);
    state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500); assert.deepEqual(d.units, original);
    assert.equal(state.telemetry.dpiStages, undefined);
    d.units[0] = 8; state = await s.read(); assert.equal(state.dpi.current, 800);
  } finally { await s.disconnect(); }
});

test('Prime unknown polling selector hides polling alone and preserves it during DPI edits', async () => {
  const d = new PrimeWiredDevice(); d.poll = 9; const s = session(d);
  try {
    let state = await s.connect(); assert.equal(state.pollingRate, undefined); assert.equal(state.dpi.current, 800);
    const sent = d.sent.length; await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.sent.length, sent);
    state = await s.setDpi(1600, consent); assert.equal(state.dpi.current, 1600); assert.equal(d.poll, 9);
    d.poll = 1; assert.equal((await s.read()).pollingRate.current, 1000);
  } finally { await s.disconnect(); }
});

for (const fault of ['wrong-command', 'short', 'padding', 'slot-value', 'slot-enabled', 'active', 'timeout', 'send-reject']) test(`Prime ${fault} response closes unsafe transport and prevents further traffic`, async () => {
  const d = new PrimeWiredDevice(), s = session(d);
  d.onSend = request => { if (fault === 'send-reject' && request[0] === 0xe1) throw new Error('Synthetic send rejection'); };
  d.onReply = (reply, request) => {
    if (request[0] === 0x90 && fault === 'wrong-command') reply[0] = 0xe1;
    if (request[0] === 0x90 && fault === 'short') { d.emitReply(reply.slice(0, 32)); return false; }
    if (request[0] === 0xe1 && fault === 'padding') reply[63] = 1;
    if (request[0] === 0xd3 && fault === 'slot-value') reply[1] ^= 1;
    if (request[0] === 0xd3 && fault === 'slot-enabled') reply[0] ^= 1;
    if (request[0] === 0xe6 && fault === 'active') reply[0] = 0;
    if (request[0] === 0xdd && fault === 'timeout') return false;
  };
  try {
    await assert.rejects(s.connect()); const sent = d.sent.length;
    await assert.rejects(s.read()); assert.equal(d.sent.length, sent); assert.equal(d.writes().length, 0);
  } finally { await s.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1); }
});

for (const command of [0x5d, 0x59]) test(`Prime failure status on ${command.toString(16)} ACK is terminal`, async () => {
  const d = new PrimeWiredDevice(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onReply = (reply, request) => { if (request[0] === command) reply[1] = 1; };
    await assert.rejects(s.setPollingRate(500, consent)); assert.equal(published, 1); assert.equal(d.saveCalls, command === 0x59 ? 1 : 0);
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); assert.equal(d.opened, false); }
});

test('Prime unstable independent snapshots publish nothing and allow a deliberate reread', async () => {
  const d = new PrimeWiredDevice(), s = session(d); let published = 0, tables = 0;
  s.addEventListener('statechange', () => published++);
  d.onSend = request => { if (request[0] === 0xe1 && ++tables === 2) d.units[0] = 9; };
  try {
    await assert.rejects(s.connect(), /changed|read/i); assert.equal(published, 0); assert.equal(d.writes().length, 0);
    assert.equal((await s.read()).telemetry.dpiStages[0].x, 450);
  } finally { await s.disconnect(); }
});

for (const fault of ['foreign-device', 'wrong-report-id', 'unsolicited', 'unplug']) test(`Prime ${fault} event invalidates the session`, async () => {
  const d = new PrimeWiredDevice(), api = new EventTarget(), s = session(d, { hidApi: api });
  try {
    await s.connect();
    if (fault === 'unplug') {
      api.dispatchEvent(Object.assign(new Event('disconnect'), { device: new PrimeWiredDevice() }));
      await s.read(); // Unrelated disconnects must be ignored.
      api.dispatchEvent(Object.assign(new Event('disconnect'), { device: d }));
    } else if (fault === 'unsolicited') d.emitReply(new Uint8Array(64));
    else {
      d.onReply = (reply, request) => {
        if (request[0] === 0xe1) { d.emitReply(reply, fault === 'wrong-report-id' ? 1 : 0, fault === 'foreign-device' ? new PrimeWiredDevice() : d); return false; }
      };
      await assert.rejects(s.read());
    }
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); assert.equal(d.opened, false); }
});

test('Prime cancellation after SET prevents save and all later traffic', async () => {
  const d = new PrimeWiredDevice(), s = session(d);
  try {
    await s.connect(); d.onSend = request => { if (request[0] === 0x61) { s.cancel(); return false; } };
    await assert.rejects(s.setDpi(1600, consent), /cancelled/i); assert.equal(d.saveCalls, 0);
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); }
});

test('Prime concurrent ownership stops a losing session from closing the owner handle', async () => {
  const d = new PrimeWiredDevice(), first = session(d), second = session(d);
  try {
    const results = await Promise.allSettled([first.connect(), second.connect()]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    await second.disconnect(); assert.equal(d.closeCalls, 0); assert.equal(d.opened, true); await first.read();
  } finally { await first.disconnect(); await second.disconnect(); }
});

test('Prime cancellation during open retains reservation until the late handle closes', async () => {
  const d = new PrimeWiredDevice(); let release;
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

test('Prime failed close remains owned and explicitly retryable', async () => {
  const d = new PrimeWiredDevice(), first = session(d);
  await first.connect(); d.onClose = () => { throw new Error('Synthetic close rejected'); };
  await assert.rejects(first.disconnect(), /close/i); assert.equal(d.opened, true);
  const second = session(d);
  try {
    await assert.rejects(second.connect()); await second.disconnect(); assert.equal(d.openCalls, 1); assert.equal(d.opened, true);
    d.onClose = undefined; await first.disconnect(); assert.equal(d.opened, false);
    const third = session(d); try { await third.connect(); } finally { await third.disconnect(); }
  } finally { d.onClose = undefined; await first.disconnect(); await second.disconnect(); }
});

test('Prime mutating returned and event states cannot rewrite the saved display snapshot', async () => {
  const d = new PrimeWiredDevice(), s = session(d);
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

test('Prime pending close retains ownership after timeout and does not create a second close attempt', async () => {
  const d = new PrimeWiredDevice(), first = session(d); await first.connect(); let release;
  d.onClose = () => new Promise(resolve => { release = resolve; });
  try {
    await assert.rejects(first.disconnect(), /timed out/i); assert.equal(d.opened, true); assert.equal(d.closeCalls, 1);
    const second = session(d); try { await assert.rejects(second.connect()); await second.disconnect(); } finally { await second.disconnect(); }
    assert.equal(d.openCalls, 1); assert.equal(d.closeCalls, 1);
    release(); await first.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1);
  } finally { release?.(); d.onClose = undefined; await first.disconnect(); }
});

test('Prime rejected open leaves no traffic and releases its reservation', async () => {
  const d = new PrimeWiredDevice(); d.onOpen = () => { throw new Error('Synthetic open rejection'); }; const first = session(d);
  try { await assert.rejects(first.connect(), /open/i); assert.equal(d.sent.length, 0); }
  finally { await first.disconnect(); }
  d.onOpen = undefined; const second = session(d);
  try { await second.connect(); assert.equal(d.openCalls, 2); } finally { await second.disconnect(); }
});
