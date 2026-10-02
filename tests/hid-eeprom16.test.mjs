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
const codec = await vite.ssrLoadModule('/lib/protocols/eeprom16-codec.ts');
const advanced = await vite.ssrLoadModule('/lib/protocols/eeprom16-buttons-macros.ts');
const { macroDraftByteLength } = await vite.ssrLoadModule('/lib/protocols/macro-actions.ts');
const { matchEeprom16Adapter, createEeprom16Session } = await vite.ssrLoadModule(
  '/lib/protocols/eeprom16-session.ts'
);
const consent = { confirm: true };
// Independent synthetic fixtures follow the pinned official source layouts;
// these are protocol tests, not a physical-device verification claim.
function finish(bytes) {
  bytes[15] = (0x55 - 8 - bytes.slice(0, 15).reduce((a, b) => a + b, 0)) & 255;
  return bytes;
}
function reply(request, payload, status = 0) {
  const b = new Uint8Array(16);
  b.set([request[0], status, request[2], request[3], payload.length]);
  b.set(payload, 5);
  return finish(b);
}
function channel() {
  const reports = () => [{ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] }];
  return {
    usagePage: 0xff02,
    usage: 2,
    inputReports: reports(),
    outputReports: reports(),
    featureReports: [],
    children: []
  };
}
class Mouse extends EventTarget {
  vendorId = 0x3554;
  productId = 0xfb57;
  collections = [channel()];
  opened = false;
  sends = [];
  profile = 1;
  transport = 2;
  cid = 109;
  mid = 28;
  online = 1;
  rfid = [0x11, 0x22, 0x33];
  memory = new Uint8Array(7000);
  constructor() {
    super();
    this.memory.set([1, 0x54, 3, 0x52, 1, 0x54, 0xa1, 0xb2, 0xc3, 0xd4]);
    this.memory.set([1, 84], 10);
    this.memory.set([8, 77, 0, 85, 6, 79, 0, 85, 0, 85], 169);
    this.memory.set([1, 84, 6, 79, 2, 83], 181);
    for (const [i, value] of [1, 2, 4, 8, 16, 1].entries()) {
      const type = i === 5 ? 2 : 1;
      this.memory.set([type, value, 0, (85 - type - value) & 255], 96 + i * 4);
    }
    // 400,800,1600; disabled records and pair padding remain byte-exact.
    this.memory.set(
      [
        7, 7, 0, 0x47, 15, 15, 0, 0x37, 31, 31, 0, 0x17, 3, 3, 0, 0x4f, 1, 1, 0, 0x53, 2, 2, 0, 0x51, 4, 4, 0,
        0x4d, 5, 5, 0, 0x4b
      ],
      12
    );
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  emit(frame, id = 8) {
    const backing = new Uint8Array(22);
    backing.set(frame, 3);
    const event = new Event('inputreport');
    Object.assign(event, { device: this, reportId: id, data: new DataView(backing.buffer, 3, frame.length) });
    this.dispatchEvent(event);
  }
  response(q) {
    switch (q[0]) {
      case 1:
        return reply(q, [...q.slice(5, 9), this.cid, this.mid, this.transport, 0]);
      case 3:
        return reply(q, [this.online, ...this.rfid]);
      case 14:
        return reply(q, this.fixedProfile ? [] : [this.profile], this.fixedProfile ? 1 : 0);
      case 16:
        return reply(q, [this.cid, this.mid, 0, 0, 0, 0, 1, 2, 3, 4]);
      case 8:
        return reply(q, this.memory.slice(q[2] * 256 + q[3], q[2] * 256 + q[3] + q[4]));
      default:
        assert.fail(`Unexpected query ${q[0]}`);
    }
  }
  async sendReport(id, data) {
    assert.equal(id, 8);
    assert.equal(this.opened, true);
    const q = Uint8Array.from(data);
    assert.equal(q.length, 16);
    assert.equal(q.reduce((a, b) => a + b, 8) & 255, 0x55);
    this.sends.push([...q]);
    if (this.onSend && (await this.onSend(q)) === false) return;
    if (q[0] === 7) {
      if (!this.ignoreWrite) this.memory.set(q.slice(5, 5 + q[4]), q[2] * 256 + q[3]);
      this.afterWrite?.(q);
      return;
    }
    this.emit(this.transform ? this.transform(this.response(q), q) : this.response(q));
  }
  writes() {
    return this.sends.filter(q => q[0] === 7);
  }
}
const sessionFor = (d, opts = {}) => createEeprom16Session(d, { timeoutMs: 200, ...opts });
async function connected(opts = {}) {
  const d = new Mouse();
  Object.assign(d, opts);
  const s = sessionFor(d);
  const state = await s.connect();
  return { d, s, state };
}
const macroEvents = [
  { type: 'key', usage: 4, pressed: true },
  { type: 'delay', milliseconds: 100 },
  { type: 'key', usage: 4, pressed: false },
  { type: 'delay', milliseconds: 1 }
];
// Payload sum without CRC is 305 (0x31 modulo 256); 0x55 - 0x31 = 0x24.
const macroVector = Uint8Array.of(2, 129, 4, 0, 0, 100, 65, 4, 0, 0, 1, 36);
function putMacro(d, slot = 1) {
  const at = 768 + (slot - 1) * 384;
  d.memory.fill(255, at, at + 31);
  d.memory.set([2, 77, 49], at);
  d.memory.set(macroVector, at + 31);
}

// Source formulas: report ID participates in sum=0x55; EEPROM address is BE.
test('known request vectors and restricted write ranges', () => {
  assert.deepEqual(
    [...codec.encodeEepromRead(0x1234, 8)],
    [8, 0, 0x12, 0x34, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf7]
  );
  assert.deepEqual(
    [...codec.encodeEepromHandshake(Uint8Array.of(1, 2, 3, 4))],
    [1, 0, 0, 0, 8, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 0x3a]
  );
  for (const [name, op] of [
    ['identity', 16],
    ['profile', 14],
    ['battery', 4],
    ['firmware', 18]
  ]) {
    const q = codec.encodeEepromSimple(name);
    assert.equal(q[0], op);
    assert.equal(q[15], 0x4d - op);
  }
  for (const [address, length] of [
    [-1, 1],
    [65535, 2],
    [0, 0],
    [0, 11],
    [1.1, 2]
  ])
    assert.throws(() => codec.encodeEepromRead(address, length));
  for (const [address, length] of [
    [1, 10],
    [12, 4],
    [44, 8],
    [0, 8]
  ])
    assert.throws(() => codec.encodeEepromConfigWrite(address, new Uint8Array(length)));
  assert.equal(codec.encodeEepromConfigWrite(20, new Uint8Array(8))[0], 7);
});
test('native and Ultra DPI boundary vectors are source-derived', () => {
  for (const format of ['vgn', 'PAW3395', 'PAW3395Ultra', 'PAW3950', 'PAW3950DM']) {
    assert.deepEqual([...codec.encodeEepromDpi(800, 1600, format)], [15, 31, 0, 39]);
    assert.deepEqual([...codec.encodeEepromDpi(26000, 50, format)], [7, 0, 8, 70]);
  }
  for (const [value, record] of [
    [10, [0, 0, 0, 85]],
    [10000, [231, 231, 204, 187]],
    [10050, [0, 0, 34, 51]],
    [30000, [143, 143, 102, 209]],
    [30100, [100, 100, 51, 90]],
    [42000, [219, 219, 51, 108]]
  ]) {
    assert.deepEqual([...codec.encodeEepromDpi(value, value, 'PAW3950Ultra')], record);
    assert.deepEqual(codec.readEepromDpi(Uint8Array.from(record), 'PAW3950Ultra'), {
      x: value,
      y: value,
      issues: []
    });
  }
  for (const value of [0, 10001, 30050, 42001])
    assert.throws(() => codec.encodeEepromDpi(value, value, 'PAW3950Ultra'));
  const values = codec.eepromDpiValues('PAW3950Ultra');
  assert.equal(values.length, 1520);
  assert.equal(new Set(values).size, values.length);
});
test('scalar and rate vectors reject corruption', () => {
  for (const [rate, code] of [
    [125, 8],
    [250, 4],
    [500, 2],
    [1000, 1],
    [2000, 16],
    [4000, 32],
    [8000, 64]
  ]) {
    assert.equal(codec.encodeEepromRate(rate), code);
    assert.equal(codec.decodeEepromRate(code), rate);
  }
  assert.throws(() => codec.decodeEepromRate(3));
  assert.throws(() => codec.encodeEepromRate(750));
  assert.equal(codec.decodeEepromScalar(Uint8Array.of(0xff, 0x56)), 255);
  assert.throws(() => codec.decodeEepromScalar(Uint8Array.of(1, 2)));
  assert.throws(() => codec.readEepromDpi(Uint8Array.of(15, 15, 0, 0), 'vgn'), /checksum/);
});
test('response validation respects DataView bounds and exact command/address/count/checksum', () => {
  const q = codec.encodeEepromRead(12, 8);
  const valid = reply(q, [1, 2, 3, 4, 5, 6, 7, 8]);
  const b = new Uint8Array(30);
  b.set(valid, 7);
  assert.deepEqual(
    [...codec.decodeEepromResponse(new DataView(b.buffer, 7, 16), q)],
    [1, 2, 3, 4, 5, 6, 7, 8]
  );
  for (const [offset, value] of [
    [0, 7],
    [1, 1],
    [2, 1],
    [3, 13],
    [4, 7],
    [4, 11]
  ]) {
    const bad = valid.slice();
    bad[offset] = value;
    finish(bad);
    assert.throws(() => codec.decodeEepromResponse(new DataView(bad.buffer), q));
  }
  const bad = valid.slice();
  bad[15] ^= 1;
  assert.throws(() => codec.decodeEepromResponse(new DataView(bad.buffer), q));
  assert.throws(() => codec.decodeEepromResponse(new DataView(new ArrayBuffer(17)), q));
});
test('descriptor matching rejects duplicate, standard, oversized and unknown endpoints', () => {
  const d = new Mouse();
  assert.equal(matchEeprom16Adapter(d).adapterId, 'vgn-eeprom-config');
  for (const mutate of [
    d => (d.productId = 0xffff),
    d => d.collections.push(channel()),
    d => (d.collections[0].usagePage = 1),
    d => (d.collections[0].inputReports[0].items[0].reportCount = 17),
    d =>
      (d.collections = [
        { ...channel(), usagePage: 1, inputReports: [], outputReports: [], children: [channel()] }
      ])
  ]) {
    const bad = new Mouse();
    mutate(bad);
    assert.equal(matchEeprom16Adapter(bad), null);
  }
});
test('connect is read-only and returned state cannot mutate session cache', async () => {
  const { d, s, state } = await connected();
  try {
    assert.equal(d.writes().length, 0);
    assert.equal(state.dpi.current, 800);
    assert.equal(state.activeDpiStage.current, 2);
    assert.equal(state.hardwareVerified, false);
    assert.equal(state.writeMode, 'experimental-device');
    state.dpi.current = 999;
    assert.equal((await s.read()).dpi.current, 800);
  } finally {
    await s.disconnect();
  }
});
for (const [name, run, address, expected] of [
  ['DPI', s => s.setDpi(1200, consent), 12, [23, 23, 0, 39]],
  ['inactive stage', s => s.setDpiStage(3, 2000, consent), 20, [39, 39, 0, 7]],
  ['rate', s => s.setPollingRate(500, consent), 0, null],
  ['active stage', s => s.setActiveDpiStage(3, consent), 0, null]
])
  test(`${name} writes precisely one allowed row and verifies preserved settings`, async () => {
    const { d, s } = await connected();
    const before = d.memory.slice();
    try {
      const state = await run(s);
      assert.equal(d.writes().length, 1);
      const q = d.writes()[0];
      assert.equal(q[3], address);
      const expectedMemory = before.slice();
      if (expected) expectedMemory.set(expected, name === 'DPI' ? 16 : 20);
      else if (name === 'rate') expectedMemory.set([2, 83], 0);
      else expectedMemory.set([2, 83], 4);
      assert.deepEqual(d.memory, expectedMemory);
      assert.ok(
        d.sends.slice(d.sends.findIndex(q => q[0] === 7) + 1).some(q => q[0] === 8 && q[3] === address)
      );
      if (name === 'DPI') assert.equal(state.dpi.current, 1200);
      if (name === 'rate') assert.equal(state.pollingRate.current, 500);
      if (name === 'active stage') assert.equal(state.dpi.current, 1600);
    } finally {
      await s.disconnect();
    }
  });
for (const mutate of [d => d.profile++, d => d.memory.set([0, 85], 4), d => (d.memory[40] ^= 1)])
  test('stale displayed snapshot refuses any SET', async () => {
    const { d, s } = await connected();
    mutate(d);
    await assert.rejects(s.setDpi(1200, consent), /chang|stale|reconnect/i);
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  });
test('values outside displayed capabilities reject without I/O and retain usable session', async () => {
  const { d, s } = await connected();
  try {
    for (const operation of [
      () => s.setDpi(775, consent),
      () => s.setDpiStage(4, 1200, consent),
      () => s.setPollingRate(2000, consent),
      () => s.setActiveDpiStage(4, consent)
    ]) {
      const n = d.sends.length;
      await assert.rejects(operation(), error => ['invalid-value', 'unavailable'].includes(error.code));
      assert.equal(d.sends.length, n);
      assert.equal(d.writes().length, 0);
    }
    assert.equal((await s.read()).dpi.current, 800);
  } finally {
    await s.disconnect();
  }
});
test('a queued write cannot reuse the state published by an earlier write', async () => {
  const { d, s } = await connected();
  try {
    const first = s.setDpi(1200, consent);
    const second = s.setPollingRate(500, consent);
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /display|chang|stale/i);
    assert.equal(d.writes().length, 1);
    assert.equal(d.memory[0], 1);
  } finally {
    await s.disconnect();
  }
});
test('a queued refresh cannot authorize an edit made against the old displayed state', async () => {
  const { d, s } = await connected();
  try {
    d.memory.set([2, 83], 0);
    const refresh = s.read();
    const write = s.setDpi(1200, consent);
    const results = await Promise.allSettled([refresh, write]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});
for (const scenario of ['ignored', 'other row drift', 'profile drift'])
  test(`${scenario} fails readback and closes session`, async () => {
    const { d, s } = await connected();
    if (scenario === 'ignored') d.ignoreWrite = true;
    else
      d.afterWrite = () => {
        if (scenario === 'profile drift') d.profile++;
        else d.memory[9] ^= 1;
      };
    await assert.rejects(s.setDpi(1200, consent), /retain|readback|chang/i);
    const n = d.sends.length;
    await assert.rejects(s.setPollingRate(500, consent));
    assert.equal(d.sends.length, n);
    assert.equal(d.writes().length, 1);
    await s.disconnect();
    assert.equal(d.opened, false);
  });
test('a profile changing during snapshot prevents connect and all SETs', async () => {
  const d = new Mouse();
  let profiles = 0;
  d.onSend = q => {
    if (q[0] === 14 && ++profiles === 2) d.profile++;
  };
  const s = sessionFor(d);
  await assert.rejects(s.connect(), /chang/i);
  assert.equal(d.writes().length, 0);
  await s.disconnect();
});

test('VGN profile status 1 is distinct from profile zero and other command errors', () => {
  const q = codec.encodeEepromSimple('profile');
  assert.equal(codec.decodeEepromProfileResponse(new DataView(reply(q, [], 1).buffer), q), null);
  assert.equal(codec.decodeEepromProfileResponse(new DataView(reply(q, [0]).buffer), q), 0);
  assert.throws(() => codec.decodeEepromProfileResponse(new DataView(reply(q, [], 2).buffer), q));
  assert.throws(() => codec.decodeEepromProfileResponse(new DataView(reply(q, []).buffer), q));
  const battery = codec.encodeEepromSimple('battery');
  assert.throws(() => codec.decodeEepromResponse(new DataView(reply(battery, [], 1).buffer), battery));
});
test('VGN fixed profile connects and verifies a write without inventing active profile telemetry', async () => {
  const { d, s, state } = await connected({ fixedProfile: true });
  try {
    assert.equal(state.telemetry.activeProfile, undefined);
    assert.equal(d.writes().length, 0);
    const next = await s.setDpi(1200, consent);
    assert.equal(next.dpi.current, 1200);
    assert.equal(next.telemetry.activeProfile, undefined);
  } finally {
    await s.disconnect();
  }
});
for (const initial of [true, false])
  test(`profile support changing from ${initial} blocks SET`, async () => {
    const { d, s } = await connected({ fixedProfile: initial });
    d.fixedProfile = !initial;
    await assert.rejects(s.setDpi(1200, consent), /chang/i);
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  });
for (const [transport, maxRate] of [
  [6, 2000],
  [7, 4000]
])
  test(`ATK official wired transport ${transport} supports ${maxRate} Hz`, async () => {
    const { d, s, state } = await connected({ productId: 0xf502, cid: 2, mid: 1, transport });
    try {
      assert.equal(state.connection, 'wired');
      assert.equal(state.pollingRate.options.at(-1), maxRate);
      assert.equal(d.writes().length, 0);
      assert.equal((await s.setPollingRate(maxRate, consent)).pollingRate.current, maxRate);
    } finally {
      await s.disconnect();
    }
  });
test('ATK unknown internal identity and unsupported profile status fail closed', async () => {
  for (const opts of [
    { cid: 255, mid: 255 },
    { cid: 2, mid: 1, fixedProfile: true }
  ]) {
    const d = new Mouse();
    Object.assign(d, { productId: 0xf502, ...opts });
    const s = sessionFor(d);
    await assert.rejects(s.connect());
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  }
});
test('ATK identity and handshake disagreement fail closed', async () => {
  const d = new Mouse();
  Object.assign(d, { productId: 0xf502, cid: 2, mid: 1 });
  d.transform = (b, q) => {
    if (q[0] === 1) {
      b[10] = 2;
      finish(b);
    }
    return b;
  };
  const s = sessionFor(d);
  await assert.rejects(s.connect(), /disagree/i);
  assert.equal(d.writes().length, 0);
  await s.disconnect();
});
test('receiver connection queries online state and rejects an offline endpoint', async () => {
  for (const online of [0, 2]) {
    const d = new Mouse();
    Object.assign(d, { productId: 0xfb56, transport: 0, online });
    const s = sessionFor(d);
    await assert.rejects(s.connect(), /online/i);
    assert.ok(d.sends.some(q => q[0] === 3));
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  }
});
test('USB candidate and reported transport must agree before receiver identity queries', async () => {
  for (const opts of [
    { productId: 0xfb56, transport: 2 },
    { productId: 0xfb57, transport: 0 }
  ]) {
    const d = new Mouse();
    Object.assign(d, opts);
    const s = sessionFor(d);
    await assert.rejects(s.connect(), /transport.*USB endpoint/i);
    assert.equal(
      d.sends.some(q => q[0] === 3),
      false
    );
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  }
});
for (const kind of ['offline', 're-paired'])
  test(`receiver ${kind} between display and write sends no SET`, async () => {
    const { d, s } = await connected({ productId: 0xfb56, transport: 0 });
    if (kind === 'offline') d.online = 0;
    else d.rfid = [0x11, 0x22, 0x34];
    await assert.rejects(s.setDpi(1200, consent), /online|paired|chang/i);
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  });
test('receiver stable identity permits a verified write', async () => {
  const { d, s } = await connected({ productId: 0xfb56, transport: 0 });
  try {
    assert.equal((await s.setDpi(1200, consent)).dpi.current, 1200);
    assert.equal(d.writes().length, 1);
    assert.ok(d.sends.filter(q => q[0] === 3).length >= 3);
  } finally {
    await s.disconnect();
  }
});
test('cancel during write settling prevents readback and subsequent SET', async () => {
  const { d, s } = await connected();
  d.afterWrite = () => queueMicrotask(() => s.cancel());
  await assert.rejects(s.setDpi(1200, consent), /cancel/i);
  assert.equal(d.writes().length, 1);
  assert.equal(d.sends.at(-1)[0], 7);
  await assert.rejects(s.setPollingRate(500, consent), /cancel/i);
  await s.disconnect();
});
test('a hung send is bounded even if an input response arrived synchronously', async () => {
  const { d, s } = await connected();
  d.onSend = q => {
    d.emit(d.response(q));
    return new Promise(() => {});
  };
  await assert.rejects(s.read(), /answer|timed out/i);
  assert.equal(d.writes().length, 0);
  await s.disconnect();
});

const atkOptions = { productId: 0xf502, cid: 2, mid: 1 };
const scalar = value => [value, (85 - value) & 255];
for (const [family, opts] of [
  ['ATK', atkOptions],
  ['VGN', {}]
]) {
  for (const [kind, value, address, offset, code] of [
    ['LiftOffDistance', 2, 10, 0, 2],
    ['MotionSync', true, 169, 2, 1],
    ['AngleSnapping', true, 169, 6, 1],
    ['Debounce', 4, 169, 0, 4]
  ])
    test(`${family} ${kind} preserves every other byte and verifies independent readback`, async () => {
      const { d, s, state } = await connected(opts);
      const expected = d.memory.slice();
      try {
        expected.set(scalar(code), address + offset);
        const result = await s[`set${kind}`](value, consent);
        assert.equal(result[kind[0].toLowerCase() + kind.slice(1)].current, value);
        assert.deepEqual(d.memory, expected);
        assert.equal(d.writes().length, 1);
        assert.equal(d.writes()[0][3], family === 'VGN' ? address + offset : address);
        assert.equal(d.writes()[0][4], kind === 'LiftOffDistance' || family === 'VGN' ? 2 : 10);
        assert.equal(state.hardwareVerified, false);
      } finally {
        await s.disconnect();
      }
    });
  test(`${family} sleep uses source-specific rows and seconds-to-minutes conversion`, async () => {
    const { d, s } = await connected(opts);
    const expected = d.memory.slice();
    try {
      expected.set(scalar(12), 173);
      if (family === 'ATK') expected.set(scalar(12), 183);
      const next = await s.setSleepTimeout(2, consent);
      assert.equal(next.sleepTimeout.current, 2);
      assert.deepEqual(d.memory, expected);
      assert.deepEqual(
        d.writes().map(q => [q[3], q[4]]),
        family === 'ATK'
          ? [
              [169, 10],
              [181, 6]
            ]
          : [[173, 2]]
      );
    } finally {
      await s.disconnect();
    }
  });
}
test('source LOD profiles distinguish Ultra wire values and respect no-zero debounce identities', async () => {
  const { eepromControlProfile: profile } = await vite.ssrLoadModule(
    '/lib/protocols/eeprom16-controlprofiles.ts'
  );
  assert.deepEqual(profile('atk', 'PAW3395', '2,1').lod, [
    [1, 1],
    [2, 2]
  ]);
  assert.deepEqual(profile('atk', 'PAW3950', '2,1').lod, [
    [0.7, 3],
    [1, 1],
    [2, 2]
  ]);
  assert.deepEqual(
    profile('atk', 'PAW3950Ultra', '1,37').lod,
    Array.from({ length: 11 }, (_, i) => [(i + 7) / 10, i + 1])
  );
  for (const identity of ['1,6', '1,15', '1,37', '1,38', '2,132'])
    assert.equal(profile('atk', 'PAW3950Ultra', identity).debounce.includes(0), false);
  assert.equal(profile('atk', 'PAW3395', '2,1').debounce.includes(0), true);
  assert.deepEqual(profile('vgn', 'vgn', '109,28').lod, [
    [1, 1],
    [2, 2]
  ]);
  assert.deepEqual(profile('vgn', 'vgn', '109,1').lod, [
    [0.7, 3],
    [1, 1],
    [2, 2]
  ]);
  assert.deepEqual(profile('vgn', 'vgn', '250,250').lod, []);
});
test('unsupported scalar values hide individual capabilities without inventing semantics', async () => {
  const d = new Mouse();
  d.memory.set(scalar(22), 10);
  d.memory.set(scalar(3), 169);
  d.memory.set(scalar(2), 171);
  d.memory.set(scalar(255), 173);
  d.memory.set(scalar(2), 175);
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    for (const key of ['liftOffDistance', 'debounce', 'motionSync', 'angleSnapping', 'sleepTimeout'])
      assert.equal(state[key], undefined);
    assert.equal(state.dpi.current, 800);
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});
test('ATK mismatched or disabled coupled sleep hides the sleep control', async () => {
  for (const [address, value] of [
    [181, 0],
    [183, 12]
  ]) {
    const d = new Mouse();
    Object.assign(d, atkOptions);
    d.memory.set(scalar(value), address);
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.sleepTimeout, undefined);
      await assert.rejects(s.setSleepTimeout(2, consent), { code: 'unavailable' });
      assert.equal(d.writes().length, 0);
    } finally {
      await s.disconnect();
    }
  }
});
test('invalid and unconfirmed controls produce no I/O and retain session', async () => {
  const { d, s } = await connected(atkOptions);
  try {
    for (const run of [
      () => s.setDebounce(3, consent),
      () => s.setLiftOffDistance(0.7, consent),
      () => s.setMotionSync(1, consent),
      () => s.setAngleSnapping('false', consent),
      () => s.setSleepTimeout(4, consent),
      () => s.setMotionSync(true, {})
    ]) {
      const n = d.sends.length;
      await assert.rejects(run());
      assert.equal(d.sends.length, n);
    }
    assert.equal((await s.read()).dpi.current, 800);
  } finally {
    await s.disconnect();
  }
});
for (const address of [10, 169, 181])
  test(`ATK control snapshot drift at ${address} prevents existing and new SETs`, async () => {
    for (const method of ['setDpi', 'setMotionSync']) {
      const { d, s } = await connected(atkOptions);
      d.memory.set(scalar(d.memory[address] + 1), address);
      await assert.rejects(s[method](method === 'setDpi' ? 1200 : true, consent), /chang/i);
      assert.equal(d.writes().length, 0);
      await s.disconnect();
    }
  });
