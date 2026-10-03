import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createDefaultWebSocketTestServer } from './helpers/vite.mjs';

const vite = await createDefaultWebSocketTestServer(import.meta.url);
after(() => vite.close());
const { encodeNinjutsoV2Read: encode, inspectNinjutsoV2Configuration: config } = await vite.ssrLoadModule(
  '/lib/protocols/ninjutso-codec.ts'
);

const { matchNinjutsoAdapter, createNinjutsoSession } = await vite.ssrLoadModule(
  '/lib/protocols/ninjutso-session.ts'
);
const {
  decodeNinjutsoV2Angle,
  encodeNinjutsoV2AngleWrite,
  encodeNinjutsoV2DpiWrite,
  encodeNinjutsoV2PollingWrite,
  encodeNinjutsoV2ActiveStageWrite,
  encodeNinjutsoV2MotionSyncWrite,
  encodeNinjutsoV2ButtonDelayWrite,
  normalizeNinjutsoV2Reply
} = await vite.ssrLoadModule('/lib/protocols/ninjutso-codec.ts');
const {
  NINJUTSO_BUTTON_ACTIONS,
  NINJUTSO_KEYBOARD_USAGES,
  encodeNinjutsoButtonWrites,
  encodeNinjutsoKeyboard,
  ninjutsoButtonCurrent
} = await vite.ssrLoadModule('/lib/protocols/ninjutso-buttons.ts');
const {
  encodeNinjutsoMacroEvents,
  decodeNinjutsoMacroEvents,
  encodeNinjutsoMacroRead,
  encodeNinjutsoMacroWrites,
  decodeNinjutsoMacroBinding,
  encodeNinjutsoMacroBinding
} = await vite.ssrLoadModule('/lib/protocols/ninjutso-macros.ts');

// All fixtures are synthetic and independently built from documented facts.
function view(raw, offset = 0) {
  const container = new Uint8Array(raw.length + offset + 8);
  container.fill(0xfe);
  container.set(raw, offset);
  return new DataView(container.buffer, offset, raw.length);
}
function controlFrame(opcode, values) {
  const raw = new Uint8Array(32);
  raw[0] = 5;
  raw[1] = opcode;
  raw.set(values, 9);
  return raw;
}
function checksum(raw) {
  const sum = raw.subarray(0, raw.length - 3).reduce((total, byte) => total + byte, 0);
  raw[raw.length - 2] = sum & 255;
  raw[raw.length - 1] = (sum >> 8) & 255;
  return raw;
}
function configFrame(length = 74) {
  const raw = new Uint8Array(length);
  raw[0] = 4;
  raw[1] = 38;
  raw[16] = 83;
  raw[17] = 0;
  raw[19] = 1;
  raw[20] = 4;
  // LE16 words 7,15,31,63 decode to 400,800,1600,3200 DPI.
  raw.set([7, 0, 15, 0, 31, 0, 63, 0], 21);
  raw[29] = 2;
  raw[30] = 1;
  raw[31] = 2;
  raw[32] = 1;
  raw[33] = 3;
  raw[34] = 2;
  return checksum(raw);
}
function offline(result) {
  assert.equal(result.offlineOnly, true);
  assert.equal(result.runtimeEligible, false);
  assert.equal(result.hardwareVerified, false);
  assert.equal(result.correlationVerified, false);
}

test('fixed control read vectors match the reviewed request bytes', () => {
  const vectors = [
    [{ operation: 'profile' }, [13, 0, 0, 1, 0, 0, 22, 0]],
    [{ operation: 'status' }, [21, 0, 0, 1, 0, 0, 0, 0]],
    [{ operation: 'paired-mouse-pid' }, [40, 0, 0, 1, 0, 0, 2, 0]],
    [{ operation: 'firmware', target: 'device' }, [9, 0, 0, 1, 0, 0, 4, 0]],
    [{ operation: 'firmware', target: 'paired-mouse' }, [9, 0, 0, 1, 0, 0, 0, 0]]
  ];
  for (const [query, prefix] of vectors) {
    const result = encode(query);
    offline(result);
    assert.equal(result.reportId, 5);
    assert.equal(result.data.length, 31);
    assert.deepEqual([...result.data.slice(0, 8)], prefix);
    assert.ok(result.data.slice(8).every(byte => byte === 0));
  }
});

test('configuration vectors require explicit framing and preserve profile zero', () => {
  for (const [format, size] of [
    ['short-73', 73],
    ['long-703', 703]
  ]) {
    for (const profile of [0, 1, 2]) {
      const result = encode({ operation: 'configuration', format, profile });
      offline(result);
      assert.equal(result.reportId, 4);
      assert.equal(result.data.length, size);
      assert.deepEqual([...result.data.slice(0, 8)], [38, 0, 0, 1, 0, profile, 0, 0]);
      assert.ok(result.data.slice(8).every(byte => byte === 0));
    }
  }
});

test('source checksum rejects covered corruption but leaves its documented gap uncovered', () => {
  const raw = configFrame();
  raw[16]++;
  assert.throws(() => config(view(raw), 'short-73'), /checksum/);
  raw[16]--;
  raw[71] = 255;
  const result = config(view(raw), 'short-73');
  assert.equal(result.sourceChecksumMatches, true);
  assert.equal(result.checksum.uncoveredValue, 255);
  offline(result);
});

function channel(size = 73) {
  return {
    usagePage: 0xff00,
    usage: 1,
    inputReports: [],
    outputReports: [],
    children: [],
    featureReports: [
      { reportId: 5, items: [{ reportSize: 8, reportCount: 31 }] },
      { reportId: 4, items: [{ reportSize: 8, reportCount: size }] }
    ]
  };
}
class NinjutsoDevice extends EventTarget {
  vendorId = 0x1915;
  productId = 0xae8c;
  productName = 'Ignored label';
  collections = [channel()];
  opened = false;
  opens = 0;
  closes = 0;
  sends = [];
  receives = 0;
  profile = 0;
  mousePid = 0xae11;
  online = 1;
  firmware = [5, 1, 1, 0xae];
  raw = configFrame();
  macros = new Map();
  async open() {
    this.opens++;
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  async sendFeatureReport(id, data) {
    assert.equal(this.opened, true);
    assert.ok([4, 5].includes(id));
    assert.equal(data.length, id === 5 ? 31 : this.raw.length - 1);
    this.sends.push({ id, data: [...data] });
    if (!this.ignoreWrite && id === 4 && data[0] === 7) {
      const selector = data[5];
      if (data.length === 703) this.macros.set(selector, [...data.slice(8, 9 + data[8] * 4)]);
      else {
        if (data[1] === 0) {
          this.macroBuffer = new Uint8Array(data[3] * 64);
          this.macroPart = 0;
        }
        assert.equal(data[1], this.macroPart++);
        this.macroBuffer.set(data.slice(8, 72), data[1] * 64);
        if (data[1] === data[3] - 1)
          this.macros.set(selector, [...this.macroBuffer.slice(0, 1 + this.macroBuffer[0] * 4)]);
      }
    }
    if (!this.ignoreWrite && id === 5) {
      if (data[0] === 1) {
        assert.equal(data[5], this.profile);
        assert.equal(data[3], 3);
        assert.equal(data[6], 22);
        if (data[1] === 0) {
          this.buttonBuffer = new Uint8Array(66);
          this.buttonPart = 0;
        }
        assert.equal(data[1], this.buttonPart++);
        this.buttonBuffer.set(data.slice(8, 30), data[1] * 22);
        if (data[1] === 2) {
          const pid = [0xae1c, 0xae8c, 0xae8a].includes(this.productId) ? this.mousePid : this.productId;
          this.raw.set(this.buttonBuffer.slice(0, 28), pid >= 0xae14 ? 36 : 35);
          if (pid < 0xae14) {
            const ids = [];
            for (let i = 0; i < 7; i++)
              if (this.buttonBuffer[i * 4] === 5 && !ids.includes(this.buttonBuffer[i * 4 + 1]))
                ids.push(this.buttonBuffer[i * 4 + 1]);
            this.raw.set([ids.length, ...ids, ...Array(6 - ids.length).fill(0)], 63);
          }
        }
      }
      if (data[0] === 5) {
        assert.equal(data[5], this.profile);
        this.raw[20] = data[8];
        this.raw.set(data.slice(9, 17), 21);
      }
      if (data[0] === 6) {
        assert.equal(data[5], this.profile);
        this.raw[33] = data[8];
      }
      if (data[0] === 10) {
        assert.equal(data[5], this.profile);
        this.raw[31] = data[8];
      }
      if (data[0] === 45) {
        assert.equal(data[5], this.profile);
        assert.equal(data[6], 22);
        this.raw[35] = data[8];
      }
      if (data[0] === 36) {
        assert.equal(data[5], this.profile);
        assert.equal(data[6], 1);
        this.raw[34] = data[8];
      }
      if (data[0] === 23) {
        assert.equal(data[5], this.profile);
        this.raw[32] = data[8];
      }
      if (data[0] === 14) {
        assert.equal(data[5], this.profile);
        assert.ok(data[8] < this.raw[20]);
        this.raw[29] = data[8];
      }
    }
    if (this.onSend) return this.onSend(id, data);
  }
  async receiveFeatureReport(id) {
    this.receives++;
    const q = this.sends.at(-1);
    assert.equal(q.id, id);
    assert.ok([9, 13, 16, 21, 38, 40].includes(q.data[0]), 'SET must never be mistaken for an ACK');
    let raw;
    if (id === 4 && q.data[0] === 16) {
      assert.equal(q.data[5] & 7, this.profile);
      raw = new Uint8Array(this.raw.length);
      raw[0] = 4;
      raw.set(q.data.slice(0, 8), 1);
      const bytes = this.macros.get(q.data[5]) ?? [0];
      raw.set(bytes.slice(q.data[1] * 64, q.data.length === 703 ? bytes.length : q.data[1] * 64 + 64), 9);
    } else if (id === 4) {
      assert.equal(q.data[5], this.profile);
      raw = checksum(this.raw.slice());
    } else {
      const payloads = {
        9: this.firmware,
        13: [this.profile],
        21: [83, 0, 0, this.online],
        40: [this.mousePid & 255, this.mousePid >> 8]
      };
      raw = controlFrame(q.data[0], payloads[q.data[0]]);
    }
    if (this.onRead) raw = await this.onRead(raw, q);
    return view(this.noPrefix ? raw.subarray(1) : raw, 7);
  }
}
const sessionFor = (device, options = {}) =>
  createNinjutsoSession(device, { timeoutMs: 200, commandIntervalMs: 0, ...options });
const writes = device => device.sends.filter(q => [1, 5, 6, 7, 14, 23, 10, 36, 45].includes(q.data[0]));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('Ninjutso SET vectors independently encode profile, enabled table and LE16 words', () => {
  const table = encodeNinjutsoV2DpiWrite(2, [400, 800, 1650], 26000);
  assert.equal(table.reportId, 5);
  assert.equal(table.data.length, 31);
  assert.deepEqual([...table.data.slice(0, 17)], [5, 0, 0, 1, 0, 2, 22, 0, 3, 7, 0, 15, 0, 32, 0, 0, 0]);
  assert.ok(table.data.slice(17).every(x => x === 0));
  assert.deepEqual([...encodeNinjutsoV2PollingWrite(0, 4000).data.slice(0, 9)], [6, 0, 0, 1, 0, 0, 22, 0, 2]);
  assert.deepEqual(
    [...encodeNinjutsoV2ActiveStageWrite(2, 3).data.slice(0, 9)],
    [14, 0, 0, 1, 0, 2, 22, 0, 3]
  );
  const bounds = encodeNinjutsoV2DpiWrite(2, [100, 150, 800, 30000], 30000);
  assert.deepEqual([...bounds.data.slice(0, 17)], [5, 0, 0, 1, 0, 2, 22, 0, 4, 1, 0, 2, 0, 15, 0, 0x57, 2]);
  assert.ok(bounds.data.slice(17).every(x => x === 0));
  for (const values of [
    [],
    [0],
    [51],
    [26050],
    Array(5).fill(800),
    new Array(1),
    [800, , 1600],
    [undefined],
    [NaN],
    [Infinity],
    [99]
  ])
    assert.throws(() => encodeNinjutsoV2DpiWrite(0, values, 26000));
  assert.throws(() => encodeNinjutsoV2DpiWrite(3, [800], 26000));
  assert.throws(() => encodeNinjutsoV2PollingWrite(0, 500));
  assert.throws(() => encodeNinjutsoV2ActiveStageWrite(0, 4));
});

test('Ninjutso matcher admits nine exact candidates with descriptor-selected report sizes', () => {
  for (const productId of [0xae11, 0xae12, 0xae13, 0xae14, 0xae15, 0xae16, 0xae1c, 0xae8c, 0xae8a]) {
    for (const size of [73, 703]) {
      const d = new NinjutsoDevice();
      d.productId = productId;
      d.collections = [channel(size)];
      const m = matchNinjutsoAdapter(d);
      assert.equal(m.adapterId, 'ninjutso-sora-v2');
      assert.equal(m.format, size === 73 ? 'short-73' : 'long-703');
      assert.equal(m.hardwareVerified, false);
    }
  }
  for (const mutate of [
    d => (d.vendorId = 0x093a),
    d => (d.productId = 0xe020),
    d => (d.productId = 0xae17),
    d => (d.collections[0].usagePage = 1),
    d => d.collections.push(channel()),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 32),
    d => (d.collections[0].featureReports[1].items[0].reportCount = 74),
    d => (d.collections = [{ ...channel(), usagePage: 1, featureReports: [], children: [channel()] }]),
    d => {
      d.collections[0].featureReports.pop();
      d.collections.push({ ...channel(), featureReports: [channel().featureReports[1]] });
    }
  ]) {
    const d = new NinjutsoDevice();
    mutate(d);
    assert.equal(matchNinjutsoAdapter(d), null);
    assert.throws(() => sessionFor(d));
    assert.equal(d.opens, 0);
  }
});

