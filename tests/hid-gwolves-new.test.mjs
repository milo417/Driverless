import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createDefaultWebSocketTestServer } from './helpers/vite.mjs';
import { fastPause } from './helpers/vendor-waits.mjs';
const vite = await createDefaultWebSocketTestServer(import.meta.url);
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/compx-codec.ts');
const { createCompxSession, matchCompxAdapter } = await vite.ssrLoadModule('/lib/protocols/compx-session.ts');
const { COMPX_CONFIG_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/compx-candidates.ts');
const channel = () => ({
  usagePage: 0xffff,
  usage: 0,
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 64 }] }],
  inputReports: [],
  outputReports: [],
  children: []
});
const frame = (q, payload, status = 0xa1) => {
  const raw = new Uint8Array(64);
  raw.set([status, 0, q[2], payload.length, q[4], q[5], ...payload]);
  return new DataView(raw.buffer);
};
// Synthetic storage and byte layouts transcribed from official GW_056 sources.
// No real-device capture is represented by this fixture.
class Mouse extends EventTarget {
  battery;
  vendorId = 0x33e4;
  productId = 0x5617;
  collections = [channel()];
  opened = false;
  closes = 0;
  sends = [];
  reads = 0;
  firmware = [1, 2, 3, 4, 0x56, 0x08];
  mouseVid = 0x33e4;
  mousePid = 0x5608;
  stages = Array.from({ length: 7 }, (_, i) => ({ x: (i + 1) * 400, y: (i + 1) * 400 + 50 }));
  active = 7;
  rate = 128;
  lod = 0x87;
  motion = 0;
  angleSnap = 0;
  debounce = [2, 5, 35, 10];
  angle = 226;
  sleep = 180;
  switches = [0, 1];
  competitive = 0;
  liftDebounce = 5;
  wheel = [1, 20];
  colors = Array.from({ length: 7 }, (_, i) => ({ r: i * 30, g: i * 20, b: 255 - i * 10 }));
  bindings = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, type: 1, data: [i + 1] }));
  lighting = {
    selector: 0,
    effect: 4,
    mode: 0,
    speed: 3,
    colors: Array.from({ length: 7 }, (_, i) => ({ r: i + 1, g: i + 2, b: i + 3 })),
    brightnessSelector: undefined,
    brightness: 136
  };
  async open() {
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  get writes() {
    return this.sends.filter(q => q[5] < 128);
  }
  async sendFeatureReport(id, data) {
    assert.equal(id, 0);
    assert.equal(data.length, 64);
    assert.ok(this.opened);
    const q = [...data];
    this.sends.push(q);
    if (q[5] < 128 && !this.ignoreWrites) {
      assert.equal(q[2], 2);
      assert.equal(q[6], 1);
      if (q[4] === 1 && q[5] === 1) {
        assert.equal(q[3], 30);
        this.stages = Array.from({ length: q[7] }, (_, i) => ({
          x: (q[8 + i * 4] << 8) | q[9 + i * 4],
          y: (q[10 + i * 4] << 8) | q[11 + i * 4]
        }));
      } else if (q[4] === 1 && q[5] === 2) this.active = q[7];
      else if (q[4] === 1 && q[5] === 0) this.rate = q[7];
      else if (q[4] === 1 && q[5] === 8) this.lod = q[7];
      else if (q[4] === 1 && q[5] === 9) this.motion = q[7];
      else if (q[4] === 1 && q[5] === 4) this.angleSnap = q[7];
      else if (q[4] === 0 && q[5] === 8) {
        assert.equal(q[3], 5);
        this.debounce = q.slice(7, 11);
      } else if (q[4] === 3 && q[5] === 3) {
        assert.equal(q[3], 3);
        this.switches = q.slice(7, 9);
      } else if (q[4] === 1 && q[5] === 19) this.competitive = q[7];
      else if (q[4] === 1 && q[5] === 20) this.angle = q[7];
      else if (q[4] === 0 && q[5] === 7) this.sleep = (q[7] << 8) | q[8];
      else if (q[4] === 0 && q[5] === 27) this.liftDebounce = q[7];
      else if (q[4] === 0 && q[5] === 28) this.wheel = q.slice(7, 9);
      else if (q[4] === 2 && q[5] === 2) {
        assert.equal(q[7], this.productId === 0x5608 ? 1 : 0);
        this.lighting.brightness = q[8];
      } else if (q[4] === 2 && q[5] === 0) {
        assert.equal(q[3], 8);
        this.lighting.selector = q[7];
        this.lighting.effect = q[8];
        this.lighting.mode = q[9];
        this.lighting.speed = q[10];
        this.lighting.colors[0] = { r: q[11], g: q[12], b: q[13] };
      } else if (q[4] === 2 && q[5] === 1) {
        assert.equal(q[3], 22);
        this.colors = Array.from({ length: 7 }, (_, i) => ({
          r: q[7 + i * 3],
          g: q[8 + i * 3],
          b: q[9 + i * 3]
        }));
      } else if (q[4] === 3 && q[5] === 0) {
        assert.equal(q[3], 5 + q[10]);
        assert.equal(q[8], 0);
        this.bindings[q[7] - 1] = { id: q[7], type: q[9], data: q.slice(11, 11 + q[10]) };
      } else assert.fail('Unreviewed G-Wolves SET');
    }
    await this.onSend?.(q);
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0);
    this.reads++;
    const q = this.sends.at(-1);
    return this.onRead ? this.onRead(q) : this.response(q);
  }
  response(q) {
    if (q[5] < 128) return frame(q, []);
    if (q[4] === 1 && q[5] === 129) assert.deepEqual(q.slice(2, 8), [2, 10, 1, 129, 1, 7]);
    if (q[4] === 0 && q[5] === 139) assert.deepEqual(q.slice(2, 7), [1, 6, 0, 139, 2]);
    if (q[4] === 0 && q[5] === 136) assert.equal(q[3], 5);
    if (q[4] === 3 && q[5] === 128) {
      assert.deepEqual(q.slice(8, 11), [0, 255, 10]);
      const row = this.bindings[q[7] - 1];
      return frame(q, [
        1,
        row.id,
        0,
        row.type,
        row.data.length,
        ...row.data,
        ...Array(10 - row.data.length).fill(0)
      ]);
    }
    const payload = {
      '0:129': this.firmware,
      '0:139': [2, 1, this.mouseVid >> 8, this.mouseVid & 255, this.mousePid >> 8, this.mousePid & 255],
      '0:131': this.battery ?? [0, 87],
      '1:129': [
        1,
        this.stages.length,
        ...this.stages.flatMap(({ x, y }) => [x >> 8, x & 255, y >> 8, y & 255])
      ],
      '1:130': [1, this.active],
      '1:128': [1, this.rate],
      '1:136': [1, this.lod],
      '1:137': [1, this.motion],
      '1:132': [1, this.angleSnap],
      '2:128': [
        1,
        this.lighting.selector,
        this.lighting.effect,
        this.lighting.mode,
        this.lighting.speed,
        ...this.lighting.colors.flatMap(color => [color.r, color.g, color.b])
      ],
      '2:130': [
        1,
        this.lighting.brightnessSelector ?? (this.productId === 0x5608 ? 1 : 0),
        this.lighting.brightness
      ],
      '0:155': [1, this.liftDebounce],
      '0:156': [1, ...this.wheel],
      '2:129': [1, ...this.colors.flatMap(color => [color.r, color.g, color.b])],
      '3:131': [1, ...this.switches],
      '1:147': [1, this.competitive],
      '0:136': [1, ...this.debounce],
      '1:148': [1, this.angle],
      '0:135': [1, this.sleep >> 8, this.sleep & 255]
    }[`${q[4]}:${q[5]}`];
    assert.ok(payload, 'No profile GET, sensor GET, old Output8 or invented command');
    return frame(q, payload);
  }
}
// compx-session.ts waits 20 to 200 ms after every G-Wolves command and pending
// poll, about six minutes over this file. These sessions wait 0 ms instead; the
// settle delay test at the end checks the production values.
const sessionFor = (d, options = {}) => fastPause(createCompxSession(d, { timeoutMs: 200, ...options }));
test('G-Wolves endpoints, descriptor and seven-stage dialect are narrowly admitted', () => {
  assert.equal(COMPX_CONFIG_CANDIDATES.length, 51);
  for (const pid of [0x5608, 0x5617]) {
    const d = new Mouse();
    d.productId = pid;
    const m = matchCompxAdapter(d);
    assert.equal(m.dialect, 'gwolves');
    assert.equal(m.configuration.maxStages, 7);
    assert.equal(m.configuration.fixedSettingsIndex, 1);
    assert.deepEqual(m.configuration.expectedMouse, { vendorId: 0x33e4, productId: 0x5608 });
  }
  for (const change of [
    d => (d.productId = 0x5618),
    d => (d.productId = 0x3817),
    d => (d.vendorId = 0x3554),
    d => (d.collections[0].usage = 1),
    d => (d.collections[0].usagePage = 0xff01),
    d => d.collections.push(channel()),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 65),
    d => (d.collections = [{ ...channel(), usagePage: 1, featureReports: [], children: [channel()] }])
  ]) {
    const d = new Mouse();
    change(d);
    assert.equal(matchCompxAdapter(d), null);
  }
  const q = { target: 2, dialect: 'gwolves', operation: 'dpi-stages', profile: 1 };
  assert.deepEqual([...codec.encodeCompxRead(q).slice(0, 8)], [0, 0, 2, 10, 1, 129, 1, 7]);
  for (const operation of ['profile', 'sensor-model'])
    assert.throws(() => codec.encodeCompxRead({ target: 2, dialect: 'gwolves', operation }));
  assert.throws(() => codec.encodeCompxRead({ ...q, profile: 2 }));
  assert.throws(() =>
    codec.encodeCompxWrite({
      target: 2,
      dialect: 'lamzu',
      profile: 1,
      operation: 'dpi-stages',
      stages: new Mouse().stages
    })
  );
});
test('G-Wolves wired and receiver read truthful settings index and apply reviewed controls', async () => {
  await Promise.all(
    [0x5608, 0x5617].map(async productId => {
      const d = new Mouse();
      d.productId = productId;
      const s = sessionFor(d);
      try {
        const initial = await s.connect();
        assert.equal(initial.telemetry.activeProfile, undefined);
        assert.equal(initial.telemetry.settingsIndex, 1);
        assert.equal(initial.dpi.editableStages.length, 7);
        assert.deepEqual(initial.liftOffDistance, { current: 0.7, options: [0.7, 1, 2] });
        assert.equal(initial.debounce, undefined);
        assert.equal(initial.angleTuning.current, -30);
        assert.equal(initial.sleepTimeout.current, 3);
        assert.equal(initial.settingGroups.length, 6);
        const protectedFields = structuredClone(initial.telemetry.compxSettings);
        const afterDpi = (await s.setDpiStage(7, 30000, { confirm: true })).state;
        assert.deepEqual(afterDpi.telemetry.dpiStages.slice(0, 6), initial.telemetry.dpiStages.slice(0, 6));
        assert.deepEqual(afterDpi.telemetry.dpiStages[6], { x: 30000, y: 30000 });
        assert.equal(afterDpi.telemetry.activeStage, 7);
        assert.deepEqual(afterDpi.telemetry.compxSettings, protectedFields);
        assert.equal((await s.setActiveDpiStage(1, { confirm: true })).state.telemetry.activeStage, 1);
        assert.equal((await s.setPollingRate(4000, { confirm: true })).state.pollingRate.current, 4000);
        assert.equal(d.rate, 64);
        assert.equal((await s.setLiftOffDistance(2, { confirm: true })).state.liftOffDistance.current, 2);
        assert.equal(d.lod, 2);
        assert.equal((await s.setMotionSync(true, { confirm: true })).state.motionSync.current, true);
        assert.equal((await s.setAngleSnapping(true, { confirm: true })).state.angleSnapping.current, true);
        assert.deepEqual(d.debounce, [2, 5, 35, 10]);
        assert.equal(d.angle, 226);
        assert.equal(d.sleep, 180);
        assert.deepEqual(
          d.writes.map(q => q[5]),
          [1, 2, 0, 8, 9, 4]
        );
        const total = d.writes.length;
        await s.setMotionSync(true, { confirm: true });
        assert.equal(d.writes.length, total);
        assert.equal(
          d.sends.some(q => q[2] === 1),
          productId === 0x5617
        );
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('unknown raw settings hide only affected controls and survive a DPI write', async () => {
  const d = new Mouse();
  d.rate = 3;
  d.lod = 99;
  d.motion = 2;
  d.angleSnap = 255;
  d.angle = 31;
  d.sleep = 65535;
  d.debounce[3] = 51;
  d.switches[0] = 2;
  d.competitive = 2;
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.ok(state.dpi);
    assert.equal(state.telemetry.pollingRateCode, 3);
    assert.equal(state.telemetry.pollingRateHz, undefined);
    for (const name of [
      'pollingRate',
      'liftOffDistance',
      'motionSync',
      'angleSnapping',
      'debounce',
      'angleTuning',
      'sleepTimeout'
    ])
      assert.equal(state[name], undefined);
    assert.equal(state.telemetry.compxSettings.motionSync, 2);
    assert.equal(state.telemetry.compxSettings.angleSnapping, 255);
    const sends = d.sends.length;
    for (const [method, value] of [
      ['setPollingRate', 1000],
      ['setLiftOffDistance', 1],
      ['setMotionSync', true],
      ['setAngleSnapping', true],
      ['setDebounce', 2],
      ['setAngleTuning', 0],
      ['setSleepTimeout', 1]
    ])
      await assert.rejects(s[method](value, { confirm: true }));
    assert.equal(d.sends.length, sends);
    // This is why the G-Wolves unknown-rate exception is safe and was not flattened by
    // PR20-03: the DPI write is one targeted page command, and the readback proves the
    // unreadable rate byte survived it rather than assuming so. The rate control itself
    // stays withheld and setPollingRate is refused above.
    const after = (await s.setDpiStage(1, 800, { confirm: true })).state;
    assert.deepEqual(after.telemetry.compxSettings, state.telemetry.compxSettings);
    assert.equal(after.telemetry.pollingRateCode, 3);
    assert.equal(d.writes.length, 1);
    assert.equal(after.pollingRate, undefined, 'an unreadable rate is never offered for editing');
    assert.equal(after.telemetry.pollingRateHz, undefined, 'and no rate is substituted');
  } finally {
    await s.disconnect();
  }
});
test('invalid input, absent consent and unsupported settings issue no I/O', async () => {
  const d = new Mouse(),
    s = sessionFor(d);
  try {
    await s.connect();
    const sends = d.sends.length;
    for (const value of [0, 49, 51, 30050, NaN, Infinity, '800'])
      await assert.rejects(s.setDpi(value, { confirm: true }));
    for (const stage of [0, 8, 1.5, NaN]) {
      await assert.rejects(s.setActiveDpiStage(stage, { confirm: true }));
      await assert.rejects(s.setDpiStage(stage, 800, { confirm: true }));
    }
    for (const [method, value] of [
      ['setDpi', 800],
      ['setPollingRate', 1000],
      ['setLiftOffDistance', 1],
      ['setMotionSync', true],
      ['setAngleSnapping', true]
    ])
      await assert.rejects(s[method](value));
    for (const [method, value] of [
      ['setPollingRate', 750],
      ['setLiftOffDistance', 0],
      ['setMotionSync', 1],
      ['setAngleSnapping', 'true'],
      ['setDebounce', 2],
      ['setAngleTuning', 31],
      ['setSleepTimeout', 0]
    ])
      await assert.rejects(s[method](value, { confirm: true }));
    assert.equal(d.sends.length, sends);
    assert.equal(d.opened, true);
  } finally {
    await s.disconnect();
  }
});
test('every preserved setting and receiver identity participates in stale-state checks', async () => {
  await Promise.all(
    [
      d => d.colors[6].r++,
      d => (d.bindings[4].data = [4]),
      d => d.wheel[1]++,
      d => d.liftDebounce++,
      d => (d.switches[1] = 0),
      d => (d.competitive = 1),
      d => d.debounce[3]++,
      d => d.angle++,
      d => d.sleep++,
      d => (d.motion = 1),
      d => (d.angleSnap = 1),
      d => (d.lod = 2),
      d => (d.rate = 64),
      d => (d.stages[2].y += 50),
      d => (d.active = 1),
      d => d.firmware[5]++,
      d => (d.mousePid = 0x5609)
    ].map(async mutate => {
      const d = new Mouse(),
        s = sessionFor(d);
      try {
        await s.connect();
        mutate(d);
        await assert.rejects(s.setDpi(800, { confirm: true }), /changed|identity/);
        assert.equal(d.writes.length, 0);
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('independent post-ACK reads reject ignored writes, unrelated mutation and receiver swaps without publishing success', async () => {
  await Promise.all(
    ['ignored', 'debounce', 'receiver'].map(async fault => {
      const d = new Mouse(),
        s = sessionFor(d);
      let states = 0;
      s.addEventListener('statechange', () => states++);
      try {
        await s.connect();
        d.ignoreWrites = fault === 'ignored';
        d.onSend = q => {
          if (q[5] < 128) {
            if (fault === 'debounce') d.debounce[2]++;
            if (fault === 'receiver') d.mousePid = 0x5609;
          }
        };
        await assert.rejects(s.setMotionSync(true, { confirm: true }), /readback mismatch|identity/);
        assert.equal(d.writes.length, 1);
        assert.equal(states, 1);
        await assert.rejects(s.read());
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('queued edits retain the snapshot visible at invocation', async () => {
  const d = new Mouse(),
    s = sessionFor(d);
  try {
    await s.connect();
    const first = s.setMotionSync(true, { confirm: true });
    const second = s.setAngleSnapping(true, { confirm: true });
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /since this edit/);
    assert.equal(d.writes.length, 1);
    assert.equal(d.angleSnap, 0);
  } finally {
    await s.disconnect();
  }
});
test('pending GET replies poll without resending and terminal statuses fail closed', async () => {
  const d = new Mouse();
  let pending = 0;
  d.onRead = q => (++pending <= 2 ? frame(q, [], 0xa0) : d.response(q));
  const s = sessionFor(d);
  try {
    await s.connect();
    assert.equal(d.reads, d.sends.length + 2);
  } finally {
    await s.disconnect();
  }
  await Promise.all(
    [0xa0, 0xa2, 0xa3, 0xff].map(async status => {
      const mouse = new Mouse();
      mouse.onRead = q => frame(q, [], status);
      const session = sessionFor(mouse);
      try {
        await assert.rejects(session.connect());
        assert.equal(mouse.sends.length, 1);
        assert.equal(mouse.reads, status === 0xa0 ? 8 : 1);
        assert.equal(mouse.writes.length, 0);
      } finally {
        await session.disconnect();
      }
    })
  );
});
test('wrong settings echoes, malformed layouts and a changing second snapshot are rejected', async () => {
  await Promise.all(
    ['echo', 'debounce-length', 'seven-stage-length', 'target', 'advanced-change'].map(async fault => {
      const d = new Mouse();
      let lodReads = 0;
      d.onRead = q => {
        const reply = d.response(q);
        if (q[4] === 1 && q[5] === 136) {
          if (fault === 'echo') reply.setUint8(6, 2);
          if (fault === 'advanced-change' && ++lodReads === 2) reply.setUint8(7, 2);
        }
        if (fault === 'debounce-length' && q[4] === 0 && q[5] === 136) reply.setUint8(3, 2);
        if (fault === 'seven-stage-length' && q[4] === 1 && q[5] === 129) reply.setUint8(3, 26);
        if (fault === 'target') reply.setUint8(2, 0);
        return reply;
      };
      const s = sessionFor(d);
      try {
        await assert.rejects(s.connect());
        assert.equal(d.writes.length, 0);
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('pending native send or receive times out without overlapping I/O', async () => {
  await Promise.all(
    ['send', 'receive'].map(async fault => {
      const d = new Mouse();
      if (fault === 'send') d.onSend = () => new Promise(() => {});
      else d.onRead = () => new Promise(() => {});
      const s = sessionFor(d, { timeoutMs: 200 });
      try {
        await assert.rejects(s.connect(), /timed out/);
        assert.equal(d.sends.length, 1);
        assert.equal(d.reads, fault === 'send' ? 0 : 1);
        await assert.rejects(s.read());
      } finally {
        await s.disconnect();
      }
    })
  );
});

test('GW_056 new codec fields use exact pages, lengths, tuples and signed/second values', () => {
  const base = { target: 2, dialect: 'gwolves', profile: 1 };
  for (const [operation, header] of [
    ['switch-mode', [2, 3, 3, 131, 1]],
    ['competitive-mode', [2, 2, 1, 147, 1]]
  ]) {
    assert.deepEqual([...codec.encodeCompxRead({ ...base, operation }).slice(2, 7)], header);
    assert.throws(() => codec.encodeCompxRead({ ...base, dialect: 'lamzu', operation }));
  }
  const writes = [
    [{ operation: 'click-debounce', values: [0, 50, 10, 20] }, [2, 5, 0, 8, 1, 0, 50, 10, 20]],
    [{ operation: 'switch-mode', left: 1, right: 0 }, [2, 3, 3, 3, 1, 1, 0]],
    [{ operation: 'competitive-mode', value: true }, [2, 2, 1, 19, 1, 1]],
    [{ operation: 'angle-tuning', value: -30 }, [2, 2, 1, 20, 1, 226]],
    [{ operation: 'sleep-timeout', value: 600 }, [2, 3, 0, 7, 1, 2, 88]]
  ];
  for (const [write, expected] of writes)
    assert.deepEqual(
      [...codec.encodeCompxWrite({ ...base, ...write }).slice(2, 2 + expected.length)],
      expected
    );
  for (const operation of ['click-debounce', 'switch-mode', 'competitive-mode'])
    assert.throws(() =>
      codec.encodeCompxWrite({
        ...base,
        dialect: 'lamzu',
        operation,
        values: [1, 2, 3, 4],
        left: 0,
        right: 1,
        value: true
      })
    );
  for (const write of [
    { operation: 'click-debounce', values: [1, 2, 3] },
    { operation: 'click-debounce', values: [1, 2, 3, 51] },
    { operation: 'click-debounce', values: Array(4) },
    { operation: 'switch-mode', left: 2, right: 0 },
    { operation: 'competitive-mode', value: 1 },
    { operation: 'sleep-timeout', value: 0 },
    { operation: 'sleep-timeout', value: 31 },
    { operation: 'sleep-timeout', value: 65535 },
    { operation: 'dpi-stages', stages: Array(2) }
  ])
    assert.throws(() => codec.encodeCompxWrite({ ...base, ...write }));
  assert.deepEqual(
    codec.decodeCompxSetting(new Uint8Array([1, 2, 255]), 1, 'switch-mode', 'gwolves'),
    [2, 255]
  );
  assert.equal(codec.decodeCompxSetting(new Uint8Array([1, 3]), 1, 'competitive-mode', 'gwolves'), 3);
  for (const operation of ['switch-mode', 'competitive-mode'])
    assert.throws(() => codec.decodeCompxSetting(new Uint8Array([2, 0]), 1, operation, 'gwolves'));
});
test('complete DPI table supports independent axes, explicit sync and stage count while preserving active selection', async () => {
  const d = new Mouse(),
    s = sessionFor(d);
  try {
    const initial = await s.connect();
    assert.deepEqual(initial.dpiTable, {
      min: 50,
      max: 30000,
      step: 50,
      minStages: 1,
      maxStages: 7,
      axes: 'independent'
    });
    const before = d.sends.length;
    await assert.rejects(s.setDpiTable([{ x: 400, y: 800 }], { confirm: true }), /active stage/);
    assert.equal(d.sends.length, before);
    await s.setActiveDpiStage(1, { confirm: true });
    const table = [
      { x: 800, y: 1600 },
      { x: 30000, y: 50 }
    ];
    const after = (await s.setDpiTable(table, { confirm: true })).state;
    assert.deepEqual(after.telemetry.dpiStages, table);
    assert.equal(after.telemetry.activeStage, 1);
    assert.equal(after.telemetry.dpiX, 800);
    assert.equal(after.telemetry.dpiY, 1600);
    assert.deepEqual(after.dpi.editableStages, [1, 2]);
    assert.deepEqual(after.telemetry.compxSettings, initial.telemetry.compxSettings);
    assert.equal(d.writes.at(-1)[3], 30);
    assert.ok(
      d.writes
        .at(-1)
        .slice(16)
        .every(value => value === 0)
    );
    const added = [...table, { x: 6400, y: 12800 }];
    const pending = s.setDpiTable(added, { confirm: true });
    added[0].x = 50;
    added.push({ x: 50, y: 50 });
    const expanded = (await pending).state;
    assert.equal(expanded.telemetry.dpiStages.length, 3);
    assert.equal(expanded.telemetry.dpiX, 800);
    const synced = expanded.telemetry.dpiStages.map(({ x }) => ({ x, y: x }));
    assert.deepEqual((await s.setDpiTable(synced, { confirm: true })).state.telemetry.dpiStages, synced);
    const count = d.writes.length;
    await s.setDpiTable(synced, { confirm: true });
    assert.equal(d.writes.length, count);
  } finally {
    await s.disconnect();
  }
});
test('structured groups preserve all other fields; signed angle and seconds cover both boundaries', async () => {
  const d = new Mouse(),
    s = sessionFor(d);
  try {
    const initial = await s.connect();
    assert.deepEqual(
      initial.settingGroups.map(group => group.id),
      ['clickDebounce', 'switchMode', 'competitiveMode', 'liftOffDebounce', 'wheelSettings', 'dpiLighting']
    );
    const presets = initial.settingGroups.find(group => group.id === 'clickDebounce').presets;
    assert.deepEqual(
      presets.map(preset => preset.id),
      ['A', 'B', 'C', 'D', 'E', 'F']
    );
    assert.deepEqual(
      presets.map(({ values }) => [
        values.pressBefore,
        values.releaseBefore,
        values.pressAfter,
        values.releaseAfter
      ]),
      [
        [2, 5, 35, 10],
        [3, 10, 35, 20],
        [3, 15, 40, 20],
        [4, 20, 40, 30],
        [4, 25, 40, 30],
        [5, 25, 45, 30]
      ]
    );
    const click = { pressBefore: 0, releaseBefore: 50, pressAfter: 10, releaseAfter: 20 };
    let state = (await s.setSettingGroup('clickDebounce', click, { confirm: true })).state;
    assert.deepEqual(d.debounce, [0, 50, 10, 20]);
    assert.deepEqual(state.telemetry.dpiStages, initial.telemetry.dpiStages);
    assert.deepEqual(d.switches, [0, 1]);
    const switches = { left: 1, right: 1 },
      pending = s.setSettingGroup('switchMode', switches, { confirm: true });
    switches.right = 0;
    state = (await pending).state;
    assert.deepEqual(d.switches, [1, 1]);
    assert.deepEqual(state.telemetry.compxSettings.switchMode, [1, 1]);
    assert.equal(
      (await s.setSettingGroup('competitiveMode', { enabled: 1 }, { confirm: true })).state.telemetry
        .compxSettings.competitiveMode,
      1
    );
    assert.equal((await s.setAngleTuning(30, { confirm: true })).state.angleTuning.current, 30);
    assert.equal(d.angle, 30);
    assert.equal((await s.setAngleTuning(-30, { confirm: true })).state.angleTuning.current, -30);
    assert.equal(d.angle, 226);
    assert.equal((await s.setSleepTimeout(0.5, { confirm: true })).state.telemetry.sleepTimeoutSeconds, 30);
    assert.equal(
      (await s.setSleepTimeout(35 / 60, { confirm: true })).state.telemetry.sleepTimeoutSeconds,
      35
    );
    assert.equal((await s.setSleepTimeout(10, { confirm: true })).state.telemetry.sleepTimeoutSeconds, 600);
    const count = d.writes.length;
    await s.setSettingGroup('clickDebounce', click, { confirm: true });
    await s.setSettingGroup('switchMode', { left: 1, right: 1 }, { confirm: true });
    await s.setSettingGroup('competitiveMode', { enabled: 1 }, { confirm: true });
    assert.equal(d.writes.length, count);
    assert.deepEqual(d.stages, initial.telemetry.dpiStages);
    assert.equal(d.active, 7);
    assert.equal(d.rate, 128);
  } finally {
    await s.disconnect();
  }
});
test('invalid structured values, missing keys, extra keys and absent consent do zero I/O', async () => {
  const d = new Mouse(),
    s = sessionFor(d);
  try {
    await s.connect();
    const sends = d.sends.length;
    const full = { pressBefore: 2, releaseBefore: 5, pressAfter: 35, releaseAfter: 10 };
    for (const [id, values] of [
      ['missing', {}],
      ['clickDebounce', { ...full, extra: 1 }],
      ['clickDebounce', { pressBefore: 2 }],
      ['clickDebounce', { ...full, pressAfter: NaN }],
      ['clickDebounce', { ...full, pressAfter: 51 }],
      ['clickDebounce', { ...full, pressAfter: -1 }],
      ['clickDebounce', { ...full, pressAfter: 1.5 }],
      ['clickDebounce', { ...full, pressAfter: '10' }],
      ['switchMode', { left: true, right: 0 }],
      ['switchMode', { left: 0, right: 2 }],
      ['competitiveMode', { enabled: -1 }],
      ['competitiveMode', { enabled: 1, other: 0 }],
      ['competitiveMode', null]
    ])
      await assert.rejects(s.setSettingGroup(id, values, { confirm: true }));
    for (const stages of [
      [],
      Array(7),
      Array(8).fill({ x: 400, y: 400 }),
      Array(7).fill({ x: 51, y: 400 }),
      Array(7).fill({ x: 400, y: Infinity }),
      null
    ])
      await assert.rejects(s.setDpiTable(stages, { confirm: true }));
    await assert.rejects(s.setSettingGroup('clickDebounce', full));
    await assert.rejects(s.setDpiTable(d.stages));
    assert.equal(d.sends.length, sends);
    assert.equal(d.opened, true);
  } finally {
    await s.disconnect();
  }
});
test('unknown group bytes hide only their group and all new writes preserve them', async () => {
  await Promise.all(
    ['clickDebounce', 'switchMode', 'competitiveMode'].map(async id => {
      const d = new Mouse();
      if (id === 'clickDebounce') d.debounce[2] = 255;
      if (id === 'switchMode') d.switches[1] = 2;
      if (id === 'competitiveMode') d.competitive = 254;
      const s = sessionFor(d);
      try {
        const before = await s.connect();
        assert.ok(before.dpiTable);
        assert.equal(before.settingGroups.length, 5);
        assert.equal(
          before.settingGroups.some(group => group.id === id),
          false
        );
        const sends = d.sends.length;
        await assert.rejects(s.setSettingGroup(id, {}, { confirm: true }));
        assert.equal(d.sends.length, sends);
        const after = (
          await s.setDpiTable(
            d.stages.map(({ x, y }, i) => ({ x: i === 0 ? 800 : x, y })),
            { confirm: true }
          )
        ).state;
        assert.deepEqual(after.telemetry.compxSettings, before.telemetry.compxSettings);
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('structured operations reject stale state, ignored ACKs and unrelated post-write changes without success events', async () => {
  await Promise.all(
    ['table-stale', 'group-stale', 'table-ignored', 'group-ignored', 'table-switch', 'group-table'].map(
      async fault => {
        const d = new Mouse(),
          s = sessionFor(d);
        let states = 0;
        s.addEventListener('statechange', () => states++);
        try {
          await s.connect();
          if (fault.endsWith('stale')) d.competitive = 1;
          d.ignoreWrites = fault.endsWith('ignored');
          d.onSend = q => {
            if (q[5] < 128) {
              if (fault === 'table-switch') d.switches[0] = 1;
              if (fault === 'group-table') d.stages[2].y += 50;
            }
          };
          const action = fault.startsWith('table')
            ? s.setDpiTable(
                d.stages.map(({ x, y }, i) => ({ x: i === 0 ? 800 : x, y })),
                { confirm: true }
              )
            : s.setSettingGroup('switchMode', { left: 1, right: 1 }, { confirm: true });
          await assert.rejects(action, /changed|readback mismatch/);
          assert.equal(states, 1);
          assert.equal(d.writes.length, fault.endsWith('stale') ? 0 : 1);
        } finally {
          await s.disconnect();
        }
      }
    )
  );
});
test('queued structured and scalar edits cannot silently apply to the prior display', async () => {
  const d = new Mouse(),
    s = sessionFor(d);
  try {
    await s.connect();
    const first = s.setSettingGroup('competitiveMode', { enabled: 1 }, { confirm: true });
    const second = s.setDpiTable(
      d.stages.map(({ x, y }) => ({ x, y })),
      { confirm: true }
    );
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /since this edit/);
    assert.equal(d.writes.length, 1);
  } finally {
    await s.disconnect();
  }
});

test('GW_056 DPI colors, button mappings and wheel/lift debounce use source-declared packets', () => {
  const base = { target: 2, dialect: 'gwolves', profile: 1 };
  for (const [operation, extra, expected] of [
    ['dpi-colors', {}, [2, 22, 2, 129, 1]],
    ['button-mapping', { button: 5 }, [2, 15, 3, 128, 1, 5, 0, 255, 10]],
    ['wheel-settings', {}, [2, 3, 0, 156, 1]],
    ['lift-off-debounce', {}, [2, 2, 0, 155, 1]]
  ])
    assert.deepEqual(
      [...codec.encodeCompxRead({ ...base, operation, ...extra }).slice(2, 2 + expected.length)],
      expected
    );
  for (const [write, expected] of [
    [{ operation: 'button-mapping', button: 5, action: 1 }, [2, 6, 3, 0, 1, 5, 0, 1, 1, 1]],
    [{ operation: 'wheel-settings', scanLevel: 3, debounce: 240 }, [2, 3, 0, 28, 1, 3, 240]],
    [{ operation: 'lift-off-debounce', value: 20 }, [2, 2, 0, 27, 1, 20]]
  ])
    assert.deepEqual(
      [...codec.encodeCompxWrite({ ...base, ...write }).slice(2, 2 + expected.length)],
      expected
    );
  const colors = new Mouse().colors,
    encoded = codec.encodeCompxWrite({ ...base, operation: 'dpi-colors', colors });
  assert.deepEqual([...encoded.slice(2, 7)], [2, 22, 2, 1, 1]);
  assert.deepEqual(
    [...encoded.slice(7, 28)],
    colors.flatMap(color => [color.r, color.g, color.b])
  );
  assert.deepEqual(
    codec.decodeCompxSetting(new Uint8Array([1, ...encoded.slice(7, 28)]), 1, 'dpi-colors', 'gwolves'),
    colors
  );
  assert.deepEqual(
    codec.decodeCompxButton(new Uint8Array([1, 5, 0, 17, 2, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0]), 1, 5),
    { id: 5, type: 17, data: [1, 2] }
  );
  for (const write of [
    { operation: 'dpi-colors', colors: colors.slice(0, 6) },
    { operation: 'dpi-colors', colors: Array(7) },
    { operation: 'dpi-colors', colors: colors.map(color => ({ ...color, r: 256 })) },
    { operation: 'button-mapping', button: 0, action: 1 },
    { operation: 'button-mapping', button: 1, action: 6 },
    { operation: 'wheel-settings', scanLevel: 4, debounce: 0 },
    { operation: 'wheel-settings', scanLevel: 1, debounce: 241 },
    { operation: 'lift-off-debounce', value: 21 }
  ])
    assert.throws(() => codec.encodeCompxWrite({ ...base, ...write }));
  for (const payload of [
    new Uint8Array(14),
    new Uint8Array([1, 4, 0, 1, 1, ...Array(10).fill(0)]),
    new Uint8Array([1, 5, 1, 1, 1, ...Array(10).fill(0)]),
    new Uint8Array([1, 5, 0, 1, 11, ...Array(10).fill(0)])
  ])
    assert.throws(() => codec.decodeCompxButton(payload, 1, 5));
});
test('DPI color edits include inactive slots and preserve the other six colors and full settings', async () => {
  const d = new Mouse();
  d.active = 1;
  d.stages = d.stages.slice(0, 2);
  const s = sessionFor(d);
  try {
    const before = await s.connect();
    assert.deepEqual(before.dpiColors.colors, d.colors);
    assert.equal(before.dpiColors.colors.length, 7);
    const color = { r: 0, g: 255, b: 127 },
      pending = s.setDpiColor(7, color, { confirm: true });
    color.r = 255;
    const after = (await pending).state;
    assert.deepEqual(after.dpiColors.colors.slice(0, 6), before.dpiColors.colors.slice(0, 6));
    assert.deepEqual(after.dpiColors.colors[6], { r: 0, g: 255, b: 127 });
    assert.deepEqual(after.telemetry.dpiStages, before.telemetry.dpiStages);
    const preserved = structuredClone(before.telemetry.compxSettings);
    preserved.dpiColors[6] = { r: 0, g: 255, b: 127 };
    assert.deepEqual(after.telemetry.compxSettings, preserved);
    const count = d.writes.length;
    await s.setDpiColor(7, { r: 0, g: 255, b: 127 }, { confirm: true });
    assert.equal(d.writes.length, count);
    await s.setDpiTable([...d.stages, { x: 1600, y: 2400 }], { confirm: true });
    assert.deepEqual(d.colors, after.dpiColors.colors);
  } finally {
    await s.disconnect();
  }
});
test('five basic button mappings retain a left click, preserve unknown bindings and verify complete readback', async () => {
  const d = new Mouse();
  d.bindings[3] = { id: 4, type: 17, data: [0, 2] };
  const s = sessionFor(d);
  try {
    const before = await s.connect();
    assert.equal(before.buttonMappings.buttons.length, 4);
    assert.deepEqual(before.buttonMappings.buttons.find(row => row.id === 1).options, [1]);
    const sends = d.sends.length;
    await assert.rejects(s.setButtonMapping(1, 2, { confirm: true }));
    await assert.rejects(s.setButtonMapping(4, 1, { confirm: true }));
    assert.equal(d.sends.length, sends);
    let after = (await s.setButtonMapping(5, 1, { confirm: true })).state;
    assert.deepEqual(after.buttonMappings.buttons.find(row => row.id === 1).options, [1, 2, 3, 4, 5]);
    after = (await s.setButtonMapping(1, 2, { confirm: true })).state;
    assert.deepEqual(after.buttonMappings.buttons.find(row => row.id === 5).options, [1]);
    assert.deepEqual(d.bindings[3], { id: 4, type: 17, data: [0, 2] });
    assert.deepEqual(after.telemetry.dpiStages, before.telemetry.dpiStages);
    assert.deepEqual(d.colors, before.dpiColors.colors);
    const count = d.writes.length;
    await s.setButtonMapping(1, 2, { confirm: true });
    assert.equal(d.writes.length, count);
  } finally {
    await s.disconnect();
  }
});
test('when a device starts without a known left click only restoring a left binding is enabled', async () => {
  const d = new Mouse();
  d.bindings[0] = { id: 1, type: 1, data: [2] };
  const s = sessionFor(d);
  try {
    const before = await s.connect();
    for (const row of before.buttonMappings.buttons) assert.deepEqual(row.options, [row.current, 1]);
    const sends = d.sends.length;
    await assert.rejects(s.setButtonMapping(2, 3, { confirm: true }));
    assert.equal(d.sends.length, sends);
    const after = (await s.setButtonMapping(3, 1, { confirm: true })).state;
    assert.deepEqual(after.buttonMappings.buttons.find(row => row.id === 3).options, [1]);
  } finally {
    await s.disconnect();
  }
});
test('wheel settings and lift-off debounce write coupled source ranges and preserve click debounce', async () => {
  const d = new Mouse(),
    s = sessionFor(d);
  try {
    const before = await s.connect();
    assert.deepEqual(
      before.settingGroups.find(group => group.id === 'wheelSettings').fields.map(field => field.current),
      [1, 20]
    );
    assert.deepEqual(
      (await s.setSettingGroup('wheelSettings', { scanLevel: 3, debounce: 240 }, { confirm: true })).state
        .telemetry.compxSettings.wheelSettings,
      [3, 240]
    );
    assert.equal(
      (await s.setSettingGroup('liftOffDebounce', { milliseconds: 0 }, { confirm: true })).state.telemetry
        .compxSettings.liftOffDebounce,
      0
    );
    assert.deepEqual(d.debounce, [2, 5, 35, 10]);
    assert.deepEqual(d.bindings, before.telemetry.compxSettings.buttonAssignments);
    assert.deepEqual(d.colors, before.dpiColors.colors);
  } finally {
    await s.disconnect();
  }
});
test('new color/button/wheel invalid values and hidden unknown groups do no I/O', async () => {
  const d = new Mouse();
  d.wheel = [4, 241];
  d.liftDebounce = 21;
  const s = sessionFor(d);
  try {
    const before = await s.connect();
    assert.equal(
      before.settingGroups.some(group => ['wheelSettings', 'liftOffDebounce'].includes(group.id)),
      false
    );
    const sends = d.sends.length;
    for (const [stage, color] of [
      [0, { r: 0, g: 0, b: 0 }],
      [8, { r: 0, g: 0, b: 0 }],
      [1, { r: -1, g: 0, b: 0 }],
      [1, { r: 0, g: 256, b: 0 }],
      [1, { r: 0, g: 0, b: 1.5 }],
      [1, { r: '0', g: 0, b: 0 }],
      [1, null]
    ])
      await assert.rejects(s.setDpiColor(stage, color, { confirm: true }));
    for (const [button, action] of [
      [0, 1],
      [6, 1],
      [2, 6],
      [2, '1'],
      [2, NaN]
    ])
      await assert.rejects(s.setButtonMapping(button, action, { confirm: true }));
    await assert.rejects(s.setDpiColor(1, { r: 1, g: 2, b: 3 }));
    await assert.rejects(s.setButtonMapping(2, 1));
    await assert.rejects(
      s.setSettingGroup('wheelSettings', { scanLevel: 0, debounce: 0 }, { confirm: true })
    );
    await assert.rejects(s.setSettingGroup('liftOffDebounce', { milliseconds: 0 }, { confirm: true }));
    assert.equal(d.sends.length, sends);
    const after = (await s.setDpiColor(1, { r: 1, g: 2, b: 3 }, { confirm: true })).state;
    assert.deepEqual(after.telemetry.compxSettings.wheelSettings, [4, 241]);
    assert.equal(after.telemetry.compxSettings.liftOffDebounce, 21);
  } finally {
    await s.disconnect();
  }
});
test('color and mapping ACKs cannot hide ignored writes, receiver swaps or unrelated changes', async () => {
  await Promise.all(
    ['color-ignored', 'mapping-ignored', 'color-binding', 'mapping-color', 'mapping-receiver'].map(
      async fault => {
        const d = new Mouse(),
          s = sessionFor(d);
        let states = 0;
        s.addEventListener('statechange', () => states++);
        try {
          await s.connect();
          d.ignoreWrites = fault.endsWith('ignored');
          d.onSend = q => {
            if (q[5] < 128) {
              if (fault === 'color-binding') d.bindings[2].data = [2];
              if (fault === 'mapping-color') d.colors[4].r++;
              if (fault === 'mapping-receiver') d.mousePid = 0x5609;
            }
          };
          await assert.rejects(
            fault.startsWith('color')
              ? s.setDpiColor(1, { r: 20, g: 40, b: 60 }, { confirm: true })
              : s.setButtonMapping(5, 1, { confirm: true }),
            /readback mismatch|identity/
          );
          assert.equal(states, 1);
          assert.equal(d.writes.length, 1);
        } finally {
          await s.disconnect();
        }
      }
    )
  );
});

test('wired and receiver DPI lighting use their declared selectors and apply two source-ordered steps', async () => {
  const base = { target: 2, dialect: 'gwolves', profile: 1 };
  assert.deepEqual(
    [...codec.encodeCompxRead({ ...base, operation: 'dpi-lighting' }).slice(2, 7)],
    [2, 26, 2, 128, 1]
  );
  assert.deepEqual(
    [...codec.encodeCompxRead({ ...base, operation: 'light-brightness', lightingSelector: 1 }).slice(2, 8)],
    [2, 3, 2, 130, 1, 1]
  );
  assert.deepEqual(
    [
      ...codec
        .encodeCompxWrite({
          ...base,
          operation: 'dpi-lighting',
          effect: 5,
          speed: 3,
          color: { r: 1, g: 2, b: 3 }
        })
        .slice(2, 14)
    ],
    [2, 8, 2, 0, 1, 0, 5, 0, 3, 1, 2, 3]
  );
  const receiver = new Mouse(),
    r = sessionFor(receiver);
  try {
    const state = await r.connect();
    assert.equal(state.telemetry.compxSettings.lighting.brightnessSelector, 0);
    assert.ok(receiver.sends.some(q => q[4] === 2 && q[5] === 130 && q[7] === 0));
    assert.equal(
      (await r.setSettingGroup('dpiLighting', { effect: 5 }, { confirm: true })).state.telemetry.compxSettings
        .lighting.effect,
      5
    );
    assert.equal(receiver.writes[0][7], 0);
  } finally {
    await r.disconnect();
  }
  const d = new Mouse();
  d.productId = 0x5608;
  const s = sessionFor(d);
  try {
    const before = await s.connect();
    const group = before.settingGroups.find(group => group.id === 'dpiLighting');
    assert.deepEqual(group.fields[0].options, [0, 4, 5]);
    assert.equal(group.fields[0].optionLabels[5].en, 'Breathing');
    const after = (await s.setSettingGroup('dpiLighting', { effect: 5 }, { confirm: true })).state;
    assert.equal(after.telemetry.compxSettings.lighting.effect, 5);
    const expected = structuredClone(before.telemetry.compxSettings);
    expected.lighting.effect = 5;
    assert.deepEqual(after.telemetry.compxSettings, expected);
    assert.equal(d.lighting.brightness, 136);
    assert.deepEqual(d.lighting.colors, before.telemetry.compxSettings.lighting.colors);
    assert.deepEqual(
      d.writes.map(q => [q[4], q[5]]),
      [
        [2, 2],
        [2, 0]
      ]
    );
    const first = d.sends.findIndex(q => q[4] === 2 && q[5] === 2),
      second = d.sends.findIndex(q => q[4] === 2 && q[5] === 0);
    assert.ok(d.sends.slice(first + 1, second).some(q => q[4] === 2 && q[5] === 130));
    const count = d.writes.length;
    await s.setSettingGroup('dpiLighting', { effect: 5 }, { confirm: true });
    assert.equal(d.writes.length, count);
    assert.equal(
      (await s.setSettingGroup('dpiLighting', { effect: 0 }, { confirm: true })).state.telemetry.compxSettings
        .lighting.effect,
      0
    );
  } finally {
    await s.disconnect();
  }
});
test('unknown wired light effect, mode or selector hides only lighting; scalar writes preserve all raw colors', async () => {
  await Promise.all(
    ['selector', 'mode', 'effect', 'brightnessSelector'].map(async key => {
      const d = new Mouse();
      d.productId = 0x5608;
      d.lighting[key] = key === 'effect' ? 1 : 2;
      const s = sessionFor(d);
      try {
        const before = await s.connect();
        assert.ok(before.dpi);
        assert.equal(
          before.settingGroups.some(group => group.id === 'dpiLighting'),
          false
        );
        const sends = d.sends.length;
        await assert.rejects(s.setSettingGroup('dpiLighting', { effect: 4 }, { confirm: true }));
        assert.equal(d.sends.length, sends);
        const after = (await s.setMotionSync(true, { confirm: true })).state;
        assert.deepEqual(after.telemetry.compxSettings.lighting, before.telemetry.compxSettings.lighting);
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('lighting failure between steps stops without optimistic publication or a second attempt', async () => {
  await Promise.all(
    ['brightness-readback', 'effect-ignored', 'trailing-color', 'second-send-timeout'].map(async fault => {
      const d = new Mouse();
      d.productId = 0x5608;
      const s = sessionFor(d);
      let states = 0;
      s.addEventListener('statechange', () => states++);
      try {
        await s.connect();
        d.onSend = q => {
          if (q[4] === 2 && q[5] === 2 && fault === 'brightness-readback') d.lighting.brightness++;
          if (q[4] === 2 && q[5] === 0) {
            if (fault === 'effect-ignored') d.lighting.effect = 4;
            if (fault === 'trailing-color') d.lighting.colors[6].r++;
            if (fault === 'second-send-timeout') return new Promise(() => {});
          }
        };
        await assert.rejects(
          s.setSettingGroup('dpiLighting', { effect: 5 }, { confirm: true }),
          /readback mismatch|timed out/
        );
        assert.equal(states, 1);
        assert.equal(d.writes.length, fault === 'brightness-readback' ? 1 : 2);
        await assert.rejects(s.read());
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('wired lighting validates discrete effect options before I/O and detects stale hidden bytes', async () => {
  const d = new Mouse();
  d.productId = 0x5608;
  const s = sessionFor(d);
  try {
    await s.connect();
    const sends = d.sends.length;
    for (const effect of [-1, 1, 2, 3, 6, 1.5, NaN, '4'])
      await assert.rejects(s.setSettingGroup('dpiLighting', { effect }, { confirm: true }));
    assert.equal(d.sends.length, sends);
    d.lighting.colors[6].b++;
    await assert.rejects(s.setDpiStage(1, 800, { confirm: true }), /changed/);
    assert.equal(d.writes.length, 0);
  } finally {
    await s.disconnect();
  }
});

const sourceActions = [
  ['mouse.left', 1, [1]],
  ['mouse.right', 1, [2]],
  ['mouse.middle', 1, [3]],
  ['mouse.back', 1, [4]],
  ['mouse.forward', 1, [5]],
  ['mouse.disabled', 0, []],
  ['mouse.scroll-up', 1, [16]],
  ['mouse.scroll-down', 1, [17]],
  ['mouse.double-click', 2, [1, 1, 2, 0, 100]],
  ['dpi.cycle', 7, [6]],
  ['dpi.up', 7, [1]],
  ['dpi.down', 7, [2]],
  ['polling.cycle', 13, [3]],
  ['polling.up', 13, [1]],
  ['polling.down', 13, [2]],
  ['lod.cycle', 14, [3]],
  ['media.player', 5, [1, 131]],
  ['media.play-pause', 5, [0, 205]],
  ['media.next', 5, [0, 181]],
  ['media.previous', 5, [0, 182]],
  ['media.volume-up', 5, [0, 233]],
  ['media.volume-down', 5, [0, 234]],
  ['media.mute', 5, [0, 226]],
  ['media.stop', 5, [0, 183]],
  ['media.calculator', 5, [1, 146]],
  ['media.computer', 5, [1, 148]],
  ['media.home', 5, [2, 35]],
  ['media.refresh', 5, [2, 39]],
  ['media.mail', 5, [1, 138]],
  ['media.explorer', 5, [1, 150]],
  ['media.brightness-up', 5, [0, 111]],
  ['media.brightness-down', 5, [0, 112]]
];
test('finite button actions use exact official union tags, parameters and declared lengths', () => {
  const base = { target: 2, dialect: 'gwolves', profile: 1, operation: 'button-action', button: 5 };
  assert.equal(codec.GWOLVES_BUTTON_ACTIONS.length, 32);
  for (const [actionId, type, data] of sourceActions) {
    const q = codec.encodeCompxWrite({ ...base, actionId });
    assert.deepEqual(
      [...q.slice(2, 11 + data.length)],
      [2, 5 + data.length, 3, 0, 1, 5, 0, type, data.length, ...data]
    );
    assert.equal(codec.compxButtonActionId({ id: 5, type, data }), actionId);
  }
  for (const actionId of [
    'macro.1',
    'profile.cycle',
    'mouse.scroll-left',
    'keyboard.a',
    'consumer.226',
    '',
    null,
    1
  ])
    assert.throws(() => codec.encodeCompxWrite({ ...base, actionId }));
  // WLMOUSE now has its own source-reviewed main-button table. G-Wolves-only
  // polling actions must still be rejected by that separate dialect.
  assert.deepEqual(
    [...codec.encodeCompxWrite({ ...base, actionId: 'mouse.left', dialect: 'wlmouse' }).slice(3, 12)],
    [6, 3, 0, 1, 5, 0, 1, 1, 1]
  );
  assert.throws(() => codec.encodeCompxWrite({ ...base, actionId: 'polling.cycle', dialect: 'wlmouse' }));
  assert.throws(() => codec.encodeCompxWrite({ ...base, actionId: 'mouse.left', button: 6 }));
  for (const row of [
    { type: 2, data: [1, 1, 2, 0, 99] },
    { type: 1, data: [1, 0] },
    { type: 7, data: [5, 3, 32, 3, 32] },
    { type: 17, data: [0, 1] },
    { type: 0, data: [0] }
  ])
    assert.equal(codec.compxButtonActionId({ id: 5, ...row }), undefined);
});
test('button action contract preserves the last actual left click and keeps unknown unions read-only', async () => {
  const d = new Mouse();
  d.bindings[2] = { id: 3, type: 17, data: [0, 1] };
  d.bindings[3] = { id: 4, type: 2, data: [1, 1, 2, 0, 99] };
  const s = sessionFor(d);
  try {
    const before = await s.connect();
    assert.deepEqual(
      before.buttonActions.buttons.map(row => row.id),
      [1, 2, 5]
    );
    assert.deepEqual(before.buttonActions.buttons.find(row => row.id === 1).options, ['mouse.left']);
    const sends = d.sends.length;
    for (const actionId of ['mouse.disabled', 'mouse.double-click', 'dpi.cycle'])
      await assert.rejects(s.setButtonAction(1, actionId, { confirm: true }));
    await assert.rejects(s.setButtonAction(3, 'mouse.left', { confirm: true }));
    await assert.rejects(s.setButtonAction(4, 'mouse.left', { confirm: true }));
    await assert.rejects(s.setButtonAction(5, 'macro.1', { confirm: true }));
    await assert.rejects(s.setButtonAction(5, 'mouse.left'));
    assert.equal(d.sends.length, sends);
    await s.setButtonAction(5, 'mouse.left', { confirm: true });
    const after = (await s.setButtonAction(1, 'mouse.disabled', { confirm: true })).state;
    assert.equal(after.buttonActions.buttons.find(row => row.id === 1).current, 'mouse.disabled');
    assert.deepEqual(after.buttonActions.buttons.find(row => row.id === 5).options, ['mouse.left']);
    assert.deepEqual(d.bindings.slice(2, 4), before.telemetry.compxSettings.buttonAssignments.slice(2, 4));
  } finally {
    await s.disconnect();
  }
});
test('finite actions obey stale snapshot and post-ACK preservation even for known variable-length types', async () => {
  await Promise.all(
    ['stale', 'ignored', 'other-binding', 'color'].map(async fault => {
      const d = new Mouse(),
        s = sessionFor(d);
      let states = 0;
      s.addEventListener('statechange', () => states++);
      try {
        await s.connect();
        if (fault === 'stale') d.bindings[1].data = [3];
        d.ignoreWrites = fault === 'ignored';
        d.onSend = q => {
          if (q[5] < 128) {
            if (fault === 'other-binding') d.bindings[1].data = [3];
            if (fault === 'color') d.colors[4].r++;
          }
        };
        await assert.rejects(
          s.setButtonAction(5, 'mouse.double-click', { confirm: true }),
          /changed|readback mismatch/
        );
        assert.equal(states, 1);
        assert.equal(d.writes.length, fault === 'stale' ? 0 : 1);
      } finally {
        await s.disconnect();
      }
    })
  );
});

test('receiver lighting retains mouse identity between its two writes and rejects a wrong transport selector', async () => {
  const base = { target: 2, dialect: 'gwolves', profile: 1 };
  for (const lightingSelector of [undefined, 2, -1])
    assert.throws(() => codec.encodeCompxRead({ ...base, operation: 'light-brightness', lightingSelector }));
  assert.throws(() => codec.encodeCompxRead({ ...base, operation: 'dpi-lighting', lightingSelector: 0 }));
  assert.throws(() =>
    codec.encodeCompxWrite({ ...base, operation: 'light-brightness', selector: 2, value: 136 })
  );
  const d = new Mouse(),
    s = sessionFor(d);
  let states = 0;
  s.addEventListener('statechange', () => states++);
  try {
    await s.connect();
    d.onSend = q => {
      if (q[4] === 2 && q[5] === 2) d.mousePid = 0x5609;
    };
    await assert.rejects(s.setSettingGroup('dpiLighting', { effect: 5 }, { confirm: true }), /identity/);
    assert.equal(d.writes.length, 1);
    assert.equal(states, 1);
  } finally {
    await s.disconnect();
  }
  const wrong = new Mouse();
  wrong.lighting.brightnessSelector = 1;
  const blocked = sessionFor(wrong);
  try {
    const state = await blocked.connect();
    assert.equal(
      state.settingGroups.some(group => group.id === 'dpiLighting'),
      false
    );
    const sends = wrong.sends.length;
    await assert.rejects(blocked.setSettingGroup('dpiLighting', { effect: 5 }, { confirm: true }));
    assert.equal(wrong.sends.length, sends);
  } finally {
    await blocked.disconnect();
  }
});

test('GW keyboard tuples use only the source key map and four advertised modifier bits', () => {
  const base = { target: 2, dialect: 'gwolves', profile: 1, operation: 'keyboard-binding', button: 5 };
  const keys = codec.GWOLVES_KEYBOARD_USAGES.map(key => key.usage);
  assert.equal(keys.length, 101);
  assert.equal(new Set(keys).size, 101);
  assert.deepEqual(
    keys.slice().sort((a, b) => a - b),
    [
      ...Array.from({ length: 46 }, (_, i) => i + 4),
      ...Array.from({ length: 49 }, (_, i) => i + 51),
      224,
      225,
      226,
      228,
      229,
      230
    ]
  );
  for (const usage of keys)
    for (let modifiers = 0; modifiers <= 15; modifiers++) {
      const binding = { usage, modifiers },
        q = codec.encodeCompxWrite({ ...base, binding });
      assert.deepEqual([...q.slice(0, 13)], [0, 0, 2, 7, 3, 0, 1, 5, 0, 4, 2, modifiers, usage]);
      assert.ok(q.slice(13).every(v => v === 0));
      assert.deepEqual(codec.compxKeyboardBinding({ id: 5, type: 4, data: [modifiers, usage] }), binding);
      assert.equal(codec.compxButtonActionId({ id: 5, type: 4, data: [modifiers, usage] }), 'keyboard.combo');
    }
  for (const binding of [
    null,
    undefined,
    {},
    [],
    { usage: 0, modifiers: 0 },
    { usage: 50, modifiers: 0 },
    { usage: 227, modifiers: 0 },
    { usage: 231, modifiers: 0 },
    { usage: 4, modifiers: 16 },
    { usage: 4, modifiers: -1 },
    { usage: 4, modifiers: 1.5 },
    { usage: '4', modifiers: 0 },
    { usage: 4, modifiers: NaN },
    { usage: 4, modifiers: 0, raw: 1 }
  ])
    assert.throws(() => codec.encodeCompxWrite({ ...base, binding }));
  for (const row of [
    { type: 4, data: [0] },
    { type: 4, data: [0, 4, 0] },
    { type: 4, data: [16, 4] },
    { type: 4, data: [0, 50] },
    { type: 5, data: [0, 4] }
  ])
    assert.equal(codec.compxKeyboardBinding({ id: 5, ...row }), undefined);
  assert.throws(() =>
    codec.encodeCompxWrite({ ...base, dialect: 'lamzu', binding: { usage: 224, modifiers: 1 } })
  );
  assert.throws(() =>
    codec.encodeCompxWrite({ ...base, operation: 'button-action', actionId: 'keyboard.combo' })
  );
});

test('GW keyboard bindings round-trip both transports and preserve every other setting', async () => {
  await Promise.all(
    [0x5608, 0x5617].flatMap(productId =>
      [
        { usage: 4, modifiers: 0 },
        { usage: 6, modifiers: 3 },
        { usage: 99, modifiers: 15 }
      ].map(async binding => {
        const d = new Mouse();
        d.productId = productId;
        const s = sessionFor(d);
        try {
          const before = await s.connect();
          assert.equal(before.buttonActions.keyboard.actionId, 'keyboard.combo');
          assert.equal(before.buttonActions.keyboard.modifierMask, 15);
          assert.equal(before.buttonActions.keyboard.usages.length, 101);
          const after = (await s.setKeyboardBinding(5, binding, { confirm: true })).state,
            row = after.buttonActions.buttons.find(row => row.id === 5);
          assert.equal(row.current, 'keyboard.combo');
          assert.deepEqual(row.keyboard, binding);
          assert.deepEqual(d.bindings[4], { id: 5, type: 4, data: [binding.modifiers, binding.usage] });
          const expected = structuredClone(before.telemetry.compxSettings);
          expected.buttonAssignments[4] = structuredClone(d.bindings[4]);
          assert.deepEqual(after.telemetry.compxSettings, expected);
          assert.deepEqual(after.telemetry.dpiStages, before.telemetry.dpiStages);
          const count = d.writes.length;
          await s.setKeyboardBinding(5, binding, { confirm: true });
          assert.equal(d.writes.length, count);
          const media = (await s.setButtonAction(5, 'media.play-pause', { confirm: true })).state;
          assert.equal(media.buttonActions.buttons.find(row => row.id === 5).keyboard, undefined);
          assert.equal(media.buttonActions.buttons.find(row => row.id === 5).current, 'media.play-pause');
        } finally {
          await s.disconnect();
        }
      })
    )
  );
});

test('GW keyboard validation and last-left protection reject before any I/O, preserving unknown tuples', async () => {
  const d = new Mouse();
  d.bindings[2] = { id: 3, type: 4, data: [0, 50] };
  d.bindings[3] = { id: 4, type: 4, data: [16, 4] };
  const s = sessionFor(d);
  try {
    const before = await s.connect();
    assert.deepEqual(
      before.buttonActions.buttons.map(row => row.id),
      [1, 2, 5]
    );
    assert.deepEqual(before.buttonActions.buttons[0].options, ['mouse.left']);
    const sends = d.sends.length;
    for (const button of [1, 3, 4, 0, 6, 1.5])
      await assert.rejects(s.setKeyboardBinding(button, { usage: 4, modifiers: 1 }, { confirm: true }));
    for (const binding of [
      null,
      undefined,
      {},
      [],
      { usage: 0, modifiers: 0 },
      { usage: 50, modifiers: 0 },
      { usage: 4, modifiers: 16 },
      { usage: 4, modifiers: Infinity },
      { usage: 4, modifiers: 1, extra: 0 }
    ])
      await assert.rejects(s.setKeyboardBinding(5, binding, { confirm: true }));
    await assert.rejects(s.setKeyboardBinding(5, { usage: 4, modifiers: 1 }));
    await assert.rejects(s.setButtonAction(5, 'keyboard.combo', { confirm: true }));
    assert.equal(d.sends.length, sends);
    const after = (await s.setKeyboardBinding(5, { usage: 4, modifiers: 1 }, { confirm: true })).state;
    assert.deepEqual(
      after.telemetry.compxSettings.buttonAssignments.slice(2, 4),
      before.telemetry.compxSettings.buttonAssignments.slice(2, 4)
    );
    await s.setButtonAction(5, 'mouse.left', { confirm: true });
    await s.setKeyboardBinding(1, { usage: 6, modifiers: 1 }, { confirm: true });
    assert.deepEqual(d.bindings[0], { id: 1, type: 4, data: [1, 6] });
  } finally {
    await s.disconnect();
  }
});

test('GW queued keyboard edits capture parameters and reject stale, ignored or corrupt readback', async () => {
  await Promise.all(
    ['capture', 'stale', 'ignored', 'other-binding', 'identity'].map(async fault => {
      const d = new Mouse(),
        s = sessionFor(d);
      let states = 0;
      s.addEventListener('statechange', () => states++);
      try {
        await s.connect();
        if (fault === 'stale') d.bindings[1].data = [3];
        d.ignoreWrites = fault === 'ignored';
        d.onSend = q => {
          if (q[4] === 3 && q[5] === 0) {
            if (fault === 'other-binding') d.bindings[1].data = [3];
            if (fault === 'identity') d.mousePid = 0x5609;
          }
        };
        const binding = { usage: 6, modifiers: 1 },
          pending = s.setKeyboardBinding(5, binding, { confirm: true });
        binding.usage = 27;
        binding.modifiers = 15;
        if (fault === 'capture') {
          const after = (await pending).state;
          assert.deepEqual(after.buttonActions.buttons.find(row => row.id === 5).keyboard, {
            usage: 6,
            modifiers: 1
          });
          assert.deepEqual(d.bindings[4].data, [1, 6]);
          assert.equal(states, 2);
        } else {
          await assert.rejects(pending, /changed|readback mismatch|identity/);
          assert.equal(states, 1);
          assert.equal(d.writes.length, fault === 'stale' ? 0 : 1);
        }
      } finally {
        await s.disconnect();
      }
    })
  );
});

// Firmware 0.0.9.4 behavior is modeled independently from the host codec:
// directory/bitmap accounting, destructive allocation, deferred final-chunk
// flush, request echoes, seven IDs and both native binding modes.
class MacroMouse extends Mouse {
  firmware = [0, 0, 9, 4, 0x56, 0x08];
  macroSlots = new Map([
    [1, { size: 6, data: [2, 4, 32, 15, 3, 4] }],
    [2, { size: 2, data: [16, 1] }]
  ]);
  nativeBindings = [16, 17, 1, 2, 3, 4, 5].flatMap(id =>
    [0, 1].map(mode => ({ id, mode, type: 1, data: [id] }))
  );
  freeOverride = undefined;
  constructor() {
    super();
    this.nativeBindings.find(row => row.id === 4 && row.mode === 0).type = 16;
    this.nativeBindings.find(row => row.id === 4 && row.mode === 0).data = [0, 1, 2];
    this.nativeBindings.find(row => row.id === 16 && row.mode === 1).type = 17;
    this.nativeBindings.find(row => row.id === 16 && row.mode === 1).data = [0, 1];
    this.syncBindings();
  }
  syncBindings() {
    this.bindings = [1, 2, 3, 4, 5].map(id => {
      const row = this.nativeBindings.find(row => row.id === id && row.mode === 0);
      return { id, type: row.type, data: [...row.data] };
    });
  }
  async sendFeatureReport(id, data) {
    const q = [...data];
    if (q[4] === 4 || (q[4] === 3 && q[5] === 0)) {
      assert.equal(id, 0);
      assert.equal(q.length, 64);
      assert.equal(q[2], 2);
      this.sends.push(q);
      if (q[5] < 128 && !this.ignoreWrites && !this.ignoreOperation?.(q)) {
        if (q[4] === 3) {
          assert.equal(q[6], 1);
          assert.ok([0, 1].includes(q[8]));
          const row = { id: q[7], mode: q[8], type: q[9], data: q.slice(11, 11 + q[10]) };
          this.nativeBindings[this.nativeBindings.findIndex(r => r.id === row.id && r.mode === row.mode)] =
            row;
          this.syncBindings();
        } else {
          const slot = q[6] * 256 + q[7],
            n = q.slice(8, 12).reduce((a, b) => a * 256 + b, 0);
          if (q[5] === 1) {
            assert.ok(n <= 4090 && n > 0);
            this.macroSlots.set(slot, { size: n, data: Array(n).fill(255), pending: Array(n).fill(255) });
          } else if (q[5] === 2) this.macroSlots.delete(slot);
          else if (q[5] === 3) {
            const entry = this.macroSlots.get(slot);
            assert.ok(entry);
            assert.ok(n + q[12] <= entry.size);
            entry.pending ??= [...entry.data];
            entry.pending.splice(n, q[12], ...q.slice(13, 13 + q[12]));
            if (n + q[12] === entry.size) {
              entry.data = [...entry.pending];
              delete entry.pending;
            }
          } else assert.fail('Unreviewed native macro mutation');
        }
      }
      await this.onSend?.(q);
      return;
    }
    return super.sendFeatureReport(id, data);
  }
  response(q) {
    if (q[4] === 3 && q[5] === 128) {
      const row = this.nativeBindings.find(row => row.id === q[7] && row.mode === q[8]);
      assert.ok(row);
      return frame(q, [
        1,
        row.id,
        row.mode,
        row.type,
        row.data.length,
        ...row.data,
        ...Array(10 - row.data.length).fill(0)
      ]);
    }
    if (q[4] === 3 && q[5] === 0) return frame(q, q.slice(6, 6 + q[3]));
    if (q[4] !== 4) return super.response(q);
    const slot = q[6] * 256 + q[7],
      entry = this.macroSlots.get(slot),
      u32 = n => [
        Math.floor(n / 16777216) % 256,
        Math.floor(n / 65536) % 256,
        Math.floor(n / 256) % 256,
        n % 256
      ];
    if (q[5] < 128) return frame(q, q.slice(6, 6 + q[3]));
    if (q[5] === 128)
      return frame(q, [
        ...u32(102400),
        ...u32(this.freeOverride ?? 102400 - this.macroSlots.size * 4096),
        0,
        0,
        0,
        0,
        0,
        0
      ]);
    if (q[5] === 132) return frame(q, [0, this.macroSlots.size]);
    if (q[5] === 133) {
      const ids = [...this.macroSlots.keys()].slice(q[9], q[9] + 26);
      return frame(q, [0, ids.length, 0, q[9], ...ids.flatMap(id => [id >> 8, id & 255])]);
    }
    if (q[5] === 129)
      return entry ? frame(q, [q[6], q[7], ...u32(entry.size)]) : frame(q, q.slice(6, 12), 0xa2);
    if (q[5] === 131) {
      assert.ok(entry);
      const offset = q.slice(8, 12).reduce((a, b) => a * 256 + b, 0);
      assert.ok(q[12] >= 1 && q[12] <= 50 && offset + q[12] <= entry.size);
      return frame(q, [...q.slice(6, 13), ...entry.data.slice(offset, offset + q[12])]);
    }
    assert.fail('Unreviewed native macro read');
  }
}
const macroEvents = [
  { type: 'modifier', mask: 1, pressed: true },
  { type: 'key', usage: 4, pressed: true },
  { type: 'delay', milliseconds: 256 },
  { type: 'key', usage: 4, pressed: false },
  { type: 'modifier', mask: 1, pressed: false },
  { type: 'mouse', buttons: 16 },
  { type: 'mouse', buttons: 0 },
  { type: 'wheel', delta: -1 }
];
test('GW native macro event syntax and finite bindings preserve source token semantics', () => {
  assert.deepEqual(
    codec.encodeGwolvesMacroEvents(macroEvents),
    [9, 1, 2, 4, 33, 1, 0, 3, 4, 10, 1, 1, 16, 1, 0, 16, 255]
  );
  assert.deepEqual(
    codec.decodeGwolvesMacroEvents([9, 1, 2, 4, 33, 1, 0, 3, 4, 10, 1, 1, 16, 1, 0, 16, 255]),
    macroEvents
  );
  for (const [milliseconds, bytes] of [
    [0, [32, 0]],
    [255, [32, 255]],
    [256, [33, 1, 0]],
    [65535, [33, 255, 255]],
    [65536, [34, 1, 0, 0]],
    [16777215, [34, 255, 255, 255]],
    [16777216, [35, 1, 0, 0, 0]],
    [4294967295, [35, 255, 255, 255, 255]]
  ])
    assert.deepEqual(codec.encodeGwolvesMacroEvents([{ type: 'delay', milliseconds }]), bytes);
  // Official row editing permits unpaired/repeated events; do not reinterpret
  // valid source syntax as opaque merely because it is not a balanced sequence.
  assert.deepEqual(codec.decodeGwolvesMacroEvents([2, 4, 2, 4]), [
    { type: 'key', usage: 4, pressed: true },
    { type: 'key', usage: 4, pressed: true }
  ]);
  assert.deepEqual(codec.decodeGwolvesMacroEvents([33, 0, 1]), [{ type: 'delay', milliseconds: 1 }]);
  for (const bytes of [[255, 1], [2], [16, 2], [9, 3], [2, 224], [35, 1, 2], [1, 3]])
    assert.equal(codec.decodeGwolvesMacroEvents(bytes), undefined);
  assert.equal(
    codec.encodeGwolvesMacroEvents(Array.from({ length: 2045 }, () => ({ type: 'wheel', delta: 1 }))).length,
    4090
  );
  for (const events of [
    [],
    Array(2),
    [{ type: 'key', usage: 4, pressed: 1 }],
    [{ type: 'wheel', delta: 1, raw: 1 }],
    [{ type: 'delay', milliseconds: -1 }],
    [{ type: 'delay', milliseconds: 4294967296 }],
    Array.from({ length: 2046 }, () => ({ type: 'wheel', delta: 1 })),
    Array.from({ length: 819 }, () => ({ type: 'delay', milliseconds: 4294967295 }))
  ])
    assert.throws(() => codec.encodeGwolvesMacroEvents(events));
  for (const mode of ['repeat', 'hold', 'toggle'])
    for (const slot of [1, 2, 3]) {
      const binding = { slot, mode, repeat: mode === 'repeat' ? 255 : 1 };
      assert.deepEqual(codec.gwolvesMacroBinding(codec.gwolvesMacroBindingRow(4, 0, binding)), binding);
    }
  for (const binding of [
    { slot: 0, mode: 'repeat', repeat: 1 },
    { slot: 4, mode: 'hold', repeat: 1 },
    { slot: 1, mode: 'repeat', repeat: 0 },
    { slot: 1, mode: 'toggle', repeat: 2 },
    { slot: 1, mode: 'raw', repeat: 1 }
  ])
    assert.equal(codec.validGwolvesMacroBinding(binding), false);
});
test('GW native macro frames validate bounds and source-proven request echoes', () => {
  const operations = [
    { operation: 'capacity' },
    { operation: 'count' },
    { operation: 'list', skip: 0 },
    { operation: 'size', slot: 1 },
    { operation: 'allocate', slot: 3, size: 4090 },
    { operation: 'delete', slot: 1 },
    { operation: 'chunk-read', slot: 1, offset: 0, count: 6 },
    { operation: 'chunk-write', slot: 1, offset: 0, data: [2, 4] },
    { operation: 'binding-read', button: 16, mode: 1 },
    { operation: 'binding-write', binding: { id: 16, mode: 1, type: 1, data: [16] } }
  ];
  const d = new MacroMouse();
  for (const op of operations) {
    const q = [...codec.encodeGwolvesMacroOperation(op)];
    assert.equal(q.length, 64);
    assert.equal(q[2], 2);
    const reply = d.response(q);
    assert.equal(codec.decodeGwolvesMacroReply(reply, op).pending, false);
    const wrong = new Uint8Array(reply.buffer.slice(0));
    wrong[2] = 1;
    assert.throws(() => codec.decodeGwolvesMacroReply(new DataView(wrong.buffer), op));
  }
  for (const op of [
    { operation: 'allocate', slot: 1, size: 4091 },
    { operation: 'allocate', slot: 1, size: 0 },
    { operation: 'delete', slot: 4 },
    { operation: 'chunk-read', slot: 1, offset: 4090, count: 1 },
    { operation: 'chunk-read', slot: 1, offset: 0, count: 0 },
    { operation: 'chunk-read', slot: 1, offset: 0, count: 51 },
    { operation: 'chunk-write', slot: 1, offset: 4080, data: Array(11).fill(1) },
    { operation: 'binding-read', button: 6, mode: 0 },
    { operation: 'binding-read', button: 1, mode: 2 },
    { operation: 'binding-write', binding: { id: 1, mode: 0, type: 255, data: [1] } }
  ])
    assert.throws(() => codec.encodeGwolvesMacroOperation(op));
  const op = { operation: 'chunk-read', slot: 1, offset: 0, count: 6 },
    q = [...codec.encodeGwolvesMacroOperation(op)],
    raw = new Uint8Array(d.response(q).buffer);
  for (const index of [3, 6, 7, 8, 9, 10, 11, 12]) {
    const wrong = raw.slice();
    wrong[index]++;
    assert.throws(() => codec.decodeGwolvesMacroReply(new DataView(wrong.buffer), op));
  }
});
// Pro review PR20-01, severity blocker: read-only was published but the macro paths
// never looked at it. requireDecodedSnapshot only checked the four telemetry DPI fields,
// so a device that became read-only on the pre-write refresh — here an unknown battery
// percentage, which the audit clears as degradable and which touches nothing else —
// still allocated, wrote chunks, deleted and restored references.
test('a G-Wolves macro device that turns read-only on refresh accepts no macro write', async () => {
  const d = new MacroMouse();
  d.productId = 0x5608;
  const s = sessionFor(d);
  try {
    const initial = await s.connect();
    assert.equal(initial.writeMode, 'experimental-device');
    assert.ok(
      initial.macros.slots.some(row => row.editable),
      'writable to begin with'
    );
    // 200 is above 100: the percentage degrades, the charge flag and every other field stay.
    d.battery = [0, 200];
    const refreshed = await s.read();
    assert.equal(refreshed.writeMode, 'read-only');
    assert.equal(refreshed.telemetry.batteryPercent, undefined);
    assert.ok(
      refreshed.macros.slots.every(row => !row.editable),
      'no slot may stay editable while read-only'
    );
    const before = d.writes.length;
    await assert.rejects(s.setMacro(3, macroEvents, { confirm: true }), /read-only/);
    await assert.rejects(s.deleteMacro(1, { confirm: true }), /read-only/);
    await assert.rejects(
      s.setMacroBinding(2, { slot: 1, mode: 'hold', repeat: 1 }, { confirm: true }),
      /read-only/
    );
    assert.equal(d.writes.length, before, 'a read-only device receives no macro write at all');
    // PR20-05: a macro diagnostic must not erase the value issue that caused read-only.
    const issue = (refreshed.featureIssues ?? []).find(item => item.feature === 'power');
    assert.ok(issue, 'the field that made the device read-only is still named');
    assert.match(issue.message, /battery percentage 200/);
  } finally {
    await s.disconnect();
  }
});
// A device that turns read-only only on the readback after a macro write must
// stop there: no old reference is restored and the write is not confirmed.
test('GW macro battery degrades after upload: no old reference is restored', async () => {
  const events = [
      { type: 'key', usage: 5, pressed: true },
      { type: 'key', usage: 5, pressed: false }
    ],
    consent = { confirm: true };
  const restorations = d => d.writes.filter(q => q[4] === 3 && q[5] === 0 && [16, 17, 18].includes(q[9]));
  const d = new MacroMouse();
  d.productId = 0x5608;
  const s = sessionFor(d);
  try {
    await s.connect();
    let published = 0;
    s.addEventListener('statechange', () => published++);
    d.onSend = q => {
      if (q[4] === 4 && q[5] === 3) d.battery = [0, 200];
    };
    await assert.rejects(s.setMacro(1, events, consent), /read-only/);
    assert.deepEqual(d.macroSlots.get(1).data, [2, 5, 3, 5]);
    assert.equal(published, 0);
    assert.equal(restorations(d).length, 0, 'Read-only readback must stop restoration SETs');
    assert.deepEqual(
      d.writes.map(q => [q[4], q[5]]),
      [
        [3, 0],
        [3, 0],
        [4, 1],
        [4, 3]
      ]
    );
    const count = d.sends.length;
    await assert.rejects(s.read());
    assert.equal(d.sends.length, count);
  } finally {
    await s.disconnect();
  }
  // The same readback guards the paths that touch no reference.
  for (const operation of ['create', 'delete']) {
    const d = new MacroMouse();
    d.productId = 0x5608;
    const s = sessionFor(d);
    try {
      await s.connect();
      let published = 0;
      s.addEventListener('statechange', () => published++);
      d.onSend = q => {
        if (q[4] === 4 && q[5] === (operation === 'create' ? 3 : 2)) d.battery = [0, 200];
      };
      await assert.rejects(
        operation === 'create' ? s.setMacro(3, events, consent) : s.deleteMacro(2, consent),
        /read-only/
      );
      assert.equal(published, 0);
      assert.equal(restorations(d).length, 0);
      assert.deepEqual(
        d.writes.map(q => q[5]),
        operation === 'create' ? [1, 3] : [2]
      );
    } finally {
      await s.disconnect();
    }
  }
});
test('GW firmware-gated macros create, replace, bind and delete with all fourteen references preserved or repaired', async () => {
  await Promise.all(
    [0x5608, 0x5617].map(async productId => {
      const d = new MacroMouse();
      d.productId = productId;
      const s = sessionFor(d);
      try {
        const initial = await s.connect();
        assert.equal(initial.macros.slots.length, 3);
        assert.deepEqual(initial.macros.capacity, { totalBytes: 102400, freeBytes: 94208 });
        assert.equal(initial.macros.slots[0].references, 2);
        assert.deepEqual(initial.macros.slots[2].events, []);
        assert.equal(initial.buttonActions.buttons.find(row => row.id === 4).macro.slot, 1);
        const originalBindings = structuredClone(d.nativeBindings),
          slot2 = [...d.macroSlots.get(2).data];
        const created = (await s.setMacro(3, macroEvents, { confirm: true })).state;
        assert.deepEqual(created.macros.slots[2].events, macroEvents);
        assert.equal(created.macros.capacity.freeBytes, 90112);
        assert.deepEqual(d.nativeBindings, originalBindings);
        assert.deepEqual(d.macroSlots.get(2).data, slot2);
        await s.setMacroBinding(2, { slot: 3, mode: 'hold', repeat: 1 }, { confirm: true });
        assert.equal(d.bindings[1].type, 17);
        const beforeReplacement = d.writes.length;
        const replacement = Array.from({ length: 55 }, (_, i) => ({ type: 'delay', milliseconds: i }));
        const replaced = (await s.setMacro(1, replacement, { confirm: true })).state;
        assert.deepEqual(replaced.macros.slots[0].events, replacement);
        assert.equal(replaced.macros.slots[0].references, 2);
        assert.deepEqual(
          d.nativeBindings.filter(row => row.id !== 2 || row.mode !== 0),
          originalBindings.filter(row => row.id !== 2 || row.mode !== 0)
        );
        const replacementWrites = d.writes.slice(beforeReplacement);
        assert.deepEqual(
          replacementWrites.slice(0, 2).map(q => [q[4], q[5], q[7], q[8], q[9]]),
          [
            [3, 0, 16, 1, 1],
            [3, 0, 4, 0, 1]
          ]
        );
        assert.deepEqual(
          replacementWrites
            .filter(q => q[4] === 4 && q[5] === 3)
            .map(q => [q.slice(8, 12).reduce((a, b) => a * 256 + b, 0), q[12]]),
          [
            [0, 51],
            [51, 51],
            [102, 8]
          ]
        );
        // Regular keyboard/action setters also preserve and update the native
        // macro-reference snapshot once this firmware's macro view is active.
        await s.setKeyboardBinding(2, { usage: 5, modifiers: 3 }, { confirm: true });
        assert.equal(d.bindings[1].type, 4);
        const beforeDelete = d.writes.length,
          deleted = (await s.deleteMacro(1, { confirm: true })).state;
        assert.equal(deleted.macros.slots[0].byteLength, 0);
        assert.deepEqual(deleted.macros.slots[0].events, []);
        assert.equal(deleted.macros.slots[0].references, 0);
        assert.deepEqual(d.macroSlots.get(2).data, slot2);
        assert.deepEqual(d.macroSlots.get(3).data, codec.encodeGwolvesMacroEvents(macroEvents));
        assert.deepEqual(
          d.writes.slice(beforeDelete).map(q => [q[4], q[5]]),
          [
            [3, 0],
            [3, 0],
            [4, 2]
          ]
        );
        assert.ok(d.sends.filter(q => q[4] === 3).every(q => q[6] === 1));
        assert.equal(
          d.sends.some(q => q[4] === 4 && q[5] === 131 && q[12] === 0),
          false
        );
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('GW macro capability excludes other firmware and refuses unsafe stores and invalid edits without writes', async () => {
  const ordinary = new Mouse(),
    plain = sessionFor(ordinary);
  try {
    assert.equal((await plain.connect()).macros, undefined);
    const n = ordinary.sends.length;
    await assert.rejects(plain.setMacro(1, macroEvents, { confirm: true }));
    assert.equal(ordinary.sends.length, n);
  } finally {
    await plain.disconnect();
  }
  await Promise.all(
    ['unknown-id', 'oversize', 'opaque', 'invalid'].map(async kind => {
      const d = new MacroMouse();
      if (kind === 'unknown-id') d.macroSlots.set(4, { size: 2, data: [16, 1] });
      if (kind === 'oversize') d.macroSlots.set(2, { size: 4091, data: Array(4091).fill(0) });
      if (kind === 'opaque') d.macroSlots.set(2, { size: 2, data: [255, 1] });
      const s = sessionFor(d);
      try {
        const state = await s.connect(),
          n = d.sends.length;
        if (kind === 'unknown-id' || kind === 'oversize') {
          assert.ok(state.macros.slots.every(row => !row.editable));
          await assert.rejects(s.setMacro(3, macroEvents, { confirm: true }));
          assert.equal(d.sends.length, n);
        } else if (kind === 'opaque') {
          assert.equal(state.macros.slots[1].events, undefined);
          assert.equal(state.macros.slots[1].byteLength, 2);
          assert.equal(state.macros.slots[1].editable, false);
          await assert.rejects(s.deleteMacro(2, { confirm: true }));
          assert.equal(d.sends.length, n);
        } else {
          for (const [slot, events] of [
            [0, macroEvents],
            [4, macroEvents],
            [1, []],
            [1, [{ type: 'delay', milliseconds: NaN }]]
          ])
            await assert.rejects(s.setMacro(slot, events, { confirm: true }));
          await assert.rejects(s.setMacro(1, macroEvents));
          await assert.rejects(s.deleteMacro(1));
          await assert.rejects(
            s.setMacroBinding(1, { slot: 1, mode: 'repeat', repeat: 1 }, { confirm: true })
          );
          await assert.rejects(
            s.setMacroBinding(2, { slot: 3, mode: 'repeat', repeat: 1 }, { confirm: true })
          );
          await assert.rejects(s.setMacroBinding(2, { slot: 1, mode: 'hold', repeat: 2 }, { confirm: true }));
          assert.equal(d.sends.length, n);
        }
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('GW macro failures stop after ignored allocation/chunks, stale references, unrelated mutation or receiver changes', async () => {
  await Promise.all(
    ['allocate', 'chunk', 'repair', 'other-slot', 'receiver', 'chunk-echo', 'stale'].map(async fault => {
      const d = new MacroMouse(),
        s = sessionFor(d);
      let published = 0;
      s.addEventListener('statechange', () => published++);
      try {
        await s.connect();
        const initialWrites = d.writes.length;
        if (fault === 'allocate') d.ignoreOperation = q => q[4] === 4 && q[5] === 1;
        if (fault === 'chunk') d.ignoreOperation = q => q[4] === 4 && q[5] === 3;
        if (fault === 'repair') d.ignoreOperation = q => q[4] === 3 && q[5] === 0;
        if (fault === 'other-slot' || fault === 'receiver')
          d.onSend = q => {
            if (q[4] === 4 && q[5] === 3) {
              if (fault === 'other-slot') d.macroSlots.get(2).data = [16, 255];
              else d.mousePid = 0x5609;
            }
          };
        if (fault === 'chunk-echo')
          d.onRead = q => {
            const reply = d.response(q);
            if (q[4] === 4 && q[5] === 3) reply.setUint8(12, reply.getUint8(12) + 1);
            return reply;
          };
        if (fault === 'stale') {
          d.nativeBindings.find(row => row.id === 17 && row.mode === 1).data = [16];
        }
        await assert.rejects(
          s.setMacro(1, macroEvents, { confirm: true }),
          /mismatch|changed|identity|failed/
        );
        assert.equal(published, 1);
        if (fault === 'stale') assert.equal(d.writes.length, initialWrites);
        if (fault === 'repair') assert.equal(d.writes.length, initialWrites + 1);
        const stopped = d.writes.length;
        await assert.rejects(s.read());
        assert.equal(d.writes.length, stopped);
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('GW queued macro edits capture caller data and reject an outdated second request', async () => {
  const d = new MacroMouse(),
    s = sessionFor(d);
  try {
    await s.connect();
    const input = structuredClone(macroEvents),
      first = s.setMacro(3, input, { confirm: true }),
      second = assert.rejects(s.deleteMacro(1, { confirm: true }), /changed/);
    input[0].mask = 128;
    input.push({ type: 'wheel', delta: 1 });
    await first;
    await second;
    assert.deepEqual(d.macroSlots.get(3).data, codec.encodeGwolvesMacroEvents(macroEvents));
    assert.ok(d.macroSlots.has(1));
  } finally {
    await s.disconnect();
  }
});
test('GW macro fingerprint checks the native six bytes and rejects malformed capacity, directory and changing sizes', async () => {
  await Promise.all(
    [
      [0, 0, 9, 4, 0x56, 9],
      [0, 0, 9, 4, 0x56],
      [0, 0, 9, 4, 0x56, 8, 0],
      [0, 0, 9, 3, 0x56, 8]
    ].map(async firmware => {
      const d = new Mouse();
      d.firmware = firmware;
      const s = sessionFor(d);
      try {
        assert.equal((await s.connect()).macros, undefined);
        assert.equal(
          d.sends.some(q => q[4] === 4),
          false
        );
      } finally {
        await s.disconnect();
      }
    })
  );
  await Promise.all(
    ['capacity', 'duplicate', 'size'].map(async fault => {
      const d = new MacroMouse();
      if (fault === 'capacity') d.freeOverride = 94209;
      if (fault === 'duplicate')
        d.onRead = q => {
          const p = d.response(q);
          if (q[4] === 4 && q[5] === 133) {
            p.setUint8(12, 0);
            p.setUint8(13, 1);
          }
          return p;
        };
      if (fault === 'size')
        d.onRead = q => {
          const p = d.response(q);
          if (q[4] === 4 && q[5] === 131) d.macroSlots.get(1).size++;
          return p;
        };
      const s = sessionFor(d);
      try {
        await assert.rejects(s.connect(), /capacity|directory|size/);
        assert.equal(d.writes.length, 0);
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('GW macro cancellation and failed reference restoration never continue or publish a partial success', async () => {
  await Promise.all(
    ['cancel', 'restore'].map(async fault => {
      const d = new MacroMouse(),
        s = sessionFor(d);
      let states = 0;
      s.addEventListener('statechange', () => states++);
      try {
        await s.connect();
        if (fault === 'cancel')
          d.onSend = q => {
            if (q[4] === 4 && q[5] === 3) s.cancel();
          };
        else d.ignoreOperation = q => q[4] === 3 && q[5] === 0 && q[9] >= 16;
        const events = Array.from({ length: 40 }, () => ({ type: 'wheel', delta: 1 }));
        await assert.rejects(s.setMacro(1, events, { confirm: true }), /cancelled|readback mismatch/);
        assert.equal(states, 1);
        const writes = d.writes.length;
        await assert.rejects(s.deleteMacro(1, { confirm: true }));
        assert.equal(d.writes.length, writes);
        if (fault === 'cancel') assert.equal(d.writes.filter(q => q[4] === 4 && q[5] === 3).length, 1);
        else {
          assert.deepEqual(d.macroSlots.get(1).data, codec.encodeGwolvesMacroEvents(events));
          assert.equal(d.nativeBindings.find(row => row.id === 16 && row.mode === 1).type, 1);
        }
      } finally {
        await s.disconnect();
      }
    })
  );
});

test('GW decoded macro references remain replaceable when their slot contents are opaque', async () => {
  const d = new MacroMouse();
  d.macroSlots.set(1, { size: 2, data: [255, 1] });
  const s = sessionFor(d);
  try {
    const before = await s.connect(),
      contents = structuredClone([...d.macroSlots]),
      bindings = structuredClone(d.nativeBindings);
    const row = before.buttonActions.buttons.find(row => row.id === 4);
    assert.ok(row);
    assert.equal(row.current, 'macro.binding');
    assert.equal(row.macro.slot, 1);
    assert.equal(before.macros.slots[0].editable, false);
    assert.equal(before.macros.slots[0].events, undefined);
    const { canApplyHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
    assert.equal(
      canApplyHardwareCommand(before, { kind: 'buttonAction', button: 4, actionId: 'mouse.back' }),
      true
    );
    assert.equal(
      canApplyHardwareCommand(before, {
        kind: 'macroBinding',
        button: 2,
        binding: { slot: 1, mode: 'hold', repeat: 1 }
      }),
      false
    );
    const after = (await s.setButtonAction(4, 'mouse.back', { confirm: true })).state;
    assert.equal(after.buttonActions.buttons.find(row => row.id === 4).current, 'mouse.back');
    assert.equal(d.writes.length, 1);
    assert.deepEqual(
      d.writes.map(q => [q[4], q[5]]),
      [[3, 0]]
    );
    assert.deepEqual([...d.macroSlots], contents);
    assert.deepEqual(
      d.nativeBindings.filter(row => row.id !== 4 || row.mode !== 0),
      bindings.filter(row => row.id !== 4 || row.mode !== 0)
    );
  } finally {
    await s.disconnect();
  }
});

test('G-Wolves settle delays keep the GW app values', async () => {
  const d = new MacroMouse();
  d.productId = 0x5608;
  let pending = 1;
  d.onRead = q => (q[4] === 1 && q[5] === 128 && pending-- > 0 ? frame(q, [], 0xa0) : d.response(q));
  const waits = [],
    s = fastPause(createCompxSession(d, { timeoutMs: 200 }), ms => {
      const q = d.sends.at(-1);
      waits.push([`${q[4]}:${q[5]}`, ms]);
    });
  try {
    await s.connect();
    await s.setDpi(1600, { confirm: true });
    await s.setMacro(3, macroEvents, { confirm: true });
  } finally {
    await s.disconnect();
  }
  const waitsAfter = key => waits.filter(([k]) => k === key).map(([, ms]) => ms);
  // 200 ms after the firmware GET, 100 ms after the battery GET, 50 ms after the DPI color GET.
  assert.deepEqual([...new Set(waitsAfter('0:129'))], [200]);
  assert.deepEqual([...new Set(waitsAfter('0:131'))], [100]);
  assert.deepEqual([...new Set(waitsAfter('2:129'))], [50]);
  // The DPI table waits 100 ms after its GET, then 20 ms once it is ready.
  const table = waitsAfter('1:129');
  assert.ok(table.length >= 4);
  assert.deepEqual(
    table,
    table.map((_, i) => (i % 2 ? 20 : 100))
  );
  // A DPI SET waits 20 ms after sending and again after its ready ACK.
  assert.deepEqual(waitsAfter('1:1'), [20, 20]);
  // Macro chunk reads wait 50 ms; the allocation and the chunk write wait 20 ms.
  assert.ok(waitsAfter('4:131').length > 0);
  assert.deepEqual([...new Set(waitsAfter('4:131'))], [50]);
  assert.deepEqual(waitsAfter('4:1'), [20]);
  assert.deepEqual(waitsAfter('4:3'), [20]);
  // The one pending polling-rate reply cost one more 20 ms wait before the poll.
  assert.equal(waitsAfter('1:128').length, d.sends.filter(q => q[4] === 1 && q[5] === 128).length + 1);
  const rest = waits.filter(([k]) => !['0:129', '0:131', '2:129', '1:129', '4:131'].includes(k));
  assert.ok(rest.length >= 50);
  assert.deepEqual([...new Set(rest.map(([, ms]) => ms))], [20]);
});