test('scalar corruption or movement during snapshot prevents all SETs', async () => {
  for (const mode of ['checksum', 'drift']) {
    const d = new Mouse();
    let reads = 0;
    if (mode === 'checksum') d.memory[172] ^= 1;
    else
      d.onSend = q => {
        if (q[0] === 8 && q[3] === 169 && ++reads === 2) d.memory.set(scalar(1), 171);
      };
    const s = sessionFor(d);
    await assert.rejects(s.connect(), /checksum|chang/i);
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  }
});
for (const mode of ['ignored-second', 'unrelated-drift', 'identity-drift', 'cancel'])
  test(`coupled ATK sleep ${mode} never reports success or sends unsafe follow-up`, async () => {
    const { d, s } = await connected(atkOptions);
    let published = 0;
    s.addEventListener('statechange', () => published++);
    d.afterWrite = q => {
      if (q[3] !== 169) return;
      if (mode === 'ignored-second') d.ignoreWrite = true;
      if (mode === 'unrelated-drift') d.memory.set(scalar(3), 185);
      if (mode === 'identity-drift') d.mid = 2;
      if (mode === 'cancel') s.cancel();
    };
    await assert.rejects(s.setSleepTimeout(2, consent));
    assert.equal(published, 0);
    assert.equal(d.writes().length, mode === 'ignored-second' ? 2 : 1);
    await assert.rejects(s.setMotionSync(true, consent));
    await s.disconnect();
  });