test('Ninjutso runtime reads profile zero, actual enabled stages, variants and receiver rate options', async () => {
  for (const [productId, mousePid, maximum, rateOptions] of [
    [0xae11, 0xae11, 26000, [1000]],
    [0xae14, 0xae14, 30000, [1000]],
    [0xae1c, 0xae11, 26000, [1000]],
    [0xae8c, 0xae11, 26000, [1000, 2000, 4000, 8000]],
    [0xae8a, 0xae14, 30000, [1000, 2000, 4000, 8000]]
  ]) {
    const d = new NinjutsoDevice();
    d.productId = productId;
    d.mousePid = mousePid;
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.hardwareVerified, false);
      assert.equal(state.writeMode, 'experimental-device');
      assert.deepEqual(state.dpi, {
        current: 1600,
        min: 100,
        max: maximum,
        step: 50,
        axes: 'xy',
        editableStages: [1, 2, 3, 4]
      });
      assert.deepEqual(state.activeDpiStage, { current: 3, options: [1, 2, 3, 4] });
      assert.deepEqual(state.pollingRate.options, rateOptions);
      assert.equal(state.telemetry.activeProfile, 0);
      assert.equal(state.telemetry.activeStage, 3);
      assert.equal(state.telemetry.batteryPercent, 83);
      state.telemetry.dpiStages[0].x = 9999;
      assert.equal((await s.read()).telemetry.dpiStages[0].x, 400);
    } finally {
      await s.disconnect();
    }
  }
});

// I06 (output/reviews/pro-tasks-20260912/ninjutso/CODE_COMPARISON.md 6.2): the vendor's
// readPaired re-issues the 0x28 query once when the reply carries another opcode and once
// when the PID is zero. Both retries are ported as-is; a second miss still fails the connect.
test('Ninjutso receiver retries a paired-PID reply that answers another opcode, once', async () => {
  const clean = new NinjutsoDevice();
  const c = sessionFor(clean);
  try {
    await c.connect();
  } finally {
    await c.disconnect();
  }
  const baseline = clean.sends.filter(q => q.data[0] === 40).length;
  const d = new NinjutsoDevice();
  let first = true;
  d.onRead = (raw, q) => {
    if (q.data[0] === 40 && first) {
      first = false;
      return controlFrame(21, [0x11, 0xae]);
    }
    return raw;
  };
  const s = sessionFor(d);
  try {
    await s.connect();
    assert.equal(d.sends.filter(q => q.data[0] === 40).length, baseline + 1, 'exactly one retry');
  } finally {
    await s.disconnect();
  }
});
test('Ninjutso receiver retries a zero paired PID once and fails on a second miss', async () => {
  const d = new NinjutsoDevice();
  let zeros = 0;
  d.onRead = (raw, q) => {
    if (q.data[0] === 40 && zeros < 1) {
      zeros++;
      return controlFrame(40, [0, 0]);
    }
    return raw;
  };
  const clean = new NinjutsoDevice();
  const c = sessionFor(clean);
  try {
    await c.connect();
  } finally {
    await c.disconnect();
  }
  const baseline = clean.sends.filter(q => q.data[0] === 40).length;
  const s = sessionFor(d);
  try {
    await s.connect();
    assert.equal(d.sends.filter(q => q.data[0] === 40).length, baseline + 1);
  } finally {
    await s.disconnect();
  }
  const d2 = new NinjutsoDevice();
  d2.onRead = (raw, q) => (q.data[0] === 40 ? controlFrame(21, [0x11, 0xae]) : raw);
  const s2 = sessionFor(d2);
  await assert.rejects(s2.connect(), /paired-mouse reply command/);
  assert.equal(d2.sends.filter(q => q.data[0] === 40).length, 2, 'initial read plus one retry, then fail');
  await s2.disconnect();
});
// I05 in output/reviews/pro-tasks-20260912/ninjutso/CODE_COMPARISON.md: the LE16 word 0
// decodes to 50 DPI and the encoder can write it, but the runtime declares min 100 and
// refuses writes below it. The vendor UI's real floor is not in the reviewed sources, so
// the two limits are kept deliberately different: a 50 the device reports is displayed,
// and 100 stays the write floor until a vendor source says otherwise. This pins that.
test('Ninjutso displays a 50 DPI stage the device reports but does not write below 100', async () => {
  const d = new NinjutsoDevice();
  const raw = configFrame();
  raw.set([0, 0], 21);
  raw[29] = 0;
  d.raw = checksum(raw);
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.deepEqual(
      state.telemetry.dpiStages.map(row => row.x),
      [50, 800, 1600, 3200]
    );
    assert.equal(state.dpi.current, 50, 'a reported 50 is a reading and is shown as read');
    assert.equal(state.dpi.min, 100, 'the write floor is not lowered to the formula width');
    assert.equal(state.writeMode, 'experimental-device');
    const before = d.sends.length;
    await assert.rejects(s.setDpi(50, { confirm: true }), /outside the supported range/);
    assert.equal(d.sends.length, before);
    assert.equal((await s.setDpi(100, { confirm: true })).state.dpi.current, 100);
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso short/long reports with and without report prefix honor DataView boundaries', async () => {
  for (const size of [73, 703])
    for (const noPrefix of [false, true]) {
      const d = new NinjutsoDevice();
      d.collections = [channel(size)];
      d.raw = configFrame(size + 1);
      d.noPrefix = noPrefix;
      const s = sessionFor(d);
      try {
        assert.equal((await s.connect()).dpi.current, 1600);
      } finally {
        await s.disconnect();
      }
    }
  assert.throws(() => normalizeNinjutsoV2Reply(view(new Uint8Array(31)), 5, 30));
  assert.throws(() => normalizeNinjutsoV2Reply(view(new Uint8Array(31)), 4, 31));
});

