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
const { VALKYRIE_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/valkyrie-candidates.ts');
const codec = await vite.ssrLoadModule('/lib/protocols/valkyrie-codec.ts');
const { createValkyrieSession, matchValkyrieAdapter } = await vite.ssrLoadModule(
  '/lib/protocols/valkyrie-session.ts'
);
const consent = { confirm: true };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const descriptor = () => ({
  usagePage: 0xffff,
  usage: 2,
  inputReports: [],
  outputReports: [],
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }],
  children: []
});
const viewOf = bytes => {
  const backing = new Uint8Array(bytes.length + 9);
  backing.fill(0xa5);
  backing.set(bytes, 4);
  return new DataView(backing.buffer, 4, bytes.length);
};
// Independent device-side wire fixture. No production encoder/decoder is used.
class Device extends EventTarget {
  vendorId = 0x374a;
  productId;
  productName = 'Synthetic Valkyrie';
  collections = [descriptor()];
  opened = false;
  opens = 0;
  closes = 0;
  sends = [];
  writes = [];
  profile = 2;
  active = 1;
  firmware = 0x1709;
  rateCode = 1;
  lodCode = 1;
  angle = 0;
  motion = 1;
  ripple = 0;
  constructor(candidate = VALKYRIE_CANDIDATES[0]) {
    super();
    this.productId = candidate.productId;
    this.modelId = candidate.modelIds[0];
    this.candidate = candidate;
    this.dpi = new Uint8Array(64);
    this.dpi.set([0x90, 0xa5, this.active, 0xc7, 0x18, 0x2b, 0x3c, 0x4d]);
    const view = new DataView(this.dpi.buffer),
      xs = [400, 800, 1600, 0, 3200, 6400, 0, 0],
      ys = [400, 800, 1200, 0, 3200, 6400, 0, 0];
    for (let i = 0; i < 8; i++) {
      view.setUint16(8 + i * 2, xs[i], true);
      view.setUint16(24 + i * 2, ys[i], true);
      this.dpi.set([i + 1, 0x55 + i, 0x90 + i], 40 + i * 3);
    }
  }
  async open() {
    this.opens++;
    if (this.onOpen) return this.onOpen();
    this.opened = true;
  }
  async close() {
    this.closes++;
    if (this.onClose) return this.onClose();
    this.opened = false;
  }
  async sendFeatureReport(id, data) {
    assert.equal(id, 0);
    assert.equal(this.opened, true);
    const q = Uint8Array.from(data);
    assert.equal(q.length, 64);
    assert.equal(q.slice(0, 8).reduce((sum, value) => sum + value, 0) & 255, 255);
    this.sends.push(q);
    this.command = q;
    if (q[0] < 0x80) {
      this.writes.push(q);
      if (!this.ignoreSet) {
        if (q[0] === 0x10) {
          assert.equal(q[1], this.profile);
          assert.equal(q[3], 6);
          assert.ok(q.slice(4, 7).every(v => v === 0));
          this.active = q[2];
          this.dpi[2] = this.active;
          this.dpi.set(q.slice(8), 8);
        } else {
          assert.ok(q.slice(2, 7).every(v => v === 0));
          assert.ok(q.slice(8).every(v => v === 0));
          if (q[0] === 8) this.rateCode = q[1];
          else if (q[0] === 0x11) this.lodCode = q[1];
          else if (q[0] === 0x12) this.angle = q[1];
          else if (q[0] === 0x13) this.ripple = q[1];
          else if (q[0] === 0x14) this.motion = q[1];
          else assert.fail('Unreviewed SET');
        }
      }
    }
    if (this.onSend) return this.onSend(q);
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0);
    const q = this.command;
    assert.ok(q[0] >= 0x80);
    let reply = new Uint8Array(64);
    reply[0] = q[0];
    if (q[0] === 0x8f) {
      const view = new DataView(reply.buffer);
      view.setUint32(1, this.modelId, true);
      view.setUint16(5, this.firmware, true);
    } else if (q[0] === 0x82) reply[1] = this.profile;
    else if (q[0] === 0x90) {
      assert.equal(q[1], this.profile);
      reply = Uint8Array.from(this.dpi);
      reply[2] = this.active;
    } else if (q[0] === 0x88) reply[1] = this.rateCode;
    else if (q[0] === 0x91) reply[1] = this.lodCode;
    else if (q[0] === 0x92) reply[1] = this.angle;
    else if (q[0] === 0x93) reply[1] = this.ripple;
    else if (q[0] === 0x94) reply[1] = this.motion;
    else assert.fail('Unreviewed GET');
    if (this.onReceive) {
      const override = await this.onReceive(q, reply);
      if (override !== undefined) reply = override;
    }
    return viewOf(reply);
  }
}
const session = (device, extra = {}) =>
  createValkyrieSession(device, { timeoutMs: 200, commandDelayMs: 0, settleAfterWriteMs: 0, ...extra });

