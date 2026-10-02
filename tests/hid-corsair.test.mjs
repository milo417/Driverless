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
const codec = await vite.ssrLoadModule('/lib/protocols/corsair-codec.ts');
const { getHardwareDpiAxes } = await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const { createCorsairSession, matchCorsairAdapter } = await vite.ssrLoadModule(
  '/lib/protocols/corsair-session.ts'
);
const descriptor = () => ({
  usagePage: 0xffc2,
  usage: 4,
  inputReports: [],
  outputReports: [],
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }],
  children: []
});
const viewOf = bytes => {
  const backing = new Uint8Array(bytes.length + 7);
  backing.fill(0xa5);
  backing.set(bytes, 3);
  return new DataView(backing.buffer, 3, bytes.length);
};
const consent = { confirm: true };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
class Device extends EventTarget {
  vendorId = 0x1b1c;
  productId = 0x1b5c;
  productName = 'Synthetic NIGHTSWORD';
  collections = [descriptor()];
  opened = false;
  opens = 0;
  closes = 0;
  mask = 15;
  active = 1;
  lift = 3;
  snap = 0;
  interval = 1;
  firmware = 0x341;
  bootloader = 0x308;
  prefix = false;
  sends = [];
  reads = [];
  writes = [];
  stages = [
    { x: 400, y: 400, rgb: [1, 2, 3] },
    { x: 800, y: 800, rgb: [230, 12, 38] },
    { x: 2400, y: 2600, rgb: [61, 78, 99] },
    { x: 5700, y: 5700, rgb: [0, 40, 240] },
    { x: 0, y: 0, rgb: [0, 0, 0] },
    { x: 0, y: 0, rgb: [0, 0, 0] }
  ];
  async open() {
    this.opens++;
    if (this.onOpen) return this.onOpen();
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  async sendFeatureReport(id, data) {
    assert.equal(id, 0);
    assert.equal(this.opened, true);
    const q = Uint8Array.from(data);
    assert.equal(q.length, 64);
    this.sends.push(q);
    this.last = q;
    if (q[0] === 7) {
      this.writes.push(q);
      if (!this.ignoreWrites) {
        assert.equal(q[1], 0x13);
        const v = new DataView(q.buffer);
        if (q[2] >= 0xd1 && q[2] <= 0xd5) {
          const slot = q[2] & 15;
          assert.ok(this.mask & (1 << slot));
          this.stages[slot] = { x: v.getUint16(5, true), y: v.getUint16(7, true), rgb: [...q.slice(9, 12)] };
          assert.equal(q[4], Number(this.stages[slot].x !== this.stages[slot].y));
        } else if (q[2] === 2) this.active = q[4];
        else if (q[2] === 3) this.lift = q[4];
        else if (q[2] === 4) {
          this.snap = q[4];
          assert.equal(q[5], 5);
        } else assert.fail('Unreviewed Corsair write');
      }
    } else assert.equal(q[0], 14);
    if (this.onSend) await this.onSend(q);
  }
  response(q) {
    const p = new Uint8Array(64);
    p.set(q.slice(0, 4));
    const v = new DataView(p.buffer);
    if (q[1] === 1) {
      v.setUint16(8, this.firmware, true);
      v.setUint16(10, this.bootloader, true);
      v.setUint16(12, this.vendorId, true);
      v.setUint16(14, this.productId, true);
      p[16] = this.interval;
    } else {
      assert.equal(q[1], 0x13);
      if (q[2] === 5) p[4] = this.mask;
      else if (q[2] === 3) p[4] = this.lift;
      else if (q[2] === 4) p[4] = this.snap;
      else {
        const slot = q[2] === 2 ? this.active : q[2] & 15;
        assert.ok(q[2] === 2 || (q[2] >= 0xd0 && q[2] <= 0xd5));
        const stage = this.stages[slot];
        p[4] = q[2] === 2 ? slot : 0;
        v.setUint16(5, stage.x);
        v.setUint16(7, stage.y);
        p.set(stage.rgb, 9);
      }
    }
    return p;
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0);
    const q = this.last;
    assert.equal(q[0], 14, 'SET ACK must never substitute for a GET');
    this.reads.push(q);
    const p = this.onRead ? await this.onRead(q) : this.response(q);
    return viewOf(this.prefix ? Uint8Array.from([0, ...p]) : p);
  }
}
const session = (d, extra = {}) => createCorsairSession(d, { settleMs: 0, timeoutMs: 1000, ...extra });
test('capture wire facts use GET big-endian DPI, SET little-endian DPI, RGB and optional report prefix', () => {
  const q = codec.corsairPacket(false, 0x13, 0xd2),
    d = new Device(),
    p = d.response(q);
  for (const raw of [p, Uint8Array.from([0, ...p])])
    assert.deepEqual(codec.corsairStage(codec.corsairReply(viewOf(raw), q)), d.stages[2]);
  const write = codec.corsairStageWrite(2, d.stages[2]);
  assert.deepEqual([...write.slice(0, 12)], [7, 19, 210, 0, 1, 96, 9, 40, 10, 61, 78, 99]);
  for (const slot of [0, 6, 1.5]) assert.throws(() => codec.corsairStageWrite(slot, d.stages[2]));
  for (const value of [99, 18001, NaN, 800.5]) assert.equal(codec.validCorsairDpi(value), false);
  for (const raw of [p.slice(1), Uint8Array.from([3, ...p]), new Uint8Array(64)])
    assert.throws(() => codec.corsairReply(viewOf(raw), q));
});
test('only the reviewed NIGHTSWORD interface matches, without opening hardware or pinning firmware', async () => {
  for (const mutate of [
    d => (d.productId = 0x1b3c),
    d => (d.vendorId = 0x1532),
    d => (d.collections = []),
    d => (d.collections[0].usagePage = 1),
    d => (d.collections[0].usage = 3),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 63),
    d => d.collections.push(descriptor()),
    d => d.collections[0].children.push(d.collections[0])
  ]) {
    const d = new Device();
    mutate(d);
    assert.equal(matchCorsairAdapter(d), null);
    assert.throws(() => session(d));
    assert.equal(d.opens, 0);
  }
  const d = new Device();
  d.collections[0].featureReports[0].items = [];
  d.firmware = 0x410;
  d.prefix = true;
  assert.ok(matchCorsairAdapter(d));
  assert.equal(d.opens, 0);
  const s = session(d);
  try {
    const state = await s.connect();
    assert.equal(state.telemetry.firmware, '4.10');
    assert.equal(state.hardwareVerified, false);
  } finally {
    await s.disconnect();
  }
});
test('complete reads retain disabled slots and expose only numbered DPI stages, raw lift levels and polling telemetry', async () => {
  const d = new Device(),
    s = session(d);
  try {
    const state = await s.connect();
    assert.equal(state.dpi.current, 800);
    assert.deepEqual(state.dpi.editableStages, [1, 2, 3]);
    assert.deepEqual(state.dpi.stageAxes, { 1: 'xy', 2: 'x', 3: 'xy' });
    assert.deepEqual(state.activeDpiStage, { current: 1, options: [1, 2, 3] });
    assert.deepEqual(
      state.telemetry.dpiStages,
      d.stages.slice(1).map(({ x, y }) => ({ x, y }))
    );
    assert.equal(state.pollingRate, undefined);
    assert.equal(state.telemetry.pollingRateHz, 1000);
    assert.equal(state.liftOffDistance, undefined);
    assert.deepEqual(state.settingGroups[0].fields[0].options, [1, 2, 3, 4, 5]);
    assert.equal(d.writes.length, 0);
    assert.equal(d.reads.length, 22);
  } finally {
    await s.disconnect();
  }
});
test('DPI edits preserve independent Y, RGB, Sniper and all unrelated slots with independent readback', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const initial = structuredClone(d.stages);
    await s.setDpi(1200, consent);
    assert.deepEqual(d.stages[1], { ...initial[1], x: 1200, y: 1200 });
    const state = await s.setDpiStage(2, 3200, consent);
    assert.deepEqual(d.stages[2], { ...initial[2], x: 3200 });
    assert.equal(state.telemetry.dpiStages[1].y, 2600);
    for (const slot of [0, 3, 4, 5]) assert.deepEqual(d.stages[slot], initial[slot]);
    assert.equal(d.writes.length, 2);
    assert.equal((await s.setActiveDpiStage(2, consent)).dpi.current, 3200);
    assert.equal((await s.setAngleSnapping(true, consent)).angleSnapping.current, true);
    assert.equal(
      (await s.setSettingGroup('corsairLiftHeight', { level: 5 }, consent)).settingGroups[0].fields[0]
        .current,
      5
    );
    const n = d.writes.length;
    await s.setAngleSnapping(true, consent);
    assert.equal(d.writes.length, n);
  } finally {
    await s.disconnect();
  }
});
test('held Sniper state exposes stored numbered stages without relabeling Sniper as editable DPI', async () => {
  const d = new Device();
  d.active = 0;
  const s = session(d);
  try {
    const state = await s.connect();
    assert.equal(state.dpi, undefined);
    assert.equal(state.activeDpiStage, undefined);
    assert.equal(state.dpiStageControls.axes, 'x');
    assert.equal(getHardwareDpiAxes(state, 1), 'xy');
    assert.equal(getHardwareDpiAxes(state, 2), 'x');
    assert.deepEqual(
      state.dpiStageControls.stages.map(row => row.stage),
      [1, 2, 3]
    );
    await s.setDpiStage(2, 3000, consent);
    assert.equal(d.active, 0);
    assert.equal(d.stages[0].x, 400);
    assert.equal(d.stages[2].y, 2600);
  } finally {
    await s.disconnect();
  }
});
test('unknown optional values stay unavailable and unchanged during supported DPI edits', async () => {
  const d = new Device();
  d.lift = 99;
  d.snap = 2;
  const s = session(d);
  try {
    const state = await s.connect();
    assert.equal(
      state.settingGroups?.some(group => group.id === 'corsairLiftHeight'),
      false
    );
    assert.equal(state.angleSnapping, undefined);
    await s.setDpi(1600, consent);
    assert.equal(d.lift, 99);
    assert.equal(d.snap, 2);
  } finally {
    await s.disconnect();
  }
});
test('invalid edits and missing consent send no I/O; polling writes stay unavailable because they re-enumerate USB', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const n = d.sends.length;
    for (const value of [99, 18001, NaN, 800.5, '800']) await assert.rejects(s.setDpi(value, consent));
    for (const stage of [0, 6, 1.5]) await assert.rejects(s.setDpiStage(stage, 800, consent));
    await assert.rejects(s.setDpi(1600));
    await assert.rejects(s.setAngleSnapping(1, consent));
    await assert.rejects(s.setSettingGroup('corsairLiftHeight', { level: 1, reset: 1 }, consent));
    await assert.rejects(s.setPollingRate(500, consent), /re-enumerate/);
    assert.equal(d.sends.length, n);
  } finally {
    await s.disconnect();
  }
});
test('stale configuration prevents writes and can recover only after explicit refresh', async () => {
  await Promise.all(
    [
      d => d.stages[2].rgb[0]++,
      d => (d.stages[4].x = 333),
      d => (d.interval = 2),
      d => (d.mask = 31),
      d => (d.lift = 4),
      d => d.firmware++
    ].map(async change => {
      const d = new Device(),
        s = session(d);
      try {
        await s.connect();
        change(d);
        await assert.rejects(s.setDpi(1600, consent));
        assert.equal(d.writes.length, 0);
        // An enabled zero slot is malformed, so it cannot be refreshed into a usable state.
        if (d.mask !== 31) {
          await s.read();
          await s.setDpi(1600, consent);
          assert.equal(d.writes.length, 1);
        }
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('ignored SET and unrelated post-write changes never publish success or repeat the write', async () => {
  await Promise.all(
    ['ignored', 'rgb'].map(async fault => {
      const d = new Device(),
        s = session(d);
      let publications = 0;
      s.addEventListener('statechange', () => publications++);
      try {
        await s.connect();
        d.ignoreWrites = fault === 'ignored';
        d.onSend = q => {
          if (q[0] === 7 && fault === 'rgb') d.stages[0].rgb[0]++;
        };
        await assert.rejects(s.setDpi(1600, consent), /readback mismatch/);
        assert.equal(d.writes.length, 1);
        assert.equal(publications, 1);
        await assert.rejects(s.read());
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('stale GET echoes retry at most three times; mixed snapshots are rejected', async () => {
  const d = new Device();
  let stale = 0;
  d.onRead = q => {
    const p = d.response(q);
    if (stale++ < 2) p[2] ^= 1;
    return p;
  };
  const s = session(d);
  try {
    await s.connect();
    assert.equal(d.reads.length, 24);
  } finally {
    await s.disconnect();
  }
  for (const fault of ['echo', 'changing']) {
    const device = new Device();
    let reads = 0;
    device.onRead = q => {
      if (fault === 'changing' && ++reads === 12) device.lift++;
      const p = device.response(q);
      if (fault === 'echo') p[1] ^= 1;
      return p;
    };
    const connected = session(device);
    try {
      await assert.rejects(connected.connect(), /requested|changed/);
      assert.equal(device.writes.length, 0);
      if (fault === 'echo') assert.equal(device.reads.length, 3);
    } finally {
      await connected.disconnect();
    }
  }
});
test('queued edits retain their invocation state and cannot silently apply to the previous edit result', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const first = s.setDpi(1600, consent),
      second = s.setAngleSnapping(true, consent);
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.writes.length, 1);
    assert.equal(d.snap, 0);
  } finally {
    await s.disconnect();
  }
});
test('disconnect, cancellation, ownership and late open release the HID device without further writes', async () => {
  const d = new Device(),
    api = new EventTarget(),
    s = session(d, { hidApi: api });
  await s.connect();
  const other = session(d);
  await assert.rejects(other.connect(), /already open/);
  await other.disconnect();
  assert.equal(d.opened, true);
  const event = new Event('disconnect');
  event.device = d;
  api.dispatchEvent(event);
  await tick();
  await assert.rejects(s.setDpi(1600, consent));
  assert.equal(d.writes.length, 0);
  await s.disconnect();
  assert.equal(d.opened, false);
  const late = new Device();
  let release;
  late.onOpen = () =>
    new Promise(resolve => {
      release = () => {
        late.opened = true;
        resolve();
      };
    });
  const pending = session(late, { timeoutMs: 1000 });
  const connected = pending.connect();
  while (!release) await tick();
  pending.cancel();
  await assert.rejects(connected, /cancelled/);
  release();
  await tick();
  await pending.disconnect();
  assert.equal(late.opened, false);
  assert.equal(late.sends.length, 0);
});