test('Ninjutso writes preserve other stages, profile and settings then verify fresh GETs', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    const before = await s.connect();
    const changed = (await s.setDpi(1700, { confirm: true })).state;
    assert.equal(changed.dpi.current, 1700);
    assert.equal(changed.telemetry.dpiY, 1700);
    assert.deepEqual(
      changed.telemetry.dpiStages.map(row => row.x),
      [400, 800, 1700, 3200]
    );
    assert.equal(changed.telemetry.activeProfile, 0);
    assert.equal((await s.setPollingRate(2000, { confirm: true })).state.pollingRate.current, 2000);
    await s.setDpi(1600, { confirm: true });
    await s.setPollingRate(8000, { confirm: true });
    assert.deepEqual(await s.read(), before);
    assert.deepEqual(
      writes(d).map(q => q.data[0]),
      [5, 6, 5, 6]
    );
    assert.ok(
      d.sends.slice(d.sends.findIndex(q => q.data[0] === 5) + 1).some(q => q.id === 4 && q.data[0] === 38)
    );
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso stored-stage edits and active-stage switches use separate source commands', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    await s.connect();
    const edited = (await s.setDpiStage(1, 1200, { confirm: true })).state;
    assert.equal(edited.dpi.current, 1600);
    assert.equal(edited.activeDpiStage.current, 3);
    assert.deepEqual(
      edited.telemetry.dpiStages.map(row => row.x),
      [1200, 800, 1600, 3200]
    );
    const active = (await s.setActiveDpiStage(1, { confirm: true })).state;
    assert.equal(active.dpi.current, 1200);
    assert.equal(active.activeDpiStage.current, 1);
    assert.equal(active.telemetry.activeStage, 1);
    assert.deepEqual(
      writes(d).map(q => q.data[0]),
      [5, 14]
    );
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso validation and no-op writes perform no SET; invalid input has zero I/O', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    await assert.rejects(s.setDpi(800, { confirm: true }), /before writing/);
    assert.equal(d.sends.length, 0);
    await s.connect();
    const count = d.sends.length;
    for (const value of [0, 50, 99, 101, 26050, 0.5, NaN, Infinity])
      await assert.rejects(s.setDpi(value, { confirm: true }));
    for (const stage of [undefined, NaN, 0, 5, 1.5]) {
      await assert.rejects(s.setDpiStage(stage, 800, { confirm: true }));
      await assert.rejects(s.setActiveDpiStage(stage, { confirm: true }));
    }
    await assert.rejects(s.setDpiStage(1, 101, { confirm: true }));
    await assert.rejects(s.setPollingRate(500, { confirm: true }));
    await assert.rejects(s.setDpi(800));
    assert.equal(d.sends.length, count);
    assert.equal(d.opened, true);
    await s.setDpi(1600, { confirm: true });
    await s.setPollingRate(8000, { confirm: true });
    assert.equal(writes(d).length, 0);
  } finally {
    await s.disconnect();
  }
  const wired = new NinjutsoDevice();
  wired.productId = 0xae11;
  const w = sessionFor(wired);
  try {
    await w.connect();
    const count = wired.sends.length;
    await assert.rejects(w.setPollingRate(2000, { confirm: true }));
    assert.equal(wired.sends.length, count);
  } finally {
    await w.disconnect();
  }
});

test('Ninjutso battery-only no-op publishes the fresh state without a SET', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    const published = [];
    s.addEventListener('statechange', event => published.push(event.detail));
    await s.connect();
    d.raw[16] = 84;
    d.raw[17] = 1;
    const state = (await s.setDpi(1600, { confirm: true })).state;
    assert.equal(state.telemetry.batteryPercent, 84);
    assert.equal(state.telemetry.charging, true);
    assert.deepEqual(published.at(-1), state);
    assert.equal(published.length, 2);
    assert.equal(writes(d).length, 0);
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso dormant nonzero DPI slots are protected from the source SET clearing behavior', async () => {
  const d = new NinjutsoDevice();
  d.raw[20] = 3;
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.dpi, undefined);
    assert.equal(state.telemetry.dpiX, 1600);
    assert.deepEqual(state.activeDpiStage, { current: 3, options: [1, 2, 3] });
    const count = d.sends.length;
    await assert.rejects(s.setDpi(1700, { confirm: true }));
    assert.equal(d.sends.length, count);
    assert.equal((await s.setActiveDpiStage(2, { confirm: true })).state.activeDpiStage.current, 2);
    assert.deepEqual([...d.raw.slice(27, 29)], [63, 0]);
    assert.equal((await s.setPollingRate(2000, { confirm: true })).state.pollingRate.current, 2000);
    assert.deepEqual([...d.raw.slice(27, 29)], [63, 0]);
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso ignored active-stage switches fail independent readback without retry', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    await s.connect();
    d.ignoreWrite = true;
    await assert.rejects(s.setActiveDpiStage(2, { confirm: true }), /readback/);
    assert.deepEqual(
      writes(d).map(q => q.data[0]),
      [14]
    );
    await assert.rejects(s.read());
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso stale settings, profile changes, or wrong attached identities prevent SET', async () => {
  for (const fault of ['stage', 'profile', 'firmware', 'paired', 'offline', 'unknown-setting']) {
    const d = new NinjutsoDevice(),
      s = sessionFor(d);
    try {
      await s.connect();
      if (fault === 'stage') d.raw[29] = 1;
      else if (fault === 'profile') d.profile = 1;
      else if (fault === 'firmware') d.firmware[0] = 6;
      else if (fault === 'paired') d.mousePid = 0xae99;
      else if (fault === 'offline') d.online = 0;
      else d.raw[50] = 2;
      await assert.rejects(s.setDpi(1700, { confirm: true }));
      assert.equal(writes(d).length, 0);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});

test('Ninjutso ignored SET and unrelated configuration drift fail readback without retry', async () => {
  for (const fault of ['ignored', 'other-stage', 'profile', 'button']) {
    const d = new NinjutsoDevice(),
      s = sessionFor(d);
    try {
      await s.connect();
      if (fault === 'ignored') d.ignoreWrite = true;
      else
        d.onSend = (_id, data) => {
          if (data[0] === 5) {
            if (fault === 'other-stage') d.raw[21] = 8;
            else if (fault === 'profile') d.profile = 1;
            else d.raw[50] = 2;
          }
        };
      await assert.rejects(s.setDpi(1700, { confirm: true }), /readback/);
      assert.equal(writes(d).length, 1);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});

// audits/ninjutso/AUDIT.json split this test's ten faults into the two classes the method
// separates. The five below are identity or framing — a reply that is not the one we asked
// for, or one whose integrity cannot be confirmed — plus the profile index, which is read
// by the control-reply inspector this round does not touch. They still reject.
// The four value faults moved to their own test below.
test('Ninjutso rejects established malformed reply fields without publishing state', async () => {
  for (const fault of ['report', 'length', 'firmware-opcode', 'firmware-prefix', 'checksum', 'profile']) {
    const d = new NinjutsoDevice();
    d.onRead = (raw, q) => {
      if (fault === 'report') {
        raw[0] = 99;
        return raw;
      }
      if (fault === 'length') return raw.subarray(2);
      if (q.data[0] === 9) {
        if (fault === 'firmware-opcode') raw[1] = 38;
        if (fault === 'firmware-prefix') raw[12] = 0;
      }
      if (q.data[0] === 13 && fault === 'profile') raw[9] = 3;
      if (q.id === 4) {
        if (fault === 'checksum') raw[21]++;
        else {
          if (fault === 'stage') raw[20] = 0;
          if (fault === 'dpi') {
            raw[21] = 255;
            raw[22] = 255;
          }
          if (fault === 'rate') raw[33] = 4;
          if (fault === 'battery') raw[16] = 101;
          checksum(raw);
        }
      }
      return raw;
    };
    const s = sessionFor(d);
    let published = 0;
    s.addEventListener('statechange', () => published++);
    try {
      await assert.rejects(s.connect());
      assert.equal(published, 0);
      assert.equal(writes(d).length, 0);
    } finally {
      await s.disconnect();
    }
  }
});

test('Ninjutso unknown response-header fields are not invented status/profile echo requirements', async () => {
  const d = new NinjutsoDevice();
  d.onRead = (raw, q) => {
    if (q.id === 4) {
      raw[1] = 255;
      raw[6] = 77;
      checksum(raw);
    } else if (q.data[0] === 13) raw[1] = 255;
    return raw;
  };
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.hardwareVerified, false);
    assert.equal(state.dpi.current, 1600);
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso queued writes retain the configuration displayed when each edit was requested', async () => {
  for (const firstKind of ['dpi', 'rate']) {
    const d = new NinjutsoDevice(),
      s = sessionFor(d);
    try {
      const published = [];
      s.addEventListener('statechange', event => published.push(event.detail));
      await s.connect();
      const dpi = () => s.setDpi(1700, { confirm: true }),
        rate = () => s.setPollingRate(2000, { confirm: true });
      const results = await Promise.allSettled(firstKind === 'dpi' ? [dpi(), rate()] : [rate(), dpi()]);
      assert.equal(results[0].status, 'fulfilled');
      assert.equal(results[1].status, 'rejected');
      assert.match(results[1].reason.message, /since this edit was requested/);
      assert.deepEqual(
        writes(d).map(q => q.data[0]),
        firstKind === 'dpi' ? [5] : [6]
      );
      assert.equal(published.length, 2);
      assert.equal(d.opened, false);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  }
});

test('Ninjutso a queued refresh invalidates edits only when configuration changes', async () => {
  for (const changed of [true, false]) {
    const d = new NinjutsoDevice(),
      s = sessionFor(d);
    try {
      await s.connect();
      d.raw[16] = 84;
      d.raw[17] = 1;
      if (changed) d.raw[50] = 2;
      const results = await Promise.allSettled([s.read(), s.setDpi(1700, { confirm: true })]);
      assert.equal(results[0].status, 'fulfilled');
      assert.equal(results[1].status, changed ? 'rejected' : 'fulfilled');
      assert.equal(writes(d).length, changed ? 0 : 1);
      if (!changed) {
        assert.equal(results[1].value.state.telemetry.batteryPercent, 84);
        assert.equal(results[1].value.state.telemetry.charging, true);
      }
    } finally {
      await s.disconnect();
    }
  }
});

test('Ninjutso cancellation during a SET stops the queued edit and followup commands', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    await s.connect();
    d.onSend = (_id, data) => {
      if (data[0] === 5) s.cancel();
    };
    const results = await Promise.allSettled([
      s.setDpi(1700, { confirm: true }),
      s.setPollingRate(2000, { confirm: true })
    ]);
    assert.ok(
      results.every(result => result.status === 'rejected' && /cancelled/.test(result.reason.message))
    );
    assert.equal(writes(d).length, 1);
    assert.equal(d.sends.at(-1).data[0], 5);
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso timeout, unplug and competing owners close only their own sessions', async () => {
  const d = new NinjutsoDevice(),
    first = sessionFor(d);
  await first.connect();
  const second = sessionFor(d);
  await assert.rejects(second.connect(), /already open/);
  await second.disconnect();
  assert.equal(d.opened, true);
  await first.disconnect();
  assert.equal(d.closes, 1);
  for (const fault of ['timeout', 'unplug']) {
    const device = new NinjutsoDevice(),
      hidApi = new EventTarget();
    device.onRead = () => new Promise(() => {});
    const s = sessionFor(device, { hidApi, timeoutMs: 200 });
    const pending = assert.rejects(s.connect(), /timed out|disconnected/);
    await tick();
    if (fault === 'unplug') hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
    await pending;
    await assert.rejects(s.read());
    assert.equal(device.sends.length, 1);
    await s.disconnect();
  }
});

test('Ninjutso two GET snapshots reject a changing active stage and can finish with the default interval', async () => {
  const changing = new NinjutsoDevice();
  let configReads = 0;
  changing.onRead = (raw, q) => {
    if (q.id === 4 && q.data[0] === 38 && ++configReads === 2) {
      raw[29] = 1;
      checksum(raw);
    }
    return raw;
  };
  const bad = sessionFor(changing);
  try {
    await assert.rejects(bad.connect(), /settings changed during/);
    assert.equal(writes(changing).length, 0);
  } finally {
    await bad.disconnect();
  }
  const device = new NinjutsoDevice();
  device.productId = 0xae11;
  const session = createNinjutsoSession(device, { timeoutMs: 200 });
  try {
    assert.equal((await session.connect()).dpi.current, 1600);
  } finally {
    await session.disconnect();
  }
});

test('Ninjutso unplug interrupts the post-SET settling interval before any readback request', async () => {
  const device = new NinjutsoDevice(),
    hidApi = new EventTarget();
  const session = sessionFor(device, { hidApi, commandIntervalMs: 1 });
  try {
    await session.connect();
    device.onSend = (_id, data) => {
      if (data[0] === 5) hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
    };
    await assert.rejects(session.setDpi(1700, { confirm: true }), /disconnected/);
    assert.equal(device.sends.at(-1).data[0], 5);
    assert.equal(writes(device).length, 1);
  } finally {
    await session.disconnect();
  }
});

test('Ninjutso MotionSync SET uses the strict source boolean and profile header', () => {
  for (const enabled of [false, true]) {
    const packet = encodeNinjutsoV2MotionSyncWrite(2, enabled);
    assert.equal(packet.reportId, 5);
    assert.equal(packet.data.length, 31);
    assert.deepEqual([...packet.data.slice(0, 9)], [23, 0, 0, 1, 0, 2, 22, 0, Number(enabled)]);
    assert.ok(packet.data.slice(9).every(x => x === 0));
  }
  for (const value of [0, 1, 'true', null, undefined])
    assert.throws(() => encodeNinjutsoV2MotionSyncWrite(0, value));
  for (const profile of [-1, 3, 1.5, NaN])
    assert.throws(() => encodeNinjutsoV2MotionSyncWrite(profile, true));
});
for (const productId of [0xae11, 0xae8a])
  test(`Ninjutso ${productId.toString(16)} MotionSync preserves full config and verifies separate GET`, async () => {
    const d = new NinjutsoDevice();
    d.productId = productId;
    d.mousePid = productId === 0xae8a ? 0xae14 : 0xae11;
    const s = sessionFor(d);
    try {
      const initial = await s.connect();
      assert.equal(initial.motionSync.current, true);
      const expected = d.raw.slice();
      expected[32] = 0;
      const changed = (await s.setMotionSync(false, { confirm: true })).state;
      assert.equal(changed.motionSync.current, false);
      assert.deepEqual(d.raw, expected);
      assert.deepEqual(
        writes(d).map(q => q.data[0]),
        [23]
      );
      assert.ok(
        d.sends.slice(d.sends.findIndex(q => q.data[0] === 23) + 1).filter(q => q.id === 4).length >= 2
      );
      await s.setMotionSync(false, { confirm: true });
      assert.equal(writes(d).length, 1);
    } finally {
      await s.disconnect();
    }
  });
test('unknown Ninjutso MotionSync values hide the new control without disabling existing settings', async () => {
  for (const code of [2, 0xff]) {
    const d = new NinjutsoDevice();
    d.raw[32] = code;
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.motionSync, undefined);
      assert.equal(state.dpi.current, 1600);
      const count = d.sends.length;
      await assert.rejects(s.setMotionSync(false, { confirm: true }), { code: 'unavailable' });
      assert.equal(d.sends.length, count);
      await s.setDpiStage(1, 1200, { confirm: true });
      assert.equal(d.raw[32], code);
      assert.equal(writes(d).length, 1);
    } finally {
      await s.disconnect();
    }
  }
});
test('Ninjutso MotionSync validation and consent failures produce no I/O', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    await s.connect();
    const count = d.sends.length;
    for (const value of [0, 1, 'false', null, undefined])
      await assert.rejects(s.setMotionSync(value, { confirm: true }));
    await assert.rejects(s.setMotionSync(false));
    assert.equal(d.sends.length, count);
    assert.equal(d.opened, true);
  } finally {
    await s.disconnect();
  }
});
for (const failure of ['stale', 'queued', 'ignored', 'other-field', 'profile', 'paired', 'cancel'])
  test(`Ninjutso MotionSync ${failure} cannot publish false success`, async () => {
    const d = new NinjutsoDevice(),
      s = sessionFor(d);
    try {
      await s.connect();
      let published = 0;
      s.addEventListener('statechange', () => published++);
      if (failure === 'stale') d.raw[50]++;
      if (failure === 'ignored') d.ignoreWrite = true;
      if (failure === 'queued') {
        const result = await Promise.allSettled([
          s.setMotionSync(false, { confirm: true }),
          s.setActiveDpiStage(1, { confirm: true })
        ]);
        assert.equal(result[0].status, 'fulfilled');
        assert.equal(result[1].status, 'rejected');
        assert.equal(published, 1);
        assert.deepEqual(
          writes(d).map(q => q.data[0]),
          [23]
        );
        return;
      }
      d.onSend = (_id, q) => {
        if (q[0] === 23) {
          if (failure === 'other-field') d.raw[50]++;
          if (failure === 'profile') d.profile = 1;
          if (failure === 'paired') d.mousePid = 0xae12;
          if (failure === 'cancel') s.cancel();
        }
      };
      await assert.rejects(s.setMotionSync(false, { confirm: true }));
      assert.equal(published, 0);
      assert.equal(writes(d).length, failure === 'stale' ? 0 : 1);
      await assert.rejects(s.read());
    } finally {
      await s.disconnect();
    }
  });