test('packet fixtures use report zero, complementary header sum, literal LE X/Y and the official rate codes', () => {
  assert.deepEqual([...codec.valkyriePacket(0x90, [2]).slice(0, 9)], [0x90, 2, 0, 0, 0, 0, 0, 0x6d, 0]);
  const d = new Device(),
    parsed = codec.decodeValkyrieDpi(d.dpi);
  assert.equal(parsed.active, 1);
  assert.deepEqual(parsed.stages[2], { x: 1600, y: 1200, rgb: 0x035792 });
  assert.deepEqual(codec.valkyrieReply(viewOf(d.dpi), 0x90), d.dpi);
  assert.equal(codec.valkyrieReply(viewOf(Uint8Array.from([0, ...d.dpi])), 0x90), null);
  assert.equal(codec.valkyrieReply(viewOf(d.dpi), 0x8f), null);
  const patched = codec.patchValkyrieDpi(parsed, 2, 2000, d.candidate),
    packet = codec.valkyrieDpiPacket(patched, 2, d.candidate);
  assert.deepEqual([...packet.slice(0, 8)], [16, 2, 1, 6, 0, 0, 0, 230]);
  assert.deepEqual([...packet.slice(12, 14)], [0xd0, 7]);
  assert.deepEqual([...packet.slice(28, 30)], [0xb0, 4]);
  assert.deepEqual(packet.slice(40), d.dpi.slice(40));
  for (const [rate, code] of [
    [125, 8],
    [250, 4],
    [500, 2],
    [1000, 1],
    [2000, 132],
    [4000, 130],
    [8000, 129]
  ]) {
    assert.equal(codec.valkyrieRatePacket(rate, d.candidate)[1], code);
    assert.equal(codec.decodeValkyrieRate(code), rate);
  }
});
test('only the three reviewed wired IDs and a unique 64-byte FFFF/2 feature-zero channel match', () => {
  for (const candidate of VALKYRIE_CANDIDATES) {
    const d = new Device(candidate);
    assert.equal(matchValkyrieAdapter(d).model, candidate.model);
    assert.equal(matchValkyrieAdapter(d).discovery, 'protocol-handshake');
    assert.equal(d.opens, 0);
  }
  for (const mutate of [
    d => (d.vendorId = 0x093a),
    d => (d.productId = 0xa329),
    d => (d.productId = 0xa333),
    d => (d.productId = 0xa336),
    d => (d.collections = []),
    d => (d.collections[0].usagePage = 1),
    d => (d.collections[0].usage = 1),
    d => (d.collections[0].featureReports[0].reportId = 9),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 65),
    d => (d.collections[0].featureReports[0].items = []),
    d => d.collections.push(descriptor()),
    d => d.collections[0].children.push(d.collections[0])
  ]) {
    const d = new Device();
    mutate(d);
    assert.equal(matchValkyrieAdapter(d), null);
    assert.throws(() => session(d));
    assert.equal(d.opens, 0);
  }
});
test('runtime whoAmI separates both Pro versions; read publishes current settings and source-scoped USB limits', async () => {
  for (const candidate of VALKYRIE_CANDIDATES)
    for (const id of candidate.modelIds) {
      const d = new Device(candidate);
      d.modelId = id;
      d.firmware = 0xffff;
      const s = session(d);
      try {
        const state = await s.connect();
        assert.equal(state.dpi.current, 800);
        assert.equal(state.dpi.axes, 'xy');
        assert.equal(state.dpi.stageAxes[3], 'x');
        assert.equal(state.dpiStageControls, undefined);
        assert.deepEqual(state.dpi.editableStages, [1, 2, 3, 5, 6]);
        assert.equal(state.activeDpiStage.current, 2);
        assert.equal(state.telemetry.activeProfile, 3);
        assert.equal(state.telemetry.dpiStages.length, 8);
        assert.equal(state.dpi.max, candidate.dpiMax);
        assert.equal(state.pollingRate.options.at(-1), candidate.pollingMax);
        assert.match(state.settingsTarget, new RegExp(`valkyrie:${id}:profile:2`));
        assert.equal(state.hardwareVerified, false);
        assert.equal(state.writeMode, 'experimental-device');
        assert.equal(d.writes.length, 0);
        assert.equal(!!state.liftOffDistance, !!candidate.lod.length);
        assert.equal(!!state.motionSync, !!candidate.lod.length);
      } finally {
        await s.disconnect();
      }
    }
  const wrong = new Device();
  wrong.modelId = 3090;
  const s = session(wrong);
  try {
    await assert.rejects(s.connect(), /8f/);
    assert.equal(wrong.writes.length, 0);
    assert.equal(wrong.sends.length, 4);
  } finally {
    await s.disconnect();
  }
});
test('DPI writes preserve linked/split axes, disabled entries, RGB and all eight payload slots', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const initial = Uint8Array.from(d.dpi),
      start = d.sends.length;
    let state = await s.setDpi(1200, consent);
    assert.equal(state.dpi.current, 1200);
    assert.equal(state.telemetry.dpiY, 1200);
    assert.equal(d.writes.length, 1);
    const sequence = d.sends.slice(start),
      setAt = sequence.findIndex(q => q[0] === 0x10);
    assert.ok(sequence.slice(0, setAt).some(q => q[0] === 0x90));
    assert.ok(sequence.slice(setAt + 1).some(q => q[0] === 0x90));
    for (let i = 8; i < 64; i++) if (![10, 11, 26, 27].includes(i)) assert.equal(d.dpi[i], initial[i]);
    state = await s.setDpiStage(3, 2000, consent);
    assert.deepEqual(state.telemetry.dpiStages[2], { x: 2000, y: 1200 });
    assert.equal(state.dpi.stageAxes[3], 'x');
    state = await s.setActiveDpiStage(3, consent);
    assert.equal(state.activeDpiStage.current, 3);
    assert.equal(state.dpi.current, 2000);
    assert.equal(state.dpi.axes, 'x');
    state = await s.setDpi(2500, consent);
    assert.equal(state.telemetry.dpiY, 1200);
    assert.equal(d.dpi[3], 0xc7, 'GET byte 3 is not invented as a count');
    const writes = d.writes.length;
    await s.setDpi(2500, consent);
    assert.equal(d.writes.length, writes);
  } finally {
    await s.disconnect();
  }
});
test('polling, lift-off, motion sync and snapping use individual SETs followed by complete independent GETs', async () => {
  for (const candidate of VALKYRIE_CANDIDATES) {
    const d = new Device(candidate),
      s = session(d);
    try {
      await s.connect();
      const initial = Uint8Array.from(d.dpi);
      assert.equal((await s.setPollingRate(500, consent)).pollingRate.current, 500);
      assert.deepEqual(d.dpi, initial);
      assert.equal(d.writes[0][0], 8);
      if (candidate.lod.length) {
        assert.equal(
          (await s.setLiftOffDistance(candidate.lod[0], consent)).liftOffDistance.current,
          candidate.lod[0]
        );
        assert.equal((await s.setMotionSync(false, consent)).motionSync.current, false);
        assert.equal((await s.setAngleSnapping(true, consent)).angleSnapping.current, true);
        assert.deepEqual(
          d.writes.map(q => q[0]),
          [8, 17, 20, 18]
        );
      } else {
        const before = d.sends.length;
        await assert.rejects(s.setLiftOffDistance(1, consent));
        await assert.rejects(s.setMotionSync(false, consent));
        assert.equal(d.sends.length, before);
      }
    } finally {
      await s.disconnect();
    }
  }
});
test('nonzero slots 7/8 or all-zero colors disable DPI writes while allowing verified scalar controls', async () => {
  for (const fault of ['slot7x', 'slot8y', 'colors']) {
    const d = new Device();
    if (fault === 'slot7x') d.dpi[20] = 200;
    else if (fault === 'slot8y') d.dpi[38] = 200;
    else d.dpi.fill(0, 40);
    const s = session(d);
    try {
      const state = await s.connect();
      assert.equal(state.dpi, undefined);
      assert.equal(state.activeDpiStage, undefined);
      const count = d.sends.length;
      await assert.rejects(s.setDpi(1200, consent), /scope/);
      await assert.rejects(s.setDpiStage(1, 1200, consent));
      await assert.rejects(s.setActiveDpiStage(1, consent));
      assert.equal(d.sends.length, count);
      await s.setPollingRate(500, consent);
      assert.equal(d.writes.length, 1);
      assert.equal(d.writes[0][0], 8);
    } finally {
      await s.disconnect();
    }
  }
});
test('invalid writes, disabled stage and missing consent fail before any I/O', async () => {
  const d = new Device(VALKYRIE_CANDIDATES[1]),
    s = session(d);
  try {
    await s.connect();
    const count = d.sends.length;
    for (const value of [0, 49, 75, 24050, NaN, '800']) await assert.rejects(s.setDpi(value, consent));
    for (const stage of [0, 4, 7, 1.5]) await assert.rejects(s.setDpiStage(stage, 800, consent));
    for (const rate of [0, 200, 2000, '500']) await assert.rejects(s.setPollingRate(rate, consent));
    await assert.rejects(s.setDpi(1200));
    await assert.rejects(s.setPollingRate(500));
    assert.equal(d.sends.length, count);
  } finally {
    await s.disconnect();
  }
});
test('live profile/table/rate changes and already queued edits cannot reuse a displayed snapshot', async () => {
  for (const change of [d => (d.profile = 3), d => (d.active = 2), d => d.dpi[50]++, d => (d.rateCode = 2)]) {
    const d = new Device(),
      s = session(d);
    try {
      await s.connect();
      change(d);
      await assert.rejects(s.setDpi(1200, consent), /changed/);
      assert.equal(d.writes.length, 0);
      await s.read();
      await s.setPollingRate(250, consent);
      assert.equal(d.writes.length, 1);
    } finally {
      await s.disconnect();
    }
  }
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const result = await Promise.allSettled([s.setDpi(1200, consent), s.setPollingRate(500, consent)]);
    assert.equal(result[0].status, 'fulfilled');
    assert.equal(result[1].status, 'rejected');
    assert.equal(d.writes.length, 1);
  } finally {
    await s.disconnect();
  }
});
test('profile and runtime identity guards cover reads and post-SET changes', async () => {
  for (const when of ['during-read', 'after-write-profile', 'after-write-model', 'after-write-firmware']) {
    const d = new Device(VALKYRIE_CANDIDATES[2]),
      s = session(d);
    try {
      await s.connect();
      d.onReceive = q => {
        if (when === 'during-read' && q[0] === 0x88) d.profile = 3;
      };
      d.onSend = q => {
        if (q[0] < 0x80) {
          if (when === 'after-write-profile') d.profile = 3;
          if (when === 'after-write-model') d.modelId = 3572;
          if (when === 'after-write-firmware') d.firmware++;
        }
      };
      await assert.rejects(s.setDpi(1200, consent), /profile|verified|readback/);
      assert.equal(d.writes.length, when === 'during-read' ? 0 : 1);
    } finally {
      await s.disconnect();
    }
  }
});
test('ignored SET and unrelated changed payloads never publish success or repeat the SET', async () => {
  for (const fault of ['ignore', 'rgb', 'rate', 'sensor']) {
    const d = new Device(),
      s = session(d);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    try {
      await s.connect();
      d.ignoreSet = fault === 'ignore';
      d.onSend = q => {
        if (q[0] === 0x10) {
          if (fault === 'rgb') d.dpi[60]++;
          if (fault === 'rate') d.rateCode = 2;
          if (fault === 'sensor') d.motion = 0;
        }
      };
      await assert.rejects(s.setDpi(1200, consent), /readback/);
      assert.equal(d.writes.length, 1);
      assert.equal(publications, 1);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});
test('GET correlation accepts arbitrary unused header bytes, rejects malformed replies and has bounded retries', async () => {
  const d = new Device();
  let count = 0;
  d.onReceive = (q, reply) => {
    if (q[0] === 0x8f && count++ < 2) {
      const r = Uint8Array.from(reply);
      r[0] = 0x82;
      return r;
    }
  };
  const s = session(d);
  try {
    await s.connect();
    assert.equal(count, 10);
    assert.equal(d.writes.length, 0);
  } finally {
    await s.disconnect();
  }
  for (const malformed of [new Uint8Array(64), new Uint8Array(63), new Uint8Array(65)]) {
    const broken = new Device();
    broken.onReceive = () => malformed;
    const t = session(broken);
    try {
      await assert.rejects(t.connect(), /stable/);
      assert.equal(broken.sends.length, 4);
    } finally {
      await t.disconnect();
    }
  }
});
test('unavailable optional sensor GETs do not block primary configuration or become writable defaults', async () => {
  const d = new Device();
  d.onReceive = (q, reply) => {
    if ([0x91, 0x92, 0x94].includes(q[0])) {
      reply[0] = 0xff;
      return reply;
    }
  };
  const s = session(d);
  try {
    const state = await s.connect();
    assert.equal(state.motionSync, undefined);
    assert.equal(state.angleSnapping, undefined);
    assert.equal(state.liftOffDistance, undefined);
    assert.equal(state.dpi.current, 800);
    await s.setDpi(1200, consent);
    await assert.rejects(s.setMotionSync(false, consent));
    assert.equal(d.writes.length, 1);
  } finally {
    await s.disconnect();
  }
});
test('ownership, disconnect, cancellation, hung operations and late opens retain safe close behavior', async () => {
  const d = new Device(),
    api = new EventTarget(),
    s = session(d, { hidApi: api });
  await s.connect();
  const other = session(d);
  await assert.rejects(other.connect(), /already open/);
  await other.disconnect();
  assert.equal(d.opened, true);
  const wrong = new Event('disconnect');
  wrong.device = new Device();
  api.dispatchEvent(wrong);
  await s.read();
  const event = new Event('disconnect');
  event.device = d;
  api.dispatchEvent(event);
  await tick();
  await assert.rejects(s.setDpi(1200, consent));
  await s.disconnect();
  assert.equal(d.opened, false);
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
    const t = session(late, { timeoutMs: 200 }),
      opening = t.connect();
    while (!release) await tick();
    if (mode === 'cancel') t.cancel();
    await assert.rejects(opening, /cancelled|timed out/);
    release();
    await tick();
    await t.disconnect();
    assert.equal(late.opened, false);
    assert.equal(late.sends.length, 0);
  }
  for (const method of ['onSend', 'onReceive']) {
    const hung = new Device();
    hung[method] = () => new Promise(() => {});
    const t = session(hung, { timeoutMs: 200 });
    try {
      await assert.rejects(t.connect(), /timed out/);
      assert.equal(hung.sends.length, 1);
      assert.equal(hung.writes.length, 0);
    } finally {
      await t.disconnect();
    }
  }
  const failed = new Device(),
    t = session(failed);
  await t.connect();
  failed.onSend = q => {
    if (q[0] < 0x80) throw new Error('synthetic write failure');
  };
  try {
    await assert.rejects(t.setDpi(1200, consent), /synthetic write failure/);
    assert.equal(failed.writes.length, 1);
  } finally {
    await t.disconnect();
  }
});
for (const phase of ['send', 'settle', 'timeout'])
  test(
    `color group ${phase} interruption keeps one SET and terminal close behavior`,
    { timeout: 3000 },
    async () => {
      const d = new Device(),
        s = session(d, { timeoutMs: 200, settleAfterWriteMs: phase === 'settle' ? 30 : 0 }),
        color = { r: 18, g: 52, b: 86 };
      let published = 0;
      try {
        await s.connect();
        s.addEventListener('statechange', () => published++);
        d.onSend = q => {
          if (q[0] !== 0x10) return;
          if (phase === 'send') s.cancel();
          else if (phase === 'settle') setTimeout(() => s.cancel(), 1);
          else return new Promise(() => {});
        };
        await assert.rejects(s.setSettingGroup('valkyrie-color-1', color, consent), /cancelled|timed out/);
        assert.equal(d.writes.length, 1);
        assert.equal(published, 0);
        assert.equal(d.sends.at(-1)[0], 0x10);
        const sent = d.sends.length;
        await assert.rejects(s.setSettingGroup('valkyrie-color-1', color, consent));
        assert.equal(d.sends.length, sent);
      } finally {
        await s.disconnect();
        assert.equal(d.opened, false);
        assert.equal(d.closes, 1);
      }
    }
  );

for (const candidate of VALKYRIE_CANDIDATES)
  for (const modelId of candidate.modelIds) {
    if (modelId === 2914 || modelId === 3090)
      test(`Valkyrie ${modelId} exposes only source-scoped enabled stage groups`, async () => {
        const d = new Device(candidate);
        d.modelId = modelId;
        const s = session(d);
        try {
          const state = await s.connect(),
            groups = state.settingGroups ?? [];
          assert.deepEqual(
            groups.filter(g => g.id.startsWith('valkyrie-color-')).map(g => g.id),
            [1, 2, 3, 5, 6].map(i => `valkyrie-color-${i}`)
          );
          assert.deepEqual(
            groups.filter(g => g.id.startsWith('valkyrie-axes-')).map(g => g.id),
            modelId === 3090 ? [] : [1, 2, 3, 5, 6].map(i => `valkyrie-axes-${i}`)
          );
          assert.ok(groups.every(g => g.draftScope === undefined));
          assert.equal(d.writes.length, 0);
          assert.equal(state.telemetry.dpiStages.length, 8);
          assert.equal(state.hardwareVerified, false);
        } finally {
          await s.disconnect();
        }
      });
    if (modelId === 2914)
      test(`Valkyrie ${modelId} color SET preserves X/Y, disabled slots and the exact profile`, async () => {
        const d = new Device(candidate);
        d.modelId = modelId;
        const s = session(d);
        try {
          await s.connect();
          const expected = d.dpi.slice();
          expected.set([18, 52, 86], 46);
          const state = await s.setSettingGroup('valkyrie-color-3', { r: 18, g: 52, b: 86 }, consent);
          assert.deepEqual(d.dpi, expected);
          assert.equal(d.active, 1);
          assert.equal(d.profile, 2);
          assert.equal(d.writes.length, 1);
          assert.deepEqual([...d.writes[0].slice(0, 8)], [16, 2, 1, 6, 0, 0, 0, 230]);
          assert.deepEqual(d.writes[0].slice(8), expected.slice(8));
          const group = state.settingGroups.find(g => g.id === 'valkyrie-color-3');
          assert.deepEqual(
            group.fields.map(f => f.current),
            [18, 52, 86]
          );
          const setIndex = d.sends.indexOf(d.writes[0]);
          assert.ok(d.sends.slice(setIndex + 1).filter(q => q[0] === 0x90).length >= 2);
          await s.setSettingGroup('valkyrie-color-3', { r: 18, g: 52, b: 86 }, consent);
          assert.equal(d.writes.length, 1);
        } finally {
          await s.disconnect();
        }
      });
    if (modelId !== 3090)
      test(`Valkyrie ${modelId} independent axes keep color and other stages unchanged`, async () => {
        const d = new Device(candidate);
        d.modelId = modelId;
        const s = session(d);
        try {
          await s.connect();
          const expected = d.dpi.slice(),
            view = new DataView(expected.buffer);
          view.setUint16(12, 50, true);
          view.setUint16(28, candidate.dpiMax, true);
          const state = await s.setSettingGroup('valkyrie-axes-3', { x: 50, y: candidate.dpiMax }, consent);
          assert.deepEqual(d.dpi, expected);
          assert.deepEqual(state.telemetry.dpiStages[2], { x: 50, y: candidate.dpiMax });
          assert.equal(state.dpi.stageAxes[3], 'x');
          assert.equal(state.dpi.current, 800);
          assert.equal(d.writes.length, 1);
          await s.setSettingGroup('valkyrie-axes-3', { x: 50, y: 50 }, consent);
          assert.equal(d.writes.length, 2);
          assert.equal((await s.read()).dpi.stageAxes[3], 'xy');
        } finally {
          await s.disconnect();
        }
      });
  }

test('Valkyrie Lite never gains independent axes from a shared setter', async () => {
  const d = new Device(VALKYRIE_CANDIDATES[1]),
    s = session(d);
  try {
    await s.connect();
    const count = d.sends.length;
    await assert.rejects(async () => s.setSettingGroup('valkyrie-axes-1', { x: 800, y: 1200 }, consent));
    assert.equal(d.sends.length, count);
    await s.setSettingGroup('valkyrie-color-1', { r: 0, g: 255, b: 0 }, consent);
    assert.equal(d.writes.length, 1);
  } finally {
    await s.disconnect();
  }
});
test('Valkyrie stage groups reject malformed, disabled, unsupported and unconfirmed writes before I/O', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const count = d.sends.length;
    for (const [id, values, yes] of [
      ['valkyrie-axes-1', { x: 800, y: 850 }, undefined],
      ['valkyrie-color-1', { r: 1, g: 2, b: 3 }, undefined],
      ['valkyrie-axes-4', { x: 800, y: 800 }, consent],
      ['valkyrie-color-4', { r: 1, g: 2, b: 3 }, consent],
      ['valkyrie-axes-7', { x: 800, y: 800 }, consent],
      ['valkyrie-color-0', { r: 1, g: 2, b: 3 }, consent],
      ['valkyrie-axes-1', { x: 75, y: 800 }, consent],
      ['valkyrie-axes-1', { x: 800, y: 26050 }, consent],
      ['valkyrie-axes-1', { x: 800, y: NaN }, consent],
      ['valkyrie-axes-1', { x: 800 }, consent],
      ['valkyrie-axes-1', { x: 800, y: 800, extra: 1 }, consent],
      ['valkyrie-color-1', { r: -1, g: 2, b: 3 }, consent],
      ['valkyrie-color-1', { r: 256, g: 2, b: 3 }, consent],
      ['valkyrie-color-1', { r: 1.5, g: 2, b: 3 }, consent],
      ['valkyrie-color-1', { r: 1, g: 2, b: 3, extra: 0 }, consent],
      ['valkyrie-color-1', [1, 2, 3], consent],
      ['other', { x: 800, y: 800 }, consent],
      ['valkyrie-color-01', { r: 1, g: 2, b: 3 }, consent]
    ])
      await assert.rejects(async () => s.setSettingGroup(id, values, yes));
    assert.equal(d.sends.length, count);
    assert.equal(d.writes.length, 0);
  } finally {
    await s.disconnect();
  }
});
test('Valkyrie group writes preserve a copied request and reject stale queued drafts', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const values = { x: 800, y: 1200 };
    const first = s.setSettingGroup('valkyrie-axes-1', values, consent);
    values.y = 2400;
    const second = s.setSettingGroup('valkyrie-color-1', { r: 8, g: 9, b: 10 }, consent);
    const result = await Promise.allSettled([first, second]);
    assert.deepEqual(
      result.map(r => r.status),
      ['fulfilled', 'rejected']
    );
    assert.equal(new DataView(d.dpi.buffer).getUint16(24, true), 1200);
    assert.equal(d.writes.length, 1);
  } finally {
    await s.disconnect();
  }
});
test('Valkyrie unknown Y only removes its axis editor and preserves raw Y on color edits', async () => {
  const d = new Device();
  new DataView(d.dpi.buffer).setUint16(24, 0xffff, true);
  const s = session(d);
  try {
    const state = await s.connect();
    assert.ok(!state.settingGroups.some(g => g.id === 'valkyrie-axes-1'));
    assert.ok(state.settingGroups.some(g => g.id === 'valkyrie-color-1'));
    const count = d.sends.length;
    await assert.rejects(async () => s.setSettingGroup('valkyrie-axes-1', { x: 800, y: 800 }, consent));
    assert.equal(d.sends.length, count);
    await s.setSettingGroup('valkyrie-color-1', { r: 18, g: 52, b: 86 }, consent);
    assert.equal(new DataView(d.dpi.buffer).getUint16(24, true), 0xffff);
  } finally {
    await s.disconnect();
  }
});
test('Valkyrie last nonzero color and nonempty seventh slot keep source write constraints', async () => {
  for (const fault of ['black', 'seventh']) {
    const d = new Device();
    if (fault === 'black') {
      d.dpi.fill(0, 40);
      d.dpi[40] = 1;
    } else new DataView(d.dpi.buffer).setUint16(20, 800, true);
    const s = session(d);
    try {
      const state = await s.connect();
      const count = d.sends.length;
      if (fault === 'seventh')
        assert.ok(!(state.settingGroups ?? []).some(g => /^valkyrie-(axes|color)-/.test(g.id)));
      await assert.rejects(async () => s.setSettingGroup('valkyrie-color-1', { r: 0, g: 0, b: 0 }, consent));
      assert.equal(d.sends.length, count);
      await s.setPollingRate(500, consent);
      assert.equal(d.writes.length, 1);
      assert.equal(d.writes[0][0], 8);
    } finally {
      await s.disconnect();
    }
  }
});

