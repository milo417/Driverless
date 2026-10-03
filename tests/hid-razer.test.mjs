import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/razer-codec.ts');
const currentDpiCodec = await vite.ssrLoadModule('/lib/protocols/razer-current-dpi.ts');
const capturedDeathAdderReadback = JSON.parse(
  await readFile(new URL('./fixtures/razer-deathadder-v3-pro-readback.json', import.meta.url), 'utf8')
);
const capturedBasiliskWire = JSON.parse(
  await readFile(new URL('./fixtures/razer-basilisk-v3-captured-wire.json', import.meta.url), 'utf8')
);
const { matchRazerAdapter, createRazerSession } = await vite.ssrLoadModule('/lib/protocols/razer-session.ts');
const { RAZER_CANDIDATES, getRazerCandidate } = await vite.ssrLoadModule(
  '/lib/protocols/razer-candidates.ts'
);
const { getRazerFeatureAccess, getRazerAccessErrorMessage } = await vite.ssrLoadModule(
  '/lib/protocols/razer-access.ts'
);
const channel = () => ({
  usagePage: 12,
  usage: 1,
  inputReports: [],
  outputReports: [],
  children: [],
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90, usages: [0xff000002] }] }]
});
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const dpiTable = (
  entries = [
    [400, 800],
    [50000, 12345]
  ],
  active = 2
) => {
  const bytes = new Uint8Array(80);
  bytes.set([1, active, entries.length]);
  const view = new DataView(bytes.buffer);
  entries.forEach(([x, y], i) => {
    const offset = 3 + i * 7;
    bytes[offset] = i + 1;
    view.setUint16(offset + 1, x);
    view.setUint16(offset + 3, y);
  });
  return bytes;
};
const reply = (query, payload, status = 2) => {
  const frame = Uint8Array.from(query);
  frame[0] = status;
  frame.fill(0, 8, 88);
  frame.set(payload, 8);
  frame[88] = codec.razerChecksum(frame);
  return new DataView(frame.buffer);
};
const recalculate = view => {
  view.setUint8(88, codec.razerChecksum(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)));
  return view;
};

class Mouse extends EventTarget {
  vendorId = 0x1532;
  productId = 0x00e5;
  productName = 'Synthetic Viper V4 Pro';
  collections = [channel()];
  table = dpiTable();
  rate = 8;
  sleepSeconds = 300;
  criticalLevel = 77;
  indicators = [2, 1, 3];
  mouseFirmware = [0, 0, 18, 9, ...Array(76).fill(0)];
  rotationState = 0;
  rotationRawAngle = 0;
  sensorState = 1;
  liftMode = 1;
  liftHeight = 1;
  configuration = [0, 4, 9, 8, 7, 6, 5, 4, 3, 2];
  opened = false;
  opens = 0;
  closes = 0;
  sends = [];
  reads = 0;
  async open() {
    this.opens++;
    if (this.onOpen) return this.onOpen();
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  async sendFeatureReport(id, bytes) {
    assert.equal(id, 0);
    assert.equal(bytes.length, 90);
    assert.equal(this.opened, true);
    this.sends.push(Uint8Array.from(bytes));
    if (this.onSend) return this.onSend(bytes);
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0);
    this.reads++;
    const q = this.sends.at(-1);
    if (this.onRead) return this.onRead(q);
    return this.respond(q);
  }
  respond(q) {
    const key = `${q[6]}:${q[7]}`;
    if (key === '0:135') return reply(q, this.mouseFirmware);
    if (key === '11:148') return reply(q, [1, this.rotationState, this.rotationRawAngle]);
    if (key === '11:20') {
      this.rotationState = q[9];
      this.rotationRawAngle = q[10];
      return reply(q, [1, this.rotationState, this.rotationRawAngle]);
    }
    if (q[6] === 11) {
      assert.equal(q[8], 0);
      assert.equal(q[9], 4);
      if (q[7] === 11) {
        assert.equal(q[5], 4);
        assert.equal(q[10], 1);
        this.liftHeight = q[11];
        return reply(q, q.slice(8, 12));
      }
      const values = {
        131: [0, 4, this.sensorState],
        139: [0, 4, this.liftMode, this.liftHeight],
        133: this.configuration
      };
      assert.ok(values[q[7]], 'Unsupported calibration opcode');
      return reply(q, values[q[7]]);
    }
    if (key === '7:3') {
      this.sleepSeconds = (q[8] << 8) | q[9];
      return reply(q, [0, 0]);
    }
    if (key === '7:1') {
      this.criticalLevel = q[8];
      return reply(q, [0]);
    }
    if (key === '7:21') {
      assert.equal(this.productId, 0xe6);
      this.indicators = [...q.slice(8, 11)];
      return reply(q, [0, 0, 0]);
    }
    if (key === '7:131') return reply(q, [this.sleepSeconds >> 8, this.sleepSeconds & 255]);
    if (key === '7:129') return reply(q, [this.criticalLevel]);
    if (key === '7:149') {
      assert.equal(this.productId, 0xe6);
      return reply(q, this.indicators);
    }
    if (key === '4:6') {
      const count = q[10];
      const view = new DataView(q.buffer, q.byteOffset, q.byteLength);
      const entries = Array.from({ length: count }, (_, i) => [
        view.getUint16(12 + i * 7),
        view.getUint16(14 + i * 7)
      ]);
      this.table = dpiTable(entries, q[9]);
      return reply(q, q.slice(8, 8 + q[5]));
    }
    if (key === '0:64') {
      this.rate = q[9];
      return reply(q, q.slice(8, 10));
    }
    const payloads = {
      '4:134': this.table,
      '0:192': new Uint8Array([1, this.rate]),
      '7:128': new Uint8Array([0, 128]),
      '7:132': new Uint8Array([0, 1])
    };
    assert.ok(payloads[key], `Unexpected command ${key}`);
    return reply(q, payloads[key]);
  }
}
const calibrationReads = ['11:131', '11:139', '11:133', '11:131', '11:139', '11:133'];
const extraReads = (pid = 0xe5) =>
  Array(2)
    .fill(['0:135', '11:148', '7:131', '7:129', ...(pid === 0xe6 ? ['7:149'] : []), '0:135'])
    .flat();
const snapshotReads = (pid = 0xe5) => [
  '4:134',
  '0:192',
  '7:128',
  '7:132',
  ...calibrationReads,
  ...extraReads(pid),
  '4:134',
  '0:192'
];
const preflightReads = (pid = 0xe5) => [
  '4:134',
  '0:192',
  ...calibrationReads,
  ...extraReads(pid),
  '4:134',
  '0:192'
];
const session = (device, options = {}) => createRazerSession(device, { timeoutMs: 200, ...options });

test('read codec reproduces captured polling and DPI-stage headers with report ID excluded', () => {
  const polling = codec.encodeRazerRead({ operation: 'polling-rate', transaction: 30 });
  assert.equal(Buffer.from(polling).toString('hex'), '001e0000000200c00100'.padEnd(176, '0') + 'c300');
  const dpi = codec.encodeRazerRead({ operation: 'dpi-stages', transaction: 16 });
  assert.equal(Buffer.from(dpi).toString('hex'), '001000000050048601'.padEnd(176, '0') + 'd300');
  for (const q of [
    { operation: 'pair', transaction: 1 },
    { operation: 'firmware', transaction: 1 },
    { operation: 'battery', transaction: -1 },
    { operation: 'battery', transaction: 32 },
    { operation: 'battery', transaction: 1.2 }
  ])
    assert.throws(() => codec.encodeRazerRead(q));
});

test('captured Viper read table uses one-based indices and exact independent big-endian DPI', () => {
  const captured = Uint8Array.from(
    Buffer.from(
      '010105010320032000000203200320000003064006400000040c800c80000005190019000000'.padEnd(160, '0'),
      'hex'
    )
  );
  assert.deepEqual(codec.decodeRazerDpiStages(captured), {
    activeStage: 1,
    stages: [800, 800, 1600, 3200, 6400].map(x => ({ x, y: x }))
  });
  assert.deepEqual(codec.decodeRazerDpiStages(dpiTable()), {
    activeStage: 2,
    stages: [
      { x: 400, y: 800 },
      { x: 50000, y: 12345 }
    ]
  });
});

test('known 8 kHz polling encoding differs from earlier Razer protocols', () => {
  for (const [code, hz] of [
    [64, 125],
    [16, 500],
    [8, 1000],
    [4, 2000],
    [2, 4000],
    [1, 8000]
  ])
    assert.equal(codec.decodeRazerPolling(new Uint8Array([1, code])), hz);
  for (const values of [[0, 8], [1, 32], [1, 0], [1, 3], [1], [1, 8, 0]])
    assert.throws(() => codec.decodeRazerPolling(Uint8Array.from(values)));
  assert.equal(codec.decodeRazerBattery(new Uint8Array([0, 128])), 50);
  assert.equal(codec.decodeRazerBattery(new Uint8Array([0, 255])), 100);
  assert.equal(codec.decodeRazerCharging(new Uint8Array([0, 0])), false);
  for (const values of [[1, 2], [0], [0, 2], [0, 1, 0]])
    assert.throws(() => codec.decodeRazerCharging(Uint8Array.from(values)));
  assert.throws(() => codec.decodeRazerBattery(new Uint8Array([1, 2])));
});

test('table parser rejects malformed counts, stage indices, padding and invalid DPI', () => {
  for (const [offset, value] of [
    [0, 0],
    [1, 0],
    [1, 3],
    [2, 0],
    [2, 6],
    [3, 0],
    [4, 255],
    [8, 1],
    [79, 1]
  ]) {
    const p = dpiTable();
    p[offset] = value;
    assert.throws(() => codec.decodeRazerDpiStages(p));
  }
  assert.throws(() => codec.decodeRazerDpiStages(dpiTable([[0, 800]], 1)));
  assert.throws(() => codec.decodeRazerDpiStages(new Uint8Array(79)));
});

test('reply correlation checks transaction, header, CRC, exact report length and status', () => {
  const q = { operation: 'battery', transaction: 9 };
  const frame = codec.encodeRazerRead(q);
  assert.deepEqual(codec.decodeRazerReply(reply(frame, [0, 255]), q), {
    status: 'ready',
    payload: new Uint8Array([0, 255])
  });
  assert.equal(codec.decodeRazerReply(reply(frame, [0, 0], 1), q).status, 'busy');
  for (const [offset, value] of [
    [1, 10],
    [2, 1],
    [3, 1],
    [4, 1],
    [5, 80],
    [6, 0],
    [7, 132],
    [89, 1],
    [10, 1]
  ]) {
    const v = reply(frame, [0, 255]);
    v.setUint8(offset, value);
    recalculate(v);
    assert.throws(() => codec.decodeRazerReply(v, q));
  }
  for (const status of [0, 3, 4, 5, 255])
    assert.throws(() => codec.decodeRazerReply(reply(frame, [0, 0], status), q));
  const corrupt = reply(frame, [0, 255]);
  corrupt.setUint8(88, 0);
  assert.throws(() => codec.decodeRazerReply(corrupt, q), /checksum/);
  for (const n of [0, 89, 91])
    assert.throws(() => codec.decodeRazerReply(new DataView(new ArrayBuffer(n)), q));
});

test('known Razer identities require a valid configuration report or a sole Mouse GET candidate', () => {
  for (const [pid, connection] of [
    [0xe5, 'wired'],
    [0xe6, 'receiver']
  ]) {
    const m = new Mouse();
    m.productId = pid;
    assert.equal(matchRazerAdapter(m).connection, connection);
  }
  for (const mutate of [
    m => (m.vendorId = 0x046d),
    m => (m.productId = 0x00b3),
    m => (m.productId = 0x0095),
    m => m.collections.push(channel()),
    m => (m.collections[0].usagePage = 1),
    m => (m.collections[0].usagePage = 7),
    m => (m.collections[0].usagePage = 0xf1d0),
    m => (m.collections[0].usage = 2),
    m => (m.collections[0].featureReports[0].reportId = 1),
    m => (m.collections[0].featureReports[0].items[0].reportCount = 91),
    m => (m.collections[0].featureReports[0].items[0].reportSize = 16),
    m => (m.collections[0].featureReports[0].items = []),
    m => (m.collections[0].featureReports[0].items[0].reportCount = NaN),
    m => m.collections[0].children.push(m.collections[0])
  ]) {
    const m = new Mouse();
    mutate(m);
    assert.equal(matchRazerAdapter(m), null);
    assert.throws(() => session(m));
  }
  assert.equal(matchRazerAdapter(null), null);
});

test('Razer Feature access accepts split items and ignores mouse input metadata', () => {
  for (const [usagePage, usage] of [
    [12, 1],
    [1, 2],
    [0xff00, 2],
    [0xffff, 1]
  ]) {
    const mouse = new Mouse();
    Object.assign(mouse.collections[0], { usagePage, usage });
    mouse.collections[0].featureReports[0].items = [
      { reportSize: 8, reportCount: 40 },
      { reportSize: 8, reportCount: 50 }
    ];
    mouse.collections[0].inputReports = [{ reportId: 0, items: [{ reportSize: 8, reportCount: 8 }] }];
    mouse.collections[0].children = [
      {
        usagePage: 1,
        usage: 1,
        inputReports: [{ reportId: 0, items: [] }],
        outputReports: [],
        featureReports: [],
        children: []
      }
    ];
    assert.equal(getRazerFeatureAccess(mouse).mode, 'declared-feature');
    assert.ok(matchRazerAdapter(mouse));
    assert.equal(mouse.opens, 0);
    assert.equal(mouse.sends.length, 0);
  }
  const protectedChild = new Mouse();
  protectedChild.collections[0].children = [{ ...channel(), usagePage: 7 }];
  assert.equal(matchRazerAdapter(protectedChild), null);
});

test('macOS access guidance is actionable without claiming permission was granted', () => {
  const denied = new DOMException('Failed to open the device.', 'NotAllowedError');
  assert.match(getRazerAccessErrorMessage(denied, 'MacIntel'), /Privacy & Security → Input Monitoring/);
  assert.match(getRazerAccessErrorMessage(denied, 'MacIntel'), /fully quit and reopen/);
  assert.equal(getRazerAccessErrorMessage(denied, 'Win32'), denied.message);
  assert.equal(
    getRazerAccessErrorMessage(new Error('Razer reply checksum mismatch.'), 'MacIntel'),
    'Razer reply checksum mismatch.'
  );
});

test('session exposes captured values and editable settings only with confirmation', async () => {
  const m = new Mouse();
  const s = session(m);
  const state = await s.connect();
  assert.equal(m.opens, 1);
  assert.equal(m.sends.length, snapshotReads(m.productId).length);
  assert.equal(state.telemetry.dpiX, 50000);
  assert.equal(state.telemetry.dpiY, 12345);
  assert.equal(state.telemetry.pollingRateHz, 1000);
  assert.equal(state.telemetry.batteryPercent, 50);
  assert.equal(state.telemetry.charging, true);
  assert.equal(state.hardwareVerified, false);
  assert.equal(state.identityVerified, false);
  assert.equal(state.writeMode, 'experimental-device');
  for (const key of ['firmware', 'activeProfile']) assert.equal(Object.hasOwn(state.telemetry, key), false);
  assert.equal(state.dpi.max, 50000);
  assert.equal(state.pollingRate.options.length, 6);
  await assert.rejects(s.setDpi(1000), /confirmation/);
  await assert.rejects(s.setPollingRate(1000), /confirmation/);
  assert.equal(m.sends.length, snapshotReads(m.productId).length);
  state.telemetry.dpiStages[0].x = 1;
  assert.equal((await s.read()).telemetry.dpiStages[0].x, 400);
  await s.disconnect();
  assert.equal(m.closes, 1);
});

test('receiver busy replies are polled without resending or publishing partial values', async () => {
  const m = new Mouse();
  m.productId = 0xe6;
  let previous;
  m.onRead = q => {
    if (previous !== q) {
      previous = q;
      return reply(q, new Uint8Array(q[5]), 1);
    }
    return m.respond(q);
  };
  const s = session(m);
  const state = await s.connect();
  assert.equal(state.connection, 'receiver');
  assert.equal(m.sends.length, snapshotReads(m.productId).length);
  assert.equal(m.reads, snapshotReads(m.productId).length * 2);
  await s.disconnect();
});

test('persistent busy and receiver radio timeout fail closed', async () => {
  const busy = new Mouse();
  busy.onRead = q => reply(q, new Uint8Array(q[5]), 1);
  const a = session(busy);
  await assert.rejects(a.connect(), /stayed busy/);
  assert.equal(busy.sends.length, 1);
  assert.equal(busy.reads, 8);
  await a.disconnect();
  const off = new Mouse();
  off.productId = 0xe6;
  off.onRead = q => reply(q, new Uint8Array(q[5]), 4);
  const b = session(off);
  await assert.rejects(b.connect(), /receiver may still/);
  assert.equal(off.sends.length, 1);
  await b.disconnect();
});

