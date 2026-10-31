import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Rival5Device, rival5Channel, fixtureKind } from './helpers/steelseries-rival5-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const rival5 = await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-session.ts');
const consent = { confirm: true };
const session = (device, options = {}) => rival5.createSteelSeriesRival5Session(device, { confirmRead: true, timeoutMs: 100, ...options });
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

// These tests deliberately import no Rival 5 codec: expected bytes come from
// the native firmware contract, so matching encoder/decoder mistakes are visible.
test('Rival 5 strict descriptor gate rejects bootloader, adjacent IDs and ambiguous report layouts before I/O', () => {
  const mutations = [
    d => d.vendorId = 0x1039, d => d.productId = 0x183d, d => d.productId = 0x185a,
    d => d.collections = [], d => d.collections.push(rival5Channel()), d => d.collections[0].usagePage = 0xff00,
    d => d.collections[0].usage = 2, d => d.collections[0].children.push(rival5Channel()),
    d => d.collections[0].inputReports[0].items[0].reportCount = 32,
    d => d.collections[0].outputReports[0].reportId = 1,
    d => d.collections[0].featureReports[0].items[0].reportCount = 514,
    d => d.collections[0].inputReports.push(d.collections[0].inputReports[0]),
    d => d.collections[0].inputReports[0].items = [null], d => d.collections[0].inputReports = [null],
    d => d.collections[0].children = undefined,
  ];
  for (const mutate of mutations) {
    const d = new Rival5Device(); mutate(d);
    assert.equal(rival5.matchSteelSeriesRival5Adapter(d), null);
    assert.throws(() => rival5.createSteelSeriesRival5Session(d, { confirmRead: true }));
    assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0);
  }
});

test('Rival 5 public factory requires explicit read consent before opening', async () => {
  const d = new Rival5Device(), s = rival5.createSteelSeriesRival5Session(d);
  try { await assert.rejects(s.connect(), /confirmation/); assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0); }
  finally { await s.disconnect(); assert.equal(d.closeCalls, 0); }
});

test('Rival 5 public connect uses native firmware query and two complete independent snapshots', async () => {
  const d = new Rival5Device(), s = rival5.createSteelSeriesRival5Session(d, { confirmRead: true, timeoutMs: 100 });
  try {
    const state = await s.connect();
    assert.match(fixtureKind, /not a hardware capture/);
    assert.equal(state.adapterId, 'steelseries-rival5'); assert.equal(state.hardwareVerified, false); assert.equal(state.writeMode, 'experimental-device');
    assert.equal(state.telemetry.firmware, '1.0.16 +344d4866');
    const explanation = { schemaVersion: 1, observation: 'configuration-response', evidenceIds: ['research/artifacts/steelseries-rival5-20261021.json'], writeSequence: 'set-readback-save-readback', powerCyclePersistence: 'unverified', sourceFirmware: '1.0.16 +344d4866' };
    assert.deepEqual(state.featureMeta, { dpi: explanation, pollingRate: explanation });
    assert.deepEqual(JSON.parse(JSON.stringify(state.featureMeta)), state.featureMeta);
    assert.equal(state.dpi.current, 800); assert.deepEqual([state.dpi.min, state.dpi.max, state.dpi.step], [100, 18000, 100]);
    assert.deepEqual(state.telemetry.dpiStages, pairs(400, 800, 1600)); assert.equal(state.activeDpiStage.current, 2); assert.equal(state.pollingRate.current, 1000);
    assert.deepEqual(state.dpiTable, { min: 100, max: 18000, step: 100, minStages: 1, maxStages: 5, axes: 'linked' }); assert.equal(state.buttonActions.buttons.length, 5); assert.equal(state.macros, undefined);
    assert.deepEqual(d.sent[0], Uint8Array.from([0x90, ...new Array(63).fill(0)])); assertTwoSnapshots(d.sent);
    assert.equal(d.writes().length, 0);
    state.telemetry.dpiStages[0].x = 18000; state.dpi.current = 18000;
    state.featureMeta.dpi.evidenceIds[0] = 'mutated';
    const fresh = await s.read();
    assert.equal(fresh.dpi.current, 800); assert.equal(d.codes[0], 4);
    assert.deepEqual(fresh.featureMeta.dpi, explanation);
  } finally { await s.disconnect(); }
});