test('same control value is a verified no-op with no SET', async () => {
  const { d, s } = await connected(atkOptions);
  try {
    await s.setMotionSync(false, consent);
    await s.setSleepTimeout(1, consent);
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});
for (const [name, opts, current, value, code] of [
  ['ATK Ultra', { vendorId: 0x373b, productId: 0x102e, cid: 2, mid: 42 }, 0.7, 1, 4],
  ['ATK 3950', { vendorId: 0x373b, productId: 0x1014, cid: 2, mid: 36 }, 1, 0.7, 3],
  ['VGN 3950', { cid: 109, mid: 1 }, 1, 0.7, 3]
])
  test(`${name} LOD publishes millimeters and writes the matching source code`, async () => {
    const { d, s, state } = await connected(opts);
    try {
      assert.equal(state.liftOffDistance.current, current);
      assert.equal((await s.setLiftOffDistance(value, consent)).liftOffDistance.current, value);
      assert.deepEqual([...d.memory.slice(10, 12)], scalar(code));
    } finally {
      await s.disconnect();
    }
  });
test('ATK no-zero model omits zero debounce and blocks it before I/O', async () => {
  const { d, s, state } = await connected({ vendorId: 0x373b, productId: 4573, cid: 1, mid: 6 });
  try {
    assert.deepEqual(state.debounce.values, [1, 2, 4, 8, 15, 20]);
    const count = d.sends.length;
    await assert.rejects(s.setDebounce(0, consent));
    assert.equal(d.sends.length, count);
    assert.equal((await s.setDebounce(1, consent)).debounce.current, 1);
  } finally {
    await s.disconnect();
  }
});
for (const [cid, mid] of [
  [250, 250],
  [109, 250],
  [250, 28]
])
  test(`unknown VGN identity ${cid},${mid} on fb57 exposes no advanced writes`, async () => {
    const { d, s, state } = await connected({ cid, mid, productId: 0xfb57, transport: 2 });
    try {
      for (const key of [
        'liftOffDistance',
        'debounce',
        'motionSync',
        'angleSnapping',
        'sleepTimeout',
        'settingGroups'
      ])
        assert.equal(state[key], undefined);
      const sends = d.sends.length;
      await assert.rejects(s.setSettingGroup('rippleControl', { enabled: 1 }, consent), {
        code: 'unavailable'
      });
      for (const run of [
        () => s.setLiftOffDistance(2, consent),
        () => s.setDebounce(4, consent),
        () => s.setMotionSync(true, consent),
        () => s.setAngleSnapping(true, consent),
        () => s.setSleepTimeout(2, consent)
      ])
        await assert.rejects(run(), { code: 'unavailable' });
      assert.equal(d.sends.length, sends);
      assert.equal(d.writes().length, 0);
      assert.equal(d.opened, true);
      // This fix gates only the newly introduced controls; existing native DPI
      // admission remains unchanged and still verifies its separate readback.
      assert.equal((await s.setDpi(1200, consent)).dpi.current, 1200);
      assert.deepEqual(
        d.writes().map(q => q[3]),
        [12]
      );
    } finally {
      await s.disconnect();
    }
  });
test('both explicitly mapped VGN CID families retain advanced controls', async () => {
  for (const cid of [109, 118]) {
    const { d, s, state } = await connected({ cid, mid: 28 });
    try {
      assert.deepEqual(state.liftOffDistance.options, [1, 2]);
      assert.equal(state.motionSync.current, false);
      assert.equal(state.angleSnapping.current, false);
      assert.equal(state.sleepTimeout.current, 1);
      assert.equal((await s.setMotionSync(true, consent)).motionSync.current, true);
      assert.deepEqual(
        d.writes().map(q => q[3]),
        [171]
      );
    } finally {
      await s.disconnect();
    }
  }
});

test('VGN fb57 CID 109 source debounce and ripple write only their checksum pairs', async () => {
  const { d, s, state } = await connected({ productId: 0xfb57, cid: 109, transport: 2 });
  try {
    assert.deepEqual(state.debounce.values, [0, 1, 2, 4, 8, 10, 15, 20]);
    assert.equal(state.settingGroups[0].id, 'rippleControl');
    for (const value of [0, 1, 2, 4, 8, 10, 15, 20]) {
      const expected = d.memory.slice();
      expected.set(scalar(value), 169);
      const result = await s.setDebounce(value, consent);
      assert.equal(result.debounce.current, value);
      assert.deepEqual(d.memory, expected);
      assert.deepEqual(d.writes().at(-1).slice(0, 7), [7, 0, 0, 169, 2, ...scalar(value)]);
    }
    for (const enabled of [1, 0]) {
      const expected = d.memory.slice();
      expected.set(scalar(enabled), 177);
      const result = await s.setSettingGroup('rippleControl', { enabled }, consent);
      assert.equal(result.settingGroups[0].fields[0].current, enabled);
      assert.deepEqual(d.memory, expected);
      assert.deepEqual(d.writes().at(-1).slice(0, 7), [7, 0, 0, 177, 2, ...scalar(enabled)]);
    }
    const count = d.writes().length;
    await s.setSettingGroup('rippleControl', { enabled: 0 }, consent);
    await s.setDebounce(20, consent);
    assert.equal(d.writes().length, count);
    const sends = d.sends.length;
    for (const value of [3, 5, 9, 11, 21, -1, 1.5, NaN, '10'])
      await assert.rejects(s.setDebounce(value, consent));
    for (const values of [
      { enabled: 2 },
      { enabled: -1 },
      { enabled: true },
      { enabled: '1' },
      { enabled: NaN },
      { enabled: 0, extra: 1 },
      {},
      null
    ])
      await assert.rejects(s.setSettingGroup('rippleControl', values, consent));
    await assert.rejects(s.setSettingGroup('other', { enabled: 1 }, consent));
    await assert.rejects(s.setSettingGroup('rippleControl', { enabled: 1 }));
    await assert.rejects(s.setDebounce(10));
    assert.equal(d.sends.length, sends);
  } finally {
    await s.disconnect();
  }
});
test('VGN unknown ripple and debounce are independently hidden and preserved', async () => {
  const d = new Mouse();
  d.memory.set(scalar(2), 177);
  d.memory.set(scalar(3), 169);
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.settingGroups, undefined);
    assert.equal(state.debounce, undefined);
    const count = d.sends.length;
    await assert.rejects(s.setSettingGroup('rippleControl', { enabled: 1 }, consent));
    await assert.rejects(s.setDebounce(10, consent));
    assert.equal(d.sends.length, count);
    await s.setMotionSync(true, consent);
    assert.deepEqual([...d.memory.slice(169, 171)], scalar(3));
    assert.deepEqual([...d.memory.slice(177, 179)], scalar(2));
  } finally {
    await s.disconnect();
  }
});
test('ATK ripple writes its official full function row while preserving all other bytes', async () => {
  const { d, s, state } = await connected(atkOptions);
  try {
    assert.equal(state.settingGroups.find(group => group.id === 'rippleControl').fields[0].current, 0);
    const expected = d.memory.slice();
    expected.set(scalar(1), 177);
    await s.setSettingGroup('rippleControl', { enabled: 1 }, consent);
    assert.deepEqual(d.memory, expected);
    assert.deepEqual(
      d.writes().map(q => [q[3], q[4]]),
      [[169, 10]]
    );
    await s.setDebounce(4, consent);
    assert.deepEqual([...d.memory.slice(177, 179)], scalar(1));
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['stale', 'ignored', 'unrelated', 'identity', 'queued'])
  test(`VGN ripple ${fault} rejects unverified changes`, async () => {
    const { d, s } = await connected();
    try {
      let published = 0;
      s.addEventListener('statechange', () => published++);
      if (fault === 'stale') d.memory.set(scalar(1), 177);
      if (fault === 'ignored') d.ignoreWrite = true;
      if (fault === 'unrelated') d.afterWrite = () => d.memory.set(scalar(1), 175);
      if (fault === 'identity') d.afterWrite = () => (d.mid = 27);
      const run = () => s.setSettingGroup('rippleControl', { enabled: 1 }, consent);
      if (fault === 'queued') {
        const result = await Promise.allSettled([run(), s.setMotionSync(true, consent)]);
        assert.deepEqual(
          result.map(x => x.status),
          ['fulfilled', 'rejected']
        );
        assert.equal(published, 1);
        assert.equal(d.writes().length, 1);
      } else {
        await assert.rejects(run());
        assert.equal(published, 0);
        assert.equal(d.writes().length, fault === 'stale' ? 0 : 1);
      }
    } finally {
      await s.disconnect();
    }
  });

for (const [options, modes] of [
  [atkOptions, [0, 1]],
  [{ vendorId: 0x373b, productId: 0x11dd, cid: 1, mid: 6 }, [0, 1, 2]]
])
  test(`ATK CID ${options.cid} sensor modes write only the preserved performance row`, async () => {
    const d = new Mouse();
    Object.assign(d, options);
    d.memory.set(scalar(0), 185);
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.deepEqual(state.settingGroups.find(g => g.id === 'sensorMode').fields[0].options, modes);
      for (const mode of [...modes.slice(1), 0]) {
        const expected = d.memory.slice();
        expected.set(scalar(mode), 185);
        const next = await s.setSettingGroup('sensorMode', { mode }, consent);
        assert.deepEqual(d.memory, expected);
        assert.equal(next.settingGroups.find(g => g.id === 'sensorMode').fields[0].current, mode);
        assert.equal(next.sleepTimeout.current, 1);
        assert.deepEqual(d.writes().at(-1).slice(0, 11), [7, 0, 0, 181, 6, 1, 84, 6, 79, ...scalar(mode)]);
        assert.ok(
          d.sends
            .slice(d.sends.findLastIndex(q => q[0] === 7) + 1)
            .some(q => q[0] === 8 && q[3] === 181 && q[4] === 6)
        );
      }
      const writes = d.writes().length;
      await s.setSettingGroup('sensorMode', { mode: 0 }, consent);
      assert.equal(d.writes().length, writes);
      const count = d.sends.length;
      for (const values of [
        { mode: -1 },
        { mode: 3 },
        { mode: 1.1 },
        { mode: true },
        { mode: '1' },
        { mode: NaN },
        { mode: 0, extra: 1 },
        [],
        null,
        {}
      ])
        await assert.rejects(s.setSettingGroup('sensorMode', values, consent));
      if (options.cid !== 1) await assert.rejects(s.setSettingGroup('sensorMode', { mode: 2 }, consent));
      await assert.rejects(s.setSettingGroup('sensorMode', { mode: 1 }));
      assert.equal(d.sends.length, count);
    } finally {
      await s.disconnect();
    }
  });

test('ATK performance mode preserves checksum-valid uninterpreted sleep fields', async () => {
  const d = new Mouse();
  Object.assign(d, atkOptions);
  d.memory.set(scalar(7), 181);
  d.memory.set(scalar(45), 183);
  d.memory.set(scalar(0), 185);
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.sleepTimeout, undefined);
    const expected = d.memory.slice();
    expected.set(scalar(1), 185);
    await s.setSettingGroup('sensorMode', { mode: 1 }, consent);
    assert.deepEqual(d.memory, expected);
  } finally {
    await s.disconnect();
  }
});