test('DPI changes during a snapshot never publish inconsistent data', async () => {
  const m = new Mouse();
  let tables = 0;
  let events = 0;
  m.onRead = q => (q[6] === 4 && ++tables === 2 ? reply(q, dpiTable([[800, 800]], 1)) : m.respond(q));
  const s = session(m);
  s.addEventListener('statechange', () => events++);
  await assert.rejects(s.connect(), /changed during/);
  assert.equal(events, 0);
  await s.disconnect();
});

test('concurrent snapshots serialize complete query groups', async () => {
  const m = new Mouse();
  const s = session(m);
  await s.connect();
  await Promise.all([s.read(), s.read()]);
  assert.deepEqual(
    m.sends.map(q => `${q[6]}:${q[7]}`),
    Array(3).fill(snapshotReads()).flat()
  );
  assert.deepEqual(
    m.sends.map(q => q[1]),
    Array.from({ length: snapshotReads().length * 3 }, (_, i) => i % 32)
  );
  await s.disconnect();
});

test('cancelled in-flight replies cannot publish a state or continue device I/O', async () => {
  const m = new Mouse();
  let finish;
  m.onRead = q =>
    new Promise(resolve => {
      finish = () => resolve(m.respond(q));
    });
  const s = session(m);
  let events = 0;
  s.addEventListener('statechange', () => events++);
  const pending = s.connect();
  while (!finish) await tick();
  s.cancel();
  await assert.rejects(pending, /cancelled/);
  finish();
  await tick();
  assert.equal(events, 0);
  assert.equal(m.sends.length, 1);
  await s.disconnect();
});

test('cancel and unplug interrupt the Razer delay before receiving a report', async () => {
  for (const action of ['cancel', 'unplug']) {
    const mouse = new Mouse();
    const hidApi = new EventTarget();
    const current = session(mouse, { hidApi });
    const pending = current.connect();
    while (!mouse.sends.length) await tick();
    assert.equal(mouse.reads, 0);
    if (action === 'cancel') {
      current.cancel();
    } else {
      hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device: mouse }));
    }
    await assert.rejects(pending, /cancelled|disconnected/);
    await current.disconnect();
    assert.equal(mouse.reads, 0);
    assert.equal(mouse.sends.length, 1);
  }
});

test('descriptor changes and mismatched replies terminate before further queries', async () => {
  const m = new Mouse();
  m.onRead = q => {
    const v = m.respond(q);
    v.setUint8(1, q[1] + 1);
    return v;
  };
  const s = session(m);
  await assert.rejects(s.connect(), /transaction/);
  assert.equal(m.sends.length, 1);
  await s.disconnect();
  const other = new Mouse();
  const a = session(other);
  await a.connect();
  other.collections[0].usage = 2;
  await assert.rejects(a.read(), /descriptor changed/);
  assert.equal(other.sends.length, snapshotReads(other.productId).length);
  await a.disconnect();
});

test('write codec reproduces captured zero-based table and polling vectors', () => {
  const q = codec.encodeRazerWrite({
    operation: 'set-dpi-stages',
    transaction: 2,
    activeStage: 1,
    stages: [{ x: 1600, y: 1600 }]
  });
  assert.equal(
    Buffer.from(q).toString('hex'),
    '00020000000a040601010100064006400000'.padEnd(176, '0') + '0900'
  );
  const rate = codec.encodeRazerWrite({ operation: 'set-polling-rate', transaction: 5, value: 1000 });
  assert.equal(Buffer.from(rate).toString('hex'), '00050000000200400108'.padEnd(176, '0') + '4b00');
  assert.throws(() => codec.encodeRazerRead({ operation: 'set-polling-rate', transaction: 0, value: 1000 }));
  assert.throws(() =>
    codec.encodeRazerWrite({ operation: 'set-dpi-stages', transaction: 0, activeStage: 0, stages: [] })
  );
  assert.throws(() =>
    codec.encodeRazerWrite({ operation: 'set-dpi-stages', transaction: 0, activeStage: 1, stages: Array(2) })
  );
});
test('DPI write preserves inactive independent axes and confirms the fresh device table', async () => {
  const m = new Mouse();
  const s = session(m);
  await s.connect();
  m.sends = [];
  const result = (await s.setDpi(1234, { confirm: true })).state;
  assert.deepEqual(result.telemetry.dpiStages, [
    { x: 400, y: 800 },
    { x: 1234, y: 1234 }
  ]);
  assert.deepEqual(
    m.sends.map(q => `${q[6]}:${q[7]}`),
    [...preflightReads(), '4:6', ...snapshotReads()]
  );
  const write = m.sends[preflightReads().length];
  assert.equal(write[5], 17);
  assert.equal(write[11], 0);
  assert.equal(write[18], 1);
  await s.disconnect();
});
test('polling writes serialize and confirm all six capture-backed codes', async () => {
  const m = new Mouse();
  const s = session(m);
  await s.connect();
  const results = [];
  for (const value of [125, 500, 1000, 2000, 4000, 8000])
    results.push((await s.setPollingRate(value, { confirm: true })).state);
  assert.deepEqual(
    results.map(r => r.pollingRate.current),
    [125, 500, 1000, 2000, 4000, 8000]
  );
  await s.disconnect();
});
test('invalid setting ranges perform no I/O and do not poison the session', async () => {
  const m = new Mouse();
  const s = session(m);
  await s.connect();
  const before = m.sends.length;
  for (const value of [0, 99, 50001, NaN, 100.5]) await assert.rejects(s.setDpi(value, { confirm: true }));
  for (const value of [0, 250, 3000, NaN]) await assert.rejects(s.setPollingRate(value, { confirm: true }));
  assert.equal(m.sends.length, before);
  await s.read();
  await s.disconnect();
});
test('successful SET echo is insufficient: mismatched GET aborts without publishing', async () => {
  const m = new Mouse();
  const s = session(m);
  await s.connect();
  let events = 0;
  s.addEventListener('statechange', () => events++);
  m.onRead = q => (q[6] === 0 && q[7] === 64 ? reply(q, q.slice(8, 10)) : m.respond(q));
  await assert.rejects(s.setPollingRate(4000, { confirm: true }), /readback mismatch/);
  assert.equal(events, 0);
  await assert.rejects(s.read());
  await s.disconnect();
});
test('write timeout, corrupt reply and cancellation prevent queued operations', async () => {
  for (const fault of ['timeout', 'corrupt', 'cancel']) {
    const m = new Mouse();
    const s = session(m, { timeoutMs: 200 });
    await s.connect();
    let events = 0;
    s.addEventListener('statechange', () => events++);
    m.onRead = q => {
      if (fault === 'corrupt') {
        const r = m.respond(q);
        r.setUint8(88, r.getUint8(88) ^ 1);
        return r;
      }
      return new Promise(() => {});
    };
    const p = s.setPollingRate(4000, { confirm: true });
    if (fault === 'cancel') {
      await tick();
      s.cancel();
    }
    await assert.rejects(p, /timed out|checksum|cancelled/);
    assert.equal(events, 0);
    await assert.rejects(s.setDpi(800, { confirm: true }));
    await s.disconnect();
  }
});

test('busy SET responses are polled without repeating the mutation', async () => {
  const m = new Mouse();
  m.productId = 0xe6;
  const s = session(m);
  await s.connect();
  let busy = true;
  m.onRead = q => {
    if (q[7] === 64 && busy) {
      busy = false;
      return reply(q, q.slice(8, 10), 1);
    }
    return m.respond(q);
  };
  const state = (await s.setPollingRate(2000, { confirm: true })).state;
  assert.equal(state.pollingRate.current, 2000);
  assert.equal(m.sends.filter(q => q[7] === 64).length, 1);
  await s.disconnect();
});

test('official Viper V4 UI lower bound 100 DPI is accepted and independently read back', async () => {
  const m = new Mouse();
  const s = session(m);
  await s.connect();
  assert.equal((await s.setDpi(100, { confirm: true })).state.dpi.current, 100);
  await s.disconnect();
});

test('external stage, inactive axes and rate changes reject both setters without SET until explicit refresh', async () => {
  for (const operation of ['setDpi', 'setPollingRate'])
    for (const change of ['active', 'inactive-axis', 'count', 'rate']) {
      const m = new Mouse(),
        s = session(m);
      await s.connect();
      if (change === 'active') m.table[1] = 1;
      if (change === 'inactive-axis') new DataView(m.table.buffer).setUint16(6, 900);
      if (change === 'count') m.table = dpiTable([[400, 800]], 1);
      if (change === 'rate') m.rate = 2;
      m.sends = [];
      let events = 0;
      s.addEventListener('statechange', () => events++);
      const value = operation === 'setDpi' ? 1200 : 2000;
      await assert.rejects(s[operation](value, { confirm: true }), /changed since.*displayed/);
      await assert.rejects(s[operation](value, { confirm: true }), /changed since.*displayed/);
      assert.equal(m.sends.filter(q => (q[6] === 4 && q[7] === 6) || (q[6] === 0 && q[7] === 64)).length, 0);
      assert.equal(events, 0);
      assert.equal(m.opened, true);
      await s.read();
      const state = (await s[operation](value, { confirm: true })).state;
      assert.equal(operation === 'setDpi' ? state.dpi.current : state.pollingRate.current, value);
      await s.disconnect();
    }
});
// Pro review PR21-V4-READERS-NOT-MIGRATED: the tolerant readers were wired into the
// openrazer family path only. On captured-v4 a charging status above 1 still went
// through the strict decoder, whose throw reaches enqueue's catch and closes the device.
test('a captured-v4 charging status this build cannot read costs the field, not the device', async () => {
  const m = new Mouse();
  // 4 is FastCharging in the vendor's Protocol25 enumeration. A boolean cannot say it.
  m.onRead = q => (q[6] === 7 && q[7] === 132 ? reply(q, Uint8Array.of(0, 4)) : m.respond(q));
  const s = session(m);
  let severed = 0;
  s.addEventListener('disconnect', () => {
    severed++;
  });
  const state = await s.connect();
  assert.equal(severed, 0, 'an unreadable charging status must not close the device');
  assert.equal(state.telemetry.charging, undefined, 'no boolean is asserted for a status above 1');
  assert.equal(state.telemetry.chargingStatus, 4, 'the raw status is preserved');
  assert.equal(state.telemetry.chargingStatusName, 'FastCharging');
  assert.equal(state.writeMode, 'read-only');
  const issue = (state.featureIssues ?? []).find(item => item.feature === 'power');
  assert.ok(issue && issue.kind === 'limitation');
  assert.match(issue.message, /FastCharging/);
  // The rest of the V4 device still reads, and the write gate holds.
  assert.equal(state.telemetry.batteryPercent, 50);
  const before = m.sends.length;
  await assert.rejects(s.setDpi(2000, { confirm: true }), /read-only/);
  assert.equal(m.sends.length, before, 'a refused write sends nothing');
  assert.equal(severed, 0);
  await s.disconnect();
});

test('battery and charging fluctuations do not make configuration stale', async () => {
  const m = new Mouse(),
    s = session(m);
  await s.connect();
  m.onRead = q =>
    q[6] === 7 && [128, 132].includes(q[7])
      ? reply(q, Uint8Array.of(0, q[7] === 128 ? 200 : 0))
      : m.respond(q);
  const result = (await s.setDpi(1200, { confirm: true })).state;
  assert.equal(result.dpi.current, 1200);
  assert.equal(result.telemetry.batteryPercent, 78);
  assert.equal(result.telemetry.charging, false);
  await s.disconnect();
});

class FamilyMouse extends Mouse {
  firmware = [1, 12];
  overallBrightness = 127;
  smartReel = 0;
  constructor(candidate) {
    super();
    this.candidate = candidate;
    this.productId = candidate.productId;
    this.productName = 'Synthetic family transport';
    this.table = dpiTable(
      [
        [400, 800],
        [1600, 1200]
      ],
      2
    ).slice(0, candidate.profile.format === 'openrazer' ? 38 : 80);
    this.rate = candidate.profile.polling === 'legacy' ? 1 : 8;
  }
  respond(q) {
    if (
      (q[6] === 0 && q[7] === 135) ||
      q[6] === 11 ||
      (q[6] === 7 && [1, 3, 21, 129, 131, 149].includes(q[7]))
    )
      return super.respond(q);
    const key = `${q[6]}:${q[7]}`;
    if (key === '0:129') {
      assert.equal(this.candidate.firmware, true);
      return reply(q, this.firmware);
    }
    if (key === '15:132' || key === '15:4') {
      assert.equal(this.candidate.overallBrightness, true, 'non-target must not query brightness');
      assert.equal(q[1], 0x1f);
      if (key === '15:4') {
        this.overallBrightness = q[10];
        return reply(q, [0, 0, 0]); // ACK does not echo desired level or selectors.
      }
      return reply(q, [0xab, 0xcd, this.overallBrightness]); // No selector echo guarantee.
    }
    if (key === '2:151' || key === '2:23') {
      assert.equal(this.candidate.scrollSmartReel, true, 'non-target must not query Smart Reel');
      assert.equal(q[1], 0x1f);
      assert.equal(q[5], 2);
      assert.equal(q[8], 1);
      if (key === '2:23') {
        this.smartReel = q[9];
        return reply(q, [0xab, 0xcd]); // ACK is not a preference readback.
      }
      return reply(q, [0xab, this.smartReel]); // Argument zero has no echo contract.
    }
    if (key === '4:133') {
      const offset = 3 + (this.table[1] - 1) * 7;
      return reply(q, [q[8], ...this.table.slice(offset + 1, offset + 5), 0, 0]);
    }
    if (key === '4:5') {
      const offset = 3 + (this.table[1] - 1) * 7;
      this.table.set(q.slice(9, 13), offset + 1);
      return reply(q, [0, 0, 0, 0, 0, 0, 0]);
    }
    if (key === '4:6') {
      const view = new DataView(q.buffer, q.byteOffset, q.byteLength);
      this.table = dpiTable(
        Array.from({ length: q[10] }, (_, i) => [view.getUint16(12 + i * 7), view.getUint16(14 + i * 7)]),
        q[9]
      ).slice(0, this.table.length);
      for (let i = 0; i < q[10]; i++) this.table.set(q.slice(16 + i * 7, 18 + i * 7), 8 + i * 7);
      return reply(q, q.slice(8, 8 + q[5]));
    }
    if (key === '0:5') {
      this.rate = q[8];
      return reply(q, [this.rate]);
    }
    if (key === '0:64') {
      this.rate = q[9];
      return reply(q, q.slice(8, 10));
    }
    const payloads = {
      '4:134': this.table,
      '0:133': [this.rate],
      '0:192': [this.candidate.profile.format === 'openrazer' ? 0 : 1, this.rate],
      '7:128': [0, 128],
      '7:132': [0, 1]
    };
    assert.ok(payloads[key], `Unexpected family command ${key}`);
    return reply(q, payloads[key]);
  }
}

test('sole known Mouse without Feature metadata must complete the GET handshake', async () => {
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x00c1));
  Object.assign(mouse.collections[0], { usagePage: 1, usage: 2, featureReports: [] });
  assert.equal(getRazerFeatureAccess(mouse).mode, 'mouse-feature-probe');
  const connected = session(mouse);
  await connected.connect();
  assert.ok(mouse.sends.every(q => (q[7] & 0x80) !== 0));
  await connected.disconnect();
  const failed = new FamilyMouse(getRazerCandidate(0x1532, 0x00c1));
  Object.assign(failed.collections[0], { usagePage: 1, usage: 2, featureReports: [] });
  failed.onRead = () => new DataView(new ArrayBuffer(90));
  const rejected = session(failed);
  await assert.rejects(rejected.connect());
  assert.ok(failed.sends.every(q => (q[7] & 0x80) !== 0));
  await rejected.disconnect();
  for (const mutate of [
    m => (m.vendorId = 0x046d),
    m => (m.productId = 0xffff),
    m => (m.collections[0].usagePage = 7),
    m => (m.collections[0].usage = 6),
    m => m.collections.push({ ...channel(), featureReports: [] }),
    m => (m.collections[0].featureReports = [{ reportId: 0, items: [{ reportSize: 8, reportCount: 89 }] }])
  ]) {
    const other = new FamilyMouse(getRazerCandidate(0x1532, 0x00c1));
    Object.assign(other.collections[0], { usagePage: 1, usage: 2, featureReports: [] });
    mutate(other);
    assert.equal(matchRazerAdapter(other), null);
    assert.equal(other.opens, 0);
  }
});