for (const productId of [0xae11, 0xae8a])
  test(`Ninjutso ${productId.toString(16)} model-specific LOD units preserve all other fields`, async () => {
    const d = new NinjutsoDevice();
    d.productId = productId;
    d.mousePid = productId === 0xae8a ? 0xae14 : 0xae11;
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      const ultra = [0xae14, 0xae15, 0xae16, 0xae8a].includes(productId);
      assert.deepEqual(state.liftOffDistance.options, ultra ? [0.7, 1, 2] : [1, 2]);
      assert.equal(state.liftOffDistance.current, 2);
      if (ultra) assert.equal(state.liftOffDistance.levels, undefined);
      else assert.deepEqual(state.liftOffDistance.levels, { 1: 'low', 2: 'medium' });
      for (const [value, raw] of ultra
        ? [
            [0.7, 0],
            [1, 1],
            [2, 2]
          ]
        : [
            [1, 1],
            [2, 2]
          ]) {
        const expected = d.raw.slice();
        expected[31] = raw;
        const next = (await s.setLiftOffDistance(value, { confirm: true })).state;
        assert.equal(next.liftOffDistance.current, value);
        assert.deepEqual(d.raw, expected);
        assert.deepEqual(writes(d).at(-1).data.slice(0, 9), [10, 0, 0, 1, 0, 0, 22, 0, raw]);
        const total = writes(d).length;
        await s.setLiftOffDistance(value, { confirm: true });
        assert.equal(writes(d).length, total);
      }
      const count = d.sends.length;
      for (const value of [0, 3, -1, 0.8, NaN, Infinity, '0.7', ...(ultra ? [] : [0.7])])
        await assert.rejects(s.setLiftOffDistance(value, { confirm: true }));
      await assert.rejects(s.setLiftOffDistance(ultra ? 0.7 : 1));
      assert.equal(d.sends.length, count);
    } finally {
      await s.disconnect();
    }
  });
test('Ninjutso unknown LOD hides only its new control and zero-I/O rejects', async () => {
  for (const productId of [0xae11, 0xae14]) {
    const d = new NinjutsoDevice();
    d.productId = productId;
    d.raw[31] = 255;
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.liftOffDistance, undefined);
      const count = d.sends.length;
      await assert.rejects(s.setLiftOffDistance(1, { confirm: true }));
      assert.equal(d.sends.length, count);
      await s.setMotionSync(false, { confirm: true });
      assert.equal(d.raw[31], 255);
    } finally {
      await s.disconnect();
    }
  }
});
test('Ninjutso nominal 0.7 mm is read from raw zero and ignored LOD writes cannot publish success', async () => {
  const d = new NinjutsoDevice();
  d.productId = 0xae14;
  d.raw[31] = 0;
  const s = sessionFor(d);
  try {
    assert.deepEqual((await s.connect()).liftOffDistance, { current: 0.7, options: [0.7, 1, 2] });
    d.ignoreWrite = true;
    let published = 0;
    s.addEventListener('statechange', () => published++);
    await assert.rejects(s.setLiftOffDistance(1, { confirm: true }), /readback/);
    assert.equal(published, 0);
    assert.equal(d.raw[31], 0);
    assert.deepEqual(
      writes(d).map(q => q.data[8]),
      [1]
    );
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso Slam-Click vectors use their separate byte-six selector', () => {
  const packet = encodeNinjutsoV2ButtonDelayWrite(2, 2);
  assert.equal(packet.reportId, 5);
  assert.equal(packet.data.length, 31);
  assert.deepEqual([...packet.data.slice(0, 9)], [36, 0, 0, 1, 0, 2, 1, 0, 2]);
  assert.ok(packet.data.slice(9).every(value => value === 0));
  for (const value of [-1, 3, 1.5, NaN, Infinity, '1', true])
    assert.throws(() => encodeNinjutsoV2ButtonDelayWrite(0, value));
  for (const profile of [-1, 3, 1.5, NaN]) assert.throws(() => encodeNinjutsoV2ButtonDelayWrite(profile, 0));
});
test('Ninjutso Slam-Click preserves complete settings and identity', async () => {
  const d = new NinjutsoDevice();
  d.productId = 0xae11;
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.settingGroups[0].fields[0].current, 2);
    assert.deepEqual(state.settingGroups[0].fields[0].options, [0, 1, 2]);
    for (const level of [0, 1, 2]) {
      const expected = d.raw.slice();
      expected[34] = level;
      const next = (await s.setSettingGroup('slamClick', { level }, { confirm: true })).state;
      assert.equal(next.settingGroups[0].fields[0].current, level);
      assert.deepEqual(d.raw, expected);
    }
    assert.deepEqual(
      writes(d).map(q => q.data[0]),
      [36, 36, 36]
    );
    await s.setSettingGroup('slamClick', { level: 2 }, { confirm: true });
    assert.equal(writes(d).length, 3);
    const count = d.sends.length;
    for (const values of [
      { level: 3 },
      { level: -1 },
      { level: 1.5 },
      { level: NaN },
      { level: Infinity },
      { level: '1' },
      { level: true },
      { level: 0, extra: 1 },
      {},
      null
    ])
      await assert.rejects(s.setSettingGroup('slamClick', values, { confirm: true }));
    await assert.rejects(s.setSettingGroup('other', { level: 0 }, { confirm: true }));
    await assert.rejects(s.setSettingGroup('slamClick', { level: 0 }));
    assert.equal(d.sends.length, count);
  } finally {
    await s.disconnect();
  }
});
test('Ninjutso unknown Slam-Click stays hidden and is preserved across another setting', async () => {
  const d = new NinjutsoDevice();
  d.raw[34] = 7;
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.settingGroups, undefined);
    const count = d.sends.length;
    await assert.rejects(s.setSettingGroup('slamClick', { level: 0 }, { confirm: true }));
    assert.equal(d.sends.length, count);
    await s.setMotionSync(false, { confirm: true });
    assert.equal(d.raw[34], 7);
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['stale', 'ignored', 'unrelated', 'profile', 'paired', 'queued'])
  test(`Ninjutso Slam-Click ${fault} never publishes unverified success`, async () => {
    const d = new NinjutsoDevice();
    const s = sessionFor(d);
    try {
      await s.connect();
      let published = 0;
      s.addEventListener('statechange', () => published++);
      if (fault === 'stale') d.raw[34] = 1;
      if (fault === 'ignored') d.ignoreWrite = true;
      if (['unrelated', 'profile', 'paired'].includes(fault))
        d.onSend = (_id, data) => {
          if (data[0] === 36) {
            if (fault === 'unrelated') d.raw[50] = 2;
            else if (fault === 'profile') d.profile = 1;
            else d.mousePid = 0xae12;
          }
        };
      if (fault === 'queued') {
        const result = await Promise.allSettled([
          s.setSettingGroup('slamClick', { level: 0 }, { confirm: true }),
          s.setSettingGroup('slamClick', { level: 1 }, { confirm: true })
        ]);
        assert.deepEqual(
          result.map(x => x.status),
          ['fulfilled', 'rejected']
        );
        assert.equal(published, 1);
        assert.equal(writes(d).length, 1);
      } else {
        await assert.rejects(s.setSettingGroup('slamClick', { level: 0 }, { confirm: true }));
        assert.equal(published, 0);
        assert.equal(writes(d).length, fault === 'stale' ? 0 : 1);
      }
    } finally {
      await s.disconnect();
    }
  });