test('ATK unknown performance mode and ripple values remain independently hidden and preserved', async () => {
  for (const mode of [2, 3, 255]) {
    const d = new Mouse();
    Object.assign(d, atkOptions);
    d.memory.set(scalar(mode), 185);
    d.memory.set(scalar(2), 177);
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.settingGroups, undefined);
      const count = d.sends.length;
      await assert.rejects(s.setSettingGroup('sensorMode', { mode: 0 }, consent));
      await assert.rejects(s.setSettingGroup('rippleControl', { enabled: 1 }, consent));
      assert.equal(d.sends.length, count);
      await s.setSleepTimeout(2, consent);
      assert.deepEqual([...d.memory.slice(185, 187)], scalar(mode));
      assert.deepEqual([...d.memory.slice(177, 179)], scalar(2));
    } finally {
      await s.disconnect();
    }
  }
});

test('VGN never inherits ATK performance-row setting group', async () => {
  const { d, s, state } = await connected();
  try {
    assert.equal(
      state.settingGroups.some(g => g.id === 'sensorMode'),
      false
    );
    const count = d.sends.length;
    await assert.rejects(s.setSettingGroup('sensorMode', { mode: 1 }, consent));
    assert.equal(d.sends.length, count);
    assert.equal(
      d.sends.some(q => q[3] === 181),
      false
    );
  } finally {
    await s.disconnect();
  }
});