test('V3 source vectors select fixed stage length and endpoint-specific polling opcodes', () => {
  const wired = getRazerCandidate(0x1532, 0xc0).profile,
    wireless = getRazerCandidate(0x1532, 0xc1).profile;
  assert.deepEqual(
    [...codec.encodeRazerRead({ operation: 'dpi-stages', transaction: 31 }, wired).slice(0, 9)],
    [0, 31, 0, 0, 0, 38, 4, 134, 1]
  );
  assert.deepEqual(
    [...codec.encodeRazerRead({ operation: 'polling-rate', transaction: 31 }, wired).slice(0, 9)],
    [0, 31, 0, 0, 0, 1, 0, 133, 0]
  );
  assert.deepEqual(
    [...codec.encodeRazerRead({ operation: 'polling-rate', transaction: 31 }, wireless).slice(0, 9)],
    [0, 31, 0, 0, 0, 1, 0, 192, 0]
  );
  assert.deepEqual(
    [
      ...codec
        .encodeRazerWrite({ operation: 'set-polling-rate', transaction: 31, value: 500 }, wired)
        .slice(5, 10)
    ],
    [1, 0, 5, 2, 0]
  );
  for (const selector of [0, 1])
    assert.deepEqual(
      [
        ...codec
          .encodeRazerWrite(
            { operation: 'set-polling-rate', transaction: 31, value: 8000, selector },
            wireless
          )
          .slice(5, 10)
      ],
      [2, 0, 64, selector, 1]
    );
  assert.throws(() =>
    codec.encodeRazerWrite({ operation: 'set-polling-rate', transaction: 31, value: 8000 }, wired)
  );
  assert.throws(() =>
    codec.encodeRazerWrite(
      { operation: 'set-dpi-stages', transaction: 31, activeStage: 1, stages: [{ x: 35001, y: 800 }] },
      wired
    )
  );
});

test('V3 public trace DPI SET vector matches independently encoded frame', () => {
  // issue2251 comment2185474429, viper-v3-wireless.txt: first 04/06 request, no identifiers.
  const stages = [400, 800, 1600, 3200, 6400].map(x => ({ x, y: x }));
  const actual = codec.encodeRazerWrite(
    { operation: 'set-dpi-stages', transaction: 31, activeStage: 4, stages },
    getRazerCandidate(0x1532, 0xc1).profile
  );
  const expected =
    '001f000000260406010405000190019000000103200320000002064006400000030c800c80000004190019000000'.padEnd(
      176,
      '0'
    ) + '2000';
  assert.equal(Buffer.from(actual).toString('hex'), expected);
});

for (const { id, write, read, getCommand } of [
  {
    id: 'asymmetric-dpi-stage-table',
    write: {
      operation: 'set-dpi-stages',
      transaction: 0x1f,
      activeStage: 1,
      stages: [
        { x: 350, y: 1000 },
        { x: 800, y: 800 },
        { x: 1600, y: 1600 },
        { x: 3200, y: 3200 },
        { x: 6400, y: 6400 }
      ]
    },
    read: { operation: 'dpi-stages', transaction: 0x1f },
    getCommand: [0x04, 0x86]
  },
  {
    id: 'legacy-polling-500hz',
    write: { operation: 'set-polling-rate', transaction: 0x1f, value: 500 },
    read: { operation: 'polling-rate', transaction: 0x1f },
    getCommand: [0x00, 0x85]
  },
  {
    id: 'overall-brightness-raw160',
    write: { operation: 'set-overall-brightness', transaction: 0x1f, level: 160 },
    read: { operation: 'overall-brightness', transaction: 0x1f },
    getCommand: [0x0f, 0x84]
  }
]) {
  test(`captured Basilisk V3 ${id} matches SET bytes and ACK, without providing GET readback`, () => {
    const capture = capturedBasiliskWire.transactions.find(transaction => transaction.id === id);
    const candidate = getRazerCandidate(0x1532, 0x0099);
    assert.ok(capture);
    assert.match(capture.requestHex, /^[0-9a-f]{180}$/);
    assert.match(capture.acknowledgementHex, /^[0-9a-f]{180}$/);
    const request = codec.encodeRazerWrite(write, candidate.profile);
    assert.equal(Buffer.from(request).toString('hex'), capture.requestHex);
    const acknowledgement = Uint8Array.from(Buffer.from(capture.acknowledgementHex, 'hex'));
    const view = new DataView(acknowledgement.buffer);
    assert.deepEqual(codec.decodeRazerReply(view, write, candidate.profile), {
      status: 'ready',
      payload: request.slice(8, 8 + request[5])
    });
    assert.equal(acknowledgement[1], read.transaction);
    assert.deepEqual([...codec.encodeRazerRead(read, candidate.profile).slice(6, 8)], getCommand);
    assert.throws(
      () => codec.decodeRazerReply(view, read, candidate.profile),
      /transaction or command mismatch/
    );
    if (id === 'asymmetric-dpi-stage-table') {
      // The Windows capture uses 1f; the source-reviewed session candidate still uses ff for DPI.
      assert.equal(acknowledgement[1], 0x1f);
      assert.equal(candidate.dpiTransaction, 0xff);
    }
  });
}

test('DeathAdder V3 Pro report transcript separates current DPI SET ACK from actual 800-DPI GET', () => {
  const candidate = getRazerCandidate(0x1532, 0x00b6);
  const capture = capturedDeathAdderReadback.sequences.find(sequence => sequence.id === 'dpi-800');
  const [setRequest, setAck, getRequest, getReply] = capture.records.map(record => {
    assert.match(record.bodyHex, /^[0-9a-f]{180}$/);
    return Uint8Array.from(Buffer.from(record.bodyHex, 'hex'));
  });
  const set = currentDpiCodec.encodeRazerCurrentDpiWrite(candidate.dpiTransaction, { x: 800, y: 800 }, 1);
  const get = currentDpiCodec.encodeRazerCurrentDpiRead(candidate.dpiTransaction, 1);
  assert.equal(candidate.dpiTransaction, 0x1f);
  assert.deepEqual(set, setRequest);
  assert.deepEqual(get, getRequest);
  const acknowledgement = currentDpiCodec.decodeRazerCurrentDpiReply(
    new DataView(setAck.buffer),
    set,
    candidate.profile.dpiMax
  );
  assert.deepEqual(acknowledgement, {
    status: 'ready',
    payload: Uint8Array.from([1, 3, 32, 3, 32, 0, 0])
  });
  assert.equal(Object.hasOwn(acknowledgement, 'x'), false);
  assert.equal(Object.hasOwn(acknowledgement, 'y'), false);
  assert.deepEqual(
    currentDpiCodec.decodeRazerCurrentDpiReply(new DataView(getReply.buffer), get, candidate.profile.dpiMax),
    { status: 'ready', payload: Uint8Array.from([1, 3, 32, 3, 32, 0, 0]), x: 800, y: 800 }
  );
  assert.throws(
    () =>
      currentDpiCodec.decodeRazerCurrentDpiReply(new DataView(setAck.buffer), get, candidate.profile.dpiMax),
    /transaction or command mismatch/
  );
  assert.throws(
    () =>
      currentDpiCodec.decodeRazerCurrentDpiReply(
        new DataView(getReply.buffer),
        set,
        candidate.profile.dpiMax
      ),
    /transaction or command mismatch/
  );
});

test('DeathAdder V3 Pro report transcript separates legacy polling SET ACK from actual 125-Hz GET', () => {
  const candidate = getRazerCandidate(0x1532, 0x00b6);
  const capture = capturedDeathAdderReadback.sequences.find(sequence => sequence.id === 'polling-125');
  const [setRequest, setAck, getRequest, getReply] = capture.records.map(record => {
    assert.match(record.bodyHex, /^[0-9a-f]{180}$/);
    return Uint8Array.from(Buffer.from(record.bodyHex, 'hex'));
  });
  const set = { operation: 'set-polling-rate', transaction: candidate.pollingTransaction, value: 125 };
  const get = { operation: 'polling-rate', transaction: candidate.pollingTransaction };
  assert.equal(candidate.pollingTransaction, 0x1f);
  assert.deepEqual(codec.encodeRazerWrite(set, candidate.profile), setRequest);
  assert.deepEqual(codec.encodeRazerRead(get, candidate.profile), getRequest);
  const acknowledgement = codec.decodeRazerReply(new DataView(setAck.buffer), set, candidate.profile);
  assert.deepEqual(acknowledgement, { status: 'ready', payload: Uint8Array.from([8]) });
  assert.equal(Object.hasOwn(acknowledgement, 'rate'), false);
  const reading = codec.decodeRazerReply(new DataView(getReply.buffer), get, candidate.profile);
  assert.equal(reading.status, 'ready');
  assert.deepEqual(codec.readRazerPolling(reading.payload, candidate.profile), { rate: 125, raw: 8 });
  assert.throws(
    () => codec.decodeRazerReply(new DataView(setAck.buffer), get, candidate.profile),
    /transaction or command mismatch/
  );
  assert.throws(
    () => codec.decodeRazerReply(new DataView(getReply.buffer), set, candidate.profile),
    /transaction or command mismatch/
  );
});

test('every declared Razer endpoint runs real session reads, DPI writes, rate writes and independent readback over synthetic transport', async () => {
  await Promise.all(
    RAZER_CANDIDATES.map(async candidate => {
      const mouse = new FamilyMouse(candidate),
        s = session(mouse);
      const before = await s.connect();
      assert.equal(before.model, candidate.model);
      assert.equal(before.dpi.axes, 'xy');
      assert.equal(before.dpi.max, candidate.profile.dpiMax);
      assert.equal(Object.hasOwn(before.telemetry, 'batteryPercent'), candidate.battery);
      assert.equal(Object.hasOwn(before.telemetry, 'charging'), candidate.charging);
      const dpi = (await s.setDpi(2400, { confirm: true })).state;
      assert.deepEqual(dpi.telemetry.dpiStages, [
        { x: 400, y: 800 },
        { x: 2400, y: 2400 }
      ]);
      const rate = candidate.profile.pollingRates.at(-1),
        result = (await s.setPollingRate(rate, { confirm: true })).state;
      assert.equal(result.pollingRate.current, rate);
      if (candidate.profile.format === 'openrazer') {
        assert.ok(
          mouse.sends
            .filter(q => q[6] === 4)
            .every(q => q[1] === candidate.dpiTransaction && q[5] === ([5, 133].includes(q[7]) ? 7 : 38))
        );
        const writes = mouse.sends.filter(q => q[6] === 0 && [5, 64].includes(q[7]));
        if (candidate.profile.polling === 'extended') {
          assert.deepEqual(
            writes.map(q => q[8]),
            [0, 1]
          );
          assert.deepEqual(
            writes.map(q => q[1]),
            [candidate.pollingTransaction, candidate.pollingWriteTransaction]
          );
        } else assert.equal(writes.length, 1);
      }
      const sent = mouse.sends.length;
      await assert.rejects(s.setDpi(candidate.profile.dpiMax + 1, { confirm: true }));
      await assert.rejects(s.setPollingRate(250, { confirm: true }));
      assert.equal(mouse.sends.length, sent);
      await s.disconnect();
      assert.equal(mouse.closes, 1);
    })
  );
});

class CurrentDpiMouse extends FamilyMouse {
  current = { x: 800, y: 1600 };
  constructor(candidate) {
    super(candidate);
    this.collections = [
      { usagePage: 1, usage: 2, children: [], inputReports: [], outputReports: [], featureReports: [] }
    ];
  }
  respond(q) {
    if (q[6] === 4 && q[7] === 133)
      return reply(q, [
        0,
        this.current.x >> 8,
        this.current.x & 255,
        this.current.y >> 8,
        this.current.y & 255,
        0,
        0
      ]);
    if (q[6] === 4 && q[7] === 5) {
      if (!this.ignoreCurrentWrite) this.current = { x: (q[9] << 8) | q[10], y: (q[11] << 8) | q[12] };
      return reply(q, [0, 0, 0, 0, 0, 0, 0]);
    }
    if ((q[6] === 4 && q[7] === 134) || (q[6] === 7 && q[7] === 132)) {
      const result = reply(q, [], 5);
      result.setUint8(5, 0);
      return recalculate(result);
    }
    return super.respond(q);
  }
}

test('all classic Razer identities connect and edit actual current DPI without a stage table or visible Feature declaration', async () => {
  await Promise.all(
    RAZER_CANDIDATES.filter(c => c.profile.format === 'openrazer').map(async candidate => {
      const mouse = new CurrentDpiMouse(candidate),
        s = session(mouse);
      const before = await s.connect();
      assert.equal(before.dpi.current, 800);
      assert.equal(before.telemetry.dpiY, 1600);
      assert.equal(before.activeDpiStage, undefined);
      assert.equal(before.dpi.editableStages, undefined);
      assert.equal(before.telemetry.charging, undefined);
      assert.ok(
        mouse.sends.every(q => (q[7] & 128) !== 0),
        'connect sends GETs only'
      );
      const changed = (await s.setDpi(1800, { confirm: true })).state;
      assert.equal(changed.dpi.current, 1800);
      assert.equal(changed.telemetry.dpiY, 1800);
      const rate = (await s.setPollingRate(500, { confirm: true })).state;
      assert.equal(rate.pollingRate.current, 500);
      assert.equal(mouse.sends.filter(q => q[6] === 4 && q[7] === 5).length, 1);
      assert.equal(mouse.sends.filter(q => q[6] === 4 && q[7] === 6).length, 0);
      assert.equal(mouse.sends.filter(q => q[6] === 4 && q[7] === 134).length, 1);
      assert.ok(
        mouse.sends
          .filter(q => q[6] === 4 && q[7] === 133)
          .every(q => q[8] === ([0x8a, 0xa3].includes(candidate.productId) ? 0 : 1))
      );
      const sent = mouse.sends.length;
      await assert.rejects(s.setActiveDpiStage(1, { confirm: true }));
      assert.equal(mouse.sends.length, sent);
      await s.disconnect();
      const reopened = session(mouse);
      const after = await reopened.connect();
      assert.equal(after.dpi.current, 1800);
      assert.equal(after.pollingRate.current, 500);
      await reopened.disconnect();
    })
  );
});

test('current DPI SET acknowledgements cannot replace independent readback or preserve stale edits', async () => {
  const mouse = new CurrentDpiMouse(getRazerCandidate(0x1532, 0xc1)),
    s = session(mouse);
  await s.connect();
  mouse.current.x = 900;
  await assert.rejects(s.setDpi(1200, { confirm: true }), /changed since.*displayed/);
  assert.equal(mouse.sends.filter(q => q[6] === 4 && q[7] === 5).length, 0);
  await s.read();
  mouse.ignoreCurrentWrite = true;
  let published = 0;
  s.addEventListener('statechange', () => published++);
  await assert.rejects(s.setDpi(1200, { confirm: true }), /readback mismatch/);
  assert.equal(published, 0);
  await s.disconnect();
});

test('an unusable optional table reply cannot suppress independently readable current DPI and polling', async () => {
  const mouse = new CurrentDpiMouse(getRazerCandidate(0x1532, 0xc0));
  mouse.onRead = q => (q[6] === 4 && q[7] === 134 ? reply(q, Array(38).fill(0)) : mouse.respond(q));
  const s = session(mouse);
  assert.equal((await s.connect()).dpi.current, 800);
  assert.equal((await s.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
  await s.disconnect();
});

test('family DPI reserved words survive active edits while unused slots are not interpreted as stages', async () => {
  const candidate = getRazerCandidate(0x1532, 0xc0),
    mouse = new FamilyMouse(candidate),
    s = session(mouse);
  mouse.table[8] = 2;
  mouse.table[9] = 3;
  mouse.table[15] = 4;
  mouse.table[16] = 5;
  mouse.table[37] = 99;
  const before = await s.connect();
  assert.deepEqual(before.telemetry.dpiStages[0].reserved, [2, 3]);
  const after = (await s.setDpi(2000, { confirm: true })).state;
  assert.deepEqual(after.telemetry.dpiStages, [
    { x: 400, y: 800, reserved: [2, 3] },
    { x: 2000, y: 2000, reserved: [4, 5] }
  ]);
  await s.disconnect();
});

test('fixed-transaction family preflight rejects changed settings and requires an explicit refresh', async () => {
  const candidate = getRazerCandidate(0x1532, 0xc1),
    mouse = new FamilyMouse(candidate),
    s = session(mouse);
  await s.connect();
  mouse.table[1] = 1;
  mouse.sends = [];
  await assert.rejects(s.setDpi(2000, { confirm: true }), /changed since.*displayed/);
  await assert.rejects(s.setPollingRate(8000, { confirm: true }), /changed since.*displayed/);
  assert.equal(mouse.sends.filter(q => (q[6] === 4 && q[7] === 6) || (q[6] === 0 && q[7] === 64)).length, 0);
  await s.read();
  assert.equal((await s.setPollingRate(8000, { confirm: true })).state.pollingRate.current, 8000);
  await s.disconnect();
});

test('family preflight preserves an inactive stage changed during its base GET verification', async () => {
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0xc0)),
    s = session(mouse);
  await s.connect();
  mouse.sends = [];
  let changed = false,
    published = 0;
  s.addEventListener('statechange', () => published++);
  mouse.onRead = q => {
    const result = mouse.respond(q);
    if (!changed && q[6] === 4 && q[7] === 134) {
      // This external edit happens after the first table reply is detached.
      // It leaves actual current DPI and polling unchanged.
      changed = true;
      new DataView(mouse.table.buffer).setUint16(4, 900);
    }
    return result;
  };
  await assert.rejects(s.setDpiStage(2, 2000, { confirm: true }), /changed during the read/);
  assert.equal(new DataView(mouse.table.buffer).getUint16(4), 900);
  assert.equal(mouse.sends.filter(q => q[6] === 4 && q[7] === 134).length, 2);
  assert.ok(mouse.sends.every(q => (q[7] & 128) !== 0));
  assert.equal(published, 0);
  await s.disconnect();
});