for (const candidate of VALKYRIE_CANDIDATES.slice(0, 1))
  for (const modelId of candidate.modelIds)
    for (const phase of ['rate', 'final-identity'])
      test(`Valkyrie snapshot ${modelId} detects same-profile DPI drift during ${phase}`, async () => {
        const d = new Device(candidate);
        d.modelId = modelId;
        const s = session(d);
        let changed = false,
          identities = 0,
          publications = 0;
        s.addEventListener('statechange', () => publications++);
        d.onReceive = q => {
          if (q[0] === 0x8f) identities++;
          if (!changed && (phase === 'rate' ? q[0] === 0x88 : q[0] === 0x8f && identities === 3)) {
            changed = true;
            new DataView(d.dpi.buffer).setUint16(8, 650, true);
          }
        };
        try {
          await assert.rejects(s.connect(), /configuration changed|snapshot changed/i);
          assert.equal(changed, true);
          assert.equal(publications, 0);
          assert.equal(d.writes.length, 0);
          assert.equal(d.opened, true);
          d.onReceive = undefined;
          const state = await s.read();
          assert.equal(state.telemetry.dpiStages[0].x, 650);
          assert.equal((await s.setPollingRate(500, consent)).pollingRate.current, 500);
        } finally {
          await s.disconnect();
        }
      });

