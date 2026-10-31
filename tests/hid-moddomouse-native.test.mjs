import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { ModdoNativeDevice, moddoNativeChannel, fixtureKind } from './helpers/moddomouse-native-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const native = await vite.ssrLoadModule('/lib/protocols/moddomouse-native-session.ts');
const consent = { confirm: true };
const session = (device, options = {}) => native.createModdoNativeSession(device, { confirmRead: true, timeoutMs: 100, ...options });
const cycle = [3, 2, 13, 10, 3], doubleCycle = [...cycle, ...cycle];
const turn = () => new Promise(resolve => setImmediate(resolve));
const read16 = (bytes, index) => bytes[index] | bytes[index + 1] << 8;
function assertWriteWindow(device, start) {
  const rows = device.events.slice(start), sets = rows.filter(row => row.kind === 'set');
  assert.equal(sets.length, 1); assert.equal(sets[0].id, 2); assert.equal(sets[0].bytes.length, 11);
  const index = rows.findIndex(row => row.kind === 'set');
  assert.deepEqual(rows.slice(0, index).map(row => row.id), doubleCycle);
  assert.deepEqual(rows.slice(index + 1).map(row => row.id), doubleCycle);
}

test('Moddo native fixture is independent synthetic source evidence', () => assert.match(fixtureKind, /not a hardware capture/));

test('Moddo native accepts only explicit USB candidates and root usages, without assigning connection roles', () => {
  for (const productId of [1, 2]) for (const usage of [1, 2]) {
    const d = new ModdoNativeDevice(); d.productId = productId; d.collections = [moddoNativeChannel(usage)];
    const match = native.matchModdoNativeAdapter(d);
    assert.equal(match.adapterId, 'moddomouse-config'); assert.equal(match.connection, 'unknown'); assert.equal(match.hardwareVerified, false);
    assert.equal(d.openCalls, 0); assert.equal(d.events.length, 0);
  }
});

const invalidDescriptors = [
  ['vendor', d => d.vendorId = 0x2fe4], ['unlisted PID', d => d.productId = 3],
  ['no collection', d => d.collections = []], ['wrong page', d => d.collections[0].usagePage = 0xff00],
  ['wrong usage', d => d.collections[0].usage = 3], ['duplicate roots', d => d.collections.push(moddoNativeChannel())],
  ['nested candidate', d => d.collections = [{ usagePage: 1, usage: 2, children: [moddoNativeChannel()], featureReports: [], inputReports: [], outputReports: [] }]],
  ['required Feature in protected child', d => d.collections[0].children.push({ usagePage: 1, usage: 6, children: [], featureReports: [d.collections[0].featureReports.shift()], inputReports: [], outputReports: [] })],
  ['missing children', d => d.collections[0].children = undefined],
  ['null collection', d => d.collections = [null]],
  ['duplicate Feature', d => d.collections[0].featureReports.push(d.collections[0].featureReports[0])],
  ['duplicate outside root', d => d.collections.push({ ...moddoNativeChannel(), usagePage: 0xff01, usage: 9 })],
  ['required Feature moved to output', d => d.collections[0].outputReports.push(d.collections[0].featureReports.shift())],
  ['null Feature', d => d.collections[0].featureReports[0] = null],
  ['null item', d => d.collections[0].featureReports[0].items = [null]],
  ['fractional width', d => d.collections[0].featureReports[0].items[0].reportSize = 7.5],
  ['negative count', d => d.collections[0].featureReports[0].items[0].reportCount = -11],
];
for (const id of [2, 3, 10, 13]) invalidDescriptors.push([`wrong Feature${id} size`, d => d.collections[0].featureReports.find(report => report.reportId === id).items[0].reportCount--]);
for (const [label, mutate] of invalidDescriptors) test(`Moddo native rejects ${label} descriptor before opening`, () => {
  const d = new ModdoNativeDevice(); mutate(d);
  assert.equal(native.matchModdoNativeAdapter(d), null); assert.equal(d.openCalls, 0); assert.equal(d.events.length, 0);
});

test('Moddo native descriptor gate permits unused native report IDs without guessing the full descriptor', () => {
  const d = new ModdoNativeDevice(), root = d.collections[0];
  root.outputReports.push({ reportId: 11, items: [{ reportSize: 8, reportCount: 1 }] });
  root.featureReports.push({ reportId: 15, items: [{ reportSize: 8, reportCount: 25 }] });
  root.inputReports.push({ reportId: 4, items: [{ reportSize: 8, reportCount: 8 }] });
  root.children.push({ usagePage: 1, usage: 6, children: [], featureReports: [], inputReports: [], outputReports: [] });
  assert.equal(native.matchModdoNativeAdapter(d).adapterId, 'moddomouse-config');
});

