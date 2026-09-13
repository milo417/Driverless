import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite = await createServer({root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  appType: 'custom', optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false}});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/roccat-codec.ts');
const {createRoccatSession, matchRoccatAdapter} = await vite.ssrLoadModule('/lib/protocols/roccat-session.ts');
const consent = {confirm: true};
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const descriptor = () => ({usagePage: 0xff00, usage: 1, children: [], inputReports: [], outputReports: [],
  featureReports: [4, 5, 6].map(reportId => ({reportId, items: [{reportSize: 8, reportCount: reportId === 6 ? 40 : 2}]}))});
function checksum(bytes) {
  const value = bytes.slice(0, -2).reduce((sum, byte) => sum + byte, 0);
  bytes[bytes.length - 2] = value & 255; bytes[bytes.length - 1] = value >> 8;
  return bytes;
}
function fixture(profile = 2) {
  // Independent wire fixture: the native source's 41-byte packed report.
  return Uint8Array.from(checksum([6, 41, profile, 0, 6, 6, 31,
    3, 7, 15, 23, 31, 3, 9, 17, 23, 31, 2, 3, 0xa5, 1, 2, 3,
    30, 1, 2, 3, 30, 23, 45, 67, 30, 89, 123, 147, 30, 201, 210, 220, 0, 0]));
}
function view(bytes) {
  const backing = new Uint8Array(bytes.length + 9); backing.fill(0xcc); backing.set(bytes, 4);
  return new DataView(backing.buffer, 4, bytes.length);
}
class Device extends EventTarget {
  vendorId = 0x1e7d; productId = 0x2e24; productName = 'Synthetic Kone EMP'; collections = [descriptor()];
  opened = false; opens = 0; closes = 0; activeProfile = 2; selected = -1;
  reports = Array.from({length: 5}, (_, index) => fixture(index));
  io = []; writes = []; statuses = []; prefixed = true; settingsReads = 0; profileReads = 0;
  async open() {this.opens++; if (this.onOpen) await this.onOpen(); this.opened = true;}
  async close() {this.closes++; if (this.failClose) {this.failClose--; throw new Error('Synthetic close failure');} this.opened = false;}
  async sendFeatureReport(id, payload) {
    assert.equal(this.opened, true);
    const data = [...new Uint8Array(payload.buffer ?? payload, payload.byteOffset ?? 0, payload.byteLength)];
    this.io.push({operation: 'send', id, data});
    if (id === 4) {
      assert.equal(data.length, 2); assert.equal(data[1], 0x80); assert.ok(data[0] <= 4);
      this.selected = data[0];
    } else {
      assert.equal(id, 6, 'Only read-bank selection and settings writes are allowed');
      assert.equal(data.length, 40, 'Numbered WebHID payload must exclude report ID');
      const raw = Uint8Array.from([id, ...data]);
      assert.deepEqual(raw.slice(-2), Uint8Array.from(checksum([...raw])).slice(-2));
      assert.equal(raw[1], 41); assert.ok(raw[2] <= 4);
      this.writes.push(raw);
      if (!this.ignoreWrites) this.reports[raw[2]] = raw.slice();
    }
    await this.onSend?.(id, data);
  }
  async receiveFeatureReport(id) {
    assert.equal(this.opened, true); this.io.push({operation: 'receive', id});
    let raw;
    if (id === 4) raw = Uint8Array.of(4, this.statuses.shift() ?? 1, 0);
    else if (id === 5) {this.profileReads++; raw = Uint8Array.of(5, 3, this.activeProfile);}
    else {
      assert.equal(id, 6); assert.ok(this.selected >= 0); this.settingsReads++;
      raw = this.reports[this.selected].slice();
    }
    if (this.onRead) raw = await this.onRead(id, raw);
    return view(this.prefixed ? raw : raw.slice(1));
  }
}
const session = (device, extra = {}) => createRoccatSession(device, {confirmRead: true, timeoutMs: 80, pollIntervalMs: 0, busyDelayMs: 0, ...extra});