for (const candidate of VALKYRIE_CANDIDATES.slice(0, 1))
  for (const modelId of candidate.modelIds)
    test(`Valkyrie ripple ${modelId} requires explicit GET evidence and verifies the standalone SET`, async () => {
      const d = new Device(candidate);
      d.modelId = modelId;
      const s = session(d);
      try {
        const state = await s.connect(),
          group = state.settingGroups.find(g => g.id === 'valkyrie-ripple');
        assert.deepEqual(
          group.fields.map(f => [f.key, f.current, f.kind]),
          [['enabled', 0, 'boolean']]
        );
        assert.equal(d.writes.length, 0);
        const original = d.dpi.slice(),
          next = await s.setSettingGroup('valkyrie-ripple', { enabled: 1 }, consent);
        assert.deepEqual([...d.writes[0].slice(0, 8)], [19, 1, 0, 0, 0, 0, 0, 235]);
        assert.ok(d.writes[0].slice(8).every(v => v === 0));
        assert.deepEqual(d.dpi, original);
        assert.equal(d.profile, 2);
        assert.equal(d.active, 1);
        assert.equal(next.settingGroups.find(g => g.id === 'valkyrie-ripple').fields[0].current, 1);
        const index = d.sends.indexOf(d.writes[0]);
        assert.ok(d.sends.slice(index + 1).filter(q => q[0] === 0x93).length >= 4);
        await s.setSettingGroup('valkyrie-ripple', { enabled: 1 }, consent);
        assert.equal(d.writes.length, 1);
        await s.setSettingGroup('valkyrie-ripple', { enabled: 0 }, consent);
        assert.equal(d.writes.length, 2);
      } finally {
        await s.disconnect();
      }
    });