test('Moddo native requires explicit read consent before opening or querying', async () => {
  const d = new ModdoNativeDevice(), s = native.createModdoNativeSession(d);
  try { await assert.rejects(s.connect(), /confirm/i); assert.equal(d.openCalls, 0); assert.equal(d.events.length, 0); }
  finally { await s.disconnect(); assert.equal(d.closeCalls, 0); }
});

test('Moddo native connect independently reads full identity/config/click/expansion twice with numbered offset views', async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try {
    const state = await s.connect();
    assert.deepEqual(d.reads.map(row => row.id), doubleCycle); assert.equal(d.writes.length, 0);
    assert.equal(state.adapterId, 'moddomouse-config'); assert.equal(state.connection, 'unknown'); assert.equal(state.hardwareVerified, false);
    assert.equal(state.writeMode, 'experimental-device'); assert.equal(state.dpi.current, 1600);
    assert.equal(state.telemetry.dpiX, 1600); assert.equal(state.telemetry.dpiY, 800);
    assert.equal(state.pollingRate.current, 1000); assert.equal(state.liftOffDistance.current, 1); assert.equal(state.angleTuning.current, -2);
    assert.equal(state.buttonActions.keyboard.usages.length, 93); assert.equal(state.macros, undefined); assert.equal(state.sleepTimeout, undefined); assert.equal(state.dpiTable, undefined);
    assert.equal(state.settingGroups.find(group => group.id === 'moddo-sleep-timeout').fields[0].current, 30);
    state.dpi.current = 50; state.telemetry.dpiY = 50;
    assert.equal((await s.read()).dpi.current, 1600); assert.equal(read16(d.reports.get(2), 5), 800);
  } finally { await s.disconnect(); assert.equal(d.closeCalls, 1); }
});

for (const [label, change] of [
  ['mouse absent', bytes => bytes.fill(0, 4, 8)], ['mouse category', bytes => bytes[15] = 0xc0],
  ['receiver category', bytes => bytes[11] = 0xb0], ['deep sleep', bytes => bytes[22] = 1],
]) test(`Moddo native rejects ${label} identity without publishing settings`, async () => {
  const d = new ModdoNativeDevice(); change(d.reports.get(3)); const s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try { await assert.rejects(s.connect()); assert.equal(published, 0); assert.equal(d.writes.length, 0); }
  finally { await s.disconnect(); }
});

test('Moddo native mouse-only identity remains unknown connection, with no receiver PID inference', async () => {
  const d = new ModdoNativeDevice(); d.reports.get(3).fill(0, 0, 4); const s = session(d);
  try { const state = await s.connect(); assert.equal(state.connection, 'unknown'); await s.setDpi(3200, consent); assert.equal(d.writes.length, 1); }
  finally { await s.disconnect(); }
});

for (const offset of [0, 4]) test(`Moddo native major2 at identity offset${offset} stays read-only`, async () => {
  const d = new ModdoNativeDevice(); d.reports.get(3)[offset] = 2; const s = session(d);
  try { const state = await s.connect(); assert.equal(state.writeMode, 'read-only'); await assert.rejects(s.setDpi(3200, consent)); assert.equal(d.writes.length, 0); }
  finally { await s.disconnect(); }
});

test('Moddo native scalar DPI preserves split Y and every unedited configuration byte', async () => {
  const d = new ModdoNativeDevice(), s = session(d), before = d.reports.get(2).slice(), clicks = d.reports.get(13).slice(), expansion = d.reports.get(10).slice();
  try {
    await s.connect(); const start = d.events.length, state = await s.setDpi(3200, consent), expected = before.slice(); expected[3] = 128; expected[4] = 12;
    assert.deepEqual(d.writes[0].bytes, expected); assert.deepEqual(d.reports.get(13), clicks); assert.deepEqual(d.reports.get(10), expansion);
    assert.equal(state.telemetry.dpiY, 800); assertWriteWindow(d, start); assert.equal(Object.hasOwn(state, 'persistenceVerified'), false);
  } finally { await s.disconnect(); }
});

test('Moddo native equal DPI axes follow scalar changes together', async () => {
  const d = new ModdoNativeDevice(); d.reports.get(2).set([64, 6], 5); const s = session(d);
  try { await s.connect(); await s.setDpi(26000, consent); assert.equal(read16(d.reports.get(2), 3), 26000); assert.equal(read16(d.reports.get(2), 5), 26000); }
  finally { await s.disconnect(); }
});