for (const fault of ['stale', 'ignored', 'unrelated', 'identity', 'queued', 'profile'])
  test(`ATK sensorMode ${fault} rejects unverified changes`, async () => {
    const d = new Mouse();
    Object.assign(d, atkOptions);
    d.memory.set(scalar(0), 185);
    const s = sessionFor(d);
    try {
      await s.connect();
      let published = 0;
      s.addEventListener('statechange', () => published++);
      const run = () => s.setSettingGroup('sensorMode', { mode: 1 }, consent);
      if (fault === 'stale') d.memory.set(scalar(4), 183);
      if (fault === 'identity') d.mid = 2;
      if (fault === 'profile') d.profile = 2;
      if (fault === 'ignored') d.ignoreWrite = true;
      if (fault === 'unrelated') d.afterWrite = () => d.memory.set(scalar(5), 169);
      if (fault === 'queued') {
        const results = await Promise.allSettled([run(), s.setMotionSync(true, consent)]);
        assert.equal(results[0].status, 'fulfilled');
        assert.equal(results[1].status, 'rejected');
        assert.equal(d.writes().length, 1);
        assert.equal(published, 1);
        return;
      }
      await assert.rejects(run());
      assert.equal(published, 0);
      assert.equal(d.writes().length, ['stale', 'identity', 'profile'].includes(fault) ? 0 : 1);
    } finally {
      await s.disconnect();
    }
  });