for (const firmware of ['1.0.16', '1.0.16 +00000000', '1.0.12 +344d4866']) test(`Rival 5 rejects unreviewed full firmware ${firmware}`, async () => {
  const d = new Rival5Device(); d.firmware = firmware; const s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try { await assert.rejects(s.connect(), /firmware/i); assert.equal(published, 0); assert.deepEqual(d.sent.map(bytes => bytes[0]), [0x90]); }
  finally { await s.disconnect(); }
});

test('Rival 5 DPI, active-stage and polling edits use literal native frames and all readback windows', async () => {
  const d = new Rival5Device(), s = session(d);
  try {
    await s.connect(); let start = d.sent.length;
    let state = await s.setDpiStage(1, 18000, consent); assert.equal(state.dpi.current, 800); assert.equal(d.codes[0], 0xd6);
    assert.deepEqual([...d.writes()[0].slice(0, 8)], [0x2d, 3, 1, 0xd6, 9, 18, 0xff, 1]); assertWriteWindows(d, start, 0x2d);
    start = d.sent.length; state = await s.setActiveDpiStage(1, consent); assert.equal(state.dpi.current, 18000);
    assert.deepEqual([...d.sent[start + cycle.length * 2].slice(0, 4)], [0x2e, 0, 0, 0]); assertWriteWindows(d, start, 0x2e);
    start = d.sent.length; state = await s.setDpi(100, consent); assert.equal(state.dpi.current, 100); assertWriteWindows(d, start, 0x2d);
    start = d.sent.length; state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500); assertWriteWindows(d, start, 0x2b);
    assert.deepEqual(d.codes.slice(3), [0xff, 1]); assert.equal(d.count, 3);
    assert.deepEqual(d.writes().map(bytes => bytes[0]), [0x2d, 0x11, 0x2e, 0x11, 0x2d, 0x11, 0x2b, 0x11]);
  } finally { await s.disconnect(); }
});