test('Moddo native ordinary setters and complete groups use only Feature2 and preserve reserved flags', async () => {
  const d = new ModdoNativeDevice(), s = session(d), before = d.reports.get(2).slice();
  try {
    await s.connect();
    for (const [method, args] of [
      ['setPollingRate', [125]], ['setLiftOffDistance', [2]], ['setAngleTuning', [-30]],
      ['setSettingGroup', ['moddo-dpi-axes', { x: 50, y: 26000 }]],
      ['setSettingGroup', ['moddo-axis-transform', { invertX: 1, invertY: 0, swapXY: 1 }]],
    ]) { const start = d.events.length; await s[method](...args, consent); assertWriteWindow(d, start); }
    assert.deepEqual([...d.reports.get(2)], [125, 0, 2, 50, 0, 144, 101, 253, 226, 255, 30]);
    assert.equal(d.reports.get(2)[7] & 248, before[7] & 248); assert.equal(d.writes.length, 5);
  } finally { await s.disconnect(); }
});

test('Moddo native invalid consent, values and incomplete groups reject without I/O', async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try {
    await s.connect(); const start = d.events.length;
    await assert.rejects(s.setDpi(3200)); await assert.rejects(s.setDpi(3200, { confirm: false }));
    for (const value of [NaN, Infinity, 0, 49, 51, 26050, '800']) await assert.rejects(s.setDpi(value, consent));
    for (const value of [0, 2000, '500', NaN]) await assert.rejects(s.setPollingRate(value, consent));
    for (const value of [0, 3, 1.5, '1']) await assert.rejects(s.setLiftOffDistance(value, consent));
    for (const value of [-31, 31, 0.5, NaN]) await assert.rejects(s.setAngleTuning(value, consent));
    for (const [id, values] of [
      ['unknown', { x: 800, y: 800 }], ['moddo-dpi-axes', { x: 800 }], ['moddo-dpi-axes', { x: 800, y: 850, extra: 1 }],
      ['moddo-axis-transform', { invertX: 1, invertY: 0 }], ['moddo-axis-transform', { invertX: 2, invertY: 0, swapXY: 0 }],
    ]) await assert.rejects(s.setSettingGroup(id, values, consent));
    assert.equal(d.events.length, start);
  } finally { await s.disconnect(); }
});

test('Moddo native unchanged settings never send SET', async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try {
    await s.connect(); await s.setDpi(1600, consent); await s.setPollingRate(1000, consent); await s.setLiftOffDistance(1, consent); await s.setAngleTuning(-2, consent);
    await s.setSettingGroup('moddo-dpi-axes', { x: 1600, y: 800 }, consent);
    await s.setSettingGroup('moddo-axis-transform', { invertX: 0, invertY: 0, swapXY: 0 }, consent);
    assert.equal(d.writes.length, 0);
  } finally { await s.disconnect(); }
});

for (const [label, mutate, missing, method, args] of [
  ['DPI', bytes => { bytes[3] = 51; bytes[4] = 0; }, 'dpi', 'setDpi', [3200]],
  ['polling', bytes => { bytes[0] = 0x55; bytes[1] = 0; }, 'pollingRate', 'setPollingRate', [500]],
  ['LOD', bytes => bytes[2] = 9, 'liftOffDistance', 'setLiftOffDistance', [2]],
  ['angle', bytes => { bytes[8] = 90; bytes[9] = 0; }, 'angleTuning', 'setAngleTuning', [2]],
]) test(`Moddo native unknown ${label} hides only its unsupported capability and preserves raw bytes`, async () => {
  const d = new ModdoNativeDevice(); mutate(d.reports.get(2)); const before = d.reports.get(2).slice(), s = session(d);
  try {
    const state = await s.connect(); assert.equal(state[missing], undefined);
    const count = d.events.length; await assert.rejects(s[method](...args, consent)); assert.equal(d.events.length, count);
    await s.setSettingGroup('moddo-axis-transform', { invertX: 1, invertY: 0, swapXY: 0 }, consent);
    const expected = before.slice(); expected[7] |= 1; assert.deepEqual(d.reports.get(2), expected);
  } finally { await s.disconnect(); }
});