test('EEPROM button, shortcut and macro vectors keep their separate native byte layouts', () => {
  assert.deepEqual([...advanced.eepromButtonRecord(1, 1)], [1, 1, 0, 83]);
  assert.deepEqual(
    [...advanced.encodeEepromMacroBinding(4, { slot: 4, mode: 'hold', repeat: 1 }, 'vgn')],
    [6, 3, 254, 78]
  );
  assert.deepEqual(
    [...advanced.encodeEepromMacroBinding(4, { slot: 12, mode: 'toggle', repeat: 1 }, 'atk')],
    [6, 11, 253, 71]
  );
  assert.throws(() => advanced.encodeEepromMacroBinding(4, { slot: 2, mode: 'repeat', repeat: 1 }, 'vgn'));
  for (const family of ['atk', 'vgn'])
    assert.deepEqual(advanced.encodeEepromMacroEvents(macroEvents, family), macroVector);
  const shortcut = advanced.encodeEepromShortcut({ usage: 6, modifiers: 3 });
  assert.deepEqual(
    [...shortcut.slice(0, 19)],
    [6, 128, 1, 0, 128, 2, 0, 129, 6, 0, 65, 6, 0, 64, 2, 0, 64, 1, 0]
  );
  assert.equal(shortcut.reduce((a, b) => a + b, 0) & 255, 85);
  assert.deepEqual(advanced.decodeEepromShortcut(shortcut), { usage: 6, modifiers: 3 });
  for (const [fn, args] of [
    [codec.encodeEepromButtonWrite, [7, Uint8Array.of(1, 1, 0, 83)]],
    [codec.encodeEepromShortcutWrite, [1, 19, new Uint8Array(2)]],
    [codec.encodeEepromMacroWrite, [7, 0, new Uint8Array(10), 'vgn']],
    [codec.encodeEepromMacroWrite, [1, 380, new Uint8Array(5), 'atk']]
  ])
    assert.throws(() => fn(...args));
});
test('EEPROM macro capacity counts native events and rejects unsupported timing instead of guessing bytes', () => {
  const store = advanced.eepromMacroCapabilities(
    [new Uint8Array(32)],
    Uint8Array.from([1, 1, 0, 83, 1, 2, 0, 82, 1, 4, 0, 80, 1, 8, 0, 76, 1, 16, 0, 68, 2, 1, 0, 82]),
    'atk'
  );
  const seventy = Array.from({ length: 70 }, () => [
    { type: 'key', usage: 4, pressed: true },
    { type: 'delay', milliseconds: 1 }
  ]).flat();
  assert.equal(macroDraftByteLength(store, seventy), 350);
  assert.equal(macroDraftByteLength(store, [...seventy, ...macroEvents]), null);
  assert.equal(macroDraftByteLength(store, macroEvents), 10);
  assert.equal(
    macroDraftByteLength(store, [
      { type: 'wheel', delta: -1 },
      { type: 'delay', milliseconds: 20 }
    ]),
    10
  );
  for (const events of [
    [{ type: 'key', usage: 4, pressed: true }],
    [{ type: 'delay', milliseconds: 1 }],
    [
      { type: 'key', usage: 4, pressed: true },
      { type: 'delay', milliseconds: 0 }
    ],
    [
      { type: 'mouse', buttons: 0 },
      { type: 'delay', milliseconds: 1 }
    ]
  ])
    assert.equal(macroDraftByteLength(store, events), null);
  assert.throws(() =>
    advanced.encodeEepromMacroEvents(
      [
        { type: 'wheel', delta: 1 },
        { type: 'delay', milliseconds: 1 }
      ],
      'vgn'
    )
  );
  const d = new Mouse();
  putMacro(d);
  const raw = d.memory.slice(768, 811);
  assert.deepEqual(advanced.decodeEepromMacro(raw, 'atk'), macroEvents);
  raw[35] ^= 1;
  assert.equal(advanced.decodeEepromMacro(raw, 'atk'), undefined);
});
for (const family of ['atk', 'vgn'])
  test(`${family} reads explicit buttons/macros without SET and preserves the sole primary click`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    putMacro(d);
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(d.writes().length, 0);
      assert.equal(state.buttonActions.buttons[0].current, 'mouse.left');
      assert.deepEqual(state.buttonActions.buttons[0].options, ['mouse.left']);
      assert.equal(state.macros.slots.length, family === 'atk' ? 12 : 6);
      assert.deepEqual(state.macros.slots[0].events, macroEvents);
      const count = d.sends.length;
      await assert.rejects(s.setButtonAction(1, 'mouse.right', consent));
      await assert.rejects(s.setKeyboardBinding(1, { usage: 4, modifiers: 0 }, consent));
      assert.equal(d.sends.length, count);
      const before = d.memory.slice(),
        next = await s.setButtonAction(4, 'mouse.forward', consent);
      before.set([1, 16, 0, 68], 108);
      assert.deepEqual(d.memory, before);
      assert.equal(next.buttonActions.buttons[3].current, 'mouse.forward');
      assert.equal(d.writes().length, 1);
    } finally {
      await s.disconnect();
    }
  });
for (const family of ['atk', 'vgn'])
  test(`${family} replaces keyboard shortcut in bounded chunks with independent readback`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    const s = sessionFor(d);
    try {
      await s.connect();
      const before = d.memory.slice(),
        state = await s.setKeyboardBinding(4, { usage: 6, modifiers: 3 }, consent);
      before.set([5, 0, 0, 80], 108);
      before.set(advanced.encodeEepromShortcut({ usage: 6, modifiers: 3 }), 352);
      assert.deepEqual(d.memory, before);
      assert.deepEqual(state.buttonActions.buttons[3].keyboard, { usage: 6, modifiers: 3 });
      assert.equal(d.writes().length, 4);
      assert.deepEqual(d.writes()[0].slice(5, 9), [0, 0, 0, 85]);
    } finally {
      await s.disconnect();
    }
  });
for (const family of ['atk', 'vgn'])
  test(`${family} saves an empty macro and binds only a supported slot`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    const s = sessionFor(d);
    try {
      await s.connect();
      const before = d.memory.slice();
      let state = await s.setMacro(2, macroEvents, consent);
      assert.deepEqual(state.macros.slots[1].events, macroEvents);
      assert.deepEqual(d.memory.slice(1183, 1195), macroVector);
      const changed = d.memory.slice();
      changed.set(before.slice(1152, 1536), 1152);
      assert.deepEqual(changed, before);
      const macroWrites = d.writes().filter(q => q[2] * 256 + q[3] >= 768);
      assert.equal(macroWrites.at(-1)[2] * 256 + macroWrites.at(-1)[3], 1183);
      assert.equal(macroWrites.at(-1)[4], 1);
      if (family === 'vgn') {
        const count = d.sends.length;
        await assert.rejects(s.setMacroBinding(4, { slot: 2, mode: 'repeat', repeat: 3 }, consent));
        assert.equal(d.sends.length, count);
      }
      const button = family === 'atk' ? 4 : 2;
      state = await s.setMacroBinding(button, { slot: 2, mode: 'repeat', repeat: 3 }, consent);
      assert.deepEqual(state.buttonActions.buttons[button - 1].macro, { slot: 2, mode: 'repeat', repeat: 3 });
    } finally {
      await s.disconnect();
    }
  });
for (const family of ['atk', 'vgn'])
  test(`${family} edits and deletes a referenced macro without leaving an active partial sequence`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    putMacro(d, 4);
    d.memory.set([6, 3, 254, 78], 108);
    const s = sessionFor(d);
    try {
      let state = await s.connect();
      assert.equal(state.macros.slots[3].references, 1);
      assert.equal(state.macros.slots[3].editable, true);
      const events = macroEvents.map(event => (event.type === 'key' ? { ...event, usage: 6 } : event)),
        before = d.memory.slice();
      state = await s.setMacro(4, events, consent);
      assert.deepEqual(state.macros.slots[3].events, events);
      assert.deepEqual([...d.memory.slice(108, 112)], [6, 3, 254, 78]);
      assert.deepEqual(d.writes()[0].slice(5, 9), [0, 0, 0, 85]);
      assert.deepEqual(d.writes().at(-1).slice(5, 9), [6, 3, 254, 78]);
      const restored = d.memory.slice();
      restored.set(before.slice(1920, 2304), 1920);
      assert.deepEqual(restored, before);
      state = await s.deleteMacro(4, consent);
      assert.equal(state.macros.slots[3].byteLength, 0);
      assert.deepEqual(state.macros.slots[3].events, []);
      assert.equal(state.buttonActions.buttons[3].current, 'mouse.disabled');
      assert.equal(state.macros.slots[3].references, 0);
      if (family === 'vgn')
        assert.equal(
          d.memory.slice(1920, 2304).every(byte => byte === 0),
          true
        );
    } finally {
      await s.disconnect();
    }
  });