test('extended polling second-write failure never publishes success or repeats either mutation', async () => {
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0xc1)),
    s = session(mouse);
  await s.connect();
  let events = 0;
  s.addEventListener('statechange', () => events++);
  mouse.onRead = q =>
    q[6] === 0 && q[7] === 64 && q[8] === 1 ? reply(q, q.slice(8, 10), 3) : mouse.respond(q);
  await assert.rejects(s.setPollingRate(8000, { confirm: true }), /rejected the command/);
  assert.equal(events, 0);
  assert.deepEqual(
    mouse.sends.filter(q => q[7] === 64).map(q => q[8]),
    [0, 1]
  );
  await assert.rejects(s.read());
  await s.disconnect();
});

test('family stored-stage edits and active-stage switching share preflight and preserve other axes', async () => {
  await Promise.all(
    RAZER_CANDIDATES.map(async candidate => {
      const mouse = new FamilyMouse(candidate),
        s = session(mouse);
      const initial = await s.connect();
      assert.deepEqual(initial.dpi.editableStages, [1, 2]);
      assert.deepEqual(initial.activeDpiStage, { current: 2, options: [1, 2] });
      await assert.rejects(s.setDpiStage(1, 1200), /confirmation/);
      await assert.rejects(s.setActiveDpiStage(1), /confirmation/);
      const sent = mouse.sends.length;
      for (const stage of [undefined, NaN, 0, 3, 1.5]) {
        await assert.rejects(s.setDpiStage(stage, 1200, { confirm: true }));
        await assert.rejects(s.setActiveDpiStage(stage, { confirm: true }));
      }
      await assert.rejects(s.setDpiStage(1, undefined, { confirm: true }));
      assert.equal(mouse.sends.length, sent);
      const edited = (await s.setDpiStage(1, 1200, { confirm: true })).state;
      assert.equal(edited.activeDpiStage.current, 2);
      assert.deepEqual(edited.telemetry.dpiStages, [
        { x: 1200, y: 1200 },
        { x: 1600, y: 1200 }
      ]);
      const active = (await s.setActiveDpiStage(1, { confirm: true })).state;
      assert.equal(active.dpi.current, 1200);
      assert.equal(active.activeDpiStage.current, 1);
      assert.deepEqual(active.telemetry.dpiStages, edited.telemetry.dpiStages);
      await s.disconnect();
    })
  );
});

test('queued family stage controls cannot reuse an older displayed snapshot', async () => {
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0xc0)),
    s = session(mouse);
  await s.connect();
  mouse.sends = [];
  const results = await Promise.allSettled([
    s.setDpiStage(1, 1200, { confirm: true }),
    s.setActiveDpiStage(1, { confirm: true })
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /changed since.*displayed/);
  assert.equal(mouse.sends.filter(q => q[6] === 4 && q[7] === 6).length, 1);
  await s.disconnect();
});

test('family write readback rejects changes to settings that the requested operation must preserve', async () => {
  for (const operation of ['setDpiStage', 'setActiveDpiStage', 'setPollingRate']) {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0xc0)),
      s = session(mouse);
    await s.connect();
    let events = 0;
    s.addEventListener('statechange', () => events++);
    mouse.onRead = q => {
      const result = mouse.respond(q);
      if (q[6] === 4 && q[7] === 6) mouse.rate = 2;
      if (q[6] === 0 && q[7] === 5) new DataView(mouse.table.buffer).setUint16(4, 900);
      return result;
    };
    const pending =
      operation === 'setDpiStage'
        ? s.setDpiStage(1, 1200, { confirm: true })
        : operation === 'setActiveDpiStage'
          ? s.setActiveDpiStage(1, { confirm: true })
          : s.setPollingRate(500, { confirm: true });
    await assert.rejects(pending, /readback mismatch/);
    assert.equal(events, 0);
    await s.disconnect();
  }
});

test('Web product229 proximity vectors use real GET83/85/8b and fixed smart SET0b selectors', () => {
  for (const [operation, size, command] of [
    ['proximity-state', 3, 131],
    ['proximity-lift', 4, 139],
    ['proximity-configuration', 10, 133]
  ]) {
    const q = codec.encodeRazerRead({ operation, transaction: 7 });
    const expected = new Uint8Array(90);
    expected.set([0, 7, 0, 0, 0, size, 11, command, 0, 4]);
    expected[88] = size ^ 11 ^ command ^ 4;
    assert.deepEqual(q, expected);
    assert.throws(() =>
      codec.encodeRazerRead({ operation, transaction: 7 }, getRazerCandidate(0x1532, 0xc1).profile)
    );
  }
  for (const height of [0, 1, 2]) {
    const q = codec.encodeRazerWrite({ operation: 'set-smart-height', transaction: 3, height });
    const expected = new Uint8Array(90);
    expected.set([0, 3, 0, 0, 0, 4, 11, 11, 0, 4, 1, height]);
    expected[88] = 1 ^ height;
    assert.deepEqual(q, expected);
    assert.throws(() =>
      codec.encodeRazerWrite(
        { operation: 'set-smart-height', transaction: 3, height },
        getRazerCandidate(0x1532, 0xc1).profile
      )
    );
  }
  for (const height of [-1, 3, NaN, 1.5, undefined])
    assert.throws(() => codec.encodeRazerWrite({ operation: 'set-smart-height', transaction: 3, height }));
  assert.equal(codec.decodeRazerProximityState(Uint8Array.of(0, 4, 255)), 255);
  assert.deepEqual(codec.decodeRazerProximityLift(Uint8Array.of(0, 4, 254, 253)), {
    liftMode: 254,
    liftHeight: 253
  });
  for (const [decoder, size] of [
    ['decodeRazerProximityState', 3],
    ['decodeRazerProximityLift', 4],
    ['decodeRazerProximityConfiguration', 10]
  ]) {
    for (const [offset, value] of [
      [0, 1],
      [1, 3]
    ]) {
      const data = new Uint8Array(size);
      data[1] = 4;
      data[offset] = value;
      assert.throws(() => codec[decoder](data));
    }
    for (const length of [size - 1, size + 1]) {
      const data = new Uint8Array(length);
      data[1] = 4;
      assert.throws(() => codec[decoder](data));
    }
  }
});

test('smart tracking height writes all three levels on both exact V4 endpoints and preserves opaque configuration', async () => {
  for (const pid of [0xe5, 0xe6]) {
    const m = new Mouse();
    m.productId = pid;
    const s = session(m);
    const before = await s.connect();
    assert.deepEqual(before.settingGroups[0].fields[0].options, [1, 2, 3]);
    assert.equal(before.settingGroups[0].fields[0].current, 2);
    const original = structuredClone(before.telemetry.smartTracking);
    before.telemetry.smartTracking.configuration[2] = 0;
    for (const height of [1, 2, 3]) {
      m.sends = [];
      const state = (await s.setSettingGroup('smartTracking', { height }, { confirm: true })).state;
      assert.equal(state.settingGroups[0].fields[0].current, height);
      assert.deepEqual(state.telemetry.smartTracking, { ...original, liftHeight: height - 1 });
      assert.deepEqual(state.telemetry.dpiStages, [
        { x: 400, y: 800 },
        { x: 50000, y: 12345 }
      ]);
      assert.equal(state.pollingRate.current, 1000);
      const mutations = m.sends.filter(q => q[7] < 128);
      assert.equal(mutations.length, 1);
      assert.deepEqual([...mutations[0].slice(5, 12)], [4, 11, 11, 0, 4, 1, height - 1]);
      assert.equal(m.sends.filter(q => q[6] === 11 && q[7] === 139).length, 4);
    }
    await s.disconnect();
  }
});

test('unknown smart prerequisites remain raw, hide the group and survive ordinary DPI writes without calibration SET', async () => {
  for (const [key, value] of [
    ['sensorState', 0],
    ['sensorState', 2],
    ['liftMode', 0],
    ['liftMode', 4],
    ['liftMode', 255],
    ['liftHeight', 3],
    ['liftHeight', 255]
  ]) {
    const m = new Mouse();
    m[key] = value;
    const s = session(m);
    const state = await s.connect();
    assert.equal(
      state.settingGroups?.some(group => group.id === 'smartTracking'),
      false
    );
    const raw = structuredClone(state.telemetry.smartTracking),
      sent = m.sends.length;
    await assert.rejects(s.setSettingGroup('smartTracking', { height: 1 }, { confirm: true }), {
      code: 'unavailable'
    });
    assert.equal(m.sends.length, sent);
    assert.deepEqual((await s.setDpi(1200, { confirm: true })).state.telemetry.smartTracking, raw);
    assert.equal(m.sends.filter(q => q[6] === 11 && q[7] < 128).length, 0);
    await s.disconnect();
  }
  const m = new FamilyMouse(getRazerCandidate(0x1532, 0xc1)),
    s = session(m);
  const state = await s.connect();
  assert.equal(state.settingGroups, undefined);
  assert.equal(state.telemetry.smartTracking, undefined);
  const sent = m.sends.length;
  await assert.rejects(s.setSettingGroup('smartTracking', { height: 1 }, { confirm: true }), {
    code: 'unavailable'
  });
  assert.equal(m.sends.length, sent);
  assert.equal(m.sends.filter(q => q[6] === 11).length, 0);
  await s.disconnect();
});

test('smart height validation and caller snapshot prevent extra fields, blind mode changes and queued stale writes', async () => {
  const m = new Mouse(),
    s = session(m);
  await s.connect();
  const sent = m.sends.length;
  await assert.rejects(s.setSettingGroup('smartTracking', { height: 1 }), /confirmation/);
  for (const values of [
    null,
    {},
    [],
    { height: 0 },
    { height: 4 },
    { height: 1.5 },
    { height: NaN },
    { height: 1, mode: 1 },
    { height: '1' }
  ])
    await assert.rejects(s.setSettingGroup('smartTracking', values, { confirm: true }));
  await assert.rejects(s.setSettingGroup('asymmetric', { height: 1 }, { confirm: true }));
  assert.equal(m.sends.length, sent);
  const values = { height: 3 };
  const p = s.setSettingGroup('smartTracking', values, { confirm: true });
  values.height = 1;
  const queued = s.setDpi(1200, { confirm: true });
  const results = await Promise.allSettled([p, queued]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[0].value.state.settingGroups[0].fields[0].current, 3);
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /changed since.*displayed/);
  assert.equal(m.sends.filter(q => q[6] === 4 && q[7] === 6).length, 0);
  await s.disconnect();
});

test('fresh smart prerequisites and opaque configuration participate in all mutation preflights', async () => {
  for (const operation of ['smart', 'dpi', 'polling'])
    for (const field of ['sensorState', 'liftMode', 'liftHeight', 'configuration', 'dpi', 'rate']) {
      const m = new Mouse(),
        s = session(m);
      await s.connect();
      if (field === 'configuration') m.configuration[9] ^= 1;
      else if (field === 'dpi') new DataView(m.table.buffer).setUint16(6, 900);
      else if (field === 'rate') m.rate = 2;
      else m[field] = field === 'sensorState' ? 0 : 2;
      m.sends = [];
      let events = 0;
      s.addEventListener('statechange', () => events++);
      const apply = () =>
        operation === 'smart'
          ? s.setSettingGroup('smartTracking', { height: 3 }, { confirm: true })
          : operation === 'dpi'
            ? s.setDpi(1200, { confirm: true })
            : s.setPollingRate(4000, { confirm: true });
      await assert.rejects(apply(), /changed since.*displayed/);
      const sent = m.sends.length;
      await assert.rejects(apply(), /changed since.*displayed/);
      assert.equal(m.sends.length, sent);
      assert.equal(m.sends.filter(q => q[7] < 128).length, 0);
      assert.equal(events, 0);
      assert.equal(m.opened, true);
      await s.disconnect();
    }
});

test('smart SET ACK alone and changed preserved state cannot publish success or automatically retry', async () => {
  for (const fault of [
    'ignored',
    'state',
    'mode',
    'configuration',
    'dpi',
    'rate',
    'radio',
    'corrupt',
    'wrong-command',
    'sensor-echo',
    'height-echo'
  ]) {
    const m = new Mouse(),
      s = session(m);
    await s.connect();
    m.sends = [];
    let events = 0;
    s.addEventListener('statechange', () => events++);
    m.onRead = q => {
      if (q[6] !== 11 || q[7] !== 11) return m.respond(q);
      if (fault === 'ignored') return reply(q, q.slice(8, 12));
      const result = m.respond(q);
      if (fault === 'state') m.sensorState = 0;
      if (fault === 'mode') m.liftMode = 4;
      if (fault === 'configuration') m.configuration[7] ^= 255;
      if (fault === 'dpi') new DataView(m.table.buffer).setUint16(6, 900);
      if (fault === 'rate') m.rate = 2;
      if (fault === 'radio') result.setUint8(0, 4);
      if (fault === 'corrupt') result.setUint8(88, result.getUint8(88) ^ 1);
      if (fault === 'wrong-command') {
        result.setUint8(7, 5);
        recalculate(result);
      }
      if (fault === 'sensor-echo') {
        result.setUint8(9, 3);
        recalculate(result);
      }
      if (fault === 'height-echo') {
        result.setUint8(11, 0);
        recalculate(result);
      }
      return result;
    };
    await assert.rejects(
      s.setSettingGroup('smartTracking', { height: 3 }, { confirm: true }),
      /readback mismatch|receiver may still|checksum|command mismatch|echo mismatch/
    );
    assert.equal(events, 0);
    assert.equal(m.sends.filter(q => q[7] < 128).length, 1);
    await assert.rejects(s.read());
    await s.disconnect();
  }
});

test('malformed or unstable calibration GET never publishes a group and cancellation stops after one SET', async () => {
  for (const fault of ['sensor', 'class', 'length', 'status', 'unstable']) {
    const m = new Mouse(),
      s = session(m);
    let calls = 0,
      events = 0;
    s.addEventListener('statechange', () => events++);
    m.onRead = q => {
      const result = m.respond(q);
      if (q[6] !== 11 || q[7] !== 139) return result;
      if (fault === 'sensor') result.setUint8(9, 3);
      if (fault === 'class') result.setUint8(8, 1);
      if (fault === 'length') result.setUint8(5, 3);
      if (fault === 'status') result.setUint8(0, 3);
      if (fault === 'unstable' && ++calls === 2) result.setUint8(11, 2);
      return recalculate(result);
    };
    await assert.rejects(s.connect());
    assert.equal(events, 0);
    assert.equal(m.sends.filter(q => q[7] < 128).length, 0);
    await s.disconnect();
  }
  const m = new Mouse(),
    s = session(m);
  await s.connect();
  let events = 0;
  s.addEventListener('statechange', () => events++);
  m.onSend = q => {
    if (q[6] === 11 && q[7] === 11) s.cancel();
  };
  await assert.rejects(s.setSettingGroup('smartTracking', { height: 3 }, { confirm: true }), /cancelled/);
  assert.equal(m.sends.filter(q => q[7] < 128).length, 1);
  assert.equal(events, 0);
  await s.disconnect();
});

test('V4 power and receiver vectors use exact source headers, BE seconds and rounded battery byte', () => {
  for (const [operation, size, command] of [
    ['sleep-timeout', 2, 131],
    ['critical-level', 1, 129],
    ['receiver-indicators', 3, 149]
  ]) {
    const bytes = codec.encodeRazerRead({ operation, transaction: 7 });
    assert.deepEqual([...bytes.slice(0, 11)], [0, 7, 0, 0, 0, size, 7, command, 0, 0, 0]);
    assert.equal(bytes[88], size ^ 7 ^ command);
    assert.throws(
      () => codec.encodeRazerRead({ operation, transaction: 7 }, getRazerCandidate(0x1532, 0xc1).profile),
      /only reviewed/
    );
  }
  for (const [query, payload] of [
    [{ operation: 'set-sleep-timeout', minutes: 15 }, [2, 7, 3, 3, 132]],
    [{ operation: 'set-critical-level', percent: 55 }, [1, 7, 1, 141]],
    [{ operation: 'set-receiver-indicators', indicators: [0, 4, 2] }, [3, 7, 21, 0, 4, 2]]
  ])
    assert.deepEqual(
      [...codec.encodeRazerWrite({ ...query, transaction: 3 }).slice(5, 5 + payload.length)],
      payload
    );
  for (const query of [
    { operation: 'set-sleep-timeout', minutes: 0 },
    { operation: 'set-sleep-timeout', minutes: 16 },
    { operation: 'set-sleep-timeout', minutes: 1.5 },
    { operation: 'set-critical-level', percent: 6 },
    { operation: 'set-critical-level', percent: 0 },
    { operation: 'set-critical-level', percent: 105 },
    { operation: 'set-receiver-indicators', indicators: [1, 2] },
    { operation: 'set-receiver-indicators', indicators: [1, 2, 5] },
    { operation: 'set-receiver-indicators', indicators: Array(3) }
  ])
    assert.throws(() => codec.encodeRazerWrite({ ...query, transaction: 3 }));
  assert.equal(codec.decodeRazerSleepTimeout(Uint8Array.of(255, 255)), 65535);
  assert.equal(codec.decodeRazerCriticalLevel(Uint8Array.of(17)), 17);
  assert.deepEqual(codec.decodeRazerReceiverIndicators(Uint8Array.of(255, 1, 3)), [255, 1, 3]);
});