test('NinjaForce desktop 3950 angle codec uses signed bytes and exact command 45', () => {
  for (const [degrees, byte] of [
    [-30, 226],
    [-1, 255],
    [0, 0],
    [1, 1],
    [30, 30]
  ])
    for (const profile of [0, 1, 2]) {
      const packet = encodeNinjutsoV2AngleWrite(profile, degrees);
      assert.equal(packet.reportId, 5);
      assert.equal(packet.data.length, 31);
      assert.deepEqual([...packet.data.slice(0, 9)], [45, 0, 0, 1, 0, profile, 22, 0, byte]);
      assert.ok(packet.data.slice(9).every(v => v === 0));
      assert.equal(decodeNinjutsoV2Angle(byte), degrees);
    }
  for (const value of [-31, 31, 0.5, NaN, Infinity, '1'])
    assert.throws(() => encodeNinjutsoV2AngleWrite(0, value));
  for (const profile of [-1, 3, 0.5, NaN]) assert.throws(() => encodeNinjutsoV2AngleWrite(profile, 0));
  for (const raw of [-1, 256, 31, 127, 128, 225, NaN]) assert.equal(decodeNinjutsoV2Angle(raw), undefined);
});

test('Ninjutso 3950 angle writes both ends and the values around zero, preserving every other setting', async () => {
  const d = new NinjutsoDevice();
  d.productId = 0xae8a;
  d.mousePid = 0xae14;
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.deepEqual(state.angleTuning, { current: 0, min: -30, max: 30, step: 1 });
    const original = d.raw.slice();
    for (const degrees of [-30, -1, 0, 1, 30]) {
      const next = (await s.setAngleTuning(degrees, { confirm: true })).state;
      assert.equal(next.angleTuning.current, degrees);
      const expected = original.slice();
      expected[35] = degrees & 255;
      assert.deepEqual(d.raw, expected);
      assert.deepEqual(next.telemetry.dpiStages, state.telemetry.dpiStages);
      assert.equal(next.liftOffDistance.current, state.liftOffDistance.current);
      assert.equal(next.motionSync.current, state.motionSync.current);
      assert.equal(next.settingGroups[0].fields[0].current, state.settingGroups[0].fields[0].current);
    }
    const writeCount = writes(d).length;
    await s.setAngleTuning(30, { confirm: true });
    assert.equal(writes(d).length, writeCount);
    const finalSet = d.sends.findLastIndex(q => q.data[0] === 45);
    assert.ok(d.sends.slice(finalSet + 1).filter(q => q.id === 4 && q.data[0] === 38).length >= 2);
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso older sensor endpoints never borrow 3950 angle interpretation', async () => {
  for (const productId of [0xae11, 0xae12, 0xae13, 0xae1c, 0xae8c]) {
    const d = new NinjutsoDevice();
    d.productId = productId;
    d.raw[35] = 255;
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.angleTuning, undefined);
      const count = d.sends.length;
      await assert.rejects(s.setAngleTuning(0, { confirm: true }));
      assert.equal(d.sends.length, count);
      await s.setMotionSync(false, { confirm: true });
      assert.equal(d.raw[35], 255);
    } finally {
      await s.disconnect();
    }
  }
});

test('Ninjutso an unknown signed angle is preserved by every unrelated control class', async () => {
  const d = new NinjutsoDevice();
  d.productId = 0xae8a;
  d.mousePid = 0xae14;
  d.raw[35] = 128;
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.angleTuning, undefined);
    const count = d.sends.length;
    await assert.rejects(s.setAngleTuning(0, { confirm: true }));
    assert.equal(d.sends.length, count);
    await s.setDpi(1700, { confirm: true });
    await s.setActiveDpiStage(1, { confirm: true });
    await s.setPollingRate(2000, { confirm: true });
    await s.setLiftOffDistance(0.7, { confirm: true });
    await s.setMotionSync(false, { confirm: true });
    await s.setSettingGroup('slamClick', { level: 0 }, { confirm: true });
    assert.equal(d.raw[35], 128);
  } finally {
    await s.disconnect();
  }
});

for (const fault of ['stale', 'ignored', 'unrelated', 'profile', 'paired', 'firmware', 'queued', 'cancel'])
  test(`Ninjutso 3950 angle ${fault} rejects unverified state`, async () => {
    const d = new NinjutsoDevice();
    d.productId = 0xae8a;
    d.mousePid = 0xae14;
    const s = sessionFor(d);
    try {
      await s.connect();
      let published = 0;
      s.addEventListener('statechange', () => published++);
      if (fault === 'stale') d.raw[35] = 1;
      if (fault === 'ignored') d.ignoreWrite = true;
      if (['unrelated', 'profile', 'paired', 'firmware', 'cancel'].includes(fault))
        d.onSend = (_id, data) => {
          if (data[0] === 45) {
            if (fault === 'unrelated') d.raw[50] = 2;
            else if (fault === 'profile') d.profile = 1;
            else if (fault === 'paired') d.mousePid = 0xae15;
            else if (fault === 'firmware') d.firmware[0] = 6;
            else s.cancel();
          }
        };
      if (fault === 'queued') {
        const results = await Promise.allSettled([
          s.setAngleTuning(-30, { confirm: true }),
          s.setMotionSync(false, { confirm: true })
        ]);
        assert.equal(results[0].status, 'fulfilled');
        assert.equal(results[1].status, 'rejected');
        assert.equal(published, 1);
        assert.equal(writes(d).length, 1);
        return;
      }
      await assert.rejects(s.setAngleTuning(-30, { confirm: true }));
      assert.equal(published, 0);
      assert.equal(writes(d).length, fault === 'stale' ? 0 : 1);
    } finally {
      await s.disconnect();
    }
  });

test('Ninjutso button vectors preserve seven four-byte records across the 22-byte boundary', () => {
  const records = Uint8Array.from([
    0, 0, 0, 0, 1, 1, 0, 0, 2, 15, 4, 0, 3, 3, 0, 0, 4, 233, 0, 0, 5, 4, 2, 0, 6, 0, 0, 0
  ]);
  const packets = encodeNinjutsoButtonWrites(2, records);
  assert.equal(packets.length, 3);
  assert.deepEqual(
    [...packets[0].data],
    [1, 0, 0, 3, 0, 2, 22, 0, 0, 0, 0, 0, 1, 1, 0, 0, 2, 15, 4, 0, 3, 3, 0, 0, 4, 233, 0, 0, 5, 4, 0]
  );
  assert.deepEqual([...packets[1].data], [1, 1, 0, 3, 0, 2, 22, 0, 2, 0, 6, 0, 0, 0, ...Array(17).fill(0)]);
  assert.deepEqual([...packets[2].data], [1, 2, 0, 3, 0, 2, 22, 0, ...Array(23).fill(0)]);
  for (const profile of [-1, 3, 0.5, NaN]) assert.throws(() => encodeNinjutsoButtonWrites(profile, records));
  for (const value of [Array.from(records), new Uint8Array(27), new Uint8Array(29)])
    assert.throws(() => encodeNinjutsoButtonWrites(0, value));
  assert.deepEqual([...encodeNinjutsoKeyboard({ usage: 4, modifiers: 15 })], [2, 15, 4, 0]);
  for (const binding of [
    null,
    [],
    { usage: 4 },
    { usage: 4, modifiers: 16 },
    { usage: 50, modifiers: 0 },
    { usage: 224, modifiers: 0 },
    { usage: 4, modifiers: 1, extra: true }
  ])
    assert.throws(() => encodeNinjutsoKeyboard(binding));
  assert.equal(NINJUTSO_BUTTON_ACTIONS.length, 31);
  assert.equal(new Set(NINJUTSO_KEYBOARD_USAGES.map(key => key.usage)).size, NINJUTSO_KEYBOARD_USAGES.length);
  assert.ok(NINJUTSO_KEYBOARD_USAGES.every(key => key.label.en));
});