test('unknown VGN internal identity does not gain button or macro capabilities', async () => {
  const { d, s, state } = await connected({ cid: 99, mid: 99 });
  try {
    assert.equal(state.buttonActions, undefined);
    assert.equal(state.macros, undefined);
    assert.equal(
      d.sends.some(q => q[0] === 8 && q[2] * 256 + q[3] >= 768),
      false
    );
  } finally {
    await s.disconnect();
  }
});
test('unknown macro event/checksum stays opaque and cannot be replaced', async () => {
  const d = new Mouse();
  putMacro(d);
  d.memory[803] ^= 1;
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.macros.slots[0].events, undefined);
    assert.equal(state.macros.slots[0].editable, false);
    const count = d.sends.length;
    await assert.rejects(s.setMacro(1, macroEvents, consent));
    assert.equal(d.sends.length, count);
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['macro drift', 'shortcut drift', 'button drift'])
  test(`${fault} between display and click prevents a button SET`, async () => {
    const d = new Mouse();
    putMacro(d);
    const s = sessionFor(d);
    try {
      await s.connect();
      d.memory[fault === 'macro drift' ? 803 : fault === 'shortcut drift' ? 270 : 111] ^= 1;
      await assert.rejects(s.setButtonAction(4, 'mouse.forward', consent), /chang/i);
      assert.equal(d.writes().length, 0);
    } finally {
      await s.disconnect();
    }
  });
for (const fault of ['identity', 'unrelated', 'ignored', 'cancel'])
  test(`macro ${fault} failure stops later chunks and never reports success`, async () => {
    const d = new Mouse();
    putMacro(d, 4);
    d.memory.set([6, 3, 254, 78], 108);
    const s = sessionFor(d);
    let published = 0;
    try {
      await s.connect();
      s.addEventListener('statechange', () => published++);
      let first = true;
      d.afterWrite = () => {
        if (!first) return;
        first = false;
        if (fault === 'identity') d.mid = 29;
        else if (fault === 'unrelated') d.memory.set([4, 81], 169);
        else if (fault === 'cancel') s.cancel();
      };
      if (fault === 'ignored') d.ignoreWrite = true;
      await assert.rejects(
        s.setMacro(
          4,
          macroEvents.map(event => (event.type === 'key' ? { ...event, usage: 6 } : event)),
          consent
        )
      );
      assert.equal(published, 0);
      assert.equal(d.writes().length, 1);
      const count = d.sends.length;
      await assert.rejects(s.setButtonAction(4, 'mouse.forward', consent));
      assert.equal(d.sends.length, count);
    } finally {
      await s.disconnect();
    }
  });
test('queued advanced edits cannot reuse a new state after their displayed baseline changes', async () => {
  const { d, s } = await connected();
  try {
    const results = await Promise.allSettled([
      s.setButtonAction(4, 'mouse.forward', consent),
      s.setMacro(2, macroEvents, consent)
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});

for (const family of ['atk', 'vgn'])
  test(`${family} unknown function types lock macro storage until explicitly remapped`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    putMacro(d, 4);
    d.memory.set([255, 0, 0, 86], 108);
    const s = sessionFor(d);
    try {
      let state = await s.connect();
      assert.ok(state.macros.slots.every(slot => !slot.editable));
      const count = d.sends.length;
      await assert.rejects(s.setMacro(4, macroEvents, consent));
      await assert.rejects(s.deleteMacro(4, consent));
      assert.equal(d.sends.length, count);
      state = await s.setButtonAction(4, 'mouse.back', consent);
      assert.equal(state.buttonActions.buttons[3].current, 'mouse.back');
      assert.equal(state.macros.slots[3].editable, true);
    } finally {
      await s.disconnect();
    }
  });

for (const family of ['atk', 'vgn'])
  test(`${family} macro full-slot confirmation rejects tail corruption before restoring bindings`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    putMacro(d, 4);
    d.memory.set([6, 3, 254, 78], 108);
    const address = 1920;
    d.memory[address + 383] = 0xa6;
    const s = sessionFor(d);
    let published = 0;
    try {
      await s.connect();
      s.addEventListener('statechange', () => published++);
      let damaged = false;
      d.afterWrite = q => {
        const at = q[2] * 256 + q[3];
        if (!damaged && at >= address && at < address + 384) {
          damaged = true;
          d.memory[address + 383] ^= 1;
        }
      };
      await assert.rejects(
        s.setMacro(
          4,
          macroEvents.map(event => (event.type === 'key' ? { ...event, usage: 6 } : event)),
          consent
        ),
        /slot|macro|changed/i
      );
      assert.equal(damaged, true);
      assert.equal(published, 0);
      assert.deepEqual([...d.memory.slice(108, 112)], [0, 0, 0, 85]);
      assert.equal(
        d.writes().some(q => q[2] * 256 + q[3] === 108 && q[5] === 6),
        false
      );
    } finally {
      await s.disconnect();
    }
  });
for (const family of ['atk', 'vgn'])
  test(`${family} macro delete confirms preserved or cleared tail after later count commit`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    putMacro(d, 4);
    d.memory.fill(0xa6, 1963, 2304);
    d.memory.set([6, 3, 254, 78], 108);
    const s = sessionFor(d);
    let published = 0;
    try {
      await s.connect();
      s.addEventListener('statechange', () => published++);
      let damaged = false;
      d.afterWrite = q => {
        if (q[2] * 256 + q[3] === 1951 && q[5] === 0) {
          damaged = true;
          d.memory[2120] ^= 1;
        }
      };
      await assert.rejects(s.deleteMacro(4, consent), /slot|macro|changed/i);
      assert.equal(damaged, true);
      assert.equal(published, 0);
      assert.deepEqual([...d.memory.slice(108, 112)], [0, 0, 0, 85]);
    } finally {
      await s.disconnect();
    }
  });
test('ATK twelve full macro slots record bounded transaction I/O', async t => {
  const d = new Mouse();
  Object.assign(d, atkOptions);
  for (let slot = 0; slot < 12; slot++) {
    const at = 768 + slot * 384,
      raw = new Uint8Array(384);
    raw.fill(255, 0, 31);
    raw.set([2, 77, 49]);
    raw[31] = 70;
    for (let i = 0; i < 70; i++) raw.set([129, 4, 0, 0, 1], 32 + i * 5);
    raw[382] = (85 - raw.slice(31, 382).reduce((sum, byte) => sum + byte, 0)) & 255;
    raw[383] = 0xa6;
    d.memory.set(raw, at);
  }
  const s = sessionFor(d);
  try {
    await s.connect();
    const start = d.sends.length;
    const events = Array.from({ length: 70 }, () => [
      { type: 'key', usage: 5, pressed: true },
      { type: 'delay', milliseconds: 1 }
    ]).flat();
    const result = await s.setMacro(1, events, consent);
    assert.deepEqual(result.macros.slots[0].events, events);
    const io = d.sends.slice(start),
      gets = io.filter(q => q[0] === 8);
    t.diagnostic(
      JSON.stringify({
        kind: 'atk-full-macro-io',
        slots: 12,
        nativeRecordsPerSlot: 70,
        GET: gets.length,
        macroGET: gets.filter(q => q[2] * 256 + q[3] >= 768).length,
        SET: io.filter(q => q[0] === 7).length,
        total: io.length
      })
    );
    assert.ok(gets.length < 8000, 'macro blocks must not rescan all slots');
    const between = io.slice(
      io.findIndex(q => q[0] === 7) + 1,
      io.findLastIndex(q => q[0] === 7)
    );
    assert.ok(
      between.every(q => q[0] !== 8 || q[2] * 256 + q[3] < 1152),
      'other macro slots are not scanned between data writes'
    );
    assert.equal(d.memory[1151], 0xa6);
  } finally {
    await s.disconnect();
  }
});