test('Valkyrie ripple malformed values and missing consent have no I/O', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const count = d.sends.length;
    for (const values of [
      { enabled: 2 },
      { enabled: -1 },
      { enabled: NaN },
      { enabled: true },
      { enabled: 1, extra: 0 },
      {},
      [1]
    ])
      await assert.rejects(async () => s.setSettingGroup('valkyrie-ripple', values, consent));
    await assert.rejects(async () => s.setSettingGroup('valkyrie-ripple', { enabled: 1 }));
    assert.equal(d.sends.length, count);
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['unknown', 'missing', 'partial'])
  test(`Valkyrie ripple ${fault} reading only removes this control`, async () => {
    const d = new Device(),
      s = session(d);
    let queries = 0;
    d.onReceive = (q, reply) => {
      if (q[0] === 0x93 && (fault !== 'partial' || queries++ < 4)) {
        if (fault === 'unknown') reply[1] = 255;
        else reply[0] = 0xff;
      }
    };
    try {
      const state = await s.connect();
      assert.ok(!(state.settingGroups ?? []).some(g => g.id === 'valkyrie-ripple'));
      assert.equal(state.dpi.current, 800);
      assert.equal(state.motionSync.current, true);
      const count = d.sends.length;
      await assert.rejects(async () => s.setSettingGroup('valkyrie-ripple', { enabled: 1 }, consent));
      assert.equal(d.sends.length, count);
      d.onReceive = undefined;
      await s.read();
      await s.setSettingGroup('valkyrie-ripple', { enabled: 1 }, consent);
      assert.equal(d.writes.length, 1);
    } finally {
      await s.disconnect();
    }
  });