test('V4 independent axes and stage count preserve active stage and all power/calibration settings', async () => {
  for (const pid of [0xe5, 0xe6]) {
    const m = new Mouse();
    m.productId = pid;
    const s = session(m);
    const before = await s.connect();
    assert.deepEqual(before.dpiTable, {
      min: 100,
      max: 50000,
      step: 1,
      minStages: 1,
      maxStages: 5,
      axes: 'independent'
    });
    const rows = [
      { x: 101, y: 49999 },
      { x: 1601, y: 1702 },
      { x: 801, y: 902 },
      { x: 2401, y: 2502 },
      { x: 50000, y: 100 }
    ];
    const expected = structuredClone(rows);
    const pending = s.setDpiTable(rows, { confirm: true });
    rows[0].x = 999;
    rows.pop();
    const after = (await pending).state;
    assert.deepEqual(after.telemetry.dpiStages, expected);
    assert.equal(after.telemetry.activeStage, 2);
    assert.deepEqual(after.telemetry.v4Settings, before.telemetry.v4Settings);
    assert.deepEqual(after.telemetry.smartTracking, before.telemetry.smartTracking);
    const sent = m.sends.length;
    for (const invalid of [
      [],
      Array(2),
      [{ x: 100, y: 100 }],
      Array(6).fill({ x: 100, y: 100 }),
      [
        { x: 99, y: 100 },
        { x: 100, y: 100 }
      ]
    ])
      await assert.rejects(s.setDpiTable(invalid, { confirm: true }), /Invalid/);
    assert.equal(m.sends.length, sent);
    await s.setActiveDpiStage(1, { confirm: true });
    assert.deepEqual(
      (await s.setDpiTable([{ x: 100, y: 50000 }], { confirm: true })).state.telemetry.dpiStages,
      [{ x: 100, y: 50000 }]
    );
    await s.disconnect();
  }
});

test('V4 sleep uses minutes, accepts empty ACK payload semantics, and preserves other raw settings', async () => {
  const m = new Mouse(),
    s = session(m);
  const before = await s.connect();
  assert.deepEqual(before.sleepTimeout, { current: 5, min: 1, max: 15, step: 1 });
  const sent = m.sends.length;
  for (const minutes of [undefined, 0, 16, 1.5, NaN])
    await assert.rejects(s.setSleepTimeout(minutes, { confirm: true }));
  await assert.rejects(s.setSleepTimeout(1), /confirmation/);
  assert.equal(m.sends.length, sent);
  for (const minutes of [1, 15]) {
    const state = (await s.setSleepTimeout(minutes, { confirm: true })).state;
    assert.equal(state.sleepTimeout.current, minutes);
    assert.equal(state.telemetry.sleepTimeoutSeconds, minutes * 60);
    assert.deepEqual(state.telemetry.dpiStages, before.telemetry.dpiStages);
    assert.equal(state.telemetry.v4Settings.criticalLevel, 77);
  }
  await s.disconnect();
  for (const seconds of [0, 61, 65535]) {
    const m = new Mouse();
    m.sleepSeconds = seconds;
    const s = session(m);
    assert.equal((await s.connect()).sleepTimeout, undefined);
    const sent = m.sends.length;
    await assert.rejects(s.setSleepTimeout(5, { confirm: true }), { code: 'unavailable' });
    assert.equal(m.sends.length, sent);
    assert.equal((await s.setDpi(800, { confirm: true })).state.telemetry.v4Settings.sleepSeconds, seconds);
    await s.disconnect();
  }
});

test('V4 low-power threshold follows source rounding and the 1000 Hz availability limit', async () => {
  const m = new Mouse(),
    s = session(m);
  await s.connect();
  for (const percent of [5, 30, 55, 100]) {
    const state = (await s.setSettingGroup('lowPowerThreshold', { percent }, { confirm: true })).state;
    assert.equal(
      state.settingGroups.find(group => group.id === 'lowPowerThreshold').fields[0].current,
      percent
    );
    assert.equal(state.telemetry.v4Settings.criticalLevel, Math.ceil((percent / 100) * 255));
    assert.equal(state.telemetry.v4Settings.sleepSeconds, 300);
  }
  const high = (await s.setPollingRate(2000, { confirm: true })).state;
  assert.equal(
    high.settingGroups.some(group => group.id === 'lowPowerThreshold'),
    false
  );
  const sent = m.sends.length;
  await assert.rejects(s.setSettingGroup('lowPowerThreshold', { percent: 5 }, { confirm: true }), {
    code: 'unavailable'
  });
  assert.equal(m.sends.length, sent);
  assert.ok(
    (await s.setPollingRate(1000, { confirm: true })).state.settingGroups.some(
      group => group.id === 'lowPowerThreshold'
    )
  );
  m.criticalLevel = 17;
  const raw = await s.read();
  assert.equal(
    raw.settingGroups.some(group => group.id === 'lowPowerThreshold'),
    false
  );
  assert.equal((await s.setSleepTimeout(1, { confirm: true })).state.telemetry.v4Settings.criticalLevel, 17);
  await s.disconnect();
});

test('receiver indicators support all five source choices and require a complete three-light draft', async () => {
  const m = new Mouse();
  m.productId = 0xe6;
  const s = session(m);
  await s.connect();
  const sent = m.sends.length;
  for (const values of [
    { led1: 1 },
    { led1: 1, led2: 2, led3: 5 },
    { led1: 1, led2: 2, led3: 3, extra: 0 },
    null
  ])
    await assert.rejects(s.setSettingGroup('receiverIndicators', values, { confirm: true }));
  assert.equal(m.sends.length, sent);
  for (const led1 of [0, 1, 2, 3, 4]) {
    const draft = { led1, led2: 4, led3: 0 };
    const pending = s.setSettingGroup('receiverIndicators', draft, { confirm: true });
    draft.led2 = 99;
    const state = (await pending).state;
    assert.deepEqual(state.telemetry.v4Settings.indicators, [led1, 4, 0]);
    assert.equal(state.telemetry.v4Settings.sleepSeconds, 300);
    assert.deepEqual(state.telemetry.dpiStages, [
      { x: 400, y: 800 },
      { x: 50000, y: 12345 }
    ]);
  }
  m.indicators = [255, 1, 3];
  assert.equal(
    (await s.read()).settingGroups.some(group => group.id === 'receiverIndicators'),
    false
  );
  assert.deepEqual(
    (await s.setDpi(800, { confirm: true })).state.telemetry.v4Settings.indicators,
    [255, 1, 3]
  );
  await s.disconnect();
  const wired = new Mouse(),
    a = session(wired);
  const state = await a.connect();
  assert.equal(
    state.settingGroups.some(group => group.id === 'receiverIndicators'),
    false
  );
  assert.equal(
    wired.sends.some(q => q[6] === 7 && q[7] === 149),
    false
  );
  const n = wired.sends.length;
  await assert.rejects(
    a.setSettingGroup('receiverIndicators', { led1: 1, led2: 2, led3: 3 }, { confirm: true }),
    { code: 'unavailable' }
  );
  assert.equal(wired.sends.length, n);
  await a.disconnect();
});

test('new V4 settings participate in every preflight and require refresh after out-of-band changes', async () => {
  for (const mutation of [
    m => (m.sleepSeconds = 360),
    m => (m.criticalLevel = 90),
    m => (m.indicators[0] = 4)
  ]) {
    const m = new Mouse();
    m.productId = 0xe6;
    const s = session(m);
    await s.connect();
    mutation(m);
    m.sends = [];
    await assert.rejects(
      s.setDpiTable(
        [
          { x: 400, y: 800 },
          { x: 900, y: 1000 }
        ],
        { confirm: true }
      ),
      /changed since.*displayed/
    );
    assert.equal(
      m.sends.some(q => q[7] < 128),
      false
    );
    const sent = m.sends.length;
    await assert.rejects(s.setSleepTimeout(1, { confirm: true }), /changed since.*displayed/);
    assert.equal(m.sends.length, sent);
    await s.read();
    assert.equal((await s.setSleepTimeout(1, { confirm: true })).state.sleepTimeout.current, 1);
    await s.disconnect();
  }
});

test('V4 power and light writes reject success ACKs when target or unrelated readback does not match', async () => {
  for (const kind of [
    'sleep-no-apply',
    'threshold-no-apply',
    'lights-no-apply',
    'sleep-changes-dpi',
    'lights-change-threshold'
  ]) {
    const m = new Mouse();
    m.productId = 0xe6;
    const s = session(m);
    await s.connect();
    let events = 0;
    s.addEventListener('statechange', () => events++);
    m.sends = [];
    m.onRead = q => {
      if (q[7] >= 128) return m.respond(q);
      if (kind.endsWith('no-apply')) return reply(q, new Uint8Array(q[5]));
      const result = m.respond(q);
      if (kind === 'sleep-changes-dpi') new DataView(m.table.buffer).setUint16(4, 999);
      if (kind === 'lights-change-threshold') m.criticalLevel = 128;
      return result;
    };
    const pending = kind.startsWith('sleep')
      ? s.setSleepTimeout(1, { confirm: true })
      : kind.startsWith('threshold')
        ? s.setSettingGroup('lowPowerThreshold', { percent: 5 }, { confirm: true })
        : s.setSettingGroup('receiverIndicators', { led1: 0, led2: 4, led3: 1 }, { confirm: true });
    await assert.rejects(pending, /readback mismatch/);
    assert.equal(events, 0);
    assert.equal(m.sends.filter(q => q[7] < 128).length, 1);
    await assert.rejects(s.read());
    await s.disconnect();
  }
});

test('unstable or malformed V4 power snapshots cannot publish controls', async () => {
  for (const fault of ['sleep-drift', 'critical-length', 'indicator-drift']) {
    const m = new Mouse();
    m.productId = 0xe6;
    const s = session(m);
    let calls = 0,
      events = 0;
    s.addEventListener('statechange', () => events++);
    m.onRead = q => {
      const result = m.respond(q);
      if (fault === 'sleep-drift' && q[6] === 7 && q[7] === 131 && ++calls === 2) result.setUint8(9, 61);
      if (fault === 'critical-length' && q[6] === 7 && q[7] === 129) result.setUint8(5, 2);
      if (fault === 'indicator-drift' && q[6] === 7 && q[7] === 149 && ++calls === 2) result.setUint8(8, 4);
      return recalculate(result);
    };
    await assert.rejects(s.connect(), /changed during|size mismatch/);
    assert.equal(events, 0);
    assert.equal(
      m.sends.some(q => q[7] < 128),
      false
    );
    await s.disconnect();
  }
});

test('other Razer families gain no V4 power, indicator or full-table capabilities', async () => {
  const m = new FamilyMouse(getRazerCandidate(0x1532, 0xc1)),
    s = session(m);
  const state = await s.connect();
  for (const key of ['dpiTable', 'sleepTimeout', 'settingGroups']) assert.equal(state[key], undefined);
  const sent = m.sends.length;
  await assert.rejects(s.setDpiTable([{ x: 100, y: 100 }], { confirm: true }), { code: 'unavailable' });
  await assert.rejects(s.setSleepTimeout(1, { confirm: true }), { code: 'unavailable' });
  assert.equal(m.sends.length, sent);
  assert.equal(
    m.sends.some(q => q[6] === 7 && [129, 131, 149].includes(q[7])),
    false
  );
  await s.disconnect();
});

test('V4 polling changes during power hydration cannot publish an incorrectly enabled threshold', async () => {
  const m = new Mouse(),
    s = session(m);
  let events = 0;
  s.addEventListener('statechange', () => events++);
  m.onRead = q => {
    const result = m.respond(q);
    if (q[6] === 7 && q[7] === 129) m.rate = 4;
    return result;
  };
  await assert.rejects(s.connect(), /polling rate changed during/);
  assert.equal(events, 0);
  await s.disconnect();
});

test('V4 preflight rechecks DPI and polling after dependent power GETs before any SET', async () => {
  for (const fault of ['polling', 'active-stage', 'axis']) {
    const m = new Mouse(),
      s = session(m);
    await s.connect();
    m.sends = [];
    let changed = false;
    m.onRead = q => {
      const result = m.respond(q);
      if (!changed && q[6] === 7 && q[7] === 129) {
        changed = true;
        if (fault === 'polling') m.rate = 4;
        else if (fault === 'active-stage') m.table[1] = 1;
        else new DataView(m.table.buffer).setUint16(4, 999);
      }
      return result;
    };
    await assert.rejects(
      s.setSettingGroup('lowPowerThreshold', { percent: 5 }, { confirm: true }),
      /changed since.*displayed/
    );
    assert.equal(changed, true);
    assert.equal(m.sends.filter(q => q[7] < 128).length, 0);
    assert.equal(m.criticalLevel, 77);
    await s.disconnect();
  }
});

test('V4 rotation vectors use profile one, separate enabled state and signed raw degrees', () => {
  assert.deepEqual(
    [...codec.encodeRazerRead({ operation: 'mouse-firmware', transaction: 3 }).slice(5, 12)],
    [4, 0, 135, 0, 0, 0, 0]
  );
  assert.deepEqual(
    [...codec.encodeRazerRead({ operation: 'rotation', transaction: 3 }).slice(5, 11)],
    [3, 11, 148, 1, 0, 0]
  );
  for (const [enabled, degrees] of [
    [0, -44],
    [1, 0],
    [1, 44]
  ])
    assert.deepEqual(
      [
        ...codec
          .encodeRazerWrite({ operation: 'set-rotation', transaction: 3, enabled, degrees })
          .slice(5, 11)
      ],
      [3, 11, 20, 1, enabled, degrees & 255]
    );
  for (const [enabled, degrees] of [
    [2, 0],
    [0, -45],
    [1, 45],
    [1, 1.5]
  ])
    assert.throws(() =>
      codec.encodeRazerWrite({ operation: 'set-rotation', transaction: 3, enabled, degrees })
    );
  for (const version of [
    [0, 0, 18, 8],
    [0, 0, 18, 10],
    [0, 0, 0, 0],
    [255, 255, 255, 255]
  ])
    assert.equal(codec.razerRotationFirmwareSupported([...version, ...Array(76).fill(0)]), false);
  for (const version of [
    [0, 0, 18, 9],
    [0, 0, 19, 0],
    [1, 0, 0, 0]
  ])
    assert.equal(codec.razerRotationFirmwareSupported([...version, ...Array(76).fill(0)]), true);
});

test('V4 rotation retains independent enabled and degree values plus complete firmware and configuration', async () => {
  for (const pid of [0xe5, 0xe6]) {
    const m = new Mouse();
    m.productId = pid;
    m.mouseFirmware[37] = 73;
    m.rotationRawAngle = 212;
    const s = session(m);
    const before = await s.connect();
    assert.deepEqual(
      before.settingGroups.find(g => g.id === 'rotation').fields.map(f => f.current),
      [0, -44]
    );
    for (const draft of [
      { enabled: 0, degrees: 44 },
      { enabled: 1, degrees: -44 },
      { enabled: 1, degrees: 0 }
    ]) {
      const expected = { ...draft },
        pending = s.setSettingGroup('rotation', draft, { confirm: true });
      draft.degrees = 99;
      const after = (await pending).state;
      assert.deepEqual(after.telemetry.v4Settings.rotation, {
        state: expected.enabled,
        rawAngle: expected.degrees & 255
      });
      assert.deepEqual(after.telemetry.v4Settings.mouseFirmware, before.telemetry.v4Settings.mouseFirmware);
      assert.deepEqual(after.telemetry.smartTracking, before.telemetry.smartTracking);
      assert.deepEqual(after.telemetry.dpiStages, before.telemetry.dpiStages);
      assert.equal(after.telemetry.v4Settings.sleepSeconds, 300);
      assert.equal(after.telemetry.v4Settings.criticalLevel, 77);
    }
    assert.equal(
      m.sends.some(q => q[6] === 0 && q[7] === 147),
      false
    );
    await s.disconnect();
  }
});

test('V4 rotation firmware gate never substitutes dock firmware or writes unknown rotation values', async () => {
  for (const fault of [
    'old',
    'equal',
    'unknown',
    'unsupported-firmware',
    'unsupported-empty-firmware',
    'unsupported-rotation',
    'unknown-state',
    'unknown-angle'
  ]) {
    const m = new Mouse();
    m.productId = 0xe6;
    if (fault === 'old') m.mouseFirmware[2] = 17;
    if (fault === 'equal') m.mouseFirmware[3] = 8;
    if (fault === 'unknown') m.mouseFirmware.fill(255);
    if (fault === 'unknown-state') m.rotationState = 2;
    if (fault === 'unknown-angle') m.rotationRawAngle = 45;
    m.onRead = q => {
      if (fault === 'unsupported-empty-firmware' && q[6] === 0 && q[7] === 135) {
        const value = reply(q, [], 5);
        value.setUint8(5, 0);
        return recalculate(value);
      }
      return (fault === 'unsupported-firmware' && q[6] === 0 && q[7] === 135) ||
        (fault === 'unsupported-rotation' && q[6] === 11 && q[7] === 148)
        ? reply(q, [], 5)
        : m.respond(q);
    };
    const s = session(m),
      state = await s.connect();
    assert.equal(
      state.settingGroups.some(g => g.id === 'rotation'),
      false
    );
    const count = m.sends.length;
    await assert.rejects(s.setSettingGroup('rotation', { enabled: 1, degrees: 1 }, { confirm: true }), {
      code: 'unavailable'
    });
    assert.equal(m.sends.length, count);
    const after = (await s.setSleepTimeout(1, { confirm: true })).state;
    assert.deepEqual(after.telemetry.v4Settings.mouseFirmware, state.telemetry.v4Settings.mouseFirmware);
    assert.deepEqual(after.telemetry.v4Settings.rotation, state.telemetry.v4Settings.rotation);
    await s.disconnect();
  }
});