for (const [label, id, offset] of [['reserved config', 2, 7], ['click', 13, 14], ['expansion', 10, 127], ['pairing', 3, 21], ['board', 3, 12], ['minimum board', 3, 17], ['firmware', 3, 7]]) test(`Moddo native detects stale ${label} and requires deliberate refresh`, async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try {
    await s.connect(); d.reports.get(id)[offset] ^= 128;
    await assert.rejects(s.setDpi(3200, consent)); assert.equal(d.writes.length, 0);
    const count = d.events.length; await assert.rejects(s.setDpi(3200, consent)); assert.equal(d.events.length, count);
    await s.read(); await s.setDpi(3200, consent); assert.equal(d.writes.length, 1);
  } finally { await s.disconnect(); }
});

test('Moddo native queued commands retain the displayed revision', async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try {
    await s.connect(); const results = await Promise.allSettled([s.setDpi(3200, consent), s.setPollingRate(500, consent)]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected'); assert.equal(d.writes.length, 1); assert.equal(read16(d.reports.get(2), 0), 1000);
    const count = d.events.length; await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.events.length, count);
    await s.read(); await s.setPollingRate(500, consent); assert.equal(read16(d.reports.get(2), 0), 500);
  } finally { await s.disconnect(); }
});

test('Moddo native captures mutable group input and consent before queuing', async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try {
    await s.connect(); const values = { x: 3200, y: 6400 }, permission = { confirm: true };
    const pending = s.setSettingGroup('moddo-dpi-axes', values, permission); values.x = 50; values.y = 50; permission.confirm = false;
    await pending; assert.equal(read16(d.reports.get(2), 3), 3200); assert.equal(read16(d.reports.get(2), 5), 6400);
  } finally { await s.disconnect(); }
});

for (const id of [2, 3, 10, 13]) test(`Moddo native post-SET Feature${id} mismatch is terminal and publishes nothing optimistic`, async () => {
  const d = new ModdoNativeDevice(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onWrite = () => d.reports.get(id)[id === 3 ? 21 : 0] ^= 1;
    await assert.rejects(s.setDpi(3200, consent)); assert.equal(published, 1); assert.equal(d.writes.length, 1);
    const count = d.events.length; await assert.rejects(s.read()); await assert.rejects(s.setDpi(6400, consent)); assert.equal(d.events.length, count);
  } finally { await s.disconnect(); assert.equal(d.closeCalls, 1); }
});

test('Moddo native successful SET promise without changed GET image cannot confirm write', async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try { await s.connect(); d.ackOnly = true; await assert.rejects(s.setDpi(3200, consent)); assert.equal(d.writes.length, 1); const count = d.events.length; await assert.rejects(s.read()); assert.equal(d.events.length, count); }
  finally { await s.disconnect(); }
});

test('Moddo native rejected SET after possible application is terminal with no retry', async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try {
    await s.connect(); d.onWrite = () => { throw new Error('Synthetic transport failed after device applied SET'); };
    await assert.rejects(s.setDpi(3200, consent)); assert.equal(read16(d.reports.get(2), 3), 3200);
    const count = d.events.length; await assert.rejects(s.setDpi(6400, consent)); assert.equal(d.events.length, count); assert.equal(d.writes.length, 1);
  } finally { await s.disconnect(); }
});

test('Moddo native pending SET timeout and late completion never cause a retry or optimistic publication', async () => {
  const d = new ModdoNativeDevice(), s = session(d); let release, published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onWrite = () => new Promise(resolve => release = resolve);
    await assert.rejects(s.setDpi(3200, consent), /timed out/i); assert.equal(d.writes.length, 1); assert.equal(published, 1);
    release(); await turn(); const count = d.events.length;
    await assert.rejects(s.read()); await assert.rejects(s.setDpi(6400, consent)); assert.equal(d.events.length, count); assert.equal(published, 1);
  } finally { await s.disconnect(); }
});

test('Moddo native GET rejection after SET is terminal and does not repeat SET', async () => {
  const d = new ModdoNativeDevice(), s = session(d); let published = 0;
  s.addEventListener('statechange', () => published++);
  try {
    await s.connect(); d.onWrite = () => { d.onRead = () => { throw new Error('Synthetic post-SET GET failure'); }; };
    await assert.rejects(s.setDpi(3200, consent)); assert.equal(published, 1); assert.equal(d.writes.length, 1);
    const count = d.events.length; await assert.rejects(s.read()); assert.equal(d.events.length, count);
  } finally { await s.disconnect(); }
});