test('Rival 5 input and consent validation does zero I/O and unchanged settings never save', async () => {
  const d = new Rival5Device(), s = session(d);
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

test('Rival 5 queued writes keep their display snapshot and reject a stale second edit', async () => {
  const d = new Rival5Device(), s = session(d);
  try {
    await s.connect(); const results = await Promise.allSettled([s.setDpi(1600, consent), s.setPollingRate(500, consent)]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    assert.equal(d.poll, 1); assert.deepEqual(d.writes().map(bytes => bytes[0]), [0x2d, 0x11]);
    const sent = d.sent.length; await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.sent.length, sent);
    await s.read(); await s.setPollingRate(500, consent); assert.equal(d.poll, 2);
  } finally { await s.disconnect(); }
});

test('Rival 5 detects external changes since display and requires a fresh read before writing', async () => {
  const d = new Rival5Device(), s = session(d);
  try {
    await s.connect(); d.codes[4] = 0xfe;
    await assert.rejects(s.setDpi(1600, consent), /changed|display/i); assert.equal(d.writes().length, 0);
    const sent = d.sent.length; await assert.rejects(s.setDpi(1600, consent)); assert.equal(d.sent.length, sent);
    await s.read(); await s.setDpi(1600, consent); assert.equal(d.codes[4], 0xfe);
  } finally { await s.disconnect(); }
});

for (const command of [0x2d, 0x2e, 0x2b]) test(`Rival 5 ignored SET ${command.toString(16)} ACK cannot pass independent readback or trigger save`, async () => {
  const d = new Rival5Device(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.ignoreSettings.add(command);
    const pending = command === 0x2d ? s.setDpi(1600, consent) : command === 0x2e ? s.setActiveDpiStage(1, consent) : s.setPollingRate(500, consent);
    await assert.rejects(pending, /live readback/i); assert.equal(d.saveCalls, 0); assert.equal(published, 1);
    const sent = d.sent.length; await assert.rejects(s.setDpi(2000, consent)); assert.equal(d.sent.length, sent);
    await s.read(); assert.equal(published, 2);
  } finally { await s.disconnect(); }
});

test('Rival 5 post-save mismatch does not publish optimistic state', async () => {
  const d = new Rival5Device(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onReply = (_reply, request) => { if (request[0] === 0x11) d.poll = 2; };
    await assert.rejects(s.setDpi(1600, consent), /post-save/i); assert.equal(d.saveCalls, 1); assert.equal(published, 1);
    assert.equal((await s.read()).pollingRate.current, 500);
  } finally { await s.disconnect(); }
});

test('Rival 5 independent live readback never claims power-cycle persistence', async () => {
  const d = new Rival5Device(), s = session(d);
  try {
    await s.connect(); d.ignoreSave = true;
    const state = await s.setDpi(1600, consent); assert.equal(state.dpi.current, 1600); assert.equal(d.persisted.codes[1], 9);
    assert.equal(state.hardwareVerified, false); assert.equal(Object.hasOwn(state, 'persistenceVerified'), false);
    assert.equal(state.featureMeta.dpi.powerCyclePersistence, 'unverified');
  } finally { await s.disconnect(); }
});

for (const unknown of [1, 0xff]) test(`Rival 5 invalid enabled DPI ${unknown} hides invented telemetry and preserves raw values`, async () => {
  const d = new Rival5Device(); d.codes[0] = unknown; const original = [...d.codes], s = session(d);
  try {
    let state = await s.connect(); assert.equal(state.dpi, undefined); assert.equal(state.activeDpiStage, undefined); assert.equal(state.pollingRate.current, 1000);
    assert.equal(state.telemetry.dpiX, undefined); assert.equal(state.telemetry.dpiY, undefined); assert.equal(state.telemetry.dpiStages, undefined);
    assert.equal(Object.hasOwn(state.featureMeta, 'dpi'), false); assert.equal(state.featureMeta.pollingRate.powerCyclePersistence, 'unverified');
    const sent = d.sent.length; await assert.rejects(s.setDpi(1600, consent)); await assert.rejects(s.setDpiStage(1, 400, consent)); await assert.rejects(s.setActiveDpiStage(1, consent)); assert.equal(d.sent.length, sent);
    state = await s.setPollingRate(500, consent); assert.equal(state.pollingRate.current, 500); assert.deepEqual(d.codes, original);
    assert.equal(state.telemetry.dpiStages, undefined);
    d.codes[0] = 4; state = await s.read(); assert.equal(state.dpi.current, 800);
  } finally { await s.disconnect(); }
});

test('Rival 5 unknown polling selector hides polling alone and preserves it during DPI edits', async () => {
  const d = new Rival5Device(); d.poll = 9; const s = session(d);
  try {
    let state = await s.connect(); assert.equal(state.pollingRate, undefined); assert.equal(state.dpi.current, 800);
    assert.equal(Object.hasOwn(state.featureMeta, 'pollingRate'), false); assert.equal(state.featureMeta.dpi.powerCyclePersistence, 'unverified');
    const sent = d.sent.length; await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.sent.length, sent);
    state = await s.setDpi(1600, consent); assert.equal(state.dpi.current, 1600); assert.equal(d.poll, 9);
    d.codes[0] = 1; state = await s.read(); assert.equal(state.dpi, undefined); assert.equal(state.featureMeta, undefined);
    d.poll = 1; assert.equal((await s.read()).pollingRate.current, 1000);
  } finally { await s.disconnect(); }
});

for (const fault of ['wrong-command', 'short', 'padding', 'slot-value', 'slot-enabled', 'active', 'timeout', 'send-reject']) test(`Rival 5 ${fault} response closes unsafe transport and prevents further traffic`, async () => {
  const d = new Rival5Device(), s = session(d);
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

for (const command of [0x2d, 0x11]) test(`Rival 5 failure status on ${command.toString(16)} ACK is terminal`, async () => {
  const d = new Rival5Device(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onReply = (reply, request) => { if (request[0] === command) reply[1] = 1; };
    await assert.rejects(s.setDpi(1600, consent)); assert.equal(published, 1); assert.equal(d.saveCalls, command === 0x11 ? 1 : 0);
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); assert.equal(d.opened, false); }
});

test('Rival 5 unstable independent snapshots publish nothing and allow a deliberate reread', async () => {
  const d = new Rival5Device(), s = session(d); let published = 0, tables = 0;
  s.addEventListener('statechange', () => published++);
  d.onSend = request => { if (request[0] === 0xad && ++tables === 2) d.codes[0] = 5; };
  try {
    await assert.rejects(s.connect(), /changed|read/i); assert.equal(published, 0); assert.equal(d.writes().length, 0);
    assert.equal((await s.read()).telemetry.dpiStages[0].x, 500);
  } finally { await s.disconnect(); }
});

for (const fault of ['foreign-device', 'wrong-report-id', 'unsolicited', 'unplug']) test(`Rival 5 ${fault} event invalidates the session`, async () => {
  const d = new Rival5Device(), api = new EventTarget(), s = session(d, { hidApi: api });
  try {
    await s.connect();
    if (fault === 'unplug') {
      api.dispatchEvent(Object.assign(new Event('disconnect'), { device: new Rival5Device() }));
      await s.read(); // Unrelated disconnects must be ignored.
      api.dispatchEvent(Object.assign(new Event('disconnect'), { device: d }));
    } else if (fault === 'unsolicited') d.emitReply(new Uint8Array(64));
    else {
      d.onReply = (reply, request) => {
        if (request[0] === 0xad) { d.emitReply(reply, fault === 'wrong-report-id' ? 1 : 0, fault === 'foreign-device' ? new Rival5Device() : d); return false; }
      };
      await assert.rejects(s.read());
    }
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); assert.equal(d.opened, false); }
});

test('Rival 5 cancellation after SET prevents save and all later traffic', async () => {
  const d = new Rival5Device(), s = session(d);
  try {
    await s.connect(); d.onSend = request => { if (request[0] === 0x2d) { s.cancel(); return false; } };
    await assert.rejects(s.setDpi(1600, consent), /cancelled/i); assert.equal(d.saveCalls, 0);
    const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
  } finally { await s.disconnect(); }
});

test('Rival 5 concurrent ownership stops a losing session from closing the owner handle', async () => {
  const d = new Rival5Device(), first = session(d), second = session(d);
  try {
    const results = await Promise.allSettled([first.connect(), second.connect()]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
    await second.disconnect(); assert.equal(d.closeCalls, 0); assert.equal(d.opened, true); await first.read();
  } finally { await first.disconnect(); await second.disconnect(); }
});

test('Rival 5 cancellation during open retains reservation until the late handle closes', async () => {
  const d = new Rival5Device(); let release;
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

test('Rival 5 failed close remains owned and explicitly retryable', async () => {
  const d = new Rival5Device(), first = session(d);
  await first.connect(); d.onClose = () => { throw new Error('Synthetic close rejected'); };
  await assert.rejects(first.disconnect(), /close/i); assert.equal(d.opened, true);
  const second = session(d);
  try {
    await assert.rejects(second.connect()); await second.disconnect(); assert.equal(d.openCalls, 1); assert.equal(d.opened, true);
    d.onClose = undefined; await first.disconnect(); assert.equal(d.opened, false);
    const third = session(d); try { await third.connect(); } finally { await third.disconnect(); }
  } finally { d.onClose = undefined; await first.disconnect(); await second.disconnect(); }
});

test('Rival 5 mutating returned and event states cannot rewrite the saved display snapshot', async () => {
  const d = new Rival5Device(), s = session(d);
  s.addEventListener('statechange', event => {
    event.detail.telemetry.dpiStages[0].x = 18000;
    event.detail.pollingRate.current = 125;
  });
  try {
    const initial = await s.connect(); initial.telemetry.dpiStages[1].x = 100; initial.activeDpiStage.current = 3;
    const state = await s.setDpi(1600, consent);
    assert.equal(state.dpi.current, 1600); assert.equal(state.activeDpiStage.current, 2); assert.equal(state.pollingRate.current, 1000);
    assert.deepEqual(d.codes, [4, 18, 18, 0xff, 1]);
  } finally { await s.disconnect(); }
});

test('Rival 5 pending close retains ownership after timeout and does not create a second close attempt', async () => {
  const d = new Rival5Device(), first = session(d); await first.connect(); let release;
  d.onClose = () => new Promise(resolve => { release = resolve; });
  try {
    await assert.rejects(first.disconnect(), /timed out/i); assert.equal(d.opened, true); assert.equal(d.closeCalls, 1);
    const second = session(d); try { await assert.rejects(second.connect()); await second.disconnect(); } finally { await second.disconnect(); }
    assert.equal(d.openCalls, 1); assert.equal(d.closeCalls, 1);
    release(); await first.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1);
  } finally { release?.(); d.onClose = undefined; await first.disconnect(); }
});

test('Rival 5 rejected open leaves no traffic and releases its reservation', async () => {
  const d = new Rival5Device(); d.onOpen = () => { throw new Error('Synthetic open rejection'); }; const first = session(d);
  try { await assert.rejects(first.connect(), /open/i); assert.equal(d.sent.length, 0); }
  finally { await first.disconnect(); }
  d.onOpen = undefined; const second = session(d);
  try { await second.connect(); assert.equal(d.openCalls, 2); } finally { await second.disconnect(); }
});