test('Ninjutso button tables use each sensor offset, format, prefix layout and active profile', async () => {
  for (const productId of [0xae11, 0xae14, 0xae8c, 0xae8a])
    for (const size of [73, 703])
      for (const noPrefix of [false, true]) {
        const d = new NinjutsoDevice();
        d.productId = productId;
        d.mousePid = productId === 0xae8a ? 0xae14 : 0xae11;
        d.raw = configFrame(size + 1);
        d.collections = [channel(size)];
        d.noPrefix = noPrefix;
        d.profile = 2;
        const offset = [0xae14, 0xae8a].includes(productId) ? 36 : 35;
        d.raw.set(
          [1, 1, 0, 0, 2, 3, 5, 0, 4, 205, 0, 0, 3, 3, 0, 0, 1, 5, 0, 0, 1, 6, 0, 0, 1, 7, 0, 0],
          offset
        );
        const original = d.raw.slice(),
          s = sessionFor(d);
        try {
          const state = await s.connect();
          assert.equal(state.buttonActions.buttons.length, 7);
          assert.deepEqual(state.buttonActions.buttons[1].keyboard, { usage: 5, modifiers: 3 });
          assert.equal(state.buttonActions.buttons[2].current, 'media.play-pause');
          assert.equal(state.telemetry.buttonAssignments.length, 7);
          const next = (await s.setButtonAction(7, 'media.calculator', { confirm: true })).state;
          const expected = original.slice();
          expected.set([4, 146, 1, 0], offset + 24);
          assert.deepEqual(d.raw, expected);
          assert.equal(next.buttonActions.buttons[6].current, 'media.calculator');
          assert.deepEqual(
            writes(d).map(q => q.data[0]),
            [1, 1, 1, 14]
          );
          assert.ok(writes(d).every(q => q.data[5] === 2));
          assert.equal(writes(d).at(-1).data[8], 2);
          assert.equal(next.activeDpiStage.current, 3);
          assert.equal(next.telemetry.activeProfile, 2);
          const last = d.sends.findLastIndex(q => q.data[0] === 14);
          assert.ok(d.sends.slice(last + 1).filter(q => q.data[0] === 38).length >= 2);
        } finally {
          await s.disconnect();
        }
      }
});

test('Ninjutso fixed actions and keyboard combinations independently read back whole configuration', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    await s.connect();
    const original = d.raw.slice();
    for (const action of NINJUTSO_BUTTON_ACTIONS) {
      const state = (await s.setButtonAction(4, action.id, { confirm: true })).state;
      assert.equal(state.buttonActions.buttons[3].current, action.id);
      const expected = original.slice();
      expected.set(action.record, 47);
      assert.deepEqual(d.raw, expected);
    }
    for (const modifiers of [0, 1, 2, 3, 4, 7, 8, 15]) {
      const state = (await s.setKeyboardBinding(4, { usage: 88, modifiers }, { confirm: true })).state;
      assert.deepEqual(state.buttonActions.buttons[3].keyboard, { usage: 88, modifiers });
      assert.deepEqual([...d.raw.slice(47, 51)], [2, modifiers, 88, 0]);
    }
    const count = writes(d).length;
    await s.setKeyboardBinding(4, { usage: 88, modifiers: 15 }, { confirm: true });
    assert.equal(writes(d).length, count);
    const input = { usage: 29, modifiers: 4 },
      promise = s.setKeyboardBinding(4, input, { confirm: true });
    input.usage = 4;
    assert.deepEqual((await promise).state.buttonActions.buttons[3].keyboard, { usage: 29, modifiers: 4 });
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso default records are true per-button defaults and remain exact no-ops', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.deepEqual(
      state.buttonMappings.buttons.map(row => row.current),
      [1, 2, 3, 4, 5, 6, 7]
    );
    assert.deepEqual(state.buttonActions.buttons[5].label, { zh: '滚轮向上', en: 'Wheel up' });
    assert.deepEqual(state.buttonActions.buttons[6].label, { zh: '滚轮向下', en: 'Wheel down' });
    for (let button = 1; button <= 7; button++) await s.setButtonMapping(button, button, { confirm: true });
    assert.equal(writes(d).length, 0);
    assert.equal(ninjutsoButtonCurrent(Uint8Array.of(0, 1, 0, 0), 1).current, 'custom-00010000');
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso last-left protection, repair and argument validation reject before I/O', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    await s.connect();
    const count = d.sends.length;
    for (const task of [
      () => s.setButtonAction(1, 'mouse.disabled', { confirm: true }),
      () => s.setKeyboardBinding(1, { usage: 4, modifiers: 0 }, { confirm: true }),
      () => s.setButtonAction(2, 'macro.binding', { confirm: true }),
      () => s.setButtonAction(8, 'mouse.left', { confirm: true }),
      () => s.setButtonAction(2, 'media.next'),
      () => s.setButtonMapping(2, 8, { confirm: true }),
      () => s.setKeyboardBinding(2, { usage: 4, modifiers: 16 }, { confirm: true })
    ])
      await assert.rejects(task());
    assert.equal(d.sends.length, count);
    await s.setButtonAction(2, 'mouse.left', { confirm: true });
    assert.equal(
      (await s.setButtonAction(1, 'mouse.disabled', { confirm: true })).state.buttonActions.buttons[0]
        .current,
      'mouse.disabled'
    );
  } finally {
    await s.disconnect();
  }
  const broken = new NinjutsoDevice();
  broken.raw.set([6, 0, 0, 0], 35);
  const repair = sessionFor(broken);
  try {
    const state = await repair.connect();
    assert.deepEqual(state.buttonActions.buttons[1].options, ['mouse.right', 'mouse.left']);
    const count = broken.sends.length;
    await assert.rejects(repair.setKeyboardBinding(2, { usage: 4, modifiers: 0 }, { confirm: true }));
    assert.equal(broken.sends.length, count);
    assert.equal(
      (await repair.setButtonAction(2, 'mouse.left', { confirm: true })).state.buttonActions.buttons[1]
        .current,
      'mouse.left'
    );
  } finally {
    await repair.disconnect();
  }
});

test('Ninjutso unknown and macro records are read-only while unrelated writes preserve their complete bytes', async () => {
  const d = new NinjutsoDevice();
  d.raw.set([5, 4, 2, 0], 39);
  d.raw.set([255, 37, 98, 111], 43);
  d.raw.set([2, 16, 4, 0], 59);
  d.raw.set([1, 4, 0, 0, 0, 0, 0], 63);
  const original = d.raw.slice(),
    s = sessionFor(d);
  try {
    const state = await s.connect();
    for (const id of [2, 3, 7]) {
      const row = state.buttonActions.buttons.find(row => row.id === id);
      assert.ok(row.current.startsWith('custom-'));
      assert.deepEqual(row.options, [row.current]);
    }
    const count = d.sends.length;
    await assert.rejects(s.setButtonAction(2, 'mouse.right', { confirm: true }));
    assert.equal(d.sends.length, count);
    await s.setButtonAction(5, 'media.next', { confirm: true });
    const expected = original.slice();
    expected.set([4, 181, 0, 0], 51);
    assert.deepEqual(d.raw, expected);
    await s.setDpi(1700, { confirm: true });
    assert.deepEqual(d.raw.slice(35), expected.slice(35));
  } finally {
    await s.disconnect();
  }
});

for (const fault of [
  'stale-button',
  'stale-unknown',
  'ignored',
  'unrelated',
  'profile',
  'paired',
  'firmware',
  'queued',
  'cancel-first',
  'reject-second',
  'readback-truncated'
])
  test(`Ninjutso button ${fault} fails closed without retry or false publication`, async () => {
    const d = new NinjutsoDevice();
    d.productId = 0xae8a;
    d.mousePid = 0xae14;
    const s = sessionFor(d);
    try {
      await s.connect();
      let published = 0;
      s.addEventListener('statechange', () => published++);
      if (fault === 'stale-button') d.raw[40] = 6;
      if (fault === 'stale-unknown') d.raw[69] = 23;
      if (fault === 'ignored') d.ignoreWrite = true;
      d.onSend = (_id, data) => {
        if (data[0] === 1 && data[1] === 0 && fault === 'cancel-first') s.cancel();
        if (data[0] === 1 && data[1] === 1 && fault === 'reject-second')
          throw new Error('Second packet failed');
        if (data[0] !== 14) return;
        if (fault === 'unrelated') d.raw[70] = 19;
        if (fault === 'profile') d.profile = 1;
        if (fault === 'paired') d.mousePid = 0xae15;
        if (fault === 'firmware') d.firmware[0] = 6;
        if (fault === 'readback-truncated')
          d.onRead = (raw, q) => (q.data[0] === 38 ? raw.slice(0, 40) : raw);
      };
      if (fault === 'queued') {
        const results = await Promise.allSettled([
          s.setButtonAction(2, 'media.next', { confirm: true }),
          s.setMotionSync(false, { confirm: true })
        ]);
        assert.equal(results[0].status, 'fulfilled');
        assert.equal(results[1].status, 'rejected');
        assert.equal(published, 1);
        assert.equal(writes(d).length, 4);
        return;
      }
      await assert.rejects(s.setButtonAction(2, 'media.next', { confirm: true }));
      assert.equal(published, 0);
      assert.equal(
        writes(d).length,
        fault.startsWith('stale-') ? 0 : fault === 'cancel-first' ? 1 : fault === 'reject-second' ? 2 : 4
      );
    } finally {
      await s.disconnect();
    }
  });