test('Valkyrie ripple lost-read SET cannot publish success or retry', async () => {
  const d = new Device(VALKYRIE_CANDIDATES[2]),
    s = session(d);
  let publications = 0,
    written = false;
  try {
    await s.connect();
    s.addEventListener('statechange', () => publications++);
    d.onSend = q => {
      if (q[0] === 19) written = true;
    };
    d.onReceive = (q, reply) => {
      if (written && q[0] === 0x93) reply[0] = 0xff;
    };
    await assert.rejects(
      async () => s.setSettingGroup('valkyrie-ripple', { enabled: 1 }, consent),
      /readback|verified/
    );
    assert.equal(publications, 0);
    assert.equal(d.writes.length, 1);
    await assert.rejects(s.read());
  } finally {
    await s.disconnect();
  }
});

// audits/valkyrie/AUDIT.json. The vendor's own DPI getter is
//   const i=e[2], n=8, s=[]; for(let r=0;r<n;r++){ … } return {current:i, dpis:s};
// n=8 is a literal, the offsets 8+2r / 24+2r / 40+3r are constants, the active stage is
// taken raw with no bound, and there is no "at least one enabled" requirement. getProfile
// is `if(t!==void 0)return t[1]` — also raw. So all three limits here are this build's own.
// The command table in that file matches ours exactly: 144 sensor DPI, 143 version/ID,
// 130 current profile, 8 set report rate.
test('a Valkyrie value this build cannot read costs the settings, not the device', async () => {
  for (const [label, mutate, feature, pattern] of [
    [
      'active stage',
      d => {
        d.active = 9;
      },
      'dpi',
      /active stage 9/
    ],
    [
      'all-zero table',
      d => {
        for (let i = 8; i < 24; i++) d.dpi[i] = 0;
      },
      'dpi',
      /every stage reports X as zero/
    ],
    [
      'profile',
      d => {
        d.profile = 9;
      },
      'profile',
      /active profile 9/
    ]
  ]) {
    const d = new Device();
    mutate(d);
    const s = session(d);
    let severed = 0;
    s.addEventListener('disconnect', () => {
      severed++;
    });
    try {
      const state = await s.connect();
      assert.equal(severed, 0, `${label}: the device must survive`);
      assert.equal(state.writeMode, 'read-only', label);
      assert.equal(state.dpi, undefined, `${label}: nothing positioned by the unread value is published`);
      assert.equal(state.activeDpiStage, undefined, label);
      assert.equal(state.telemetry.dpiStages, undefined, `${label}: the table is withheld whole`);
      const issue = (state.featureIssues ?? []).find(row => row.feature === feature);
      assert.ok(issue, `${label}: the field is named`);
      assert.equal(issue.kind, 'limitation');
      assert.match(issue.message, pattern);
      // Identity and firmware are independent of the unread value.
      assert.match(state.telemetry.firmware, /^0x/);
      const before = d.writes.length;
      // setDpiValue has its own scope guard that fires first; what matters is that no write
      // is sent. setPollingRate goes straight to the mutate funnel, so it reports the real
      // reason — the field that could not be read.
      await assert.rejects(s.setDpi(800, { confirm: true }), /read-only|write scope/, label);
      await assert.rejects(s.setPollingRate(1000, { confirm: true }), /read-only/, label);
      assert.equal(d.writes.length, before, `${label}: a read-only device receives no write`);
      assert.equal(severed, 0, `${label}: refusing a write must not disconnect`);
    } finally {
      await s.disconnect();
    }
  }
});