test('EMP wire fields, nonzero DataView offsets and exact report-prefix forms', () => {
  const raw = fixture();
  for (const prefix of [true, false]) {
    const frame = codec.roccatFeature(view(prefix ? raw : raw.slice(1)), 6, 40);
    const decoded = codec.decodeRoccatSettings(frame, 2);
    assert.equal(decoded.active, 2); assert.equal(decoded.pollingRate, 1000);
    assert.deepEqual(decoded.stages[2], {x: 1600, y: 1800});
  }
  const edited = codec.patchRoccatSettings(raw, {field: 'dpi', stage: 3, value: 3200});
  assert.equal(edited[9], 31); assert.equal(edited[14], 17);
  for (let index = 0; index < 39; index++) if (index !== 9) assert.equal(edited[index], raw[index]);
  assert.equal(codec.roccatSettingsChecksum(edited), edited[39] | edited[40] << 8);
  for (const malformed of [raw.slice(1, -1), Uint8Array.from([5, ...raw.slice(1)]), new Uint8Array(42)]) {
    assert.throws(() => codec.roccatFeature(view(malformed), 6, 40));
  }
  for (const change of [r => r[1] = 43, r => r[2] = 5, r => r[6] = 0, r => r[6] = 63,
    r => r[17] = 5, r => r[18] = 4, r => r[9] = 120]) {
    const broken = [...raw]; change(broken); assert.throws(() => codec.decodeRoccatSettings(Uint8Array.from(checksum(broken))));
  }
  const badChecksum = raw.slice(); badChecksum[24]++; assert.throws(() => codec.decodeRoccatSettings(badChecksum));
  assert.throws(() => codec.decodeRoccatSettings(raw, 1));
});

test('only EMP VID/PID and unique vendor feature 4/5/6 capacities match', async () => {
  for (const change of [d => d.productId = 0x2e22, d => d.productId = 0x2dc2, d => d.vendorId = 0x1e7e,
    d => d.collections[0].usagePage = 1, d => d.collections[0].featureReports.pop(),
    d => d.collections[0].featureReports[2].items[0].reportCount = 41,
    d => d.collections[0].featureReports[0].items = [], d => d.collections.push(descriptor()),
    d => d.collections[0].children.push(d.collections[0]),
    d => d.collections = [{...descriptor(), usagePage: 1, featureReports: [], children: d.collections}]]) {
    const d = new Device(); change(d); assert.equal(matchRoccatAdapter(d), null);
    assert.throws(() => session(d)); assert.equal(d.opens, 0);
  }
  const d = new Device(); d.productName = 'Different firmware product string';
  assert.ok(matchRoccatAdapter(d)); assert.equal(d.opens, 0);
  const s = session(d, {confirmRead: false}); await assert.rejects(s.connect(), /Confirm/); assert.equal(d.opens, 0);
});

test('connect performs only read-bank selection and repeated profile-bracketed settings GETs', async () => {
  for (const prefixed of [true, false]) {
    const d = new Device(); d.prefixed = prefixed; const s = session(d);
    try {
      const state = await s.connect();
      assert.equal(state.settingsTarget, 'Profile 3'); assert.equal(state.hardwareVerified, false);
      assert.equal(state.dpi.current, 1600); assert.equal(state.dpi.axes, 'x');
      assert.deepEqual(state.dpi.stageAxes, {1: 'xy', 2: 'x', 3: 'x', 4: 'xy', 5: 'xy'});
      assert.equal(state.telemetry.dpiY, 1800); assert.equal(state.pollingRate.current, 1000);
      assert.equal(d.settingsReads, 2); assert.equal(d.profileReads, 4); assert.equal(d.writes.length, 0);
      assert.deepEqual(d.io.filter(row => row.operation === 'send').map(row => [row.id, ...row.data]), [[4, 2, 128], [4, 2, 128]]);
      state.telemetry.dpiStages[2].x = 9999; await s.setDpi(2000, consent); assert.equal(d.writes[0][9], 19);
    } finally {await s.disconnect();}
  }
});

test('single settings writes preserve lighting, sensitivities, inactive profiles and independent Y', async () => {
  const d = new Device(), s = session(d); const original = d.reports.map(row => row.slice());
  try {
    await s.connect(); const readsBefore = d.settingsReads;
    let state = await s.setDpi(2400, consent); assert.equal(state.dpi.current, 2400); assert.equal(state.telemetry.dpiY, 1800);
    assert.equal(d.writes.length, 1); assert.equal(d.settingsReads, readsBefore + 4);
    for (let index = 0; index < 39; index++) if (index !== 9) assert.equal(d.reports[2][index], original[2][index]);
    state = await s.setDpiStage(1, 1200, consent); assert.deepEqual(state.telemetry.dpiStages[0], {x: 1200, y: 1200});
    assert.equal((await s.setActiveDpiStage(1, consent)).dpi.current, 1200);
    assert.equal((await s.setPollingRate(500, consent)).pollingRate.current, 500);
    assert.equal(d.writes.length, 4);
    assert.deepEqual(d.reports[2].slice(19, 39), original[2].slice(19, 39));
    for (const index of [0, 1, 3, 4]) assert.deepEqual(d.reports[index], original[index]);
    await s.setPollingRate(500, consent); assert.equal(d.writes.length, 4, 'No-op does not SET settings');
  } finally {await s.disconnect();}
});