const ninjaKeys = (usage = 4, delay = 10) => [
  { type: 'delay', milliseconds: delay },
  { type: 'key', usage, pressed: true },
  { type: 'delay', milliseconds: 20 },
  { type: 'key', usage, pressed: false }
];
const ninjaBytes = (usage = 4, delay = 10) => [2, 128, delay & 255, delay >>> 8, usage, 0, 20, 0, usage];
test('Ninjutso macro source vectors retain delay-before order, LE16 timing and explicit action flags', () => {
  const events = ninjaKeys(4, 500),
    bytes = [2, 128, 244, 1, 4, 0, 20, 0, 4];
  assert.deepEqual([...encodeNinjutsoMacroEvents(events)], bytes);
  assert.deepEqual(decodeNinjutsoMacroEvents(bytes), events);
  const mouse = [3, 128, 1, 0, 240, 0, 2, 0, 240, 0, 3, 0, 245];
  assert.deepEqual(decodeNinjutsoMacroEvents(mouse), [
    { type: 'delay', milliseconds: 1 },
    { type: 'mouse', buttons: 1 },
    { type: 'delay', milliseconds: 2 },
    { type: 'mouse', buttons: 0 },
    { type: 'delay', milliseconds: 3 },
    { type: 'wheel', delta: 1 }
  ]);
  assert.deepEqual(
    [
      ...encodeNinjutsoMacroEvents([
        { type: 'delay', milliseconds: 0 },
        { type: 'modifier', mask: 8, pressed: true },
        { type: 'delay', milliseconds: 65000 },
        { type: 'modifier', mask: 8, pressed: false }
      ])
    ],
    [2, 128, 0, 0, 227, 0, 232, 253, 227]
  );
  assert.deepEqual(decodeNinjutsoMacroEvents([0]), []);
  for (const bytes of [
    [],
    [1],
    [1, 128, 10, 0, 4],
    [1, 127, 0, 0, 245],
    [1, 128, 0, 0, 245],
    [1, 0, 0, 0, 248],
    [1, 0, 0, 255, 245],
    [2, 0, 0, 0, 4, 128, 0, 0, 4]
  ])
    assert.equal(decodeNinjutsoMacroEvents(bytes), undefined);
  for (const events of [
    null,
    [{ type: 'delay', milliseconds: 10 }],
    ninjaKeys(50),
    ninjaKeys(4, 65001),
    [
      { type: 'delay', milliseconds: 1 },
      { type: 'mouse', buttons: 0 }
    ],
    Array.from({ length: 76 }, () => ninjaKeys()).flat()
  ])
    assert.throws(() => encodeNinjutsoMacroEvents(events));
});

test('Ninjutso macro GET/SET encodes all six slots and three profiles in both formats', () => {
  for (let profile = 0; profile < 3; profile++)
    for (let slot = 1; slot <= 6; slot++) {
      const selector = ((slot - 1) << 3) | profile,
        short = encodeNinjutsoMacroRead('short-73', profile, slot),
        long = encodeNinjutsoMacroRead('long-703', profile, slot);
      assert.deepEqual([...short.data.slice(0, 9)], [16, 0, 0, 0, 0, selector, 0, 0, 0]);
      assert.deepEqual([...long.data.slice(0, 9)], [16, 0, 0, 1, 0, selector, 22, 0, 0]);
      assert.deepEqual(
        [...encodeNinjutsoMacroRead('short-73', profile, slot, 1, 2).data.slice(0, 8)],
        [16, 1, 0, 2, 0, selector, 0, 0]
      );
      const write = encodeNinjutsoMacroWrites('long-703', profile, slot, Uint8Array.from(ninjaBytes()))[0];
      assert.deepEqual([...write.data.slice(0, 17)], [7, 0, 0, 1, 0, selector, 92, 2, ...ninjaBytes()]);
      assert.ok(write.data.slice(17).every(x => x === 0));
    }
  const data = Uint8Array.from([16, ...Array.from({ length: 8 }, () => ninjaBytes().slice(1)).flat()]),
    parts = encodeNinjutsoMacroWrites('short-73', 2, 6, data);
  assert.equal(parts.length, 2);
  assert.deepEqual([...parts[0].data.slice(0, 8)], [7, 0, 0, 2, 0, 42, 64, 0]);
  assert.deepEqual([...parts[1].data.slice(0, 8)], [7, 1, 0, 2, 0, 42, 64, 0]);
  assert.equal(parts[1].data[8], data[64]);
  assert.ok(parts[1].data.slice(9).every(x => x === 0));
  for (const args of [
    ['short-73', 0, 0],
    ['short-73', 3, 1],
    ['short-73', 0, 7],
    ['short-73', 0, 1, 1, 0],
    ['short-73', 0, 1, 2, 2],
    ['long-703', 0, 1, 0, 1]
  ])
    assert.throws(() => encodeNinjutsoMacroRead(...args));
});

test('Ninjutso macro bindings encode once, finite repeat, hold and toggle without borrowed modes', () => {
  for (const [binding, bytes] of [
    [{ slot: 6, mode: 'repeat', repeat: 1 }, [5, 5, 0, 0]],
    [{ slot: 6, mode: 'repeat', repeat: 255 }, [5, 5, 1, 255]],
    [{ slot: 1, mode: 'hold', repeat: 1 }, [5, 0, 2, 0]],
    [{ slot: 2, mode: 'toggle', repeat: 1 }, [5, 1, 3, 0]]
  ]) {
    assert.deepEqual([...encodeNinjutsoMacroBinding(binding)], bytes);
    assert.deepEqual(decodeNinjutsoMacroBinding(Uint8Array.from(bytes)), binding);
  }
  assert.deepEqual(decodeNinjutsoMacroBinding(Uint8Array.of(5, 0, 1, 1)), {
    slot: 1,
    mode: 'repeat',
    repeat: 1
  });
  for (const bytes of [
    [5, 6, 0, 0],
    [5, 0, 1, 0],
    [5, 0, 2, 2],
    [5, 0, 4, 0]
  ])
    assert.equal(decodeNinjutsoMacroBinding(Uint8Array.from(bytes)), undefined);
  for (const binding of [
    null,
    { slot: 0, mode: 'repeat', repeat: 1 },
    { slot: 1, mode: 'hold', repeat: 2 },
    { slot: 1, mode: 'repeat', repeat: 256 },
    { slot: 1, mode: 'repeat', repeat: 1, extra: true }
  ])
    assert.throws(() => encodeNinjutsoMacroBinding(binding));
});

test('Ninjutso independently reads all unbound slots, creates/replaces/deletes macros and preserves profiles', async () => {
  for (const size of [73, 703])
    for (const noPrefix of [false, true])
      for (const profile of [0, 1, 2]) {
        const d = new NinjutsoDevice();
        d.raw = configFrame(size + 1);
        d.collections = [channel(size)];
        d.noPrefix = noPrefix;
        d.profile = profile;
        for (let slot = 1; slot <= 6; slot++) d.macros.set(((slot - 1) << 3) | profile, ninjaBytes(slot + 3));
        d.macros.set(40 | profile, [0]);
        const original = d.raw.slice(),
          s = sessionFor(d);
        try {
          const state = await s.connect();
          assert.equal(state.macros.slots.length, 6);
          assert.deepEqual(state.macros.slots[5].events, []);
          assert.ok(state.macros.slots.every(slot => slot.editable));
          assert.deepEqual(state.macros.storageLayout, { kind: 'ninjutso' });
          assert.ok(
            [0, 8, 16, 24, 32, 40].every(
              selector =>
                d.sends.filter(q => q.data[0] === 16 && q.data[5] === (selector | profile)).length >= 2
            )
          );
          const next = (await s.setMacro(6, ninjaKeys(29, 500), { confirm: true })).state;
          assert.deepEqual(next.macros.slots[5].events, ninjaKeys(29, 500));
          assert.deepEqual(d.macros.get(40 | profile), ninjaBytes(29, 500));
          assert.deepEqual(d.raw, original);
          const count = writes(d).length;
          await s.setMacro(6, ninjaKeys(29, 500), { confirm: true });
          assert.equal(writes(d).length, count);
          const deleted = (await s.deleteMacro(6, { confirm: true })).state;
          assert.deepEqual(deleted.macros.slots[5].events, []);
          assert.deepEqual(d.macros.get(40 | profile), [0]);
          assert.ok(writes(d).every(q => q.id === 4 && q.data[0] === 7 && q.data[5] === (40 | profile)));
          for (let slot = 1; slot < 6; slot++)
            assert.deepEqual(d.macros.get(((slot - 1) << 3) | profile), ninjaBytes(slot + 3));
        } finally {
          await s.disconnect();
        }
      }
});

test('Ninjutso short macros cross native-event and report boundaries through the 150-action limit', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    await s.connect();
    for (const actions of [16, 32, 150]) {
      const events = Array.from({ length: actions / 2 }, () => ninjaKeys()).flat();
      const start = writes(d).length;
      const state = (await s.setMacro(6, events, { confirm: true })).state;
      assert.deepEqual(state.macros.slots[5].events, events);
      assert.equal(state.macros.slots[5].byteLength, actions * 4);
      const packets = writes(d).slice(start);
      assert.equal(packets.length, Math.ceil((1 + actions * 4) / 64));
      assert.deepEqual(
        packets.map(q => q.data[1]),
        packets.map((_q, i) => i)
      );
      assert.ok(packets.every(q => q.data[3] === packets.length));
    }
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso 3395 macro bindings update the directory and deletion clears every affected button', async () => {
  const d = new NinjutsoDevice();
  d.macros.set(40, ninjaBytes());
  const s = sessionFor(d);
  try {
    await s.connect();
    let state = (await s.setMacroBinding(2, { slot: 6, mode: 'repeat', repeat: 7 }, { confirm: true })).state;
    assert.deepEqual(state.buttonActions.buttons[1].macro, { slot: 6, mode: 'repeat', repeat: 7 });
    assert.deepEqual([...d.raw.slice(63, 70)], [1, 5, 0, 0, 0, 0, 0]);
    state = (await s.setMacroBinding(7, { slot: 6, mode: 'toggle', repeat: 1 }, { confirm: true })).state;
    assert.equal(state.macros.slots[5].references, 2);
    assert.equal(state.macros.slots[5].editable, true);
    state = (await s.setMacro(6, ninjaKeys(5), { confirm: true })).state;
    assert.deepEqual(state.macros.slots[5].events, ninjaKeys(5));
    assert.equal(state.macros.slots[5].references, 2);
    const start = writes(d).length;
    state = (await s.deleteMacro(6, { confirm: true })).state;
    assert.deepEqual(
      writes(d)
        .slice(start)
        .map(q => q.data[0]),
      [7, 1, 1, 1, 14]
    );
    assert.deepEqual(state.macros.slots[5].events, []);
    assert.equal(state.macros.slots[5].references, 0);
    assert.equal(state.buttonActions.buttons[1].current, 'mouse.right');
    assert.equal(state.buttonActions.buttons[6].current, 'mouse.scroll-down');
    assert.deepEqual([...d.raw.slice(63, 70)], Array(7).fill(0));
    assert.equal(state.activeDpiStage.current, 3);
  } finally {
    await s.disconnect();
  }
});