for (const fault of ['wrong prefix', 'truncated', 'extra byte', 'GET rejection', 'GET timeout']) test(`Moddo native ${fault} fails closed`, async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  if (fault === 'GET rejection') d.onRead = () => { throw new Error('Synthetic GET rejected'); };
  if (fault === 'GET timeout') d.onRead = () => new Promise(() => {});
  d.onResponse = (_id, bytes) => { if (fault === 'wrong prefix') bytes[0] ^= 1; if (fault === 'truncated') return bytes.slice(0, -1); if (fault === 'extra byte') return Uint8Array.from([...bytes, 0]); return bytes; };
  try { await assert.rejects(s.connect()); const count = d.events.length; await assert.rejects(s.read()); assert.equal(d.events.length, count); assert.equal(d.writes.length, 0); }
  finally { await s.disconnect(); assert.equal(d.closeCalls, 1); }
});

test('Moddo native identity bookend changes prevent publication', async () => {
  const d = new ModdoNativeDevice(), s = session(d); let identities = 0, published = 0;
  d.onRead = id => { if (id === 3 && ++identities === 2) d.reports.get(3)[21]++; }; s.addEventListener('statechange', () => published++);
  try { await assert.rejects(s.connect()); assert.equal(published, 0); assert.equal(d.writes.length, 0); }
  finally { await s.disconnect(); }
});

test('Moddo native independent snapshot mismatch prevents publication', async () => {
  const d = new ModdoNativeDevice(), s = session(d); let configs = 0, published = 0;
  d.onRead = id => { if (id === 2 && ++configs === 2) d.reports.get(2)[10]++; }; s.addEventListener('statechange', () => published++);
  try { await assert.rejects(s.connect()); assert.equal(published, 0); assert.equal(d.writes.length, 0); }
  finally { await s.disconnect(); }
});

test('Moddo native cancellation during pending Feature read prevents late publication and closes once', async () => {
  const d = new ModdoNativeDevice(), s = session(d); let release, published = 0;
  d.onRead = () => new Promise(resolve => release = resolve); s.addEventListener('statechange', () => published++);
  const pending = s.connect(); await turn(); s.cancel();
  await assert.rejects(pending); release?.(); await turn(); await s.disconnect();
  assert.equal(published, 0); assert.equal(d.closeCalls, 1); assert.equal(d.writes.length, 0);
});

test('Moddo native HID disconnect during pending GET is terminal', async () => {
  const d = new ModdoNativeDevice(), hidApi = new EventTarget(), s = session(d, { hidApi }); let release;
  d.onRead = () => new Promise(resolve => release = resolve);
  const pending = s.connect(); await turn(); hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device: d }));
  await assert.rejects(pending); release?.(); const count = d.events.length; await assert.rejects(s.read()); assert.equal(d.events.length, count);
  await s.disconnect(); assert.equal(d.closeCalls, 1);
});

test('Moddo native cannot take an already opened unowned HID handle', async () => {
  const d = new ModdoNativeDevice(); d.opened = true; const s = session(d);
  try { await assert.rejects(s.connect()); assert.equal(d.events.length, 0); }
  finally { await s.disconnect(); assert.equal(d.closeCalls, 0); assert.equal(d.opened, true); }
});

test('Moddo native cancellation waits for a pending open before closing owned handle', async () => {
  const d = new ModdoNativeDevice(), s = session(d); let release;
  d.onOpen = () => new Promise(resolve => release = resolve);
  const pending = s.connect(); await turn(); s.cancel(); await assert.rejects(pending);
  assert.equal(d.closeCalls, 0); assert.equal(d.events.length, 0); release(); await turn();
  await s.disconnect(); assert.equal(d.closeCalls, 1); assert.equal(d.opened, false);
});

test('Moddo native descriptor mutation after display stops commands before SET', async () => {
  const d = new ModdoNativeDevice(), s = session(d);
  try {
    await s.connect(); const count = d.events.length; d.collections[0].featureReports[0].items[0].reportCount--;
    await assert.rejects(s.setDpi(3200, consent)); assert.equal(d.events.length, count); assert.equal(d.writes.length, 0);
    await assert.rejects(s.read()); assert.equal(d.events.length, count);
  } finally { await s.disconnect(); }
});

test('Moddo native two sessions share ownership without closing the active owner', async () => {
  const d = new ModdoNativeDevice(), first = session(d), second = session(d);
  try { await first.connect(); const count = d.events.length; await assert.rejects(second.connect()); await second.disconnect(); assert.equal(d.closeCalls, 0); assert.equal(d.events.length, count); assert.equal((await first.read()).dpi.current, 1600); }
  finally { await first.disconnect(); await second.disconnect(); assert.equal(d.closeCalls, 1); }
});