test('V4 rotation firmware drift, malformed replies and unrelated readback changes stop writes or success', async () => {
  for (const fault of [
    'preflight-firmware',
    'during-firmware',
    'rotation-profile',
    'ack-only',
    'opaque-firmware-after',
    'rotation-after'
  ]) {
    const m = new Mouse(),
      s = session(m);
    await s.connect();
    let fired = false;
    if (fault === 'preflight-firmware') m.mouseFirmware[3] = 8;
    m.onRead = q => {
      if (fault === 'ack-only' && q[6] === 11 && q[7] === 20) return reply(q, [1, 1, 5]);
      const value = m.respond(q);
      if (fault === 'during-firmware' && q[6] === 7 && q[7] === 129 && !fired) {
        m.mouseFirmware[3] = 8;
        fired = true;
      }
      if (fault === 'rotation-profile' && q[6] === 11 && q[7] === 148) {
        value.setUint8(8, 2);
        return recalculate(value);
      }
      if (q[6] === 11 && q[7] === 20) {
        if (fault === 'opaque-firmware-after') m.mouseFirmware[40] = 9;
        if (fault === 'rotation-after') m.rotationRawAngle = 6;
      }
      return value;
    };
    let events = 0;
    s.addEventListener('statechange', () => events++);
    m.sends = [];
    await assert.rejects(
      s.setSettingGroup('rotation', { enabled: 1, degrees: 5 }, { confirm: true }),
      /changed|profile|readback/
    );
    assert.equal(events, 0);
    assert.equal(
      m.sends.filter(q => q[7] < 128).length,
      ['ack-only', 'opaque-firmware-after', 'rotation-after'].includes(fault) ? 1 : 0
    );
    await s.disconnect();
  }
});

const unsupportedOptionalReply = query => {
  const result = reply(query, [], 5);
  result.setUint8(5, 0);
  return recalculate(result);
};
for (const [operation, key, missingGroup] of [
  ['sleep-timeout', '7:131', null],
  ['critical-level', '7:129', 'lowPowerThreshold'],
  ['receiver-indicators', '7:149', 'receiverIndicators'],
  ['proximity-state', '11:131', 'smartTracking'],
  ['proximity-lift', '11:139', 'smartTracking'],
  ['proximity-configuration', '11:133', 'smartTracking'],
  ['polling-rate', '0:192', 'lowPowerThreshold'],
  ['battery', '7:128', null],
  ['charging', '7:132', null]
])
  test(`V4 optional GET ${operation} preserves independent controls and DPI writes`, async () => {
    const m = new Mouse();
    m.productId = 0xe6;
    m.onRead = q => (`${q[6]}:${q[7]}` === key ? unsupportedOptionalReply(q) : m.respond(q));
    const s = session(m),
      before = await s.connect();
    assert.equal(before.dpi.current, 50000);
    assert.ok(
      before.featureIssues?.some(issue => issue.kind === 'read' && issue.message.includes(operation))
    );
    if (missingGroup)
      assert.equal(before.settingGroups?.some(group => group.id === missingGroup) ?? false, false);
    if (operation === 'sleep-timeout') {
      assert.equal(before.sleepTimeout, undefined);
      assert.equal(before.telemetry.v4Settings.sleepSeconds, undefined);
      const count = m.sends.length;
      await assert.rejects(s.setSleepTimeout(2, { confirm: true }), { code: 'unavailable' });
      assert.equal(m.sends.length, count);
    } else assert.ok(before.sleepTimeout);
    if (operation === 'polling-rate') {
      assert.equal(before.pollingRate, undefined);
      assert.equal(before.telemetry.pollingRateHz, undefined);
      const count = m.sends.length;
      await assert.rejects(s.setPollingRate(500, { confirm: true }), { code: 'unavailable' });
      assert.equal(m.sends.length, count);
    } else assert.equal(before.pollingRate.current, 1000);
    if (operation === 'battery') assert.equal(before.telemetry.batteryPercent, undefined);
    if (operation === 'charging') assert.equal(before.telemetry.charging, undefined);
    const after = (await s.setDpiStage(1, 900, { confirm: true })).state;
    assert.equal(after.telemetry.dpiStages[0].x, 900);
    assert.deepEqual(after.telemetry.v4Settings, before.telemetry.v4Settings);
    assert.deepEqual(after.telemetry.smartTracking, before.telemetry.smartTracking);
    assert.equal(m.sends.filter(q => q[7] < 128).length, 1);
    assert.equal(m.opened, true);
    await s.disconnect();
  });

test('V4 optional availability changes require refresh before SET and recover on a normal read', async () => {
  const m = new Mouse(),
    s = session(m);
  await s.connect();
  let unavailable = true;
  m.onRead = q => (unavailable && q[6] === 7 && q[7] === 131 ? unsupportedOptionalReply(q) : m.respond(q));
  m.sends = [];
  await assert.rejects(s.setDpi(800, { confirm: true }), /changed/);
  assert.equal(
    m.sends.some(q => q[7] < 128),
    false
  );
  assert.equal(m.opened, true);
  const refreshed = await s.read();
  assert.equal(refreshed.sleepTimeout, undefined);
  await s.setDpi(800, { confirm: true });
  unavailable = false;
  await assert.rejects(s.setDpi(900, { confirm: true }), /changed/);
  const restored = await s.read();
  assert.equal(restored.sleepTimeout.current, 5);
  assert.equal(
    restored.featureIssues?.some(issue => issue.message.includes('sleep-timeout')) ?? false,
    false
  );
  await s.setSleepTimeout(2, { confirm: true });
  await s.disconnect();
});

test('V4 optional field loss after SET cannot publish success', async () => {
  const m = new Mouse(),
    s = session(m);
  await s.connect();
  let written = false,
    events = 0;
  s.addEventListener('statechange', () => events++);
  m.onRead = q => {
    if (written && q[6] === 7 && q[7] === 131) return unsupportedOptionalReply(q);
    const value = m.respond(q);
    if (q[6] === 4 && q[7] === 6) written = true;
    return value;
  };
  m.sends = [];
  await assert.rejects(s.setDpi(800, { confirm: true }), /readback/);
  assert.equal(events, 0);
  assert.equal(m.sends.filter(q => q[7] < 128).length, 1);
  await tick();
  assert.equal(m.opened, false);
  await s.disconnect();
});

test('V4 optional GET does not downgrade mismatched, corrupt or disconnected reports', async () => {
  for (const fault of ['transaction', 'command', 'checksum', 'timeout', 'failed']) {
    const m = new Mouse(),
      s = session(m);
    m.onRead = q => {
      if (q[6] !== 7 || q[7] !== 131) return m.respond(q);
      const value = unsupportedOptionalReply(q);
      if (fault === 'transaction') value.setUint8(1, (q[1] + 1) % 32);
      if (fault === 'command') value.setUint8(7, 129);
      if (fault === 'checksum') value.setUint8(88, value.getUint8(88) ^ 1);
      if (fault === 'timeout') value.setUint8(0, 4);
      if (fault === 'failed') value.setUint8(0, 3);
      return fault === 'checksum' ? value : recalculate(value);
    };
    let events = 0;
    s.addEventListener('statechange', () => events++);
    await assert.rejects(s.connect());
    assert.equal(events, 0);
    await tick();
    assert.equal(m.opened, false);
    await s.disconnect();
  }
});

test('classic wired and receiver polling can be unsupported without hiding current DPI', async () => {
  for (const pid of [0xc0, 0xc1])
    for (const tableAvailable of [true, false]) {
      const candidate = getRazerCandidate(0x1532, pid),
        m = tableAvailable ? new FamilyMouse(candidate) : new CurrentDpiMouse(candidate),
        s = session(m);
      m.onRead = q => (q[6] === 0 && [133, 192].includes(q[7]) ? unsupportedOptionalReply(q) : m.respond(q));
      const state = await s.connect();
      assert.equal(state.pollingRate, undefined);
      assert.equal(state.telemetry.pollingRateHz, undefined);
      assert.ok(state.featureIssues.some(issue => issue.feature === 'polling-rate'));
      const count = m.sends.length;
      await assert.rejects(s.setPollingRate(500, { confirm: true }), { code: 'unavailable' });
      assert.equal(m.sends.length, count);
      const after = (await s.setDpi(2000, { confirm: true })).state;
      assert.equal(after.dpi.current, 2000);
      assert.equal(after.pollingRate, undefined);
      await s.disconnect();
    }
});

test('classic first table GET rejects corrupt framing while an uninterpretable valid table stays optional', async () => {
  for (const fault of ['transaction', 'command', 'checksum', 'failed']) {
    const m = new CurrentDpiMouse(getRazerCandidate(0x1532, 0xc1)),
      s = session(m);
    m.onRead = q => {
      if (q[6] !== 4 || q[7] !== 134) return m.respond(q);
      const value = unsupportedOptionalReply(q);
      if (fault === 'transaction') value.setUint8(1, q[1] ^ 1);
      if (fault === 'command') value.setUint8(7, 133);
      if (fault === 'checksum') value.setUint8(88, value.getUint8(88) ^ 1);
      if (fault === 'failed') value.setUint8(0, 3);
      return fault === 'checksum' ? value : recalculate(value);
    };
    let events = 0;
    s.addEventListener('statechange', () => events++);
    await assert.rejects(s.connect());
    assert.equal(events, 0);
    await tick();
    assert.equal(m.opened, false);
    await s.disconnect();
  }
});

// razer-read-boundaries-v5 split the four conditions that shared one `if` at the stage
// entry, and graded polling and charging separately. Record association stays fatal;
// the value conditions report the field as unread.
test('razer tolerant readers separate record association from value conditions', () => {
  const v4 = codec.RAZER_V4_PROFILE;
  const table = entries => {
    const bytes = new Uint8Array(80);
    bytes.set([1, 1, entries.length]);
    entries.forEach((entry, index) => bytes.set(entry, 3 + index * 7));
    return bytes;
  };
  const entry = (id, x, y, extra = [0, 0]) => [id, x >> 8, x & 255, y >> 8, y & 255, ...extra];

  // A stage numbered for a different slot is identity, and stays fatal.
  assert.throws(() => codec.readRazerDpiStages(table([entry(2, 800, 800)]), v4));

  // STAGE-ZERO, STAGE-CEILING and STAGE-EXTRA-WORD each leave one stage unread while the
  // others survive, and the slot is never dropped.
  for (const [bad, expected] of [
    [entry(2, 0, 800), /reported zero/],
    [entry(2, v4.dpiMax + 50, 800), /exceeds this build's/],
    [entry(2, 800, 800, [1, 0]), /reserved word/]
  ]) {
    const reading = codec.readRazerDpiStages(table([entry(1, 400, 400), bad, entry(3, 1600, 1600)]), v4);
    assert.equal(reading.stages.length, 3, 'an unread stage keeps its slot');
    assert.deepEqual(reading.stages[0], { x: 400, y: 400 });
    assert.equal(reading.stages[1], null);
    assert.deepEqual(reading.stages[2], { x: 1600, y: 1600 });
    assert.equal(reading.issues.length, 1);
    assert.match(reading.issues[0], expected);
    assert.throws(() =>
      codec.decodeRazerDpiStages(table([entry(1, 400, 400), bad, entry(3, 1600, 1600)]), v4)
    );
  }

  // POLLING: framing stays fatal; an unknown code and an out-of-set rate both keep the
  // raw code. The vendor's 100 Hz / 8000 Hz GET fallback is deliberately not copied.
  assert.throws(() => codec.readRazerPolling(Uint8Array.from([1]), v4));
  const unknownRate = codec.readRazerPolling(Uint8Array.from([1, 0x77]), v4);
  assert.equal(unknownRate.rate, null);
  assert.equal(unknownRate.raw, 0x77);
  assert.match(unknownRate.issue, /no substituted frequency/);
  assert.equal(codec.readRazerPolling(Uint8Array.from([1, 8]), v4).rate, 1000);

  // CHARGING: the vendor's Protocol25 names seven states, so a value above 1 leaves the
  // boolean unestablished and carries the name instead of collapsing to "not charging".
  assert.throws(() => codec.readRazerCharging(Uint8Array.from([0])));
  const fastCharge = codec.readRazerCharging(Uint8Array.from([0, 4]));
  assert.equal(fastCharge.charging, null, 'a multi-state value must not become a boolean');
  assert.equal(fastCharge.status, 4);
  assert.equal(fastCharge.statusName, 'FastCharging');
  assert.equal(fastCharge.issues.length, 1);
  const otherBattery = codec.readRazerCharging(Uint8Array.from([1, 1]));
  assert.equal(otherBattery.charging, null, 'an unbound battery id must not assert a charge state');
  assert.match(otherBattery.issues[0], /not assumed to describe the same battery/);
  assert.equal(codec.readRazerCharging(Uint8Array.from([0, 1])).charging, true);
  assert.equal(codec.decodeRazerCharging(Uint8Array.from([0, 0])), false);
  assert.throws(() => codec.decodeRazerCharging(Uint8Array.from([0, 4])));
});

test('a razer value this build cannot read costs the writes, not the device', async () => {
  // An unrecognised polling code. The vendor's own GET would substitute 100 Hz or
  // 8000 Hz here; reporting a substituted frequency as a reading is what this avoids.
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x00c1));
  Object.assign(mouse.collections[0], { usagePage: 1, usage: 2, featureReports: [] });
  mouse.rate = 0x77;
  const s = session(mouse);
  const state = await s.connect();
  assert.equal(state.pollingRate, undefined, 'no rate is offered for a code this build cannot read');
  assert.equal(state.telemetry.pollingRateHz, undefined, 'no substituted frequency is published');
  assert.equal(state.writeMode, 'read-only');
  const issue = (state.featureIssues ?? []).find(item => item.feature === 'polling-rate');
  assert.ok(issue, 'the unreadable field must be named');
  assert.equal(issue.kind, 'limitation');
  assert.match(issue.message, /no substituted frequency/);
  // The rest of the device is still readable.
  // The mock's active stage is the second row, so 1600 is the current DPI.
  assert.equal(state.telemetry.dpiX, 1600);

  // Pro review PR21-READONLY-WRITE-GATE: read-only was published but not enforced.
  // The DPI table and current DPI decode fine here, so requireDecodedConfiguration was
  // satisfied and a SET went out on a device this build had already declared read-only.
  // The refusal must also not close the session: it is a stale-read refusal, not a fault.
  let severed = 0;
  s.addEventListener('disconnect', () => {
    severed++;
  });
  const before = mouse.sends.length;
  await assert.rejects(s.setDpi(2000, { confirm: true }), /read-only/);
  assert.equal(
    mouse.sends.filter(q => q[6] === 4 && q[7] === 5).length,
    0,
    'no SET may reach a read-only device'
  );
  assert.equal(mouse.sends.length, before, 'a refused write sends nothing at all');
  assert.equal(severed, 0, 'refusing a write must not disconnect the device');
  assert.equal(mouse.opened, true);
  // Still readable afterwards, with the same limitation.
  const again = await s.read();
  assert.equal(again.writeMode, 'read-only');
  assert.equal(again.telemetry.dpiX, 1600);
  await s.disconnect();

  // A readable rate keeps every affordance.
  const good = new FamilyMouse(getRazerCandidate(0x1532, 0x00c1));
  Object.assign(good.collections[0], { usagePage: 1, usage: 2, featureReports: [] });
  const clean = session(good);
  const ok = await clean.connect();
  assert.equal(ok.writeMode, 'experimental-device');
  assert.equal(ok.featureIssues, undefined);
  assert.ok(ok.pollingRate);
  await clean.disconnect();
});

const brightnessGroup = state => state.settingGroups?.find(group => group.id === 'overallBrightness');
const brightnessSets = mouse => mouse.sends.filter(q => q[6] === 15 && q[7] === 4);
const brightnessGet = q => q[6] === 15 && q[7] === 132;
const smartReelGet = q => q[6] === 2 && q[7] === 0x97;
const smartReelSets = mouse => mouse.sends.filter(q => q[6] === 2 && q[7] === 0x17);
const smartReelGroup = state => state.settingGroups?.find(group => group.id === 'scrollSmartReel');