test('Ninjutso 3950 edits bound macro contents but does not guess its shifted reference directory', async () => {
  for (const productId of [0xae14, 0xae8a]) {
    const d = new NinjutsoDevice();
    d.productId = productId;
    d.mousePid = 0xae14;
    d.raw.set([5, 0, 2, 0], 40);
    d.macros.set(0, ninjaBytes());
    const original = d.raw.slice(),
      s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.macros.slots[0].editable, true);
      assert.equal(state.macros.slots[0].deletable, false);
      assert.equal(state.macros.slots[0].references, 1);
      assert.equal(state.buttonActions.macro, undefined);
      const { canDeleteMacro } = await vite.ssrLoadModule('/lib/protocols/macro-actions.ts');
      assert.equal(canDeleteMacro(state, 1), false);
      const count = d.sends.length;
      await assert.rejects(s.deleteMacro(1, { confirm: true }));
      await assert.rejects(s.setMacroBinding(3, { slot: 1, mode: 'repeat', repeat: 1 }, { confirm: true }));
      assert.equal(d.sends.length, count);
      assert.deepEqual(
        (await s.setMacro(1, ninjaKeys(5), { confirm: true })).state.macros.slots[0].events,
        ninjaKeys(5)
      );
      assert.deepEqual(d.raw, original);
    } finally {
      await s.disconnect();
    }
  }
});

test('Ninjutso unknown response tuples, padding, encodings and oversized slots never become confirmed empty', async () => {
  for (const fault of ['tuple', 'padding', 'encoding', 'oversized', 'long-overrun']) {
    const d = new NinjutsoDevice();
    if (fault === 'long-overrun') {
      d.raw = configFrame(704);
      d.collections = [channel(703)];
    }
    if (fault === 'encoding') d.macros.set(0, [1, 127, 0, 0, 245]);
    if (fault === 'oversized') d.macros.set(0, [151, ...Array(151).fill([0, 0, 0, 245]).flat()]);
    if (fault === 'long-overrun')
      d.onRead = (raw, q) => {
        if (q.data[0] === 16 && q.data[5] === 0) raw[9] = 255;
        return raw;
      };
    else if (fault === 'tuple' || fault === 'padding')
      d.onRead = (raw, q) => {
        if (q.data[0] === 16 && q.data[5] === 0) raw[fault === 'tuple' ? 6 : raw.length - 1] = 123;
        return raw;
      };
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.macros.slots[0].events, undefined);
      assert.equal(state.macros.slots[0].editable, false);
      const count = d.sends.length;
      await assert.rejects(s.setMacro(1, ninjaKeys(), { confirm: true }));
      assert.equal(d.sends.length, count);
      await s.setMotionSync(false, { confirm: true });
    } finally {
      await s.disconnect();
    }
  }
});

test('Ninjutso opaque button references block macro edits and unknown directories block only reference changes', async () => {
  for (const fault of ['unknown-type', 'malformed-reference', 'directory']) {
    const d = new NinjutsoDevice();
    d.macros.set(0, ninjaBytes());
    d.raw.set(
      fault === 'unknown-type'
        ? [255, 0, 0, 0]
        : fault === 'malformed-reference'
          ? [5, 12, 0, 0]
          : [5, 0, 2, 0],
      39
    );
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.macros.slots[0].editable, fault === 'directory');
      assert.equal(state.buttonActions.macro, undefined);
      const count = d.sends.length;
      if (fault !== 'directory') await assert.rejects(s.setMacro(1, ninjaKeys(5), { confirm: true }));
      await assert.rejects(s.deleteMacro(1, { confirm: true }));
      await assert.rejects(s.setMacroBinding(3, { slot: 1, mode: 'repeat', repeat: 1 }, { confirm: true }));
      assert.equal(d.sends.length, count);
    } finally {
      await s.disconnect();
    }
  }
});

test('Ninjutso macro arguments, missing consent and unbalanced events reject before I/O', async () => {
  const d = new NinjutsoDevice(),
    s = sessionFor(d);
  try {
    const state = await s.connect(),
      { canReplaceMacro, macroDraftByteLength } = await vite.ssrLoadModule('/lib/protocols/macro-actions.ts');
    const count = d.sends.length;
    for (const bad of [
      ninjaKeys().slice(0, 2),
      [
        { type: 'delay', milliseconds: 10 },
        { type: 'mouse', buttons: 0 }
      ]
    ]) {
      assert.equal(macroDraftByteLength(state.macros, bad), null);
      assert.equal(canReplaceMacro(state, 1, bad), false);
    }
    for (const [slot, events, consent] of [
      [0, ninjaKeys(), { confirm: true }],
      [7, ninjaKeys(), { confirm: true }],
      [1, null, { confirm: true }],
      [1, undefined, { confirm: true }],
      [1, [], { confirm: true }],
      [1, ninjaKeys(), undefined],
      [1, ninjaKeys(50), { confirm: true }],
      [1, ninjaKeys().slice(0, 2), { confirm: true }]
    ])
      await assert.rejects(s.setMacro(slot, events, consent));
    await assert.rejects(s.setMacroBinding(2, { slot: 1, mode: 'repeat', repeat: 1 }, { confirm: true }));
    assert.equal(d.sends.length, count);
    const input = ninjaKeys(29),
      promise = s.setMacro(1, input, { confirm: true });
    input[1].usage = 4;
    assert.deepEqual((await promise).state.macros.slots[0].events, ninjaKeys(29));
  } finally {
    await s.disconnect();
  }
});

for (const fault of [
  'stale-data',
  'stale-other-slot',
  'ignored',
  'unrelated',
  'profile',
  'paired',
  'firmware',
  'queued',
  'cancel-first',
  'reject-second',
  'readback-corrupt',
  'readback-truncated'
])
  test(`Ninjutso macro ${fault} rejects stale or unverified storage without retry`, async () => {
    const d = new NinjutsoDevice(),
      s = sessionFor(d);
    const events = Array.from({ length: 8 }, () => ninjaKeys()).flat();
    try {
      await s.connect();
      let published = 0;
      s.addEventListener('statechange', () => published++);
      if (fault === 'stale-data') d.macros.set(0, ninjaBytes(5));
      if (fault === 'stale-other-slot') d.macros.set(8, ninjaBytes(5));
      if (fault === 'ignored') d.ignoreWrite = true;
      d.onSend = (_id, data) => {
        if (data[0] !== 7) return;
        if (data[1] === 0 && fault === 'cancel-first') s.cancel();
        if (data[1] === 1 && fault === 'reject-second') throw new Error('Macro second packet failed');
        if (data[1] !== data[3] - 1) return;
        if (fault === 'unrelated') d.macros.set(8, ninjaBytes(5));
        if (fault === 'profile') d.profile = 1;
        if (fault === 'paired') d.mousePid = 0xae12;
        if (fault === 'firmware') d.firmware[0] = 6;
        if (fault === 'readback-corrupt') d.macros.set(0, ninjaBytes(5));
        if (fault === 'readback-truncated')
          d.onRead = (raw, q) => (q.data[0] === 16 ? raw.slice(0, 20) : raw);
      };
      if (fault === 'queued') {
        const results = await Promise.allSettled([
          s.setMacro(1, events, { confirm: true }),
          s.setMacro(2, ninjaKeys(5), { confirm: true })
        ]);
        assert.equal(results[0].status, 'fulfilled');
        assert.equal(results[1].status, 'rejected');
        assert.equal(published, 1);
        assert.equal(writes(d).length, 2);
        return;
      }
      await assert.rejects(s.setMacro(1, events, { confirm: true }));
      assert.equal(published, 0);
      assert.equal(writes(d).length, fault.startsWith('stale-') ? 0 : fault === 'cancel-first' ? 1 : 2);
    } finally {
      await s.disconnect();
    }
  });

test('Ninjutso double macro reads reject contents changing within one snapshot', async () => {
  const d = new NinjutsoDevice();
  d.macros.set(0, ninjaBytes());
  let passes = 0;
  d.onRead = (raw, q) => {
    if (q.data[0] === 16 && q.data[5] === 0 && q.data[3] === 1 && ++passes === 2) raw[11] = 21;
    return raw;
  };
  const s = sessionFor(d);
  try {
    await assert.rejects(s.connect(), /macros changed during/);
    assert.equal(writes(d).length, 0);
  } finally {
    await s.disconnect();
  }
});

// Queue #10, audits/ninjutso/AUDIT.json: five value checks, all three questions 已证实.
// The vendor's init() takes battery res[7], stages res[11], stage res[20] and rate res[24]
// straight out of the reply and rejects none of them, and its DPI table is the constant
// res.slice(12,20) — the stage count sizes nothing, so none of these can move a field.
// Its three fallbacks are deliberately not copied: battery 0 -> 100, "any non-zero is
// charging" with wired always true, and rate 0 for every non-8K device.
test('a Ninjutso value this build cannot read costs the field, not the device', async () => {
  for (const [fault, mutate, feature, pattern] of [
    [
      'stage',
      raw => {
        raw[20] = 0;
      },
      'dpi',
      /stage count 0/
    ],
    [
      'dpi',
      raw => {
        raw[21] = 255;
        raw[22] = 255;
      },
      'dpi',
      /outside this model/
    ],
    [
      'rate',
      raw => {
        raw[33] = 4;
      },
      'polling-rate',
      /polling code 4/
    ],
    [
      'battery',
      raw => {
        raw[16] = 101;
      },
      'power',
      /byte 16 is 101/
    ]
  ]) {
    const d = new NinjutsoDevice();
    d.productId = 0xae8c;
    d.onRead = (raw, q) => {
      if (q.id === 4) {
        mutate(raw);
        checksum(raw);
      }
      return raw;
    };
    const s = sessionFor(d);
    let severed = 0;
    s.addEventListener('disconnect', () => {
      severed++;
    });
    try {
      const state = await s.connect();
      assert.equal(severed, 0, `${fault}: the device must survive`);
      assert.equal(state.writeMode, 'read-only', fault);
      const issue = (state.featureIssues ?? []).find(row => row.feature === feature);
      assert.ok(issue, `${fault}: the field is named`);
      assert.equal(issue.kind, 'limitation');
      assert.match(issue.message, pattern);
      if (feature === 'dpi') {
        assert.equal(state.dpi, undefined, `${fault}: a short table would renumber the stages`);
        assert.equal(state.activeDpiStage, undefined, fault);
        assert.equal(state.telemetry.dpiStages, undefined, fault);
      }
      if (feature === 'polling-rate') {
        assert.equal(state.pollingRate, undefined, 'no rate is substituted for an unknown code');
        assert.equal(state.telemetry.pollingRateHz, undefined, fault);
      }
      if (feature === 'power')
        assert.equal(
          state.telemetry.batteryPercent,
          undefined,
          '0 -> 100 is a vendor fallback, not a reading'
        );
      const before = writes(d).length;
      await assert.rejects(s.setDpi(1600, { confirm: true }), /read-only/, fault);
      assert.equal(writes(d).length, before, `${fault}: a read-only device receives no write`);
      assert.equal(severed, 0, `${fault}: refusing a write must not disconnect`);
    } finally {
      await s.disconnect();
    }
  }
});
