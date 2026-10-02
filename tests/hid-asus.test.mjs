import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const { ASUS_WIRED_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/asus-candidates.ts');
const codec = await vite.ssrLoadModule('/lib/protocols/asus-codec.ts');
const { createAsusSession, matchAsusAdapter } = await vite.ssrLoadModule('/lib/protocols/asus-session.ts');
const consent = { confirm: true };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const descriptor = () => ({
  usagePage: 0xff01,
  usage: 1,
  inputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }],
  outputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }],
  featureReports: [],
  children: []
});
const viewOf = bytes => {
  const backing = new Uint8Array(bytes.length + 9);
  backing.fill(0xa5);
  backing.set(bytes, 5);
  return new DataView(backing.buffer, 5, bytes.length);
};
class Device extends EventTarget {
  vendorId = 0x0b05;
  productId;
  productName = 'Synthetic ASUS';
  collections = [descriptor()];
  opened = false;
  opens = 0;
  closes = 0;
  sends = [];
  writes = [];
  profile = 1;
  active = 2;
  primary = [2, 4, 9];
  secondary = [1, 0, 7];
  constructor(candidate = ASUS_WIRED_CANDIDATES[0]) {
    super();
    this.candidate = candidate;
    this.productId = candidate.productId;
    this.settings = new Uint8Array(64);
    this.settings.set([0x12, 4, 0, 0]);
    for (let i = 0; i < candidate.dpiCount; i++) {
      const raw = [3, 7, 15, 31][i];
      this.settings[4 + i * 2] = raw;
    }
    this.settings[4 + candidate.dpiCount * 2] = 3;
    this.settings[6 + candidate.dpiCount * 2] = 2;
    this.settings[8 + candidate.dpiCount * 2] = 1;
    for (let i = 20; i < 64; i++) this.settings[i] = (i * 17 + 31) & 255;
  }
  async open() {
    this.opens++;
    if (this.onOpen) return this.onOpen();
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  profileReply() {
    const p = new Uint8Array(64);
    p.set([0x12, 0, 0, 0]);
    p.set([...this.secondary].reverse(), 4);
    p[10] = this.profile;
    p[11] = this.active;
    p.set([...this.primary].reverse(), 13);
    return p;
  }
  emit(bytes, { device = this, reportId = 0 } = {}) {
    const e = new Event('inputreport');
    e.device = device;
    e.reportId = reportId;
    e.data = viewOf(bytes);
    this.dispatchEvent(e);
  }
  async sendReport(id, data) {
    assert.equal(id, 0);
    assert.equal(this.opened, true);
    const q = Uint8Array.from(data);
    assert.equal(q.length, 64);
    this.sends.push(q);
    let reply;
    if (q[0] === 0x12) {
      assert.ok(q[1] === 0 || q[1] === 4);
      assert.equal(q[2], 0);
      reply = q[1] === 0 ? this.profileReply() : Uint8Array.from(this.settings);
    } else {
      this.writes.push(q);
      reply = Uint8Array.from(q);
      if (q[0] === 0x51) {
        assert.equal(q[1], 0x31);
        assert.equal(q[3], 0);
        assert.ok(q.slice(6).every(value => value === 0));
        if (!this.ignoreSet) {
          this.pendingSettings = Uint8Array.from(this.settings);
          this.pendingActive = this.active;
          if (q[2] < this.candidate.dpiCount) {
            this.pendingSettings[4 + q[2] * 2] = q[4];
            this.pendingSettings[5 + q[2] * 2] = q[5];
          } else if (q[2] === this.candidate.dpiCount) {
            this.pendingSettings[4 + q[2] * 2] = q[4];
            this.pendingSettings[5 + q[2] * 2] = q[5];
          } else if (q[2] === this.candidate.dpiCount + 1 || q[2] === this.candidate.dpiCount + 2) {
            this.pendingSettings[4 + q[2] * 2] = q[4];
            this.pendingSettings[5 + q[2] * 2] = q[5];
          } else if (q[2] === 9 && this.candidate.canSelectStage) this.pendingActive = q[4];
          else assert.fail('Unreviewed ASUS SET field');
        }
      } else {
        assert.deepEqual([...q.slice(0, 2)], [0x50, 3]);
        assert.ok(q.slice(2).every(value => value === 0));
        if (!this.ignoreSave && this.pendingSettings) {
          this.settings = this.pendingSettings;
          this.active = this.pendingActive;
          this.pendingSettings = undefined;
        }
      }
    }
    if (this.onSend) {
      const result = await this.onSend(q, reply);
      if (result === false) return;
      if (result instanceof Uint8Array) reply = result;
    }
    // Deliberately deliver the reply before sendReport resolves.
    this.emit(reply);
  }
}
const session = (device, extra = {}) =>
  createAsusSession(device, { timeoutMs: 200, settleAfterSaveMs: 0, ...extra });

test('wire fixtures keep all 64 bytes under report zero and use two/four-stage field offsets', () => {
  for (const candidate of ASUS_WIRED_CANDIDATES) {
    const d = new Device(candidate),
      raw = d.settings,
      parsed = codec.readAsusSettings(raw, candidate);
    assert.equal(parsed.rate, 1000);
    assert.deepEqual(parsed.stages, candidate.dpiCount === 2 ? [400, 800] : [400, 800, 1600, 3200]);
    assert.deepEqual([...codec.asusDpiPacket(2, 1200, candidate).slice(0, 7)], [81, 49, 1, 0, 11, 0, 0]);
    assert.deepEqual(
      [...codec.asusRatePacket(250, candidate).slice(0, 6)],
      [81, 49, candidate.dpiCount, 0, 1, 0]
    );
    assert.deepEqual([...codec.asusReadPacket('settings').slice(0, 5)], [18, 4, 0, 0, 0]);
    assert.deepEqual([...codec.asusSavePacket().slice(0, 4)], [80, 3, 0, 0]);
    assert.deepEqual(codec.asusReply(viewOf(raw), codec.asusReadPacket('settings')), raw);
    for (const malformed of [new Uint8Array(64), raw.slice(1), Uint8Array.from([0, ...raw])])
      assert.throws(() => codec.asusReply(viewOf(malformed), codec.asusReadPacket('settings')));
    for (const value of [0, 99, 150, candidate.dpiMax + 100, NaN, 800.5])
      assert.throws(() => codec.asusDpiPacket(1, value, candidate));
  }
});
test('only three reviewed wired identities and one real vendor report-zero channel match', () => {
  for (const candidate of ASUS_WIRED_CANDIDATES) {
    const d = new Device(candidate);
    assert.equal(matchAsusAdapter(d).model, candidate.model);
    assert.equal(d.opens, 0);
  }
  for (const mutate of [
    d => (d.vendorId = 0x1532),
    d => (d.productId = 0x1845),
    d => (d.productId = 0x18e1),
    d => (d.productId = 0x1ace),
    d => (d.collections = []),
    d => (d.collections[0].usagePage = 1),
    d => (d.collections[0].usage = 2),
    d => (d.collections[0].inputReports[0].reportId = 3),
    d => (d.collections[0].outputReports[0].items[0].reportCount = 63),
    d => (d.collections[0].inputReports[0].items = []),
    d => d.collections.push(descriptor()),
    d => d.collections[0].children.push(d.collections[0])
  ]) {
    const d = new Device();
    mutate(d);
    assert.equal(matchAsusAdapter(d), null);
    assert.throws(() => session(d));
    assert.equal(d.opens, 0);
  }
  const gladius = new Device(ASUS_WIRED_CANDIDATES[1]);
  gladius.collections[0].usagePage = 0xff00;
  assert.ok(
    matchAsusAdapter(gladius),
    'Do not invent a Gladius usage-page requirement from the Keris capture'
  );
});
test('all reviewed models read current profile, DPI stages and rates without writing or firmware gates', async () => {
  for (const candidate of ASUS_WIRED_CANDIDATES) {
    const d = new Device(candidate),
      s = session(d);
    try {
      const state = await s.connect();
      assert.equal(state.model, candidate.model);
      assert.equal(state.dpi.current, 800);
      assert.equal(state.dpi.axes, 'xy');
      assert.deepEqual(state.dpi.editableStages, candidate.dpiCount === 2 ? [1, 2] : [1, 2, 3, 4]);
      assert.equal(state.pollingRate.current, 1000);
      assert.deepEqual(state.pollingRate.options, [125, 250, 500, 1000]);
      assert.equal(state.telemetry.activeProfile, 2);
      assert.equal(state.telemetry.firmware, '2.4.9');
      assert.equal(state.settingsTarget, `asus:${candidate.productId}:1`);
      assert.equal(state.hardwareVerified, false);
      assert.equal(state.writeMode, 'experimental-device');
      assert.equal(!!state.activeDpiStage, candidate.canSelectStage);
      assert.equal(d.writes.length, 0);
      assert.equal(d.sends.length, 6);
    } finally {
      await s.disconnect();
    }
  }
});
test('one field SET and one SAVE are followed by independent full readback, preserving other bytes', async () => {
  for (const candidate of ASUS_WIRED_CANDIDATES) {
    const d = new Device(candidate),
      s = session(d);
    try {
      await s.connect();
      const initial = Uint8Array.from(d.settings),
        start = d.sends.length,
        state = await s.setDpi(1200, consent);
      assert.equal(state.dpi.current, 1200);
      assert.equal(d.settings[6], 11);
      for (let i = 0; i < 64; i++) if (i !== 6 && i !== 7) assert.equal(d.settings[i], initial[i]);
      const sequence = d.sends.slice(start),
        setIndex = sequence.findIndex(p => p[0] === 0x51),
        saveIndex = sequence.findIndex(p => p[0] === 0x50);
      assert.ok(setIndex >= 6 && saveIndex > setIndex);
      assert.ok(
        sequence.slice(setIndex + 1, saveIndex).every(p => p[0] === 0x12 && p[1] === 0),
        'Only profile guard occurs before mandatory SAVE; a pre-SAVE settings GET is not required'
      );
      assert.equal(d.writes.length, 2);
      assert.ok(sequence.slice(saveIndex + 1).some(p => p[0] === 0x12 && p[1] === 4));
      const next = await s.setDpiStage(1, 500, consent);
      assert.equal(next.dpi.current, 1200);
      assert.equal(next.telemetry.dpiStages[0].x, 500);
      assert.equal(d.profile, 1);
      assert.equal((await s.setPollingRate(250, consent)).pollingRate.current, 250);
      assert.equal(d.settings[6 + candidate.dpiCount * 2], 2);
      assert.equal(d.settings[8 + candidate.dpiCount * 2], 1);
      const writes = d.writes.length;
      await s.setPollingRate(250, consent);
      assert.equal(d.writes.length, writes);
    } finally {
      await s.disconnect();
    }
  }
});
test('active-stage choice is source-scoped and may become visible only after SAVE', async () => {
  for (const candidate of ASUS_WIRED_CANDIDATES) {
    const d = new Device(candidate),
      s = session(d);
    try {
      await s.connect();
      const start = d.sends.length;
      if (candidate.canSelectStage) {
        const state = await s.setActiveDpiStage(1, consent);
        assert.equal(state.activeDpiStage.current, 1);
        assert.equal(state.dpi.current, 400);
        assert.deepEqual([...d.writes[0].slice(0, 6)], [81, 49, 9, 0, 1, 0]);
        assert.equal(d.writes.length, 2);
      } else {
        await assert.rejects(s.setActiveDpiStage(1, consent), /unavailable/);
        assert.equal(d.sends.length, start);
      }
    } finally {
      await s.disconnect();
    }
  }
});
test('unknown current DPI stage exposes stored-stage edits without inventing active DPI', async () => {
  const d = new Device();
  d.active = 0;
  const s = session(d);
  try {
    const state = await s.connect();
    assert.equal(state.dpi, undefined);
    assert.equal(state.activeDpiStage, undefined);
    assert.deepEqual(
      state.dpiStageControls.stages.map(row => row.value),
      [400, 800, 1600, 3200]
    );
    await assert.rejects(s.setDpi(1200, consent), { code: 'unavailable' });
    assert.equal(d.writes.length, 0);
    await s.read();
    await s.setDpiStage(3, 2000, consent);
    assert.equal(d.active, 0);
    assert.equal(d.settings[8], 19);
  } finally {
    await s.disconnect();
  }
});
test('invalid writes and missing consent fail before I/O', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const start = d.sends.length;
    for (const value of [0, 150, 16001, NaN, '800']) await assert.rejects(s.setDpi(value, consent));
    for (const stage of [0, 5, 1.5]) await assert.rejects(s.setDpiStage(stage, 800, consent));
    for (const rate of [0, 200, 2000, '500']) await assert.rejects(s.setPollingRate(rate, consent));
    await assert.rejects(s.setDpi(1200));
    await assert.rejects(s.setPollingRate(500));
    assert.equal(d.sends.length, start);
  } finally {
    await s.disconnect();
  }
});
test('external settings, firmware and profile changes block stale and already queued edits', async () => {
  for (const mutate of [
    d => (d.profile = 2),
    d => (d.active = 1),
    d => d.primary[2]++,
    d => d.settings[40]++
  ]) {
    const d = new Device(),
      s = session(d);
    try {
      await s.connect();
      mutate(d);
      await assert.rejects(s.setDpi(1200, consent), /changed/);
      assert.equal(d.writes.length, 0);
      await s.read();
      await s.setPollingRate(500, consent);
      assert.equal(d.writes.length, 2);
    } finally {
      await s.disconnect();
    }
  }
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const results = await Promise.allSettled([s.setDpi(1200, consent), s.setPollingRate(500, consent)]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.writes.length, 2);
    assert.equal(d.settings[12], 3);
  } finally {
    await s.disconnect();
  }
});
test('profile changes inside reads or after SET cannot save another profile', async () => {
  for (const when of ['read', 'set']) {
    const d = new Device(),
      s = session(d);
    try {
      await s.connect();
      d.onSend = q => {
        if (when === 'read' && q[0] === 0x12 && q[1] === 4) d.profile = 2;
        if (when === 'set' && q[0] === 0x51) d.profile = 2;
      };
      await assert.rejects(s.setDpi(1200, consent), /profile/);
      assert.equal(d.writes.length, when === 'set' ? 1 : 0);
      assert.ok(d.writes.every(p => p[0] !== 0x50));
    } finally {
      await s.disconnect();
    }
  }
});
test('ignored SET/SAVE and unrelated post-save changes do not publish success or repeat a write', async () => {
  for (const fault of ['set', 'save', 'other', 'profile']) {
    const d = new Device(),
      s = session(d);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    try {
      await s.connect();
      d.ignoreSet = fault === 'set';
      d.ignoreSave = fault === 'save';
      d.onSend = q => {
        if (q[0] === 0x50) {
          if (fault === 'other') d.settings[40]++;
          if (fault === 'profile') d.profile = 2;
        }
      };
      await assert.rejects(s.setDpi(1200, consent), /readback|verified/);
      assert.equal(d.writes.length, 2);
      assert.equal(publications, 1);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});
test('unrelated, malformed and wrong-device replies are ignored; lost GETs retry within a bound', async () => {
  const d = new Device();
  let dropped = 0;
  d.onSend = (q, reply) => {
    d.emit(reply, { device: new Device() });
    d.emit(reply, { reportId: 3 });
    d.emit(reply.slice(1));
    const wrong = Uint8Array.from(reply);
    wrong[1] ^= 0x40;
    d.emit(wrong);
    if (q[0] === 0x12 && dropped++ < 2) return false;
  };
  const s = session(d, { timeoutMs: 200 });
  try {
    await s.connect();
    assert.equal(d.sends.length, 8);
    assert.equal(d.writes.length, 0);
  } finally {
    await s.disconnect();
  }
  const absent = new Device();
  absent.onSend = () => false;
  const noReply = session(absent, { timeoutMs: 200 });
  try {
    await assert.rejects(noReply.connect(), /three GET/);
    assert.equal(absent.sends.length, 3);
  } finally {
    await noReply.disconnect();
  }
});
test('error replies and missing write acknowledgements terminate without automatic SET retries', async () => {
  for (const fault of ['error', 'set-ack', 'save-ack']) {
    const d = new Device(),
      s = session(d, { timeoutMs: 200 });
    try {
      await s.connect();
      d.onSend = q => {
        if (fault === 'error' && q[0] === 0x51) {
          const p = new Uint8Array(64);
          p.set([0xff, 0xaa]);
          return p;
        }
        if ((fault === 'set-ack' && q[0] === 0x51) || (fault === 'save-ack' && q[0] === 0x50)) return false;
      };
      await assert.rejects(s.setDpi(1200, consent), /rejected|acknowledgement/);
      assert.equal(d.writes.length, fault === 'save-ack' ? 2 : 1);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});
test('ownership, unplug, cancellation, hung sends and late opens release the device', async () => {
  const d = new Device(),
    api = new EventTarget(),
    s = session(d, { hidApi: api });
  await s.connect();
  const other = session(d);
  await assert.rejects(other.connect(), /already open/);
  await other.disconnect();
  assert.equal(d.opened, true);
  const e = new Event('disconnect');
  e.device = d;
  api.dispatchEvent(e);
  await tick();
  await assert.rejects(s.setDpi(1200, consent));
  await s.disconnect();
  assert.equal(d.opened, false);
  assert.equal(d.writes.length, 0);
  for (const mode of ['cancel', 'timeout']) {
    const late = new Device();
    let release;
    late.onOpen = () =>
      new Promise(resolve => {
        release = () => {
          late.opened = true;
          resolve();
        };
      });
    const opening = session(late, { timeoutMs: 200 }),
      promise = opening.connect();
    while (!release) await tick();
    if (mode === 'cancel') opening.cancel();
    await assert.rejects(promise, /cancelled|timed out/);
    release();
    await tick();
    await opening.disconnect();
    assert.equal(late.opened, false);
    assert.equal(late.sends.length, 0);
  }
  const hung = new Device();
  hung.onSend = () => new Promise(() => {});
  const blocked = session(hung, { timeoutMs: 200 });
  try {
    await assert.rejects(blocked.connect(), /send timed out/);
    assert.equal(hung.sends.length, 1);
  } finally {
    await blocked.disconnect();
  }
});

const snappingLayouts = {
  0x195c: { field: 6, offset: 16 },
  0x1877: { field: 4, offset: 12 },
  0x18cd: { field: 4, offset: 12 }
};
test('ASUS snapping codec preserves the two- and four-preset wire differences and unknown values', () => {
  for (const c of ASUS_WIRED_CANDIDATES) {
    const d = new Device(c),
      { field, offset } = snappingLayouts[c.productId];
    for (const enabled of [false, true]) {
      const packet = codec.asusAngleSnappingPacket(enabled, c),
        expected = new Uint8Array(64);
      expected.set([81, 49, field, 0, Number(enabled), 0]);
      assert.deepEqual(packet, expected);
      new DataView(d.settings.buffer).setUint16(offset, Number(enabled), true);
      assert.equal(codec.readAsusSettings(d.settings, c).angleSnapping, enabled);
    }
    for (const raw of [2, 256, 65535]) {
      new DataView(d.settings.buffer).setUint16(offset, raw, true);
      assert.equal(codec.readAsusSettings(d.settings, c).angleSnapping, undefined);
    }
    for (const value of [0, 1, 'true', null, undefined])
      assert.throws(() => codec.asusAngleSnappingPacket(value, c));
  }
});
for (const candidate of ASUS_WIRED_CANDIDATES)
  test(`${candidate.model}: snapping uses one SET/SAVE and complete independent readback`, async () => {
    const d = new Device(candidate),
      s = session(d);
    try {
      const initial = await s.connect();
      assert.equal(initial.angleSnapping.current, true);
      const before = d.settings.slice(),
        { field, offset } = snappingLayouts[candidate.productId];
      const next = await s.setAngleSnapping(false, consent);
      assert.equal(next.angleSnapping.current, false);
      assert.equal(d.writes.length, 2);
      assert.deepEqual([...d.writes[0].slice(0, 6)], [81, 49, field, 0, 0, 0]);
      before[offset] = 0;
      before[offset + 1] = 0;
      assert.deepEqual(d.settings, before);
      assert.equal(next.dpi.current, initial.dpi.current);
      assert.equal(next.settingsTarget, initial.settingsTarget);
      const count = d.writes.length;
      await s.setAngleSnapping(false, consent);
      assert.equal(d.writes.length, count);
      assert.equal((await s.setAngleSnapping(true, consent)).angleSnapping.current, true);
      assert.equal(d.writes.length, count + 2);
    } finally {
      await s.disconnect();
    }
  });
test('ASUS unknown snapping disables only that edit and leaves its raw bytes untouched', async () => {
  for (const candidate of ASUS_WIRED_CANDIDATES) {
    const d = new Device(candidate),
      { offset } = snappingLayouts[candidate.productId];
    new DataView(d.settings.buffer).setUint16(offset, 256, true);
    const s = session(d);
    try {
      const state = await s.connect();
      assert.equal(state.angleSnapping, undefined);
      const n = d.sends.length;
      await assert.rejects(s.setAngleSnapping(true, consent));
      assert.equal(d.sends.length, n);
      await s.setPollingRate(500, consent);
      assert.equal(new DataView(d.settings.buffer).getUint16(offset, true), 256);
    } finally {
      await s.disconnect();
    }
  }
});

const debounceLayouts = {
  0x195c: { field: 5, offset: 14 },
  0x1877: { field: 3, offset: 10 },
  0x18cd: { field: 3, offset: 10 }
};
test('ASUS debounce uses source enum codes rather than milliseconds on the wire', () => {
  const pairs = [
    [12, 2],
    [16, 3],
    [20, 4],
    [24, 5],
    [28, 6],
    [32, 7]
  ];
  for (const c of ASUS_WIRED_CANDIDATES) {
    const d = new Device(c),
      { field, offset } = debounceLayouts[c.productId];
    for (const [ms, code] of pairs) {
      const expected = new Uint8Array(64);
      expected.set([81, 49, field, 0, code, 0]);
      assert.deepEqual(codec.asusDebouncePacket(ms, c), expected);
      new DataView(d.settings.buffer).setUint16(offset, code, true);
      assert.equal(codec.readAsusSettings(d.settings, c).debounceMs, ms);
    }
    for (const raw of [0, 1, 8, 256, 65535]) {
      new DataView(d.settings.buffer).setUint16(offset, raw, true);
      assert.equal(codec.readAsusSettings(d.settings, c).debounceMs, undefined);
    }
    for (const ms of [0, 4, 8, 13, 33, NaN, Infinity, '12', null])
      assert.throws(() => codec.asusDebouncePacket(ms, c));
  }
});
for (const candidate of ASUS_WIRED_CANDIDATES)
  test(`${candidate.model}: six debounce settings preserve DPI, snapping, profile and unknown bytes`, async () => {
    const d = new Device(candidate),
      s = session(d);
    try {
      let state = await s.connect();
      assert.deepEqual(state.debounce, {
        current: 12,
        min: 12,
        max: 32,
        step: 4,
        values: [12, 16, 20, 24, 28, 32]
      });
      const expected = d.settings.slice(),
        { field, offset } = debounceLayouts[candidate.productId];
      let writes = 0;
      for (const [ms, code] of [
        [12, 2],
        [16, 3],
        [20, 4],
        [24, 5],
        [28, 6],
        [32, 7],
        [12, 2]
      ]) {
        const change = state.debounce.current !== ms;
        state = await s.setDebounce(ms, consent);
        if (change) writes += 2;
        new DataView(expected.buffer).setUint16(offset, code, true);
        assert.deepEqual(d.settings, expected);
        assert.equal(state.debounce.current, ms);
        assert.equal(state.angleSnapping.current, true);
        assert.equal(d.writes.length, writes);
        if (change) assert.deepEqual([...d.writes.at(-2).slice(0, 6)], [81, 49, field, 0, code, 0]);
      }
    } finally {
      await s.disconnect();
    }
  });
test('ASUS unknown debounce does not suppress snapping or polling and is never clamped or overwritten', async () => {
  for (const candidate of ASUS_WIRED_CANDIDATES) {
    const d = new Device(candidate),
      { offset } = debounceLayouts[candidate.productId];
    d.settings[offset] = 0;
    const s = session(d);
    try {
      const state = await s.connect();
      assert.equal(state.debounce, undefined);
      assert.equal(state.angleSnapping.current, true);
      const n = d.sends.length;
      await assert.rejects(s.setDebounce(16, consent));
      assert.equal(d.sends.length, n);
      await s.setAngleSnapping(false, consent);
      assert.equal(d.settings[offset], 0);
      await s.setPollingRate(500, consent);
      assert.equal(d.settings[offset], 0);
    } finally {
      await s.disconnect();
    }
  }
});

// Queue item "ASUS", audits/asus/AUDIT.json. The three read-path value conditions are this
// build's, not the device's: ASUS's own Gear Link reads the same two replies and its whole
// validation is a length test. getMouseDeviceInfo takes t[10] and t[11] unbounded;
// getPerformanceInfo takes four (F(s,n)+1)*base DPI words and the raw rate word unbounded,
// with function F(e,t){return e[t]|e[t+1]<<8}. Two independent gearlink.asus.com builds
// (1.00.06-6802 and 1.00.04-6934) agree. So an unreadable value costs the field, not the
// device -- and the DPI table is withheld whole, never shortened.
test('an ASUS value this build cannot read is reported, not thrown away', () => {
  const candidate = ASUS_WIRED_CANDIDATES[0];
  const d = new Device(candidate);

  // A DPI word above the model ceiling. (u16+1)*100 is always a whole 100-step, so the
  // ceiling is the only condition the round trip can still fail.
  const dpi = Uint8Array.from(d.settings);
  dpi[4] = 0xff;
  dpi[5] = 0xff;
  const dpiReading = codec.readAsusSettings(dpi, candidate);
  assert.equal(dpiReading.issues.length, 1);
  assert.equal(dpiReading.issues[0].field, 'dpi');
  assert.equal(dpiReading.stages, null, 'the table is withheld whole, never shortened');
  assert.deepEqual([...dpiReading.raw], [...dpi], 'the record is preserved verbatim');
  assert.equal(dpiReading.rate, 1000, 'an unreadable DPI never costs the polling rate');

  // A polling code outside the four this build reads.
  const rate = Uint8Array.from(d.settings);
  rate[4 + candidate.dpiCount * 2] = 4;
  const rateReading = codec.readAsusSettings(rate, candidate);
  assert.equal(rateReading.issues[0].field, 'polling-rate');
  assert.equal(rateReading.rate, undefined, 'no rate is substituted for an unknown code');
  assert.deepEqual(
    rateReading.stages,
    candidate.dpiCount === 2 ? [400, 800] : [400, 800, 1600, 3200],
    'an unreadable rate never costs the DPI table'
  );

  // Profile bank and active stage, both from the 0x12/0x00 reply.
  d.profile = 3;
  const bank = d.profileReply();
  d.profile = 1;
  const bankReading = codec.readAsusProfile(bank, candidate);
  assert.equal(bankReading.issues[0].field, 'profile');
  assert.equal(bankReading.profile, 3, 'the raw byte is preserved');

  d.active = 9;
  const stage = d.profileReply();
  d.active = 2;
  const stageReading = codec.readAsusProfile(stage, candidate);
  assert.equal(stageReading.issues[0].field, 'active-stage');
  assert.equal(stageReading.activeStage, null, 'an out-of-range stage is never used as an index');

  // Framing stays fatal on both replies.
  assert.throws(
    () => codec.readAsusSettings(d.settings.slice(0, 63), candidate),
    /Invalid ASUS settings reply\./
  );
  const echo = Uint8Array.from(d.settings);
  echo[1] = 5;
  assert.throws(() => codec.readAsusSettings(echo, candidate), /Invalid ASUS settings reply\./);
  assert.throws(
    () => codec.readAsusProfile(d.profileReply().slice(0, 63), candidate),
    /Invalid ASUS profile reply\./
  );
});

test('an unreadable ASUS value costs the field and the writes, not the device', async () => {
  for (const [name, mutate, withheld] of [
    [
      'dpi',
      d => {
        d.settings[4] = 0xff;
        d.settings[5] = 0xff;
      },
      'dpi'
    ],
    [
      'polling-rate',
      d => {
        d.settings[4 + d.candidate.dpiCount * 2] = 4;
      },
      'polling-rate'
    ],
    [
      'active-stage',
      d => {
        d.active = 9;
      },
      'dpi'
    ]
  ]) {
    const d = new Device(ASUS_WIRED_CANDIDATES[0]);
    mutate(d);
    const s = session(d);
    let severed = 0;
    s.addEventListener('disconnect', () => {
      severed++;
    });
    try {
      const state = await s.connect();
      assert.equal(severed, 0, `${name}: the device must survive`);
      assert.equal(state.writeMode, 'read-only', name);
      const issue = (state.featureIssues ?? []).find(row => row.feature === withheld);
      assert.ok(issue, `${name}: the field is named`);
      assert.equal(issue.kind, 'limitation');
      assert.match(issue.message, /preserved/);
      if (name === 'polling-rate') {
        assert.equal(state.pollingRate, undefined, 'no rate is substituted for an unknown code');
        assert.equal(state.telemetry.pollingRateHz, undefined, name);
        assert.ok(state.telemetry.dpiStages, 'an unreadable rate never costs the DPI table');
      } else if (name === 'dpi') {
        assert.equal(state.dpi, undefined, 'a shortened table would renumber the stages');
        assert.equal(state.dpiStageControls, undefined, name);
        assert.equal(state.telemetry.dpiStages, undefined, 'the table is withheld whole');
      } else {
        // The active stage is unreadable; the stored table is not. Only state.dpi goes,
        // because it is the one that indexes stages[active-1]. Withholding the readable
        // table as well would be over-withholding, and the null-active path already exists.
        assert.equal(state.dpi, undefined, name);
        assert.equal(state.activeDpiStage, undefined, name);
        assert.equal(state.telemetry.activeStage, undefined, 'no stage is assumed current');
        assert.deepEqual(
          state.dpiStageControls.stages.map(row => row.value),
          [400, 800, 1600, 3200],
          'the readable table is still shown'
        );
      }
      const before = d.writes.length;
      await assert.rejects(s.setDpi(1600, consent), /read-only/, name);
      await assert.rejects(s.setPollingRate(500, consent), /read-only/, name);
      assert.equal(d.writes.length, before, `${name}: a read-only device receives no write`);
      assert.equal(severed, 0, `${name}: refusing a write must not disconnect`);
    } finally {
      await s.disconnect();
    }
  }
});

// Review finding: a bank byte this build cannot read must not be published as a bank.
// settingsTarget scopes drafts and activeProfile is rendered as "Profile N"; both would
// name a fourth bank on a three-bank device.
test('an unreadable ASUS profile bank is not published as one', async () => {
  const d = new Device(ASUS_WIRED_CANDIDATES[0]);
  d.profile = 3;
  const s = session(d);
  let severed = 0;
  s.addEventListener('disconnect', () => {
    severed++;
  });
  try {
    const state = await s.connect();
    assert.equal(severed, 0);
    assert.equal(state.writeMode, 'read-only');
    assert.equal(
      state.settingsTarget,
      `asus:${d.productId}:unknown`,
      'drafts are not scoped under a bank that does not exist'
    );
    assert.equal(state.telemetry.activeProfile, undefined, 'no bank is rendered');
    assert.ok(state.telemetry.dpiStages, 'the table itself is readable and stays');
    const issue = (state.featureIssues ?? []).find(row => row.feature === 'profile');
    assert.ok(issue);
    assert.match(issue.message, /no bank is assumed/);
    const before = d.writes.length;
    await assert.rejects(s.setDpi(1600, consent), /read-only/);
    assert.equal(d.writes.length, before);
  } finally {
    await s.disconnect();
  }
});