test('Smart Reel exact source vectors require classic format, transaction 1f and numeric 0/1', () => {
  const profile = getRazerCandidate(0x1532, 0x99).profile,
    query = { operation: 'scroll-smart-reel', transaction: 0x1f },
    get = codec.encodeRazerRead(query, profile);
  assert.equal(Buffer.from(get).toString('hex'), '001f0000000202970100'.padEnd(176, '0') + '9600');
  for (const enabled of [0, 1]) {
    const write = { operation: 'set-scroll-smart-reel', transaction: 0x1f, enabled },
      packet = codec.encodeRazerWrite(write, profile);
    assert.equal(
      Buffer.from(packet).toString('hex'),
      ('001f00000002021701' + (enabled ? '01' : '00')).padEnd(176, '0') + (enabled ? '17' : '16') + '00'
    );
    assert.equal(codec.decodeRazerReply(reply(packet, [0xab, 0xcd]), write, profile).status, 'ready');
    assert.throws(() => codec.decodeRazerReply(reply(packet, [], 5), write, profile));
  }
  for (const enabled of [-1, 2, 255, 0.5, NaN, Infinity, true, '1', undefined])
    assert.throws(() =>
      codec.encodeRazerWrite({ operation: 'set-scroll-smart-reel', transaction: 31, enabled }, profile)
    );
  assert.throws(() => codec.encodeRazerRead(query));
  assert.throws(() => codec.encodeRazerRead({ ...query, transaction: 0xff }, profile));
  assert.deepEqual([...codec.decodeRazerReply(reply(get, [0xab, 1]), query, profile).payload], [0xab, 1]);
  assert.throws(
    () => codec.decodeRazerReply(unsupportedOptionalReply(get), query, profile),
    codec.RazerUnsupportedRead
  );
  assert.throws(() => codec.decodeRazerReply(new DataView(new ArrayBuffer(89)), query, profile));
  for (const [offset, value] of [
    [0, 3],
    [0, 4],
    [0, 6],
    [1, 0xff],
    [2, 1],
    [3, 1],
    [4, 1],
    [5, 1],
    [6, 3],
    [7, 0x17],
    [89, 1]
  ]) {
    const malformed = reply(get, [0xab, 1]);
    malformed.setUint8(offset, value);
    recalculate(malformed);
    assert.throws(() => codec.decodeRazerReply(malformed, query, profile));
  }
  const corrupt = reply(get, [0xab, 1]);
  corrupt.setUint8(88, corrupt.getUint8(88) ^ 1);
  assert.throws(() => codec.decodeRazerReply(corrupt, query, profile));
  assert.deepEqual(
    RAZER_CANDIDATES.filter(candidate => candidate.scrollSmartReel).map(candidate => candidate.productId),
    [0x99, 0xcb]
  );
});

for (const pid of [0x99, 0xcb]) {
  test(`Smart Reel ${pid.toString(16)} reads after brightness and toggles with one SET plus independent GET`, async t => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, pid)),
      s = session(mouse);
    t.after(() => s.disconnect());
    const connected = await s.connect();
    assert.deepEqual(
      connected.settingGroups.map(group => group.id),
      ['overallBrightness', 'scrollSmartReel']
    );
    assert.deepEqual(smartReelGroup(connected).fields[0], {
      key: 'enabled',
      label: { zh: '启用', en: 'Enabled' },
      kind: 'boolean',
      current: 0,
      options: [0, 1]
    });
    assert.deepEqual(
      mouse.sends.map(q => `${q[6]}:${q[7]}`),
      ['4:133', '0:133', '4:134', '15:132', '2:151', '4:133', '0:133', '4:134', '15:132', '2:151', '0:129']
    );
    const table = mouse.table.slice(),
      rate = mouse.rate,
      brightness = mouse.overallBrightness;
    for (const enabled of [1, 0]) {
      mouse.sends = [];
      const result = await s.setSettingGroup('scrollSmartReel', { enabled }, { confirm: true });
      assert.equal(smartReelGroup(result.state).fields[0].current, enabled);
      assert.equal(result.transition, undefined);
      assert.equal(smartReelSets(mouse).length, 1);
      assert.deepEqual([...smartReelSets(mouse)[0].slice(1, 10)], [31, 0, 0, 0, 2, 2, 0x17, 1, enabled]);
      const at = mouse.sends.findIndex(q => q[6] === 2 && q[7] === 0x17);
      assert.equal(mouse.sends.slice(at + 1).filter(smartReelGet).length, 2);
      assert.equal(mouse.sends.filter(q => !(q[7] & 128)).length, 1);
      assert.deepEqual(mouse.table, table);
      assert.equal(mouse.rate, rate);
      assert.equal(mouse.overallBrightness, brightness);
    }
  });
  test(`Smart Reel ${pid.toString(16)} unsupported reads stay independent of brightness`, async t => {
    for (const unavailable of ['smart', 'brightness', 'both']) {
      const mouse = new FamilyMouse(getRazerCandidate(0x1532, pid)),
        s = session(mouse);
      t.after(() => s.disconnect());
      mouse.onRead = q =>
        (unavailable !== 'brightness' && smartReelGet(q)) || (unavailable !== 'smart' && brightnessGet(q))
          ? unsupportedOptionalReply(q)
          : mouse.respond(q);
      const state = await s.connect();
      assert.equal(!!smartReelGroup(state), unavailable === 'brightness');
      assert.equal(!!brightnessGroup(state), unavailable === 'smart');
      if (unavailable === 'both') assert.equal(state.settingGroups, undefined);
      assert.equal(state.writeMode, 'experimental-device');
      assert.ok(state.dpi);
      if (unavailable !== 'brightness') {
        const before = mouse.sends.length;
        await assert.rejects(s.setSettingGroup('scrollSmartReel', { enabled: 1 }, { confirm: true }));
        assert.equal(mouse.sends.length, before);
      }
    }
  });
  test(`Smart Reel ${pid.toString(16)} unknown raw values keep all settings read-only and recover on refresh`, async t => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, pid)),
      s = session(mouse);
    t.after(() => s.disconnect());
    for (const raw of [2, 255]) {
      mouse.smartReel = raw;
      const state = raw === 2 ? await s.connect() : await s.read();
      assert.equal(smartReelGroup(state), undefined);
      assert.equal(state.writeMode, 'read-only');
      assert.match(
        state.featureIssues.find(issue => issue.feature === 'buttons').message,
        new RegExp(`raw preference ${raw}`)
      );
      assert.ok(state.dpi && state.pollingRate && brightnessGroup(state));
      const before = mouse.sends.length;
      await assert.rejects(s.setDpi(2400, { confirm: true }), error => error.code === 'read-only');
      await assert.rejects(
        s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true }),
        error => error.code === 'read-only'
      );
      assert.equal(mouse.sends.length, before);
    }
    mouse.smartReel = 1;
    const recovered = await s.read();
    assert.equal(smartReelGroup(recovered).fields[0].current, 1);
    assert.equal(recovered.writeMode, 'experimental-device');
    assert.equal(recovered.featureIssues, undefined);
  });
}

test('Smart Reel shape/consent validation is before I/O, drafts are captured and same values send no SET', async t => {
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
    s = session(mouse),
    phases = [];
  t.after(() => s.disconnect());
  await s.connect();
  const before = mouse.sends.length;
  await assert.rejects(s.setSettingGroup('scrollSmartReel', { enabled: 1 }));
  for (const values of [
    null,
    {},
    [],
    { enabled: undefined },
    { enabled: true },
    { enabled: '1' },
    { enabled: 2 },
    { enabled: 0.5 },
    { enabled: NaN },
    { enabled: 1, other: 0 }
  ])
    await assert.rejects(s.setSettingGroup('scrollSmartReel', values, { confirm: true }));
  assert.equal(mouse.sends.length, before);
  s.addEventListener('writephasechange', event => phases.push(event.detail));
  await s.setSettingGroup('scrollSmartReel', { enabled: 0 }, { confirm: true });
  assert.deepEqual(phases, ['checking']);
  assert.equal(smartReelSets(mouse).length, 0);
  const values = { enabled: 1 },
    pending = s.setSettingGroup('scrollSmartReel', values, { confirm: true });
  values.enabled = 0;
  assert.equal(smartReelGroup((await pending).state).fields[0].current, 1);
  assert.equal(smartReelSets(mouse).length, 1);
});

for (const drift of ['raw', 'unsupported', 'unknown', 'queued'])
  test(`Smart Reel ${drift} fresh preflight rejects without an extra SET`, async t => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0xcb)),
      s = session(mouse);
    t.after(() => s.disconnect());
    await s.connect();
    if (drift === 'queued') {
      const first = s.setSettingGroup('scrollSmartReel', { enabled: 1 }, { confirm: true });
      const second = s.setSettingGroup('scrollSmartReel', { enabled: 0 }, { confirm: true });
      const rejection = assert.rejects(second, error => error.code === 'stale');
      await first;
      await rejection;
      assert.equal(smartReelSets(mouse).length, 1);
    } else {
      if (drift === 'unsupported')
        mouse.onRead = q => (smartReelGet(q) ? unsupportedOptionalReply(q) : mouse.respond(q));
      else mouse.smartReel = drift === 'unknown' ? 2 : 1;
      await assert.rejects(s.setSettingGroup('scrollSmartReel', { enabled: 1 }, { confirm: true }), error =>
        ['stale', 'read-only'].includes(error.code)
      );
      assert.equal(smartReelSets(mouse).length, 0);
    }
  });

for (const fault of ['unchanged', 'brightness', 'table', 'set-unsupported', 'get-unsupported'])
  test(`Smart Reel ${fault} after ACK never publishes success or retries SET`, async t => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
      s = session(mouse);
    t.after(() => s.disconnect());
    await s.connect();
    let publications = 0,
      written = false;
    s.addEventListener('statechange', () => publications++);
    mouse.onRead = q => {
      if (q[6] === 2 && q[7] === 0x17) {
        written = true;
        if (fault === 'unchanged') return reply(q, [0xab, 0xcd]);
        if (fault === 'set-unsupported') return reply(q, [0, 0], 5);
        const ack = mouse.respond(q);
        if (fault === 'brightness') mouse.overallBrightness++;
        if (fault === 'table') mouse.table[4]++;
        return ack;
      }
      if (written && smartReelGet(q) && fault === 'get-unsupported') return unsupportedOptionalReply(q);
      return mouse.respond(q);
    };
    await assert.rejects(
      s.setSettingGroup('scrollSmartReel', { enabled: 1 }, { confirm: true }),
      error => error.mayHaveChanged === true
    );
    assert.equal(publications, 0);
    assert.equal(smartReelSets(mouse).length, 1);
  });

for (const fault of ['unknown-drift', 'availability', 'checksum', 'transaction', 'size', 'status'])
  test(`Smart Reel ${fault} GET cannot silently become a false preference`, async t => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0xcb)),
      s = session(mouse);
    t.after(() => s.disconnect());
    let reads = 0;
    mouse.onRead = q => {
      if (!smartReelGet(q)) return mouse.respond(q);
      if (fault === 'unknown-drift') return reply(q, [0xab, 2 + reads++]);
      if (fault === 'availability') return reads++ ? unsupportedOptionalReply(q) : mouse.respond(q);
      const malformed = mouse.respond(q);
      if (fault === 'checksum') malformed.setUint8(88, malformed.getUint8(88) ^ 1);
      if (fault === 'transaction') malformed.setUint8(1, 0xff);
      if (fault === 'size') malformed.setUint8(5, 1);
      if (fault === 'status') malformed.setUint8(0, 6);
      return fault === 'checksum' ? malformed : recalculate(malformed);
    };
    await assert.rejects(s.connect());
    assert.equal(smartReelSets(mouse).length, 0);
  });

test('all other family writes check and preserve the raw Smart Reel preference', async t => {
  const operations = [
    s => s.setDpi(2400, { confirm: true }),
    s => s.setDpiStage(1, 1200, { confirm: true }),
    s => s.setActiveDpiStage(1, { confirm: true }),
    s => s.setPollingRate(500, { confirm: true }),
    s => s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true })
  ];
  for (const operation of operations)
    for (const afterSet of [false, true]) {
      const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
        s = session(mouse);
      t.after(() => s.disconnect());
      await s.connect();
      let publications = 0;
      s.addEventListener('statechange', () => publications++);
      if (afterSet)
        mouse.onRead = q => {
          const response = mouse.respond(q);
          if (!(q[7] & 128)) mouse.smartReel = 1;
          return response;
        };
      else mouse.smartReel = 1;
      await assert.rejects(operation(s), error =>
        afterSet ? error.code === 'readback-mismatch' && error.mayHaveChanged : error.code === 'stale'
      );
      assert.equal(publications, 0);
      assert.equal(mouse.sends.filter(q => !(q[7] & 128)).length, afterSet ? 1 : 0);
      assert.equal(smartReelSets(mouse).length, 0);
    }
});

test('Smart Reel busy replies poll once-sent SET and cancellation keeps uncertain outcome', async t => {
  for (const cancel of [false, true]) {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
      s = session(mouse);
    t.after(() => s.disconnect());
    await s.connect();
    let polls = 0;
    mouse.onRead = q => {
      if (q[6] !== 2 || q[7] !== 0x17) return mouse.respond(q);
      if (cancel) {
        s.cancel();
        return mouse.respond(q);
      }
      return polls++ < 2 ? reply(q, [0, 0], 1) : mouse.respond(q);
    };
    const pending = s.setSettingGroup('scrollSmartReel', { enabled: 1 }, { confirm: true });
    if (cancel) await assert.rejects(pending, error => error.mayHaveChanged === true);
    else assert.equal(smartReelGroup((await pending).state).fields[0].current, 1);
    assert.equal(smartReelSets(mouse).length, 1);
  }
});

test('overall brightness source vectors and response association preserve only the proven byte contract', () => {
  const profile = getRazerCandidate(0x1532, 0x99).profile;
  const vector = (header, checksum) =>
    Uint8Array.from(Buffer.from(header + '00'.repeat(77) + checksum + '00', 'hex'));
  const get = { operation: 'overall-brightness', transaction: 31 };
  assert.deepEqual(codec.encodeRazerRead(get, profile), vector('001f000000030f84010000', '89'));
  for (const [level, hex, checksum] of [
    [0, '00', '09'],
    [128, '80', '89'],
    [255, 'ff', 'f6']
  ]) {
    const q = { operation: 'set-overall-brightness', transaction: 31, level };
    assert.deepEqual(codec.encodeRazerWrite(q, profile), vector('001f000000030f040100' + hex, checksum));
    assert.equal(
      codec.decodeRazerReply(reply(codec.encodeRazerWrite(q, profile), [0, 0, 0]), q, profile).status,
      'ready'
    );
    assert.throws(() => codec.encodeRazerWrite(q));
  }
  for (const level of [-1, 0.5, NaN, Infinity, 256])
    assert.throws(() =>
      codec.encodeRazerWrite({ operation: 'set-overall-brightness', transaction: 31, level }, profile)
    );
  assert.throws(() => codec.encodeRazerRead(get));
  const frame = codec.encodeRazerRead(get, profile);
  assert.equal(
    codec.decodeRazerOverallBrightness(codec.decodeRazerReply(reply(frame, [9, 8, 0]), get, profile).payload),
    0
  );
  assert.throws(() => codec.decodeRazerOverallBrightness(new Uint8Array(2)));
  assert.equal(codec.decodeRazerReply(reply(frame, [0, 0, 127], 1), get, profile).status, 'busy');
  assert.throws(
    () => codec.decodeRazerReply(unsupportedOptionalReply(frame), get, profile),
    codec.RazerUnsupportedRead
  );
  for (const [offset, value] of [
    [1, 255],
    [6, 7],
    [7, 4],
    [5, 2],
    [0, 3],
    [0, 4],
    [2, 1],
    [4, 1],
    [89, 1]
  ]) {
    const bad = reply(frame, [0, 0, 127]);
    bad.setUint8(offset, value);
    recalculate(bad);
    assert.throws(() => codec.decodeRazerReply(bad, get, profile));
  }
  const bad = reply(frame, [0, 0, 127]);
  bad.setUint8(88, bad.getUint8(88) ^ 1);
  assert.throws(() => codec.decodeRazerReply(bad, get, profile));
});

test('both exact brightness models expose raw zero and write 127 to 128 once with independent GET', async () => {
  await Promise.all(
    [0x99, 0xcb].map(async pid => {
      const mouse = new FamilyMouse(getRazerCandidate(0x1532, pid)),
        s = session(mouse);
      mouse.overallBrightness = 0;
      assert.equal(brightnessGroup(await s.connect()).fields[0].current, 0);
      mouse.overallBrightness = 127;
      await s.read();
      const result = await s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true });
      assert.equal(brightnessGroup(result.state).fields[0].current, 128);
      assert.equal(result.transition, undefined);
      assert.equal(brightnessSets(mouse).length, 1);
      assert.deepEqual([...brightnessSets(mouse)[0].slice(8, 11)], [1, 0, 128]);
      const at = mouse.sends.findIndex(q => q[6] === 15 && q[7] === 4);
      assert.equal(mouse.sends.slice(at + 1).filter(brightnessGet).length, 2);
      assert.ok(
        mouse.sends.filter(q => q[6] === 4).every(q => q[1] === getRazerCandidate(0x1532, pid).dpiTransaction)
      );
      await s.disconnect();
    })
  );
});