test('all source-defined DPI boundaries, active stages and rate codes round-trip', async () => {
  const d = new Device(), s = session(d);
  try {
    await s.connect();
    for (const value of [100, 12000]) assert.equal((await s.setDpiStage(1, value, consent)).telemetry.dpiStages[0].x, value);
    for (let stage = 1; stage <= 5; stage++) assert.equal((await s.setActiveDpiStage(stage, consent)).activeDpiStage.current, stage);
    for (const [index, rate] of [125, 250, 500, 1000].entries()) {
      assert.equal((await s.setPollingRate(rate, consent)).pollingRate.current, rate); assert.equal(d.reports[2][18], index);
    }
  } finally {await s.disconnect();}
});

test('disabled slots preserve arbitrary bytes and cannot be selected or edited', async () => {
  const d = new Device(); d.reports[2][6] = 0x15; d.reports[2][8] = 255; d.reports[2][13] = 201; checksum(d.reports[2]);
  const s = session(d);
  try {
    const state = await s.connect(); assert.deepEqual(state.dpi.editableStages, [1, 3, 5]);
    const before = d.io.length;
    await assert.rejects(s.setDpiStage(2, 800, consent), /disabled/); await assert.rejects(s.setActiveDpiStage(2, consent), /disabled/);
    assert.equal(d.io.length, before); await s.setDpi(2000, consent); assert.equal(d.reports[2][8], 255); assert.equal(d.reports[2][13], 201);
  } finally {await s.disconnect();}
});

test('invalid input or missing write consent causes zero HID traffic', async () => {
  const d = new Device(), s = session(d);
  try {
    await s.connect(); const before = d.io.length;
    for (const value of [0, 50, 12001, 150, NaN, Infinity, '800']) await assert.rejects(s.setDpi(value, consent));
    for (const stage of [0, 6, 1.5, NaN]) await assert.rejects(s.setDpiStage(stage, 800, consent));
    for (const rate of [0, 2000, '500']) await assert.rejects(s.setPollingRate(rate, consent));
    await assert.rejects(s.setDpi(800)); await assert.rejects(s.setPollingRate(500));
    assert.equal(d.io.length, before);
  } finally {await s.disconnect();}
});

test('ready polling accepts busy then ready, rejects failure and bounds endless busy', async () => {
  const d = new Device(); d.statuses = [3, 0, 1]; const s = session(d);
  try {await s.connect(); assert.equal(d.io.filter(row => row.operation === 'receive' && row.id === 4).length, 4);} finally {await s.disconnect();}
  for (const status of [2, 3, 7]) {
    const bad = new Device(); bad.statuses = Array(12).fill(status); const rejected = session(bad);
    await assert.rejects(rejected.connect()); await rejected.disconnect(); assert.equal(bad.writes.length, 0);
    assert.ok(bad.io.filter(row => row.operation === 'receive' && row.id === 4).length <= 10);
  }
});

test('stable external changes block writes until explicit refresh', async () => {
  for (const change of [d => d.activeProfile = 1, d => {d.reports[2][25]++; checksum(d.reports[2]);},
    d => {d.reports[2][4]++; checksum(d.reports[2]);}, d => {d.reports[2][18] = 0; checksum(d.reports[2]);}]) {
    const d = new Device(), s = session(d);
    try {
      await s.connect(); change(d); await assert.rejects(s.setDpi(2400, consent), /changed/); assert.equal(d.writes.length, 0);
      const after = d.io.length; await assert.rejects(s.setPollingRate(500, consent), /Refresh/); assert.equal(d.io.length, after);
      await s.read(); await s.setDpi(2400, consent); assert.equal(d.writes.length, 1);
    } finally {await s.disconnect();}
  }
});