for (const family of ['atk', 'vgn'])
  for (const fault of ['profile', 'references'])
    test(`${family} macro narrowed block guard stops ${fault} drift after the first packet`, async () => {
      const d = new Mouse();
      if (family === 'atk') Object.assign(d, atkOptions);
      putMacro(d, 4);
      d.memory.set([6, 3, 254, 78], 108);
      const s = sessionFor(d);
      let published = 0;
      try {
        await s.connect();
        s.addEventListener('statechange', () => published++);
        d.afterWrite = () => {
          if (fault === 'profile') d.profile++;
          else d.memory.set([6, 4, 1, 74], 112);
        };
        await assert.rejects(
          s.setMacro(
            4,
            macroEvents.map(event => (event.type === 'key' ? { ...event, usage: 6 } : event)),
            consent
          ),
          /changed/i
        );
        assert.equal(d.writes().length, 1);
        assert.equal(published, 0);
        assert.deepEqual([...d.memory.slice(108, 112)], [0, 0, 0, 85]);
      } finally {
        await s.disconnect();
      }
    });
for (const family of ['atk', 'vgn'])
  test(`${family} final full-slot read is followed by a fresh reference check`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    putMacro(d, 4);
    d.memory.set([6, 3, 254, 78], 108);
    const s = sessionFor(d);
    let published = 0,
      changed = false;
    try {
      await s.connect();
      s.addEventListener('statechange', () => published++);
      d.onSend = q => {
        if (
          !changed &&
          q[0] === 8 &&
          q[2] * 256 + q[3] === 2300 &&
          q[4] === 4 &&
          d.writes().some(w => w[2] * 256 + w[3] === 108 && w[5] === 6)
        ) {
          changed = true;
          d.memory.set([0, 0, 0, 85], 108);
        }
      };
      await assert.rejects(
        s.setMacro(
          4,
          macroEvents.map(event => (event.type === 'key' ? { ...event, usage: 6 } : event)),
          consent
        ),
        /changed/i
      );
      assert.equal(changed, true);
      assert.equal(published, 0);
    } finally {
      await s.disconnect();
    }
  });

for (const family of ['atk', 'vgn'])
  test(`${family} another macro changing during a data write blocks reference restoration`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    putMacro(d, 1);
    putMacro(d, 4);
    d.memory.set([6, 3, 254, 78], 108);
    const s = sessionFor(d);
    let published = 0,
      changed = false;
    try {
      await s.connect();
      s.addEventListener('statechange', () => published++);
      d.afterWrite = q => {
        const at = q[2] * 256 + q[3];
        if (!changed && at >= 1920 && at < 2304) {
          changed = true;
          d.memory[770] = 50;
        }
      };
      await assert.rejects(
        s.setMacro(
          4,
          macroEvents.map(event => (event.type === 'key' ? { ...event, usage: 6 } : event)),
          consent
        ),
        /changed/i
      );
      assert.equal(changed, true);
      assert.equal(published, 0);
      assert.deepEqual([...d.memory.slice(108, 112)], [0, 0, 0, 85]);
      assert.equal(
        d.writes().some(q => q[2] * 256 + q[3] === 108 && q[5] === 6),
        false
      );
    } finally {
      await s.disconnect();
    }
  });
test('ATK rechecks the whole slot before restoring each of multiple references', async () => {
  const d = new Mouse();
  Object.assign(d, atkOptions);
  putMacro(d, 4);
  d.memory.set([6, 3, 254, 78, 6, 3, 254, 78], 108);
  const s = sessionFor(d);
  let published = 0,
    changed = false;
  try {
    await s.connect();
    s.addEventListener('statechange', () => published++);
    d.afterWrite = q => {
      if (q[2] * 256 + q[3] === 108 && q[5] === 6) {
        changed = true;
        d.memory[2303] ^= 1;
      }
    };
    await assert.rejects(
      s.setMacro(
        4,
        macroEvents.map(event => (event.type === 'key' ? { ...event, usage: 6 } : event)),
        consent
      ),
      /slot/i
    );
    assert.equal(changed, true);
    assert.equal(published, 0);
    assert.deepEqual([...d.memory.slice(112, 116)], [0, 0, 0, 85]);
    assert.equal(
      d.writes().some(q => q[2] * 256 + q[3] === 112 && q[5] === 6),
      false
    );
  } finally {
    await s.disconnect();
  }
});
for (const family of ['atk', 'vgn'])
  test(`${family} seventy-record macro still verifies the final slot byte`, async () => {
    const d = new Mouse();
    if (family === 'atk') Object.assign(d, atkOptions);
    putMacro(d, 4);
    const raw = new Uint8Array(352);
    raw[0] = 70;
    for (let i = 0; i < 70; i++) raw.set([129, 4, 0, 0, 1], 1 + i * 5);
    raw[351] = (85 - raw.slice(0, 351).reduce((sum, byte) => sum + byte, 0)) & 255;
    d.memory.set(raw, 1951);
    d.memory[2303] = 0xa6;
    d.memory.set([6, 3, 254, 78], 108);
    const s = sessionFor(d);
    let changed = false;
    try {
      await s.connect();
      d.afterWrite = q => {
        const at = q[2] * 256 + q[3];
        if (!changed && at >= 1920 && at < 2304) {
          changed = true;
          d.memory[2303] ^= 1;
        }
      };
      const events = Array.from({ length: 70 }, () => [
        { type: 'key', usage: 6, pressed: true },
        { type: 'delay', milliseconds: 1 }
      ]).flat();
      await assert.rejects(s.setMacro(4, events, consent), /slot/i);
      assert.equal(changed, true);
      assert.equal(
        d.writes().some(q => q[2] * 256 + q[3] === 108 && q[5] === 6),
        false
      );
    } finally {
      await s.disconnect();
    }
  });

// eeprom16-value-audit proved all five strict rejections are this project's own:
// each is a value check, none moves a later field, and both vendors keep reading.
// One unreadable value must therefore cost the writes, not the whole device.
const mark = (d, offset, value) => {
  d.memory.set([value, (85 - value) & 255], offset);
};
const modeBit = (d, stage) => {
  const at = 12 + stage * 4;
  d.memory.set([d.memory[at], d.memory[at + 1], 2, (85 - d.memory[at] - d.memory[at + 1] - 2) & 255], at);
};

test('an unknown polling code leaves DPI readable and only withholds the rate', async () => {
  const { d, s, state } = await connected({});
  await s.disconnect();
  mark(d, 0, 9); // code 9 is absent from the reviewed table
  const bad = new Mouse();
  mark(bad, 0, 9);
  const session = sessionFor(bad);
  const degraded = await session.connect();
  assert.equal(degraded.dpi.current, 800, 'DPI must survive an unreadable rate');
  assert.equal(degraded.pollingRate, undefined);
  assert.equal(degraded.writeMode, 'read-only');
  assert.ok((degraded.featureIssues ?? []).some(i => i.feature === 'polling-rate'));
  assert.equal(bad.writes().length, 0);
  await session.disconnect();
  assert.equal(state.writeMode, 'experimental-device');
});

test('an unreadable non-active stage keeps the device and drops only the stage table', async () => {
  const d = new Mouse();
  modeBit(d, 2); // third stage; active is stage 2
  const s = sessionFor(d);
  const state = await s.connect();
  assert.equal(state.dpi.current, 800, 'the active stage still decodes');
  assert.deepEqual(state.dpi.editableStages, []);
  assert.equal(state.writeMode, 'read-only');
  const issue = (state.featureIssues ?? []).find(i => i.feature === 'dpi');
  assert.ok(issue);
  assert.match(issue.message, /3/);
  assert.equal(d.writes().length, 0);
  await s.disconnect();
});

test('an unreadable active stage keeps identity but offers no DPI control', async () => {
  const d = new Mouse();
  modeBit(d, 1); // active stage
  const s = sessionFor(d);
  const state = await s.connect();
  assert.equal(state.dpi, undefined);
  assert.equal(state.writeMode, 'read-only');
  assert.ok((state.featureIssues ?? []).some(i => i.feature === 'dpi'));
  assert.equal(d.writes().length, 0);
  await s.disconnect();
});

test('a stage count that cannot index the table is reported unusable, never trusted', async () => {
  const d = new Mouse();
  mark(d, 2, 9); // count 9 exceeds the eight-stage table
  const s = sessionFor(d);
  const state = await s.connect();
  assert.equal(state.writeMode, 'read-only');
  assert.equal(state.dpi, undefined, 'a bad count must not reach a consumer as a stage index');
  assert.ok((state.featureIssues ?? []).some(i => i.feature === 'dpi'));
  assert.equal(d.writes().length, 0);
  await s.disconnect();
});