test('brightness validates consent, exact fields and captured primitive; no-op emits no write phases', async () => {
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
    phases = [],
    s = session(mouse);
  s.addEventListener('writephasechange', event => phases.push(event.detail));
  await s.connect();
  const sent = mouse.sends.length;
  await assert.rejects(s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: false }));
  for (const values of [
    {},
    { level: 128, extra: 1 },
    { level: -1 },
    { level: 256 },
    { level: 1.5 },
    { level: NaN }
  ])
    await assert.rejects(s.setSettingGroup('overallBrightness', values, { confirm: true }));
  assert.equal(mouse.sends.length, sent);
  phases.length = 0;
  assert.equal(
    brightnessGroup((await s.setSettingGroup('overallBrightness', { level: 127 }, { confirm: true })).state)
      .fields[0].current,
    127
  );
  assert.equal(brightnessSets(mouse).length, 0);
  assert.deepEqual(phases, ['checking']);
  const values = { level: 128 };
  const pending = s.setSettingGroup('overallBrightness', values, { confirm: true });
  values.level = 255;
  assert.equal(brightnessGroup((await pending).state).fields[0].current, 128);
  await s.disconnect();
});

test('unsupported brightness isolates the group while DPI and polling remain writable', async () => {
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0xcb)),
    s = session(mouse);
  mouse.onRead = q => (brightnessGet(q) ? unsupportedOptionalReply(q) : mouse.respond(q));
  const state = await s.connect();
  assert.equal(brightnessGroup(state), undefined);
  assert.ok(state.featureIssues.some(issue => issue.feature === 'lighting' && issue.kind === 'read'));
  const before = mouse.sends.length;
  await assert.rejects(s.setSettingGroup('overallBrightness', { level: 1 }, { confirm: true }));
  assert.equal(mouse.sends.length, before);
  assert.equal((await s.setDpi(1800, { confirm: true })).state.dpi.current, 1800);
  assert.equal((await s.setPollingRate(500, { confirm: true })).state.pollingRate.current, 500);
  assert.equal(brightnessSets(mouse).length, 0);
  await s.disconnect();
});

for (const drift of ['raw', 'availability', 'queued'])
  test(`brightness ${drift} drift rejects stale writes without SET`, async () => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
      s = session(mouse);
    await s.connect();
    if (drift === 'queued') {
      const first = s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true });
      const second = s.setSettingGroup('overallBrightness', { level: 129 }, { confirm: true });
      const rejected = assert.rejects(second, error => error.code === 'stale');
      await first;
      await rejected;
      assert.equal(brightnessSets(mouse).length, 1);
    } else {
      if (drift === 'raw') mouse.overallBrightness = 128;
      else mouse.onRead = q => (brightnessGet(q) ? unsupportedOptionalReply(q) : mouse.respond(q));
      await assert.rejects(
        s.setSettingGroup('overallBrightness', { level: 129 }, { confirm: true }),
        error => error.code === 'stale'
      );
      assert.equal(brightnessSets(mouse).length, 0);
      assert.equal(mouse.opened, true);
      await assert.rejects(s.setDpi(1800, { confirm: true }));
      await s.read();
    }
    await s.disconnect();
  });

for (const fault of [
  'unchanged',
  'unsupported',
  'timeout',
  'unplug',
  'ack-again',
  'dpi',
  'table',
  'rate',
  'set-unsupported'
])
  test(`brightness ${fault} after SET retires without publishing success or retry`, async () => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
      s = session(mouse);
    await s.connect();
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    let written = false;
    mouse.onRead = q => {
      if (q[6] === 15 && q[7] === 4) {
        written = true;
        if (fault === 'unchanged') return reply(q, [0, 0, 0]);
        if (fault === 'set-unsupported') return reply(q, [], 5);
        const ack = mouse.respond(q);
        if (fault === 'dpi') mouse.table[12]++;
        if (fault === 'table') mouse.table[4]++;
        if (fault === 'rate') mouse.rate = 2;
        return ack;
      }
      if (written && brightnessGet(q)) {
        if (fault === 'unsupported') return unsupportedOptionalReply(q);
        if (fault === 'timeout') return reply(q, [0, 0, 0], 4);
        if (fault === 'unplug') {
          mouse.opened = false;
          throw new Error('Disconnected');
        }
        if (fault === 'ack-again') {
          const ack = reply(q, [0, 0, 128]);
          ack.setUint8(7, 4);
          return recalculate(ack);
        }
      }
      return mouse.respond(q);
    };
    await assert.rejects(
      s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true }),
      error => error.mayHaveChanged === true
    );
    assert.equal(brightnessSets(mouse).length, 1);
    assert.equal(publications, 0);
    await assert.rejects(s.read());
    assert.equal(brightnessSets(mouse).length, 1);
  });

for (const fault of ['unstable', 'bad-checksum', 'wrong-transaction', 'wrong-command', 'failed', 'size'])
  test(`brightness ${fault} GET remains fatal rather than optional`, async () => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0xcb)),
      s = session(mouse);
    let reads = 0,
      publications = 0;
    s.addEventListener('statechange', () => publications++);
    mouse.onRead = q => {
      if (!brightnessGet(q)) return mouse.respond(q);
      if (fault === 'unstable') return reply(q, [0, 0, reads++]);
      const bad = unsupportedOptionalReply(q);
      if (fault === 'bad-checksum') bad.setUint8(88, bad.getUint8(88) ^ 1);
      else {
        if (fault === 'wrong-transaction') bad.setUint8(1, 255);
        if (fault === 'wrong-command') bad.setUint8(7, 4);
        if (fault === 'failed' || fault === 'size') {
          bad.setUint8(0, fault === 'failed' ? 3 : 2);
          bad.setUint8(5, 2);
        }
        recalculate(bad);
      }
      return bad;
    };
    await assert.rejects(s.connect());
    assert.equal(publications, 0);
    assert.equal(brightnessSets(mouse).length, 0);
  });

test('brightness busy replies poll the same GET and SET without resending', async () => {
  const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
    s = session(mouse);
  let last;
  mouse.onRead = q => {
    if (q[6] === 15 && q !== last) {
      last = q;
      return reply(q, [0, 0, 0], 1);
    }
    return mouse.respond(q);
  };
  await s.connect();
  assert.equal(
    brightnessGroup((await s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true })).state)
      .fields[0].current,
    128
  );
  assert.equal(brightnessSets(mouse).length, 1);
  await s.disconnect();
});

test('all non-target candidates retain their connect/read/DPI/polling traces and reject brightness without I/O', async () => {
  const traces = [];
  await Promise.all(
    RAZER_CANDIDATES.filter(candidate => !candidate.overallBrightness).map(async candidate => {
      const mouse = new FamilyMouse(candidate),
        s = session(mouse);
      const exchanges = [],
        send = mouse.sendFeatureReport.bind(mouse),
        receive = mouse.receiveFeatureReport.bind(mouse);
      mouse.sendFeatureReport = async (id, bytes) => {
        exchanges.push({ direction: 'send', reportId: id, hex: Buffer.from(bytes).toString('hex') });
        return send(id, bytes);
      };
      mouse.receiveFeatureReport = async id => {
        const view = await receive(id);
        exchanges.push({
          direction: 'receive',
          reportId: id,
          hex: Buffer.from(view.buffer, view.byteOffset, view.byteLength).toString('hex')
        });
        return view;
      };
      await s.connect();
      await s.read();
      await s.setDpi(2400, { confirm: true });
      await s.setPollingRate(500, { confirm: true });
      assert.equal(
        mouse.sends.some(q => q[6] === 15 || q[6] === 2),
        false
      );
      const before = mouse.sends.length;
      await assert.rejects(s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true }));
      await assert.rejects(s.setSettingGroup('scrollSmartReel', { enabled: 1 }, { confirm: true }));
      assert.equal(mouse.sends.length, before);
      if (candidate.profile.format === 'captured-v4') {
        assert.deepEqual(
          mouse.sends.slice(0, snapshotReads(candidate.productId).length).map(q => `${q[6]}:${q[7]}`),
          snapshotReads(candidate.productId)
        );
      } else {
        const pass = ['4:133', candidate.profile.polling === 'legacy' ? '0:133' : '0:192', '4:134'];
        const snapshot = [
          ...(candidate.battery ? ['7:128'] : []),
          ...(candidate.charging ? ['7:132'] : []),
          ...pass,
          ...pass
        ];
        assert.deepEqual(
          mouse.sends.slice(0, snapshot.length).map(q => `${q[6]}:${q[7]}`),
          snapshot
        );
      }
      traces.push({ productId: candidate.productId, exchanges });
      await s.disconnect();
    })
  );
  if (process.env.RAZER_SMART_REEL_TRACE_PATH)
    await writeFile(
      process.env.RAZER_SMART_REEL_TRACE_PATH,
      JSON.stringify(
        traces.sort((a, b) => a.productId - b.productId),
        null,
        2
      ) + '\n'
    );
});

for (const fault of ['availability', 'persistent-busy', 'late-cancel'])
  test(`brightness ${fault} prevents publication and late work cannot revive the session`, async () => {
    const mouse = new FamilyMouse(getRazerCandidate(0x1532, 0x99)),
      s = session(mouse);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    if (fault === 'availability') {
      let reads = 0;
      mouse.onRead = q => (brightnessGet(q) && reads++ > 0 ? unsupportedOptionalReply(q) : mouse.respond(q));
      await assert.rejects(s.connect(), error => error.code === 'changed-during-read');
    } else if (fault === 'persistent-busy') {
      mouse.onRead = q => (brightnessGet(q) ? reply(q, [0, 0, 0], 1) : mouse.respond(q));
      await assert.rejects(s.connect());
      assert.equal(mouse.sends.filter(brightnessGet).length, 1);
    } else {
      await s.connect();
      publications = 0;
      let resolveAck, entered;
      const waiting = new Promise(resolve => {
        entered = resolve;
      });
      mouse.onRead = q => {
        if (q[6] === 15 && q[7] === 4) {
          entered();
          return new Promise(resolve => {
            resolveAck = () => resolve(mouse.respond(q));
          });
        }
        return mouse.respond(q);
      };
      const mutation = s.setSettingGroup('overallBrightness', { level: 128 }, { confirm: true });
      const rejected = assert.rejects(mutation, error => error.mayHaveChanged === true);
      await waiting;
      s.cancel();
      const sent = mouse.sends.length;
      resolveAck();
      await rejected;
      await tick();
      assert.equal(mouse.sends.length, sent);
      assert.equal(brightnessSets(mouse).length, 1);
    }
    assert.equal(publications, 0);
    await assert.rejects(s.read());
  });

test('standard firmware uses the independent literal 00:81 oracle and the complete u8 domain', () => {
  const query = { operation: 'standard-firmware', transaction: 0x1f },
    profile = getRazerCandidate(0x1532, 0x99).profile;
  const request = '001f000000020081' + '00'.repeat(80) + '8300';
  const response = '021f000000020081010c' + '00'.repeat(78) + '8e00';
  assert.equal(Buffer.from(codec.encodeRazerRead(query, profile)).toString('hex'), request);
  const bytes = Uint8Array.from(Buffer.from(response, 'hex'));
  assert.equal(
    codec.decodeRazerStandardFirmware(
      codec.decodeRazerReply(new DataView(bytes.buffer), query, profile).payload
    ),
    '1.12'
  );
  for (const pair of [
    [0, 0],
    [255, 255],
    [0, 255],
    [255, 0]
  ])
    assert.equal(codec.decodeRazerStandardFirmware(Uint8Array.from(pair)), pair.join('.'));
  assert.throws(() => codec.encodeRazerRead(query));
  assert.throws(() => codec.encodeRazerRead(query, codec.RAZER_V4_PROFILE));
  assert.throws(() => codec.encodeRazerRead({ ...query, transaction: 0xff }, profile));
  for (const c of RAZER_CANDIDATES) assert.equal(c.firmware, [0x99, 0xcb].includes(c.productId));
});

test('Basilisk firmware is fresh at every publication, unsupported is optional and recovery replaces omission', async t => {
  for (const pid of [0x99, 0xcb]) {
    const m = new FamilyMouse(getRazerCandidate(0x1532, pid)),
      s = session(m),
      published = [];
    t.after(() => s.disconnect());
    s.addEventListener('statechange', e => published.push(e.detail));
    assert.equal((await s.connect()).telemetry.firmware, '1.12');
    m.firmware = [255, 255];
    assert.equal((await s.read()).telemetry.firmware, '255.255');
    m.onRead = q => {
      if (q[6] !== 0 || q[7] !== 129) return m.respond(q);
      const r = reply(q, [], 5);
      r.setUint8(5, 0);
      return recalculate(r);
    };
    const absent = await s.read();
    assert.equal(Object.hasOwn(absent.telemetry, 'firmware'), false);
    assert.equal(absent.writeMode, 'experimental-device');
    assert.ok(absent.dpi && absent.pollingRate);
    assert.deepEqual(
      absent.settingGroups.map(g => g.id),
      ['overallBrightness', 'scrollSmartReel']
    );
    assert.deepEqual(
      absent.featureIssues.map(({ kind, feature }) => ({ kind, feature })),
      [{ kind: 'read', feature: 'sensor' }]
    );
    m.onRead = undefined;
    m.firmware = [0, 0];
    assert.equal((await s.read()).telemetry.firmware, '0.0');
    m.firmware = [2, 19];
    assert.equal((await s.setDpi(2400, { confirm: true })).state.telemetry.firmware, '2.19');
    assert.equal(
      (await s.setSettingGroup('scrollSmartReel', { enabled: 0 }, { confirm: true })).state.telemetry
        .firmware,
      '2.19'
    );
    assert.equal(m.sends.filter(q => q[6] === 0 && q[7] === 129).length, 6);
    assert.deepEqual(
      published.map(x => x.telemetry.firmware),
      ['1.12', '255.255', undefined, '0.0', '2.19', '2.19']
    );
  }
});

test('firmware framing failures stay fatal, including corrupt unsupported frames and eight busy replies', async t => {
  const faults = [
    'length',
    'crc',
    'transaction',
    'class',
    'command',
    'remaining',
    'protocol',
    'trailing',
    'size',
    'status',
    'unsupported-crc',
    'unsupported-header',
    'busy'
  ];
  for (const pid of [0x99, 0xcb])
    for (const fault of faults) {
      const m = new FamilyMouse(getRazerCandidate(0x1532, pid)),
        s = session(m);
      t.after(() => s.disconnect());
      let receives = 0,
        publications = 0;
      s.addEventListener('statechange', () => publications++);
      m.onRead = q => {
        if (q[6] !== 0 || q[7] !== 129) return m.respond(q);
        receives++;
        if (fault === 'length') return new DataView(new ArrayBuffer(89));
        const r = reply(
          q,
          [1, 12],
          fault.startsWith('unsupported') ? 5 : fault === 'busy' ? 1 : fault === 'status' ? 9 : 2
        );
        const offset = {
          transaction: 1,
          remaining: 2,
          protocol: 4,
          class: 6,
          command: 7,
          trailing: 89,
          size: 5,
          'unsupported-header': 1
        }[fault];
        if (offset !== undefined) r.setUint8(offset, r.getUint8(offset) ^ 1);
        recalculate(r);
        if (fault === 'crc' || fault === 'unsupported-crc') r.setUint8(88, r.getUint8(88) ^ 1);
        return r;
      };
      await assert.rejects(s.connect());
      assert.equal(publications, 0);
      assert.equal(receives, fault === 'busy' ? 8 : 1);
      assert.equal(m.sends.filter(q => q[6] === 0 && q[7] === 129).length, 1);
    }
});

test('firmware failure after SET preserves uncertainty and never returns success or resends SET', async t => {
  for (const pid of [0x99, 0xcb]) {
    const m = new FamilyMouse(getRazerCandidate(0x1532, pid)),
      s = session(m);
    t.after(() => s.disconnect());
    await s.connect();
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    m.onRead = q => {
      if (q[6] !== 0 || q[7] !== 129) return m.respond(q);
      const r = reply(q, [1, 12]);
      r.setUint8(88, r.getUint8(88) ^ 1);
      return r;
    };
    await assert.rejects(s.setDpi(2400, { confirm: true }), e => e.mayHaveChanged === true);
    assert.equal(publications, 0);
    assert.equal(m.sends.filter(q => q[6] === 4 && q[7] === 5).length, 1);
  }
});

test('cancelled firmware receive never publishes its late version', async t => {
  for (const pid of [0x99, 0xcb]) {
    const m = new FamilyMouse(getRazerCandidate(0x1532, pid)),
      s = session(m);
    t.after(() => s.disconnect());
    let release, entered;
    const ready = new Promise(resolve => (entered = resolve));
    m.onRead = q => {
      if (q[6] !== 0 || q[7] !== 129) return m.respond(q);
      entered();
      return new Promise(resolve => (release = () => resolve(reply(q, [9, 9]))));
    };
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    const pending = s.connect();
    const rejected = assert.rejects(pending);
    await ready;
    const closing = s.disconnect();
    release();
    await rejected;
    await closing;
    await tick();
    assert.equal(publications, 0);
  }
});