test('profile or settings changes during reads never publish a mixed snapshot', async () => {
  for (const mode of ['profile', 'settings', 'wrong-bank', 'checksum']) {
    const d = new Device(); d.onRead = (id, raw) => {
      if (id === 6 && d.settingsReads === 1) {
        if (mode === 'profile') d.activeProfile = 1;
        if (mode === 'settings') {d.reports[2][25]++; checksum(d.reports[2]);}
        if (mode === 'wrong-bank') {raw[2] = 1; checksum(raw);}
        if (mode === 'checksum') raw[24]++;
      }
      return raw;
    };
    const s = session(d); let events = 0; s.addEventListener('statechange', () => events++);
    await assert.rejects(s.connect()); await s.disconnect(); assert.equal(events, 0); assert.equal(d.writes.length, 0);
  }
});

test('ignored writes, unrelated mutations and profile switches after SET never publish success or retry SET', async () => {
  for (const mode of ['ignored', 'lighting', 'profile', 'reject']) {
    const d = new Device(), s = session(d); let events = 0;
    try {
      await s.connect(); s.addEventListener('statechange', () => events++); d.ignoreWrites = mode === 'ignored';
      d.onSend = id => {if (id === 6) {
        if (mode === 'lighting') {d.reports[2][26]++; checksum(d.reports[2]);}
        if (mode === 'profile') d.activeProfile = 1;
        if (mode === 'reject') d.statuses = [2];
      }};
      await assert.rejects(s.setDpi(3200, consent)); assert.equal(events, 0); assert.equal(d.writes.length, 1);
      await assert.rejects(s.setDpi(4000, consent)); assert.equal(d.writes.length, 1);
    } finally {await s.disconnect();}
  }
});

test('queued edits retain invocation baseline; a second stale intent cannot overwrite the first', async () => {
  const d = new Device(), s = session(d);
  try {
    await s.connect(); const results = await Promise.allSettled([s.setDpi(2400, consent), s.setDpi(3200, consent)]);
    assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected'); assert.equal(d.writes.length, 1);
    await s.read(); await s.setDpi(3200, consent); assert.equal(d.writes.length, 2);
  } finally {await s.disconnect();}
});

test('ownership excludes competing sessions and does not close a pre-opened external handle', async () => {
  const d = new Device(), first = session(d), second = session(d);
  await first.connect(); await assert.rejects(second.connect(), /already in use/); assert.equal(d.closes, 0);
  await second.disconnect(); assert.equal(d.opened, true); await first.disconnect(); assert.equal(d.closes, 1);
  const external = new Device(); external.opened = true; const rejected = session(external);
  await assert.rejects(rejected.connect(), /already in use/); await rejected.disconnect(); assert.equal(external.closes, 0);
});

test('cancellation closes a late open without publishing state or issuing selectors', async () => {
  const d = new Device(); let release; d.onOpen = () => new Promise(resolve => release = resolve);
  const s = session(d), connecting = s.connect(); await tick(); s.cancel();
  await assert.rejects(connecting); release(); await tick(); await s.disconnect();
  assert.equal(d.opened, false); assert.equal(d.closes, 1); assert.equal(d.io.length, 0);
});

test('unplug or a feature timeout terminates pending reads and prevents later success', async () => {
  for (const mode of ['unplug', 'timeout']) {
    const d = new Device(), api = new EventTarget(); let release;
    d.onRead = (id, raw) => id === 6 ? new Promise(resolve => release = () => resolve(raw)) : raw;
    const s = session(d, {hidApi: api, timeoutMs: 25}); let events = 0; s.addEventListener('statechange', () => events++);
    const pending = s.connect(); while (!release) await tick();
    if (mode === 'unplug') {const event = new Event('disconnect'); event.device = d; api.dispatchEvent(event);}
    await assert.rejects(pending); release(); await tick(); await s.disconnect();
    assert.equal(events, 0); assert.equal(d.opened, false); assert.equal(d.writes.length, 0);
  }
});

test('a failed close remains owned until explicit disconnect retry succeeds', async () => {
  const d = new Device(), s = session(d); await s.connect(); d.failClose = 1;
  s.cancel(); await tick(); assert.equal(d.opened, true);
  const other = session(d); await assert.rejects(other.connect(), /already in use/); assert.equal(d.closes, 1);
  await s.disconnect(); assert.equal(d.opened, false); assert.equal(d.closes, 2); await other.disconnect();
});
