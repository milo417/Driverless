import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  appType: 'custom',
  configFile: false,
  root,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true }
});
after(() => vite.close());
const { createMouseSession, matchRuntimeAdapter, snapshotDevice } = await vite.ssrLoadModule('/lib/hid.ts');
const {
  encodeHidpp,
  decodeDpiLimits,
  decodeDpi,
  validDpi,
  decodePollingOptions,
  decodePollingRate,
  decodeFirmwareCount,
  decodeFirmwareVersion
} = await vite.ssrLoadModule('/lib/protocols/hidpp-codec.ts');
const { ExtendedDpiRangeDecoder, HIDPP_EXTENDED_MAX_PAGES } = await vite.ssrLoadModule(
  '/lib/protocols/hidpp-extended-codec.ts'
);
const {
  HIDPP_RECEIVER_CANDIDATES,
  HIDPP_USB_ROUTING_CANDIDATES,
  decodeHidppIdentity,
  decodeHidppExtendedRates,
  decodeHidppExtendedRate
} = await vite.ssrLoadModule('/lib/protocols/hidpp-routing.ts');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const report = (reportId = 0x11, count = 19) => ({
  reportId,
  items: [{ reportSize: 8, reportCount: count }]
});
const channel = () => ({
  usagePage: 0xff00,
  usage: 2,
  inputReports: [report()],
  outputReports: [report()],
  featureReports: [],
  children: []
});

// Synthetic golden vectors from pinned libratbag packet fields, not hardware captures.
const GOLDEN = {
  dpiList: [0, 0, 50, 0xe0, 50, 0x1f, 0x40, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  dpi800: [0, 3, 0x20, 3, 0x20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  set1600: [0xff, 0x0a, 0x39, 0, 6, 0x40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};

class MouseMock extends EventTarget {
  vendorId = 0x046d;
  productId = 0xc092;
  productName = 'Synthetic G203 test fixture';
  collections = [channel()];
  opened = false;
  closes = 0;
  sends = [];
  currentDpi = 800;
  interval = 1;
  dpiIndex = 10;
  rateIndex = 13;
  dpiVersion = 1;
  rateVersion = 0;
  protocolVersion = 4;
  sensorCount = 1;
  dpiList = GOLDEN.dpiList;
  rateMask = 0x8b;
  async open() {
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  reply(packet, parameters, extras = {}) {
    const data = new Uint8Array(19);
    data.set(packet.slice(0, 3));
    data.set(parameters, 3);
    const event = new Event('inputreport');
    Object.assign(event, { device: this, reportId: 0x11, data: new DataView(data.buffer), ...extras });
    this.dispatchEvent(event);
  }
  async sendReport(id, data) {
    assert.equal(id, 0x11);
    assert.equal(data.length, 19);
    assert.equal(this.opened, true);
    const p = Array.from(data);
    this.sends.push(p);
    if (this.onSend) return this.onSend(p);
    this.defaultReply(p);
  }
  defaultReply(p) {
    const feature = p[1];
    const command = p[2] & 0xf0;
    if (feature === 0 && command === 0x10) return this.reply(p, [this.protocolVersion, 2, p[5]]);
    if (feature === 0 && command === 0)
      return this.reply(
        p,
        p[3] === 0x22 && p[4] === 1
          ? [this.dpiIndex, 0, this.dpiVersion]
          : p[3] === 0x80 && p[4] === 0x60
            ? [this.rateIndex, 0, this.rateVersion]
            : [0, 0, 0]
      );
    if (feature === this.dpiIndex) {
      if (command === 0) return this.reply(p, [this.sensorCount]);
      if (command === 0x10) return this.reply(p, this.dpiList);
      if (command === 0x20) return this.reply(p, [0, this.currentDpi >> 8, this.currentDpi & 255, 3, 0x20]);
      if (command === 0x30) {
        if (!this.ignoreDpiWrite) this.currentDpi = (p[4] << 8) | p[5];
        return this.reply(p, [0, p[4], p[5]]);
      }
    }
    if (feature === this.rateIndex) {
      if (command === 0) return this.reply(p, [this.rateMask]);
      if (command === 0x10) return this.reply(p, [this.interval]);
      if (command === 0x20) {
        if (!this.ignoreRateWrite) this.interval = p[3];
        return this.reply(p, [p[3]]);
      }
    }
    throw new Error(`Unexpected command ${feature}:${command}`);
  }
}
const sessionFor = (mouse, options = {}) => createMouseSession(mouse, { timeoutMs: 200, ...options });
const writes = mouse =>
  mouse.sends.filter(
    p =>
      (p[1] === mouse.dpiIndex && (p[2] & 0xf0) === 0x30) ||
      (p[1] === mouse.rateIndex && (p[2] & 0xf0) === 0x20)
  );

test('golden DPI read and write packets use big endian values and omit report ID from WebHID data', () => {
  assert.deepEqual(Array.from(encodeHidpp(10, 0x30, 9, [0, 6, 0x40])), GOLDEN.set1600);
  const limits = decodeDpiLimits(Uint8Array.from(GOLDEN.dpiList));
  assert.deepEqual(limits, { min: 50, max: 8000, step: 50 });
  assert.deepEqual(decodeDpi(Uint8Array.from(GOLDEN.dpi800), limits), {
    ...limits,
    current: 800,
    default: 800
  });
  assert.deepEqual(decodePollingOptions(0x8b), [1000, 500, 250, 125]);
  assert.equal(decodePollingRate(4, [1000, 500, 250, 125]), 250);
});

test('codec rejects overflow, malformed DPI ranges, sensor indexes and nonadvertised values', () => {
  for (const args of [
    [256, 0, 1],
    [1, 1, 1],
    [1, 0, 0],
    [1, 0, 16],
    [1, 0, 1, [256]],
    [1, 0, 1, Array(17).fill(0)]
  ])
    assert.throws(() => encodeHidpp(...args));
  for (const data of [
    [0, 0, 0, 0, 0, 0, 0],
    [1, 0, 50, 0xe0, 50, 0x1f, 0x40],
    [0, 0, 50, 0xe0, 0, 0x1f, 0x40],
    [0, 0, 50, 0xe0, 50, 0x1f, 0x41]
  ])
    assert.throws(() => decodeDpiLimits(Uint8Array.from(data)));
  const discrete = decodeDpiLimits(Uint8Array.from([0, 1, 0x90, 3, 0x20, 6, 0x40, 0, 0]));
  assert.deepEqual(discrete.values, [400, 800, 1600]);
  assert.equal(validDpi(900, discrete), false);
  assert.throws(() => decodePollingOptions(0));
  assert.throws(() => decodePollingRate(0, [1000]));
});

test('known model metadata still requires exact vendor and HID++ channel facts', () => {
  const mouse = new MouseMock();
  for (const pid of [0xc084, 0xc092, 0xc09d]) {
    mouse.productId = pid;
    assert.equal(matchRuntimeAdapter(mouse)?.hardwareVerified, false);
  }
  for (const mutate of [
    m => (m.vendorId = 0x3554),
    m => (m.productId = 0xc52b),
    m => (m.collections[0].usage = 1),
    m => (m.collections[0].usagePage = 1),
    m => (m.collections[0].outputReports = []),
    m => (m.collections[0].inputReports[0].items[0].reportCount = 20),
    m => (m.collections[0].inputReports[0].reportId = 0x10),
    m => m.collections.push(channel()),
    m =>
      m.collections[0].children.push({ ...channel(), usagePage: 0xff43, inputReports: [], outputReports: [] })
  ]) {
    const candidate = new MouseMock();
    mutate(candidate);
    assert.equal(matchRuntimeAdapter(candidate), null);
    assert.throws(() => sessionFor(candidate));
  }
  assert.equal(snapshotDevice(mouse).collections[0].feature.length, 0);
});

test('valid vendor channel can coexist with protected keyboard collection without touching it', async () => {
  const mouse = new MouseMock();
  mouse.collections.unshift({
    ...channel(),
    usagePage: 1,
    usage: 6,
    inputReports: [report(1, 8)],
    outputReports: []
  });
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.equal(state.dpi.current, 800);
  assert.equal(state.hardwareVerified, false);
  assert.equal(state.writeMode, 'experimental-volatile');
  assert.equal(state.protocolVersion, '4.2');
  assert.equal(writes(mouse).length, 0);
  assert.ok(mouse.sends.every(p => p[1] === 0 || p[1] === 10 || p[1] === 13));
  await session.disconnect();
  assert.equal(mouse.opened, false);
});

test('DPI and rate writes use fresh limits, explicit confirmation and strict readback', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  await session.connect();
  await assert.rejects(session.setDpi(1600), { code: 'consent-required' });
  await assert.rejects(session.setPollingRate(500, { confirm: false }), { code: 'consent-required' });
  await assert.rejects(session.setDpi(1601, { confirm: true }), /范围/);
  await assert.rejects(session.setDpi(NaN, { confirm: true }), /范围/);
  await assert.rejects(session.setPollingRate(8000, { confirm: true }), /选项/);
  assert.equal(writes(mouse).length, 0);
  const dpi = (await session.setDpi(1600, { confirm: true })).state;
  assert.equal(dpi.dpi.current, 1600);
  const rate = (await session.setPollingRate(500, { confirm: true })).state;
  assert.equal(rate.pollingRate.current, 500);
  assert.equal(writes(mouse).length, 2);
  assert.deepEqual(
    writes(mouse).map(p => p.slice(3, 6)),
    [
      [0, 6, 0x40],
      [2, 0, 0]
    ]
  );
  await session.disconnect();
});

test('equal values are no-ops and callers cannot mutate negotiated device limits', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  const read = await session.connect();
  read.dpi.max = 65000;
  read.pollingRate.options.push(8000);
  await assert.rejects(session.setDpi(64000, { confirm: true }));
  await assert.rejects(session.setPollingRate(8000, { confirm: true }));
  await session.setDpi(800, { confirm: true });
  await session.setPollingRate(1000, { confirm: true });
  assert.equal(writes(mouse).length, 0);
  await session.disconnect();
});

test('each feature is negotiated independently and absent features never unlock writes', async () => {
  const mouse = new MouseMock();
  mouse.dpiIndex = 0;
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.equal(state.dpi, undefined);
  assert.equal(state.pollingRate.current, 1000);
  await assert.rejects(session.setDpi(800, { confirm: true }));
  assert.equal(writes(mouse).length, 0);
  await session.disconnect();
});

test('unsupported firmware feature versions remain closed', async () => {
  const mouse = new MouseMock();
  mouse.dpiVersion = 255;
  mouse.rateVersion = 255;
  const session = sessionFor(mouse);
  await assert.rejects(session.connect(), /固件/);
  assert.equal(writes(mouse).length, 0);
  await session.disconnect();
  assert.equal(mouse.opened, false);
});

test('a missing protocol, duplicate feature index and extra sensors fail closed', async () => {
  for (const mutate of [
    m => (m.protocolVersion = 1),
    m => (m.rateIndex = m.dpiIndex),
    m => (m.sensorCount = 2)
  ]) {
    const mouse = new MouseMock();
    mutate(mouse);
    const session = sessionFor(mouse);
    await assert.rejects(session.connect());
    await assert.rejects(session.read());
    assert.equal(writes(mouse).length, 0);
    await session.disconnect();
  }
});

test('DPI readback mismatch closes the session without automatic retry or rollback', async () => {
  const mouse = new MouseMock();
  mouse.ignoreDpiWrite = true;
  const session = sessionFor(mouse);
  await session.connect();
  await assert.rejects(session.setDpi(1600, { confirm: true }), /回读/);
  await assert.rejects(session.setDpi(1200, { confirm: true }));
  assert.equal(writes(mouse).length, 1);
  await session.disconnect();
});

test('rate readback mismatch also closes the session without retry', async () => {
  const mouse = new MouseMock();
  mouse.ignoreRateWrite = true;
  const session = sessionFor(mouse);
  await session.connect();
  await assert.rejects(session.setPollingRate(500, { confirm: true }), /回读/);
  assert.equal(writes(mouse).length, 1);
  await session.disconnect();
});

test('wrong device, software ID, feature index and report ID are ignored until a correlated response arrives', async () => {
  const mouse = new MouseMock();
  mouse.onSend = p => {
    mouse.reply(p, [4, 2], { device: new MouseMock() });
    mouse.reply(p, [4, 2], { reportId: 0x10 });
    const wrongAddress = [...p];
    wrongAddress[2] ^= 1;
    mouse.reply(wrongAddress, [4, 2]);
    const wrongDevice = [...p];
    wrongDevice[0] = 1;
    mouse.reply(wrongDevice, [4, 2]);
    const wrongFeature = [...p];
    wrongFeature[1] ^= 1;
    mouse.reply(wrongFeature, [4, 2]);
    mouse.defaultReply(p);
  };
  const session = sessionFor(mouse);
  assert.equal((await session.connect()).dpi.current, 800);
  await session.disconnect();
});

test('malformed correlated report aborts, while unrelated malformed reports are ignored', async () => {
  const mouse = new MouseMock();
  mouse.onSend = p => {
    mouse.reply(p, [], { data: new DataView(Uint8Array.from([1]).buffer) });
    mouse.reply(p, [], { data: new DataView(Uint8Array.from(p.slice(0, 4)).buffer) });
  };
  const session = sessionFor(mouse);
  await assert.rejects(session.connect(), /长度/);
  await session.disconnect();
  assert.equal(mouse.sends.length, 1);
});

test('HID++ correlated protocol error rejects without retry', async () => {
  const mouse = new MouseMock();
  mouse.onSend = p => mouse.reply([0xff, 0xff, p[1]], [p[2], 9]);
  const session = sessionFor(mouse);
  await assert.rejects(session.connect(), /0x09/);
  assert.equal(mouse.sends.length, 1);
  await session.disconnect();
});

test('timed-out commands invalidate queued work and late responses cannot revive a session', async () => {
  const mouse = new MouseMock();
  mouse.onSend = () => undefined;
  const session = sessionFor(mouse, { timeoutMs: 200 });
  const connected = session.connect();
  const queued = session.setDpi(1600, { confirm: true });
  const results = await Promise.allSettled([connected, queued]);
  assert.ok(results.every(r => r.status === 'rejected'));
  assert.equal(mouse.sends.length, 1);
  mouse.defaultReply(mouse.sends[0]);
  await assert.rejects(session.read());
  assert.equal(writes(mouse).length, 0);
  await session.disconnect();
});

test('cancel aborts current and queued commands and removes hardware listeners', async () => {
  const mouse = new MouseMock();
  const hidApi = new EventTarget();
  const session = sessionFor(mouse, { hidApi });
  await session.connect();
  mouse.onSend = () => undefined;
  const read = session.read();
  const write = session.setDpi(1600, { confirm: true });
  await tick();
  session.cancel();
  assert.ok((await Promise.allSettled([read, write])).every(r => r.status === 'rejected'));
  assert.equal(writes(mouse).length, 0);
  await session.disconnect();
  assert.equal(mouse.opened, false);
});

test('physical disconnect aborts the active request, unrelated devices do not', async () => {
  const mouse = new MouseMock();
  const hidApi = new EventTarget();
  const session = sessionFor(mouse, { hidApi });
  await session.connect();
  const unrelated = new Event('disconnect');
  Object.assign(unrelated, { device: new MouseMock() });
  hidApi.dispatchEvent(unrelated);
  assert.equal((await session.read()).dpi.current, 800);
  mouse.onSend = () => undefined;
  const read = session.read();
  await tick();
  const removed = new Event('disconnect');
  Object.assign(removed, { device: mouse });
  hidApi.dispatchEvent(removed);
  await assert.rejects(read, { code: 'disconnected' });
  await session.disconnect();
});

test('multiple reads and writes serialize entire write-plus-readback transactions', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  await session.connect();
  let active = 0;
  let maxActive = 0;
  mouse.onSend = async p => {
    active++;
    maxActive = Math.max(active, maxActive);
    await tick();
    mouse.defaultReply(p);
    await tick();
    active--;
  };
  const results = await Promise.all([
    session.setDpi(1600, { confirm: true }),
    session.setPollingRate(500, { confirm: true }),
    session.read()
  ]);
  assert.equal(maxActive, 1);
  assert.equal(results[0].state.dpi.current, 1600);
  assert.equal(results[1].state.pollingRate.current, 500);
  await session.disconnect();
});

test('a reply received before a hung send resolves still has a finite timeout', async () => {
  const mouse = new MouseMock();
  mouse.onSend = p => {
    mouse.defaultReply(p);
    return new Promise(() => {});
  };
  const session = sessionFor(mouse, { timeoutMs: 200 });
  await assert.rejects(session.connect(), { code: 'timeout' });
  assert.equal(mouse.sends.length, 1);
  await session.disconnect();
});

test('already-open devices are not closed by a rejected second session', async () => {
  const mouse = new MouseMock();
  mouse.opened = true;
  const session = sessionFor(mouse);
  await assert.rejects(session.connect(), { code: 'busy-elsewhere' });
  await session.disconnect();
  assert.equal(mouse.opened, true);
  assert.equal(mouse.closes, 0);
});

test('stale response to preceding identical command does not satisfy the next command', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  await session.connect();
  let previous;
  mouse.onSend = p => {
    if (previous) mouse.defaultReply(previous);
    mouse.defaultReply(p);
    previous = p;
  };
  assert.equal((await session.read()).dpi.current, 800);
  assert.equal((await session.read()).dpi.current, 800);
  await session.disconnect();
});

test('short requests and independent short/long replies follow the descriptor and preserve golden parameters', async () => {
  const mouse = new MouseMock();
  mouse.collections.push({
    ...channel(),
    usage: 1,
    inputReports: [report(0x10, 6)],
    outputReports: [report(0x10, 6)]
  });
  const reply = mouse.reply.bind(mouse);
  mouse.reply = (packet, params) => {
    if (params.length > 3) return reply(packet, params);
    const bytes = new Uint8Array(6);
    bytes.set(packet.slice(0, 3));
    bytes.set(params, 3);
    reply(packet, [], { reportId: 0x10, data: new DataView(bytes.buffer) });
  };
  mouse.sendReport = async (id, data) => {
    assert.equal(id, 0x10);
    assert.equal(data.length, 6);
    const packet = Array.from(data);
    mouse.sends.push(packet);
    mouse.defaultReply(packet);
  };
  const session = sessionFor(mouse);
  assert.equal((await session.connect()).dpi.current, 800);
  assert.equal((await session.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
  assert.equal((await session.setPollingRate(500, { confirm: true })).state.pollingRate.current, 500);
  assert.deepEqual(
    writes(mouse).map(p => p.slice(3)),
    [
      [0, 6, 0x40],
      [2, 0, 0]
    ]
  );
  assert.ok(mouse.sends.every(p => ![0, 1, 8].includes(p[2] & 15)));
  await session.disconnect();
});

test('a long request may receive a short reply when the short input channel is separately declared', async () => {
  const mouse = new MouseMock();
  mouse.collections.push({ ...channel(), usage: 1, inputReports: [report(0x10, 6)], outputReports: [] });
  const reply = mouse.reply.bind(mouse);
  mouse.reply = (packet, params) => {
    if (params.length > 3) return reply(packet, params);
    const bytes = new Uint8Array(6);
    bytes.set(packet.slice(0, 3));
    bytes.set(params, 3);
    reply(packet, [], { reportId: 0x10, data: new DataView(bytes.buffer) });
  };
  const session = sessionFor(mouse);
  assert.equal((await session.connect()).pollingRate.current, 1000);
  assert.ok(mouse.sends.every(p => p.length === 19));
  await session.disconnect();
});

test('an undeclared short reply times out without enabling any capability', async () => {
  const mouse = new MouseMock();
  mouse.onSend = p =>
    mouse.reply(p, [], {
      reportId: 0x10,
      data: new DataView(Uint8Array.from([...p.slice(0, 3), 4, 2, 0]).buffer)
    });
  const session = sessionFor(mouse, { timeoutMs: 200 });
  await assert.rejects(session.connect(), { code: 'timeout' });
  await session.disconnect();
});

test('a short HID++ error is correlated and returned to the UI with its reason', async () => {
  const mouse = new MouseMock();
  mouse.collections.push({ ...channel(), usage: 1, inputReports: [report(0x10, 6)], outputReports: [] });
  mouse.onSend = p =>
    mouse.reply(p, [], {
      reportId: 0x10,
      data: new DataView(Uint8Array.from([0xff, 0xff, p[1], p[2], 9, 0]).buffer)
    });
  const session = sessionFor(mouse);
  let reason;
  session.addEventListener('disconnect', event => {
    reason = event.detail.message;
  });
  await assert.rejects(session.connect(), /0x09/);
  assert.match(reason, /0x09/);
  await session.disconnect();
});

test('mutated short descriptor is rejected before any further packet', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  await session.connect();
  const count = mouse.sends.length;
  mouse.collections.push({ ...channel(), usage: 1, inputReports: [report(0x10, 6)], outputReports: [] });
  await assert.rejects(session.read(), { code: 'identity-changed' });
  assert.equal(mouse.sends.length, count);
  await session.disconnect();
});

test('a cancelled pending open keeps ownership until it settles so a later session cannot be closed accidentally', async () => {
  const mouse = new MouseMock();
  let completeOpen;
  mouse.open = () =>
    new Promise(resolve => {
      completeOpen = () => {
        mouse.opened = true;
        resolve();
      };
    });
  const first = sessionFor(mouse);
  const open = first.connect();
  await tick();
  first.cancel();
  await assert.rejects(open, { code: 'cancelled' });
  const second = sessionFor(mouse);
  await assert.rejects(second.connect(), { code: 'busy-elsewhere' });
  await second.disconnect();
  completeOpen();
  await tick();
  assert.equal(mouse.opened, false);
  mouse.open = async () => {
    mouse.opened = true;
  };
  const third = sessionFor(mouse);
  assert.equal((await third.connect()).dpi.current, 800);
  await third.disconnect();
});

test('an OS open rejection releases ownership so the same device can reconnect', async () => {
  const mouse = new MouseMock();
  let openCalls = 0;
  mouse.open = async () => {
    if (++openCalls === 1) throw new Error('OS busy');
    mouse.opened = true;
  };
  const first = sessionFor(mouse);
  await assert.rejects(first.connect(), /OS busy/);
  await first.disconnect();
  assert.equal(mouse.closes, 0);
  assert.equal(mouse.sends.length, 0);
  const second = sessionFor(mouse);
  assert.equal((await second.connect()).dpi.current, 800);
  assert.equal(openCalls, 2);
  await first.disconnect();
  assert.equal(mouse.opened, true);
  await second.disconnect();
  assert.equal(mouse.closes, 1);
});

test('a cancelled open that later rejects releases its ownership without closing a new session', async () => {
  const mouse = new MouseMock();
  let rejectOpen;
  mouse.open = () =>
    new Promise((_, reject) => {
      rejectOpen = reject;
    });
  const first = sessionFor(mouse);
  const opening = first.connect();
  await tick();
  first.cancel();
  await assert.rejects(opening, { code: 'cancelled' });
  await assert.rejects(first.disconnect(), /close timed out/);
  rejectOpen(new Error('OS denied'));
  await first.disconnect();
  mouse.open = async () => {
    mouse.opened = true;
  };
  const second = sessionFor(mouse);
  assert.equal((await second.connect()).dpi.current, 800);
  await first.disconnect();
  assert.equal(mouse.opened, true);
  assert.equal(mouse.closes, 0);
  await second.disconnect();
});

const discoveryMouse = () =>
  Object.assign(new MouseMock(), { productId: 0xaaaa, productName: 'Uncatalogued HID++ endpoint' });

test('a descriptor-first uncatalogued candidate gains only negotiated capabilities after read-only discovery', async () => {
  const mouse = discoveryMouse();
  mouse.dpiIndex = 21;
  mouse.rateIndex = 37;
  const match = matchRuntimeAdapter(mouse);
  assert.equal(match.discovery, 'protocol-handshake');
  assert.equal(match.writeMode, 'read-only');
  assert.equal(match.hardwareVerified, false);
  assert.equal(match.connection, 'unknown');
  assert.equal(match.adapterId, 'logitech-hidpp20-discovered');
  assert.match(match.evidence.join('\n'), /e7304c4/);
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.equal(state.hardwareVerified, false);
  assert.equal(state.writeMode, 'experimental-device');
  assert.equal(state.dpi.current, 800);
  assert.deepEqual(state.pollingRate.options, [1000, 500, 250, 125]);
  assert.equal(writes(mouse).length, 0);
  // Derived from Solaar ping(): Root function 1, two zero parameters and an echoed mark.
  assert.deepEqual(mouse.sends[0].slice(0, 5), [0xff, 0, 0x12, 0, 0]);
  assert.deepEqual(
    mouse.sends.slice(1, 4).map(p => p.slice(1, 5)),
    [
      [0, 3, 0x22, 2],
      [0, 4, 0x22, 1],
      [0, 5, 0x80, 0x60]
    ]
  );
  assert.equal((await session.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
  assert.equal((await session.setPollingRate(500, { confirm: true })).state.pollingRate.current, 500);
  await session.disconnect();
});

test('discovery rejects unimplemented receivers, Bluetooth, wrong vendors and lookalike descriptors', () => {
  for (const mutate of [
    ...[0xc500, 0xc517, 0xc52b, 0xc532, 0xc5ff, 0xb012, 0xb0ff, 0xb317, 0xb3ff, -1, 0x10000, 2.5].map(
      pid => m => (m.productId = pid)
    ),
    m => (m.vendorId = 0x3554),
    m => m.collections.push({ ...channel(), usagePage: 0xff43, inputReports: [], outputReports: [] }),
    m => (m.collections[0].usagePage = 0xff01),
    m => (m.collections[0].usage = 1),
    m => (m.collections[0].outputReports[0].items[0].reportCount = 20),
    m => (m.collections[0].inputReports = []),
    m => m.collections.push(channel()),
    m => (m.collections[0].children = [m.collections[0]]),
    m => (m.collections[0].inputReports = [null]),
    m => (m.collections[0].outputReports[0].items = [null]),
    m => (m.collections[0].children = {})
  ]) {
    const mouse = discoveryMouse();
    mouse.productName = 'Logitech G203 HID++';
    mutate(mouse);
    assert.equal(matchRuntimeAdapter(mouse), null);
    assert.throws(() => sessionFor(mouse));
    assert.equal(mouse.opened, false);
    assert.equal(mouse.sends.length, 0);
  }
});

test('unknown PID rejects wrong ping marks and unsupported protocol/feature versions with zero writes', async () => {
  for (const mutate of [
    m => (m.onSend = p => m.reply(p, [4, 2, p[5] ^ 1])),
    m => (m.protocolVersion = 1),
    m => (m.protocolVersion = 5),
    m => {
      m.dpiVersion = 2;
      m.rateVersion = 1;
    }
  ]) {
    const mouse = discoveryMouse();
    mutate(mouse);
    const session = sessionFor(mouse);
    await assert.rejects(session.connect());
    await assert.rejects(session.setDpi(1600, { confirm: true }));
    assert.equal(writes(mouse).length, 0);
    await session.disconnect();
    assert.equal(mouse.opened, false);
  }
});

test('unknown PID cannot use report-rate-only capability as mouse identity', async () => {
  for (const mutate of [
    m => (m.dpiVersion = 2),
    m => (m.dpiIndex = 0),
    m => {
      m.dpiIndex = 0;
      m.rateIndex = 0;
    }
  ]) {
    const mouse = discoveryMouse();
    mutate(mouse);
    const session = sessionFor(mouse);
    await assert.rejects(session.connect(), /DPI/);
    await assert.rejects(session.setPollingRate(500, { confirm: true }));
    assert.ok(mouse.sends.every(p => p[1] === 0));
    assert.equal(writes(mouse).length, 0);
    await session.disconnect();
  }
});

test('unknown PID uses freshly reported discrete options and requires exact write readback', async () => {
  const mouse = discoveryMouse();
  mouse.dpiList = [0, 1, 0x90, 3, 0x20, 6, 0x40, 0, 0];
  mouse.rateMask = 3;
  const session = sessionFor(mouse);
  await session.connect();
  await assert.rejects(session.setDpi(1200, { confirm: true }), /范围/);
  await assert.rejects(session.setPollingRate(250, { confirm: true }), /选项/);
  assert.equal(writes(mouse).length, 0);
  mouse.ignoreDpiWrite = true;
  await assert.rejects(session.setDpi(1600, { confirm: true }), /回读/);
  await assert.rejects(session.setPollingRate(500, { confirm: true }));
  assert.equal(writes(mouse).length, 1);
  await session.disconnect();
});

test('unknown PID timeout, late responses and physical disconnect cannot revive queued writes', async () => {
  for (const unplug of [false, true]) {
    const mouse = discoveryMouse();
    const hidApi = new EventTarget();
    mouse.onSend = () => undefined;
    const session = sessionFor(mouse, { hidApi, timeoutMs: 200 });
    const connecting = session.connect();
    const write = session.setDpi(1600, { confirm: true });
    if (unplug) {
      await tick();
      hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device: mouse }));
    }
    const results = await Promise.allSettled([connecting, write]);
    assert.ok(results.every(r => r.status === 'rejected'));
    mouse.defaultReply(mouse.sends[0]);
    await assert.rejects(session.read());
    assert.equal(mouse.sends.length, 1);
    assert.equal(writes(mouse).length, 0);
    await session.disconnect();
  }
});

test('unknown PID reentrant sessions and identity changes fail before further I/O', async () => {
  const mouse = discoveryMouse();
  const session = sessionFor(mouse);
  await session.connect();
  const duplicate = sessionFor(mouse);
  await assert.rejects(duplicate.connect(), { code: 'busy-elsewhere' });
  await duplicate.disconnect();
  assert.equal(mouse.opened, true);
  const before = mouse.sends.length;
  mouse.productId = 0xc089;
  await assert.rejects(session.read(), { code: 'identity-changed' });
  assert.equal(mouse.sends.length, before);
  await session.disconnect();
  const next = sessionFor(mouse);
  assert.equal((await next.connect()).dpi.current, 800);
  await next.disconnect();
});

test('an old discovery Root reply cannot complete an immediately reopened session', async () => {
  const mouse = discoveryMouse();
  const first = sessionFor(mouse);
  await first.connect();
  const oldPing = mouse.sends[0];
  await first.disconnect();
  mouse.onSend = p => mouse.reply(p, [4, 2, oldPing[5]]);
  const next = sessionFor(mouse);
  await assert.rejects(next.connect(), /握手/);
  assert.notEqual(mouse.sends.at(-1)[5], oldPing[5]);
  assert.equal(writes(mouse).length, 0);
  await next.disconnect();
});

test('unknown endpoints require a single sensor and cannot publish capability state from partial DPI data', async () => {
  for (const mutate of [
    m => (m.sensorCount = 0),
    m => (m.sensorCount = 2),
    m => (m.dpiList = [0, 0, 50, 0xe0, 50, 0x1f, 0x41]),
    m => (m.dpiList = [0, 0, 50, 0xe0, 0, 0x1f, 0x40]),
    m => (m.rateMask = 0)
  ]) {
    const mouse = discoveryMouse();
    mutate(mouse);
    const session = sessionFor(mouse);
    let states = 0;
    session.addEventListener('statechange', () => states++);
    await assert.rejects(session.connect());
    assert.equal(states, 0);
    assert.equal(writes(mouse).length, 0);
    await assert.rejects(session.setDpi(1600, { confirm: true }));
    await session.disconnect();
  }
});

test('unknown endpoints may expose standard DPI while omitting an unsupported report-rate feature', async () => {
  const mouse = discoveryMouse();
  mouse.rateVersion = 1;
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.equal(state.dpi.current, 800);
  assert.equal(state.pollingRate, undefined);
  await assert.rejects(session.setPollingRate(500, { confirm: true }));
  assert.ok(mouse.sends.every(p => p[1] !== mouse.rateIndex));
  assert.equal((await session.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
  await session.disconnect();
});

test('the 0x2201 current-zero sentinel uses only a valid reported default DPI', async () => {
  const limits = decodeDpiLimits(Uint8Array.from(GOLDEN.dpiList));
  assert.deepEqual(decodeDpi(Uint8Array.from([0, 0, 0, 3, 0x20]), limits), {
    ...limits,
    current: 800,
    default: 800
  });
  for (const defaultBytes of [
    [0, 0],
    [0, 49],
    [3, 0x21],
    [0xff, 0xff]
  ]) {
    assert.throws(() => decodeDpi(Uint8Array.from([0, 0, 0, ...defaultBytes]), limits));
  }
  const mouse = discoveryMouse();
  mouse.currentDpi = 0;
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.equal(state.dpi.current, 800);
  assert.equal(state.dpi.default, 800);
  await session.setDpi(800, { confirm: true });
  assert.equal(writes(mouse).length, 0);
  await assert.rejects(session.setDpi(0, { confirm: true }));
  assert.equal((await session.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
  assert.equal(writes(mouse).length, 1);
  await session.disconnect();
});

test('an unterminated DPI page never becomes a complete range or enables writing', async () => {
  const page = [0, 1, 0x90, 3, 0x20, 6, 0x40, 12, 0x80, 25, 0, 31, 0x40, 39, 0x10, 0];
  assert.throws(() => decodeDpiLimits(Uint8Array.from(page)), /unterminated/);
  const mouse = discoveryMouse();
  mouse.dpiList = page;
  const session = sessionFor(mouse);
  await assert.rejects(session.connect(), /unterminated/);
  assert.equal(writes(mouse).length, 0);
  await session.disconnect();
});

test('unknown endpoints never fall back from target ff to Bluetooth or receiver device slots', async () => {
  const mouse = discoveryMouse();
  mouse.onSend = p => {
    const wrongTarget = [...p];
    wrongTarget[0] = 0;
    mouse.reply(wrongTarget, [4, 2, p[5]]);
  };
  const session = sessionFor(mouse, { timeoutMs: 200 });
  await assert.rejects(session.connect(), { code: 'timeout' });
  assert.equal(mouse.sends.length, 1);
  assert.ok(mouse.sends.every(p => p[0] === 0xff));
  await session.disconnect();
});

test('failed close retains the actual session until explicit retry and never closes a replacement', async () => {
  const device = new MouseMock();
  const first = sessionFor(device);
  await first.connect();
  const finishClose = device.close.bind(device);
  device.close = async () => {
    throw new Error('OS refused close');
  };
  await assert.rejects(first.disconnect(), /OS refused close/);
  assert.equal(device.opened, true);
  const competing = sessionFor(device);
  await assert.rejects(competing.connect());
  await competing.disconnect();
  assert.equal(device.opened, true);
  device.close = finishClose;
  await first.disconnect();
  assert.equal(device.opened, false);
  const replacement = sessionFor(device);
  await replacement.connect();
  await first.disconnect();
  assert.equal(device.opened, true);
  await replacement.disconnect();
  assert.equal(device.opened, false);
});

// Synthetic protocol vectors derived from the hashed G HUB native functions in
// research/artifacts/ghub-round4-2202-native-20260909.json; not hardware captures.
const be16 = value => [value >> 8, value & 255];
class ExtendedMouseMock extends MouseMock {
  productId = 0xc09b;
  productName = 'Synthetic extended DPI mouse';
  dpiIndex = 0;
  extendedIndex = 21;
  extendedVersion = 0;
  flags = 3;
  lodOptions = [1, 2, 3];
  y = 1200;
  lod = 2;
  defaultX = 400;
  defaultY = 600;
  rangeWords = [
    [100, 0xe032, 44000, 0],
    [300, 0xe096, 3000, 0]
  ];
  defaultReply(p) {
    const feature = p[1],
      command = p[2] & 0xf0;
    if (feature === 0 && command === 0 && p[3] === 0x22 && p[4] === 2)
      return this.reply(p, [this.extendedIndex, 0, this.extendedVersion]);
    if (feature !== this.extendedIndex) return super.defaultReply(p);
    if (command === 0) return this.reply(p, [this.sensorCount]);
    if (command === 0x10) return this.reply(p, [0, this.lodOptions.length, this.flags]);
    if (command === 0x20) {
      const stream = this.rangeWords[p[4]].flatMap(be16);
      return this.reply(p, [0, p[4], p[5], ...stream.slice(p[5] * 13, p[5] * 13 + 13)]);
    }
    if (command === 0x40) return this.reply(p, [0, ...this.lodOptions]);
    if (command === 0x50)
      return this.reply(p, [
        0,
        ...be16(this.currentDpi),
        ...be16(this.defaultX),
        ...be16(this.y),
        ...be16(this.defaultY),
        this.lod
      ]);
    if (command === 0x60) {
      if (!this.ignoreDpiWrite) {
        this.currentDpi = p[4] * 256 + p[5];
        if (this.flags & 1) this.y = p[6] * 256 + p[7];
        if (this.flags & 2) this.lod = p[8];
      }
      this.afterWrite?.();
      return this.reply(p, [this.ackSensor ?? 0]);
    }
    throw new Error(`Unexpected extended command ${command}`);
  }
}
const extendedWrites = mouse =>
  mouse.sends.filter(p => p[1] === mouse.extendedIndex && (p[2] & 0xf0) === 0x60);

// Independent synthetic receiver records: not retail captures or fixed feature indexes.
class ReceiverMouseMock extends MouseMock {
  productId = 0xc547;
  productName = 'LIGHTSPEED receiver';
  mouseSlot = 2;
  keyboardSlot = 1;
  identityIndex = 6;
  nameIndex = 7;
  profileIndex = 8;
  extendedRateIndex = 14;
  profileMode = 1;
  activeProfile = 3;
  rateCode = 3;
  rateFlags = 0x7f;
  deviceName = 'G305 Gaming Mouse';
  identityBytes = [1, 0x12, 0x34, 0x56, 0x78, 0, 4, 0x40, 0x74, 0, 0, 0, 0];
  protocolError(p, code = 2) {
    this.reply([p[0], 0x8f, p[1]], [p[2], code]);
  }
  defaultReply(p) {
    const feature = p[1],
      command = p[2] & 0xf0;
    if (p[0] !== this.mouseSlot) {
      if (p[0] === this.keyboardSlot && feature === 0) {
        return this.reply(p, command === 0x10 ? [4, 5, p[5]] : [0, 0, 0]);
      }
      return this.protocolError(p);
    }
    if (feature === 0 && command === 0) {
      const indexes = {
        0x0003: this.identityIndex,
        0x0005: this.nameIndex,
        0x8100: this.profileIndex,
        0x8061: this.extendedRateIndex
      };
      const id = (p[3] << 8) | p[4];
      if (Object.hasOwn(indexes, id)) return this.reply(p, [indexes[id], 0, 0]);
    }
    if (feature === this.identityIndex && command === 0) return this.reply(p, this.identityBytes);
    // Feature index 0 means the device does not implement it, so the mock must
    // not answer there; it is also the Root feature used by the handshake.
    if (this.nameIndex && feature === this.nameIndex) {
      const bytes = [...new TextEncoder().encode(this.deviceName)];
      return this.reply(p, command === 0 ? [bytes.length] : bytes.slice(p[3], p[3] + 16));
    }
    if (feature === this.profileIndex) {
      if (command === 0x10) {
        if (!this.ignoreModeWrite) this.profileMode = p[3];
        return this.reply(p, []);
      }
      if (command === 0x20) return this.reply(p, [this.profileMode]);
      if (command === 0x40) return this.reply(p, [this.activeProfile >> 8, this.activeProfile & 255]);
    }
    if (feature === this.extendedRateIndex) {
      if (command === 0x10) return this.reply(p, [this.rateFlags >> 8, this.rateFlags & 255]);
      if (command === 0x20) return this.reply(p, [this.rateCode]);
      if (command === 0x30) {
        if (!this.ignoreRateWrite) this.rateCode = p[3];
        return this.reply(p, []);
      }
    }
    return super.defaultReply(p);
  }
}
const receiverWrites = mouse =>
  mouse.sends.filter(
    p =>
      (p[1] === mouse.profileIndex && (p[2] & 0xf0) === 0x10) ||
      (p[1] === mouse.extendedRateIndex && (p[2] & 0xf0) === 0x30) ||
      writes(mouse).includes(p)
  );

test('receiver identities and 8061 bitmaps decode primary-source fixtures', () => {
  const identity = decodeHidppIdentity(
    Uint8Array.from([1, 0x12, 0x34, 0x56, 0x78, 0, 12, 0x40, 0x93, 0xc0, 0x94, 0, 0])
  );
  assert.equal(identity.wirelessId, '4093');
  assert.equal(identity.usbId, 'C094');
  assert.deepEqual(decodeHidppExtendedRates(Uint8Array.from([0, 0x79])), [125, 1000, 2000, 4000, 8000]);
  assert.equal(decodeHidppExtendedRate(Uint8Array.of(6), [1000, 8000]), 8000);
  assert.throws(() => decodeHidppExtendedRate(Uint8Array.of(5), [1000, 8000]));
  assert.throws(() => decodeHidppIdentity(new Uint8Array(16)));
  assert.throws(() => decodeHidppExtendedRates(new Uint8Array(1)));
});

test('source-listed USB receivers negotiate a mouse slot before publishing DPI and polling', async () => {
  for (const candidate of HIDPP_RECEIVER_CANDIDATES) {
    const mouse = new ReceiverMouseMock();
    mouse.productId = candidate.productId;
    const match = matchRuntimeAdapter(mouse);
    assert.equal(match.adapterId, 'logitech-hidpp20-receiver');
    assert.equal(match.writeMode, 'read-only');
    const session = sessionFor(mouse),
      state = await session.connect();
    assert.equal(state.model, 'G305 Gaming Mouse');
    assert.equal(state.connection, 'receiver');
    assert.equal(state.writeMode, 'experimental-volatile');
    assert.equal(state.dpi.current, 800);
    assert.deepEqual(state.pollingRate.options, [125, 250, 500, 1000, 2000, 4000, 8000]);
    assert.match(state.settingsTarget, /^hidpp:2:12345678:/);
    assert.equal(state.telemetry.activeProfile, 3);
    assert.equal(receiverWrites(mouse).length, 0);
    assert.ok(mouse.sends.filter(p => p[0] === 1).every(p => p[1] === 0));
    await session.disconnect();
  }
  for (const mutate of [
    m => (m.vendorId = 0x3554),
    m =>
      m.collections[0].children.push({
        ...channel(),
        usagePage: 0xff43,
        inputReports: [],
        outputReports: []
      }),
    m => (m.collections[0].outputReports[0].items[0].reportCount = 18)
  ]) {
    const mouse = new ReceiverMouseMock();
    mutate(mouse);
    assert.equal(matchRuntimeAdapter(mouse), null);
  }
});

test('receiver edits enter software mode, preserve saved profile choice and independently read back live settings', async () => {
  const mouse = new ReceiverMouseMock(),
    session = sessionFor(mouse);
  const before = await session.connect();
  const state = (await session.setDpi(1600, { confirm: true })).state;
  assert.equal(state.dpi.current, 1600);
  assert.notEqual(state.settingsTarget, before.settingsTarget);
  assert.equal(state.settingGroups.find(group => group.id === 'hidpp-profile-mode').fields[0].current, 2);
  assert.deepEqual(
    receiverWrites(mouse).map(p => [p[0], p[1], p[2] & 0xf0, p[3]]),
    [
      [2, 8, 0x10, 2],
      [2, 10, 0x30, 0]
    ]
  );
  assert.equal((await session.setPollingRate(8000, { confirm: true })).state.pollingRate.current, 8000);
  assert.equal(mouse.activeProfile, 3);
  assert.equal(receiverWrites(mouse).filter(p => p[1] === 8).length, 1);
  const restored = (await session.setSettingGroup('hidpp-profile-mode', { mode: 1 }, { confirm: true }))
    .state;
  assert.equal(restored.telemetry.activeProfile, 3);
  assert.equal(restored.settingGroups.find(group => group.id === 'hidpp-profile-mode').fields[0].current, 1);
  assert.equal(
    mouse.sends.filter(p => p[1] === 8).some(p => ![0x10, 0x20, 0x40].includes(p[2] & 0xf0)),
    false
  );
  await session.disconnect();
});

test('known USB mouse endpoints can pass an ff admin endpoint and address slot1 without claiming a wireless link', async () => {
  for (const candidate of HIDPP_USB_ROUTING_CANDIDATES) {
    const mouse = new ReceiverMouseMock();
    mouse.productId = candidate.productId;
    mouse.mouseSlot = 1;
    mouse.keyboardSlot = 0xff;
    mouse.identityBytes = [
      1,
      0x12,
      0x34,
      0x56,
      0x78,
      0,
      12,
      0x40,
      0x93,
      candidate.productId >> 8,
      candidate.productId & 255,
      0,
      0
    ];
    const session = sessionFor(mouse),
      state = await session.connect();
    assert.equal(state.connection, 'wired');
    assert.match(state.settingsTarget, /^hidpp:1:/);
    await session.setDpi(1600, { confirm: true });
    assert.ok(receiverWrites(mouse).every(p => p[0] === 1));
    assert.equal(mouse.profileMode, 2);
    await session.disconnect();
  }
  const direct = new ReceiverMouseMock();
  direct.productId = 0xc094;
  direct.mouseSlot = 0xff;
  direct.keyboardSlot = 0;
  direct.identityBytes = [1, 0x12, 0x34, 0x56, 0x78, 0, 12, 0x40, 0x93, 0xc0, 0x94, 0, 0];
  const session = sessionFor(direct);
  await session.connect();
  await session.setDpi(1600, { confirm: true });
  assert.equal(direct.profileMode, 1);
  assert.ok(receiverWrites(direct).every(p => p[0] === 0xff && p[1] !== direct.profileIndex));
  await session.disconnect();
});

test('receivers ignore traffic from other slots and recover from an absent or HID++1-only slot', async () => {
  const mouse = new ReceiverMouseMock();
  mouse.keyboardSlot = 0;
  let first = true;
  mouse.onSend = p => {
    if (p[0] === 1 && first) {
      first = false;
      return;
    }
    if (p[0] === 2 && p[1] === mouse.dpiIndex && (p[2] & 0xf0) === 0x20) {
      const other = [...p];
      other[0] = 3;
      mouse.reply(other, [0, 0x7d, 0, 3, 0x20]);
    }
    mouse.defaultReply(p);
  };
  const session = sessionFor(mouse, { timeoutMs: 200 }),
    state = await session.connect();
  assert.equal(state.dpi.current, 800);
  await session.setDpi(1600, { confirm: true });
  assert.equal(mouse.currentDpi, 1600);
  await session.disconnect();
  const onlyReceiver = new ReceiverMouseMock();
  onlyReceiver.mouseSlot = 0;
  onlyReceiver.keyboardSlot = 1;
  const noMouse = sessionFor(onlyReceiver);
  await assert.rejects(noMouse.connect(), /DPI/);
  assert.equal(receiverWrites(onlyReceiver).length, 0);
  await noMouse.disconnect();
});

test('receiver snapshot rejects profile, mode and pairing changes during setting GETs', async () => {
  for (const fault of ['profile', 'mode', 'identity']) {
    const mouse = new ReceiverMouseMock(),
      session = sessionFor(mouse);
    await session.connect();
    let published = 0;
    session.addEventListener('statechange', () => published++);
    mouse.sends = [];
    mouse.onSend = p => {
      mouse.defaultReply(p);
      if (p[1] === mouse.extendedRateIndex && (p[2] & 0xf0) === 0x20) {
        if (fault === 'profile') mouse.activeProfile++;
        if (fault === 'mode') mouse.profileMode = 2;
        if (fault === 'identity') mouse.identityBytes[4] ^= 1;
      }
    };
    try {
      await assert.rejects(session.read(), /配置.*改变|配对设备已改变/);
      assert.equal(published, 0);
      assert.equal(receiverWrites(mouse).length, 0);
    } finally {
      await session.disconnect();
    }
  }
});

test('receiver post-write snapshot cannot publish target values after a late target change', async () => {
  for (const operation of ['dpi', 'rate'])
    for (const fault of ['mode', 'identity']) {
      const mouse = new ReceiverMouseMock();
      mouse.profileMode = 2;
      const session = sessionFor(mouse);
      await session.connect();
      let written = false;
      const states = [];
      session.addEventListener('statechange', event => states.push(event.detail));
      mouse.sends = [];
      mouse.onSend = p => {
        if (
          (p[1] === mouse.dpiIndex && (p[2] & 0xf0) === 0x30) ||
          (p[1] === mouse.extendedRateIndex && (p[2] & 0xf0) === 0x30)
        )
          written = true;
        mouse.defaultReply(p);
        if (written && p[1] === mouse.extendedRateIndex && (p[2] & 0xf0) === 0x20) {
          if (fault === 'mode') mouse.profileMode = 1;
          else mouse.identityBytes[4] ^= 1;
        }
      };
      try {
        await assert.rejects(
          operation === 'dpi'
            ? session.setDpi(1600, { confirm: true })
            : session.setPollingRate(8000, { confirm: true }),
          /配置.*改变|配对设备已改变/
        );
        assert.equal(
          states.some(state =>
            operation === 'dpi' ? state.dpi?.current === 1600 : state.pollingRate?.current === 8000
          ),
          false
        );
        assert.equal(receiverWrites(mouse).length, 1);
      } finally {
        await session.disconnect();
      }
    }
});

test('receiver mode writes require the complete readback before publishing success', async () => {
  const mouse = new ReceiverMouseMock(),
    session = sessionFor(mouse);
  await session.connect();
  const states = [];
  let changed = false;
  session.addEventListener('statechange', event => states.push(event.detail));
  mouse.sends = [];
  mouse.onSend = p => {
    mouse.defaultReply(p);
    if (!changed && p[1] === mouse.profileIndex && (p[2] & 0xf0) === 0x20 && mouse.profileMode === 2) {
      mouse.profileMode = 1;
      changed = true;
    }
  };
  try {
    await assert.rejects(
      session.setSettingGroup('hidpp-profile-mode', { mode: 2 }, { confirm: true }),
      /配置.*改变|配置模式回读不匹配/
    );
    assert.equal(changed, true);
    assert.equal(receiverWrites(mouse).length, 1);
    assert.equal(
      states.some(
        state =>
          state.settingGroups?.find(group => group.id === 'hidpp-profile-mode')?.fields[0].current === 2
      ),
      false
    );
  } finally {
    await session.disconnect();
  }
});

test('receiver consistent snapshots bracket setting reads without additional writes', async () => {
  const mouse = new ReceiverMouseMock(),
    session = sessionFor(mouse);
  await session.connect();
  mouse.sends = [];
  try {
    const state = await session.read();
    const requests = mouse.sends.map(p => [p[1], p[2] & 0xf0]);
    assert.deepEqual(requests.slice(0, 3), [
      [mouse.identityIndex, 0],
      [mouse.profileIndex, 0x20],
      [mouse.profileIndex, 0x40]
    ]);
    assert.deepEqual(requests.slice(-3), [
      [mouse.profileIndex, 0x20],
      [mouse.profileIndex, 0x40],
      [mouse.identityIndex, 0]
    ]);
    assert.equal(state.telemetry.activeProfile, 3);
    assert.equal(state.dpi.current, 800);
    assert.equal(receiverWrites(mouse).length, 0);
  } finally {
    await session.disconnect();
  }
});

test('receiver identity changes, ignored mode changes and ignored writes cannot become successful settings', async () => {
  const swapped = new ReceiverMouseMock(),
    session = sessionFor(swapped);
  await session.connect();
  swapped.identityBytes[4] ^= 1;
  await assert.rejects(session.setDpi(1600, { confirm: true }), /配对设备已改变/);
  assert.equal(receiverWrites(swapped).length, 0);
  await session.disconnect();
  const refused = new ReceiverMouseMock(),
    mode = sessionFor(refused);
  await mode.connect();
  refused.ignoreModeWrite = true;
  await assert.rejects(mode.setDpi(1600, { confirm: true }), /软件控制/);
  assert.equal(writes(refused).length, 0);
  assert.equal(receiverWrites(refused).length, 1);
  await mode.disconnect();
  const ignored = new ReceiverMouseMock();
  ignored.profileMode = 2;
  ignored.ignoreRateWrite = true;
  const rate = sessionFor(ignored);
  await rate.connect();
  await assert.rejects(rate.setPollingRate(8000, { confirm: true }), /回读/);
  assert.equal(receiverWrites(ignored).length, 1);
  await rate.disconnect();
});

test('receiver long requests remain long with short descriptors, and never overlap a hung probe send', async () => {
  const mouse = new ReceiverMouseMock();
  mouse.collections.push({
    usagePage: 0xff00,
    usage: 1,
    inputReports: [report(0x10, 6)],
    outputReports: [report(0x10, 6)],
    featureReports: [],
    children: []
  });
  const session = sessionFor(mouse);
  await session.connect();
  await session.setDpi(1600, { confirm: true });
  await session.disconnect();
  const hung = new ReceiverMouseMock();
  hung.onSend = () => new Promise(() => {});
  const blocked = sessionFor(hung, { timeoutMs: 200 });
  await assert.rejects(blocked.connect(), { code: 'timeout' });
  assert.equal(hung.sends.length, 1);
  await blocked.disconnect();
});

test('2202 discovery prefers the extended feature and exposes separately reported X/Y limits without transport claims', async () => {
  const mouse = new ExtendedMouseMock();
  mouse.productId = 0xaaaa;
  mouse.dpiIndex = 10;
  mouse.sensorCount = 2;
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.equal(state.connection, 'unknown');
  assert.equal(state.hardwareVerified, false);
  assert.equal(state.dpi.current, 800);
  assert.equal(state.dpi.default, 400);
  assert.equal(state.dpi.axes, 'x');
  assert.equal(state.dpi.max, 44000);
  assert.equal(state.telemetry.dpiX, 800);
  assert.equal(state.telemetry.dpiY, 1200);
  const fields = state.settingGroups[0].fields;
  assert.deepEqual(
    fields.map(f => [f.key, f.current, f.min, f.max, f.step]),
    [
      ['x', 800, 100, 44000, 50],
      ['y', 1200, 300, 3000, 150]
    ]
  );
  assert.deepEqual(state.liftOffDistance, {
    current: 2,
    options: [1, 2, 3],
    levels: { 1: 'low', 2: 'medium', 3: 'high' }
  });
  assert.equal(extendedWrites(mouse).length, 0);
  assert.ok(mouse.sends.every(p => p[1] !== 10));
  await session.disconnect();
});

test('2202 scalar DPI preserves independently read Y/LOD and grouped edits validate both axes', async () => {
  const mouse = new ExtendedMouseMock();
  const session = sessionFor(mouse);
  await session.connect();
  await assert.rejects(session.setDpi(1601, { confirm: true }), /范围/);
  await assert.rejects(
    session.setSettingGroup('hidpp-2202-dpi', { x: 1600, y: 3200 }, { confirm: true }),
    /范围/
  );
  await assert.rejects(
    session.setSettingGroup('hidpp-2202-dpi', { x: 1600, y: 1600 }, { confirm: true }),
    /范围/
  );
  assert.equal(extendedWrites(mouse).length, 0);
  const scalar = (await session.setDpi(1600, { confirm: true })).state;
  assert.deepEqual(extendedWrites(mouse)[0].slice(3, 9), [0, 6, 0x40, 4, 0xb0, 2]);
  assert.equal(scalar.telemetry.dpiY, 1200);
  assert.equal(scalar.dpi.axes, 'x');
  const draft = { x: 2000, y: 1500 };
  const grouped = session.setSettingGroup('hidpp-2202-dpi', draft, { confirm: true });
  draft.y = 2800;
  const state = (await grouped).state;
  assert.equal(state.telemetry.dpiX, 2000);
  assert.equal(state.telemetry.dpiY, 1500);
  assert.equal(state.liftOffDistance.current, 2);
  assert.deepEqual(extendedWrites(mouse)[1].slice(3, 9), [0, 7, 0xd0, 5, 0xdc, 2]);
  assert.ok(mouse.sends.some(p => p[1] === mouse.extendedIndex && (p[2] & 0xf0) === 0x50));
  assert.equal(mouse.defaultX, 400);
  assert.equal(mouse.defaultY, 600);
  await session.disconnect();
});

test('2202 LOD uses official 1/2/3 labels intersected with the actual list and preserves both DPI axes', async () => {
  const mouse = new ExtendedMouseMock();
  mouse.lodOptions = [1, 3];
  mouse.lod = 3;
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.deepEqual(state.liftOffDistance.options, [1, 3]);
  for (const value of [0, 2, 4, NaN, 1.5])
    await assert.rejects(session.setLiftOffDistance(value, { confirm: true }));
  await assert.rejects(session.setLiftOffDistance(1, { confirm: false }), { code: 'consent-required' });
  assert.equal(extendedWrites(mouse).length, 0);
  const after = (await session.setLiftOffDistance(1, { confirm: true })).state;
  assert.equal(after.liftOffDistance.current, 1);
  assert.deepEqual(extendedWrites(mouse)[0].slice(3, 9), [0, 3, 0x20, 4, 0xb0, 1]);
  await session.disconnect();
});

test('2202 disabled Y and LOD send native zero placeholders without querying disabled facilities', async () => {
  const mouse = new ExtendedMouseMock();
  mouse.flags = 0;
  mouse.y = 0;
  mouse.defaultY = 0;
  mouse.lod = 0;
  mouse.lodOptions = [];
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.equal(state.settingGroups, undefined);
  assert.equal(state.liftOffDistance, undefined);
  assert.equal(state.telemetry.dpiY, 0);
  await assert.rejects(session.setLiftOffDistance(1, { confirm: true }), { code: 'unavailable' });
  await assert.rejects(session.setSettingGroup('hidpp-2202-dpi', { x: 1600, y: 1200 }, { confirm: true }));
  assert.equal((await session.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
  assert.deepEqual(extendedWrites(mouse)[0].slice(3, 9), [0, 6, 0x40, 0, 0, 0]);
  assert.ok(mouse.sends.every(p => p[1] !== mouse.extendedIndex || (p[2] & 0xf0) !== 0x40));
  assert.ok(mouse.sends.every(p => p[1] !== mouse.extendedIndex || (p[2] & 0xf0) !== 0x20 || p[4] === 0));
  await session.disconnect();
});

test('2202 ignores changing unsupported raw fields but still verifies each supported axis and LOD', async () => {
  for (const flags of [0, 1, 2]) {
    const mouse = new ExtendedMouseMock();
    mouse.flags = flags;
    if (!(flags & 1)) mouse.y = 901;
    mouse.afterWrite = () => {
      if (!(flags & 1)) mouse.y = 0;
      if (!(flags & 2)) mouse.lod = 0;
    };
    const session = sessionFor(mouse);
    await session.connect();
    const state = (await session.setDpi(1600, { confirm: true })).state;
    assert.equal(state.dpi.current, 1600);
    assert.equal(mouse.defaultY, 600);
    assert.deepEqual(
      extendedWrites(mouse)[0].slice(6, 9),
      flags === 0 ? [0, 0, 0] : flags === 1 ? [4, 0xb0, 0] : [0, 0, 2]
    );
    await session.disconnect();
  }
  for (const flags of [1, 2]) {
    const mouse = new ExtendedMouseMock();
    mouse.flags = flags;
    mouse.afterWrite = () => {
      if (flags & 1) mouse.y += 150;
      if (flags & 2) mouse.lod = 3;
    };
    const session = sessionFor(mouse);
    await session.connect();
    await assert.rejects(session.setDpi(1600, { confirm: true }), /回读/);
    assert.equal(extendedWrites(mouse).length, 1);
    await session.disconnect();
  }
});

test('2202 stream parsing joins a word across pages and handles distinct contiguous ranges', async () => {
  const mouse = new ExtendedMouseMock();
  mouse.rangeWords[0] = [400, 800, 1200, 1600, 2000, 2400, 2800, 3200, 0];
  const session = sessionFor(mouse);
  const state = await session.connect();
  assert.deepEqual(state.dpi.values, [400, 800, 1200, 1600, 2000, 2400, 2800, 3200]);
  assert.deepEqual(
    mouse.sends
      .filter(p => p[1] === mouse.extendedIndex && (p[2] & 0xf0) === 0x20 && p[4] === 0)
      .map(p => p[5]),
    [0, 1]
  );
  await assert.rejects(session.setDpi(1000, { confirm: true }));
  assert.equal((await session.setDpi(2800, { confirm: true })).state.dpi.current, 2800);
  await session.disconnect();
  const decoder = new ExtendedDpiRangeDecoder(0);
  const limits = decoder.add(
    Uint8Array.from([0, 0, 0, ...[100, 0xe032, 1000, 0xe064, 5000, 0].flatMap(be16)]),
    0
  );
  assert.equal(validDpi(1050, limits), false);
  assert.equal(validDpi(1100, limits), true);
  assert.equal(validDpi(150, limits), true);
});

test('2202 malformed or unterminated range streams never publish partial limits or write', async () => {
  for (const words of [
    [0],
    [100, 0xe000, 1000, 0],
    [100, 0xe032, 999, 0],
    [100, 0xe032, 0],
    [1000, 400, 0],
    [0xe032, 1000, 0]
  ]) {
    const mouse = new ExtendedMouseMock();
    mouse.rangeWords[0] = words;
    const session = sessionFor(mouse);
    let states = 0;
    session.addEventListener('statechange', () => states++);
    await assert.rejects(session.connect());
    assert.equal(states, 0);
    assert.equal(extendedWrites(mouse).length, 0);
    await session.disconnect();
  }
  const mouse = new ExtendedMouseMock();
  mouse.onSend = p => {
    if (p[1] === mouse.extendedIndex && (p[2] & 0xf0) === 0x20)
      return mouse.reply(p, [0, p[4], p[5], ...Array(13).fill(1)]);
    mouse.defaultReply(p);
  };
  const session = sessionFor(mouse);
  await assert.rejects(session.connect(), /Unterminated/);
  assert.equal(
    mouse.sends.filter(p => p[1] === mouse.extendedIndex && (p[2] & 0xf0) === 0x20).length,
    HIDPP_EXTENDED_MAX_PAGES
  );
  assert.equal(extendedWrites(mouse).length, 0);
  await session.disconnect();
});

// Identity and framing failures stay fatal: the reply is not the one that was asked
// for. Capability-value problems moved to the degradation test below, because the
// native Fn1 bounds neither the count nor the high flag bits, and no Fn2-Fn5 parser
// branches on a capability bit (lghub_agent.exe 7a3813b9…31768ae2, stage
// hidpp2202-boundaries-v3, findings CAP-COUNT, CAP-LAYOUT, CAP-APPLICABILITY).
test('2202 rejects mismatched sensor/axis/page echoes and malformed LOD framing', async () => {
  const cases = [
    [0x10, [1, 3, 3]],
    [0x20, [1, 0, 0, 0, 0]],
    [0x20, [0, 1, 0, 0, 0]],
    [0x20, [0, 0, 1, 0, 0]],
    [0x40, [1, 1, 2, 3]],
    [0x50, [1, ...be16(800), ...be16(400), ...be16(1200), ...be16(600), 2]]
  ];
  for (const [command, reply] of cases) {
    const mouse = new ExtendedMouseMock();
    mouse.onSend = p =>
      p[1] === mouse.extendedIndex && (p[2] & 0xf0) === command
        ? mouse.reply(p, reply)
        : mouse.defaultReply(p);
    const session = sessionFor(mouse);
    await assert.rejects(session.connect());
    assert.equal(extendedWrites(mouse).length, 0);
    await session.disconnect();
  }
});

test('2202 capability values this build does not know cost the writes, not the device', async () => {
  // Undefined flag bits and unusable LOD values. The vendor bounds neither, and no
  // later reply's offsets depend on them, so the read survives and every write stops.
  for (const [command, reply, what] of [
    [0x10, [0, 3, 0x13], 'undefined flag bit 4'],
    [0x40, [0, 1, 1, 3], 'duplicate LOD option'],
    [0x40, [0, 1, 2, 4], 'LOD option above 3']
  ]) {
    const mouse = new ExtendedMouseMock();
    mouse.onSend = p =>
      p[1] === mouse.extendedIndex && (p[2] & 0xf0) === command
        ? mouse.reply(p, reply)
        : mouse.defaultReply(p);
    const session = sessionFor(mouse);
    const state = await session.connect();
    assert.equal(state.telemetry.dpiX, mouse.currentDpi, what);
    assert.equal(state.dpi, undefined, `${what} must not offer a DPI control`);
    await assert.rejects(session.setDpi(1600, { confirm: true }), undefined, what);
    assert.equal(extendedWrites(mouse).length, 0, what);
    await session.disconnect();
  }
});

test('2202 raw zero retains mouse identity and raw telemetry while withholding uncertain grouped writes', async () => {
  for (const field of ['currentDpi', 'y', 'lod']) {
    const mouse = new ExtendedMouseMock();
    mouse[field] = 0;
    const session = sessionFor(mouse);
    const state = await session.connect();
    assert.equal(state.dpi, undefined);
    assert.equal(state.settingGroups, undefined);
    assert.equal(state.liftOffDistance, undefined);
    assert.equal(state.telemetry.dpiX, mouse.currentDpi);
    assert.equal(state.telemetry.dpiY, mouse.y);
    await assert.rejects(session.setDpi(1600, { confirm: true }), { code: 'unavailable' });
    await assert.rejects(session.setLiftOffDistance(1, { confirm: true }), { code: 'unavailable' });
    await assert.rejects(session.setSettingGroup('hidpp-2202-dpi', { x: 1600, y: 1200 }, { confirm: true }), {
      code: 'unavailable'
    });
    assert.equal(extendedWrites(mouse).length, 0);
    assert.equal((await session.setPollingRate(500, { confirm: true })).state.pollingRate.current, 500);
    await session.disconnect();
  }
});

test('2202 ACK mismatches and changes to preserved fields/defaults close the session without success publication', async () => {
  for (const mutate of [
    m => (m.ackSensor = 1),
    ...['y', 'lod', 'defaultX', 'defaultY'].map(
      field => m =>
        (m.afterWrite = () => {
          m[field] = field === 'lod' ? 3 : m[field] + (field === 'y' || field === 'defaultY' ? 150 : 50);
        })
    ),
    m => (m.ignoreDpiWrite = true),
    m =>
      (m.afterWrite = () => {
        m.rangeWords[0] = [100, 0xe032, 44100, 0];
      }),
    m =>
      (m.afterWrite = () => {
        m.rangeWords[1] = [300, 0xe096, 3300, 0];
      })
  ]) {
    const mouse = new ExtendedMouseMock();
    mutate(mouse);
    const session = sessionFor(mouse);
    await session.connect();
    const states = [];
    session.addEventListener('statechange', event => states.push(event.detail));
    await assert.rejects(session.setDpi(1600, { confirm: true }), /确认|回读/);
    assert.ok(states.every(state => state.dpi?.current === 800));
    assert.equal(extendedWrites(mouse).length, 1);
    await assert.rejects(session.read());
    await session.disconnect();
  }
});

test('2202 feature versions use the native capability contract instead of a version-zero whitelist', async () => {
  for (const version of [0, 1, 2, 3, 255])
    for (const dpiIndex of [0, 10]) {
      const mouse = new ExtendedMouseMock();
      mouse.extendedVersion = version;
      mouse.dpiIndex = dpiIndex;
      const session = sessionFor(mouse);
      try {
        const state = await session.connect();
        assert.equal(state.dpi.max, 44000);
        assert.equal(state.hardwareVerified, false);
        assert.equal(state.settingGroups[0].id, 'hidpp-2202-dpi');
        assert.deepEqual(state.liftOffDistance.options, [1, 2, 3]);
        assert.equal(extendedWrites(mouse).length, 0);
        const after = (await session.setDpi(1600, { confirm: true })).state;
        assert.equal(after.dpi.current, 1600);
        assert.equal(after.telemetry.dpiY, 1200);
        assert.equal(after.liftOffDistance.current, 2);
        assert.deepEqual(extendedWrites(mouse)[0].slice(3, 9), [0, 6, 0x40, 4, 0xb0, 2]);
        assert.ok(
          mouse.sends
            .slice(mouse.sends.indexOf(extendedWrites(mouse)[0]) + 1)
            .some(p => p[1] === mouse.extendedIndex && (p[2] & 0xf0) === 0x50)
        );
      } finally {
        await session.disconnect();
      }
    }
});

test('2202 queued X/Y and LOD operations retain the preceding transaction and cannot be changed by caller mutations', async () => {
  const mouse = new ExtendedMouseMock();
  const session = sessionFor(mouse);
  const state = await session.connect();
  state.settingGroups[0].fields[1].step = 1;
  state.liftOffDistance.options.push(0);
  await assert.rejects(session.setSettingGroup('hidpp-2202-dpi', { x: 1600, y: 1600 }, { confirm: true }));
  let active = 0,
    max = 0;
  mouse.onSend = async p => {
    active++;
    max = Math.max(active, max);
    await tick();
    mouse.defaultReply(p);
    await tick();
    active--;
  };
  const results = await Promise.all([
    session.setSettingGroup('hidpp-2202-dpi', { x: 1600, y: 1500 }, { confirm: true }),
    session.setLiftOffDistance(3, { confirm: true })
  ]);
  assert.equal(max, 1);
  assert.equal(results[1].state.telemetry.dpiY, 1500);
  assert.equal(results[1].state.liftOffDistance.current, 3);
  assert.deepEqual(
    extendedWrites(mouse).map(p => p.slice(3, 9)),
    [
      [0, 6, 0x40, 5, 0xdc, 2],
      [0, 6, 0x40, 5, 0xdc, 3]
    ]
  );
  await session.disconnect();
});

test('2202 setting groups require complete known fields and explicit consent, with equal values remaining no-ops', async () => {
  const mouse = new ExtendedMouseMock();
  const session = sessionFor(mouse);
  await session.connect();
  for (const values of [{ x: 1600 }, { x: 1600, y: 1200, lod: 1 }, { x: 1600, wrong: 1200 }])
    await assert.rejects(session.setSettingGroup('hidpp-2202-dpi', values, { confirm: true }));
  await assert.rejects(session.setSettingGroup('unknown', { x: 1600, y: 1200 }, { confirm: true }));
  await assert.rejects(session.setSettingGroup('hidpp-2202-dpi', { x: 1600, y: 1200 }, { confirm: false }), {
    code: 'consent-required'
  });
  await session.setDpi(800, { confirm: true });
  await session.setSettingGroup('hidpp-2202-dpi', { x: 800, y: 1200 }, { confirm: true });
  await session.setLiftOffDistance(2, { confirm: true });
  assert.equal(extendedWrites(mouse).length, 0);
  await session.disconnect();
});

test('2202 grouped setter uses long reports even when the descriptor also supports short output', async () => {
  const mouse = new ExtendedMouseMock();
  mouse.collections.push({ ...channel(), usage: 1, inputReports: [], outputReports: [report(0x10, 6)] });
  const reports = [];
  mouse.sendReport = async (reportId, data) => {
    assert.equal(data.length, reportId === 0x10 ? 6 : 19);
    const p = Array.from(data);
    reports.push({ reportId, p });
    mouse.sends.push(p);
    mouse.defaultReply(p);
  };
  const session = sessionFor(mouse);
  await session.connect();
  await session.setDpi(1600, { confirm: true });
  assert.ok(reports.some(r => r.reportId === 0x10));
  assert.equal(reports.find(r => r.p[1] === mouse.extendedIndex && (r.p[2] & 0xf0) === 0x60).reportId, 0x11);
  assert.ok(mouse.sends.every(p => p[0] === 0xff));
  await session.disconnect();
});

const rejectHidppReply = (mouse, packet) => mouse.reply([packet[0], 0xff, packet[1]], [packet[2], 9]);
const isPollingGet = (mouse, packet) =>
  packet[1] === (mouse.extendedRateIndex ?? mouse.rateIndex) &&
  (mouse.extendedRateIndex ? [0x10, 0x20] : [0, 0x10]).includes(packet[2] & 0xf0);

test('polling GET rejection leaves independently validated wired and receiver DPI controls usable', async () => {
  for (const Fixture of [MouseMock, ExtendedMouseMock, ReceiverMouseMock]) {
    const mouse = new Fixture();
    mouse.onSend = packet =>
      isPollingGet(mouse, packet) ? rejectHidppReply(mouse, packet) : mouse.defaultReply(packet);
    const session = sessionFor(mouse);
    try {
      const initial = await session.connect();
      assert.equal(initial.dpi.current, 800);
      assert.equal(initial.pollingRate, undefined);
      assert.deepEqual(
        initial.featureIssues.map(issue => issue.feature),
        ['polling-rate']
      );
      assert.match(initial.featureIssues[0].message, /0x09/);
      const changed = (await session.setDpi(1600, { confirm: true })).state;
      assert.equal(changed.dpi.current, 1600);
      assert.equal(changed.hardwareVerified, false);
      assert.equal(changed.pollingRate, undefined);
      assert.equal(mouse.opened, true);
    } finally {
      await session.disconnect();
    }
  }
});

test('polling GET failure clears cached capabilities and a later explicit read can recover them', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  try {
    assert.equal((await session.connect()).pollingRate.current, 1000);
    mouse.onSend = packet =>
      isPollingGet(mouse, packet) ? rejectHidppReply(mouse, packet) : mouse.defaultReply(packet);
    const missing = await session.read();
    assert.equal(missing.pollingRate, undefined);
    assert.equal(missing.featureIssues.length, 1);
    await assert.rejects(session.setPollingRate(500, { confirm: true }), { code: 'unavailable' });
    assert.equal(writes(mouse).length, 0);
    mouse.onSend = undefined;
    const recovered = await session.read();
    assert.equal(recovered.pollingRate.current, 1000);
    assert.equal(recovered.featureIssues?.length ?? 0, 0);
  } finally {
    await session.disconnect();
  }
});

test('polling GET recovery still ignores uncorrelated errors and rejects malformed correlated replies', async () => {
  const mouse = new MouseMock();
  mouse.onSend = packet => {
    if (isPollingGet(mouse, packet)) {
      const wrong = [...packet];
      wrong[2] ^= 1;
      rejectHidppReply(mouse, wrong);
    }
    mouse.defaultReply(packet);
  };
  const session = sessionFor(mouse);
  try {
    assert.equal((await session.connect()).pollingRate.current, 1000);
    mouse.onSend = packet =>
      isPollingGet(mouse, packet)
        ? mouse.reply(packet, [], { data: new DataView(Uint8Array.from(packet.slice(0, 4)).buffer) })
        : mouse.defaultReply(packet);
    await assert.rejects(session.read(), /长度/);
    await assert.rejects(session.setDpi(1600, { confirm: true }));
  } finally {
    await session.disconnect();
  }
});

test('polling GET error received before a hung send does not allow another command', async () => {
  const mouse = new MouseMock();
  let blockedPacket;
  mouse.onSend = packet => {
    if (isPollingGet(mouse, packet)) {
      blockedPacket = packet;
      rejectHidppReply(mouse, packet);
      return new Promise(() => {});
    }
    mouse.defaultReply(packet);
  };
  const session = sessionFor(mouse, { timeoutMs: 200 });
  try {
    await assert.rejects(session.connect(), { code: 'timeout' });
    assert.equal(mouse.sends.at(-1), blockedPacket);
    await assert.rejects(session.read());
  } finally {
    await session.disconnect();
  }
});

test('polling SET rejection remains terminal and is never treated as an optional read', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  try {
    await session.connect();
    mouse.onSend = packet =>
      packet[1] === mouse.rateIndex && (packet[2] & 0xf0) === 0x20
        ? rejectHidppReply(mouse, packet)
        : mouse.defaultReply(packet);
    await assert.rejects(session.setPollingRate(500, { confirm: true }), /0x09/);
    assert.equal(writes(mouse).length, 1);
    await assert.rejects(session.read());
  } finally {
    await session.disconnect();
  }
});

test('polling write with unavailable independent GET cannot publish a successful or partial state', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  let written = false;
  try {
    await session.connect();
    const published = [];
    session.addEventListener('statechange', event => published.push(event.detail));
    mouse.onSend = packet => {
      if (written && isPollingGet(mouse, packet)) return rejectHidppReply(mouse, packet);
      if (packet[1] === mouse.rateIndex && (packet[2] & 0xf0) === 0x20) written = true;
      mouse.defaultReply(packet);
    };
    await assert.rejects(session.setPollingRate(500, { confirm: true }), /回读/);
    assert.equal(writes(mouse).length, 1);
    assert.ok(published.every(state => state.pollingRate?.current === 1000));
    await assert.rejects(session.read());
  } finally {
    await session.disconnect();
  }
});

test('a routed device with no name feature falls back to the paired-identity table', async () => {
  const { HIDPP_PAIRED_MODELS } = await vite.ssrLoadModule('/lib/protocols/hidpp-routing.ts');
  assert.equal(HIDPP_PAIRED_MODELS['4074'], 'Logitech G304 / G305');
  const mouse = new ReceiverMouseMock();
  mouse.nameIndex = 0;
  const session = sessionFor(mouse);
  try {
    const state = await session.connect();
    assert.equal(state.model, 'Logitech G304 / G305');
  } finally {
    await session.disconnect();
  }
});

// A receiver or routed mouse still in onboard mode is switched to software control
// before a live edit; the settings are then read again under software control and
// checked before the write. Each test below covers one branch of that path.
const modeSwitches = mouse => mouse.sends.filter(p => p[1] === mouse.profileIndex && (p[2] & 0xf0) === 0x10);
const inSoftwareMode = (mouse, packet, feature, command) =>
  mouse.profileMode === 2 && packet[1] === feature && (packet[2] & 0xf0) === command;
const profileModeOf = state =>
  state.settingGroups.find(group => group.id === 'hidpp-profile-mode').fields[0].current;

test('confirmed configuration-source changes consume their draft across profile targets', async () => {
  const drafts = await vite.ssrLoadModule('/lib/protocols/setting-drafts.ts');
  const { canApplyHardwareCommand, hasHardwareCommandChange } = await vite.ssrLoadModule(
    '/lib/protocols/hardware-commands.ts'
  );
  const mouse = new ReceiverMouseMock();
  const session = sessionFor(mouse);
  const cache = new Map();
  const key = 'group:hidpp-profile-mode';
  try {
    let state = await session.connect();
    for (const mode of [2, 1]) {
      const group = state.settingGroups.find(group => group.id === 'hidpp-profile-mode');
      const scope = drafts.settingDraftScope(drafts.settingGroupDraftState(state, group), 'one');
      const baseline = { fields: { mode: profileModeOf(state) }, color: '' };
      drafts.rememberSettingDraft(cache, key, scope, baseline, { fields: { mode }, color: '' });
      const submitted = cache.get(key);
      const command = { kind: 'settingGroup', groupId: group.id, values: { mode } };
      assert.equal(canApplyHardwareCommand(state, command), true);
      assert.equal(hasHardwareCommandChange(state, command), true);
      const next = (await session.setSettingGroup(group.id, command.values, { confirm: true })).state;
      assert.notEqual(next.settingsTarget, state.settingsTarget);
      assert.equal(profileModeOf(next), mode);
      assert.equal(
        drafts.confirmSettingDraft(
          cache,
          key,
          submitted,
          drafts.settingGroupDraftState(next, group),
          'one',
          canApplyHardwareCommand(next, command) && !hasHardwareCommandChange(next, command)
        ),
        true
      );
      assert.equal(cache.size, 0);
      state = next;
    }
    assert.deepEqual(
      modeSwitches(mouse).map(packet => packet[3]),
      [2, 1]
    );
  } finally {
    await session.disconnect();
  }
});

test('onboard-mode polling edits switch to software control before the rate write', async () => {
  const mouse = new ReceiverMouseMock();
  const session = sessionFor(mouse);
  try {
    const before = await session.connect();
    const state = (await session.setPollingRate(8000, { confirm: true })).state;
    assert.equal(state.pollingRate.current, 8000);
    assert.notEqual(state.settingsTarget, before.settingsTarget);
    assert.equal(profileModeOf(state), 2);
    assert.equal(mouse.activeProfile, 3);
    assert.deepEqual(
      receiverWrites(mouse).map(p => [p[0], p[1], p[2] & 0xf0, p[3]]),
      [
        [2, 8, 0x10, 2],
        [2, 14, 0x30, 6]
      ]
    );
  } finally {
    await session.disconnect();
  }
});

test('onboard-mode polling edits recheck the rate list software control reports', async () => {
  // Software control already runs at 8000 Hz: the rate is not written.
  const same = new ReceiverMouseMock();
  const first = sessionFor(same);
  try {
    await first.connect();
    same.onSend = p =>
      inSoftwareMode(same, p, same.extendedRateIndex, 0x20) ? same.reply(p, [6]) : same.defaultReply(p);
    assert.equal((await first.setPollingRate(8000, { confirm: true })).state.pollingRate.current, 8000);
    assert.deepEqual(
      receiverWrites(same).map(p => [p[1], p[2] & 0xf0]),
      [[8, 0x10]]
    );
  } finally {
    await first.disconnect();
  }
  // Software control does not offer 8000 Hz: the session closes after the switch, without a rate write.
  const narrower = new ReceiverMouseMock();
  const second = sessionFor(narrower);
  try {
    await second.connect();
    narrower.onSend = p =>
      inSoftwareMode(narrower, p, narrower.extendedRateIndex, 0x10)
        ? narrower.reply(p, [0, 0x3f])
        : narrower.defaultReply(p);
    await assert.rejects(second.setPollingRate(8000, { confirm: true }), /软件模式的回报率/);
    assert.deepEqual(
      receiverWrites(narrower).map(p => [p[1], p[2] & 0xf0]),
      [[8, 0x10]]
    );
    await assert.rejects(second.read());
  } finally {
    await second.disconnect();
  }
});

test('onboard-mode DPI edits recheck the DPI range software control reports', async () => {
  // Software control already runs at 1600 DPI: the DPI is not written.
  const same = new ReceiverMouseMock();
  const first = sessionFor(same);
  try {
    await first.connect();
    same.onSend = p =>
      inSoftwareMode(same, p, same.dpiIndex, 0x20)
        ? same.reply(p, [0, 6, 0x40, 3, 0x20])
        : same.defaultReply(p);
    assert.equal((await first.setDpi(1600, { confirm: true })).state.dpi.current, 1600);
    assert.equal(writes(same).length, 0);
    assert.equal(modeSwitches(same).length, 1);
  } finally {
    await first.disconnect();
  }
  // Software control reports only 400 and 800 DPI: the session closes after the switch, without a DPI write.
  const narrower = new ReceiverMouseMock();
  const second = sessionFor(narrower);
  try {
    await second.connect();
    narrower.onSend = p =>
      inSoftwareMode(narrower, p, narrower.dpiIndex, 0x10)
        ? narrower.reply(p, [0, 1, 0x90, 3, 0x20, 0, 0])
        : narrower.defaultReply(p);
    await assert.rejects(second.setDpi(1600, { confirm: true }), /软件模式的 DPI/);
    assert.equal(writes(narrower).length, 0);
    assert.equal(modeSwitches(narrower).length, 1);
    await assert.rejects(second.read());
  } finally {
    await second.disconnect();
  }
});

test('a DPI write acknowledgement for another value closes the session without a retry', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  try {
    await session.connect();
    mouse.onSend = p =>
      p[1] === mouse.dpiIndex && (p[2] & 0xf0) === 0x30
        ? mouse.reply(p, [0, 3, 0x20])
        : mouse.defaultReply(p);
    await assert.rejects(session.setDpi(1600, { confirm: true }), /确认值/);
    assert.equal(writes(mouse).length, 1);
    await assert.rejects(session.read());
  } finally {
    await session.disconnect();
  }
});

// A receiver slot whose mouse reports 0x2202: routing from ReceiverMouseMock, extended DPI from ExtendedMouseMock.
class ReceiverExtendedMouseMock extends ReceiverMouseMock {
  dpiIndex = 0;
  extendedIndex = 21;
  extendedVersion = 0;
  flags = 3;
  lodOptions = [1, 2, 3];
  y = 1200;
  lod = 2;
  defaultX = 400;
  defaultY = 600;
  rangeWords = [
    [100, 0xe032, 44000, 0],
    [300, 0xe096, 3000, 0]
  ];
  defaultReply(p) {
    const lookup = p[1] === 0 && (p[2] & 0xf0) === 0 && p[3] === 0x22 && p[4] === 2;
    if (p[0] === this.mouseSlot && (lookup || p[1] === this.extendedIndex))
      return ExtendedMouseMock.prototype.defaultReply.call(this, p);
    return super.defaultReply(p);
  }
}

test('onboard-mode extended DPI edits switch to software control and write the whole group once', async () => {
  const mouse = new ReceiverExtendedMouseMock();
  const session = sessionFor(mouse);
  try {
    const before = await session.connect();
    assert.equal(before.dpi.current, 800);
    assert.equal(before.liftOffDistance.current, 2);
    assert.equal(profileModeOf(before), 1);
    const state = (await session.setDpi(1600, { confirm: true })).state;
    assert.equal(state.dpi.current, 1600);
    assert.equal(state.telemetry.dpiY, 1200);
    assert.equal(state.liftOffDistance.current, 2);
    assert.equal(profileModeOf(state), 2);
    const written = mouse.sends.filter(
      p => modeSwitches(mouse).includes(p) || extendedWrites(mouse).includes(p)
    );
    assert.deepEqual(
      written.map(p => [p[0], p[1], p[2] & 0xf0, ...p.slice(3, 9)]),
      [
        [2, 8, 0x10, 2, 0, 0, 0, 0, 0],
        [2, 21, 0x60, 0, 6, 0x40, 4, 0xb0, 2]
      ]
    );
  } finally {
    await session.disconnect();
  }
});

test('extended DPI value checks keep the session after the switch to software control, as they do before it', async () => {
  // Software control reports a raw LOD of zero, so the group cannot be restated.
  const mouse = new ReceiverExtendedMouseMock();
  const session = sessionFor(mouse);
  try {
    await session.connect();
    mouse.onSend = p => {
      mouse.defaultReply(p);
      if (modeSwitches(mouse).includes(p)) mouse.lod = 0;
    };
    await assert.rejects(session.setDpi(1600, { confirm: true }), /零/);
    assert.equal(modeSwitches(mouse).length, 1);
    assert.equal(extendedWrites(mouse).length, 0);
    const state = await session.read();
    assert.equal(state.dpi, undefined);
    assert.equal(state.telemetry.dpiX, 800);
    assert.equal(profileModeOf(state), 2);
  } finally {
    await session.disconnect();
  }
});

test('the configuration-source group rejects unknown modes, skips the current mode and closes on a mode readback mismatch', async () => {
  const plain = new MouseMock();
  const direct = sessionFor(plain);
  try {
    await direct.connect();
    await assert.rejects(direct.setSettingGroup('hidpp-profile-mode', { mode: 2 }, { confirm: true }), {
      code: 'unavailable'
    });
  } finally {
    await direct.disconnect();
  }
  const mouse = new ReceiverMouseMock();
  const session = sessionFor(mouse);
  try {
    await session.connect();
    for (const values of [{ mode: 3 }, { mode: 2, extra: 1 }, {}])
      await assert.rejects(session.setSettingGroup('hidpp-profile-mode', values, { confirm: true }), /无效/);
    assert.equal(
      profileModeOf(
        (await session.setSettingGroup('hidpp-profile-mode', { mode: 1 }, { confirm: true })).state
      ),
      1
    );
    assert.equal(receiverWrites(mouse).length, 0);
    mouse.ignoreModeWrite = true;
    await assert.rejects(
      session.setSettingGroup('hidpp-profile-mode', { mode: 2 }, { confirm: true }),
      /配置模式回读不匹配/
    );
    assert.equal(receiverWrites(mouse).length, 1);
    await assert.rejects(session.read());
  } finally {
    await session.disconnect();
  }
});

test('a handle closed outside the session fails the next command before any packet', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  try {
    await session.connect();
    const count = mouse.sends.length;
    mouse.opened = false;
    await assert.rejects(session.read(), { code: 'not-connected' });
    assert.equal(mouse.sends.length, count);
  } finally {
    await session.disconnect();
  }
});

test('an open that never settles times out and sends nothing', async () => {
  const mouse = new MouseMock();
  mouse.open = () => new Promise(() => {});
  const session = sessionFor(mouse, { timeoutMs: 200 });
  await assert.rejects(session.connect(), { code: 'timeout' });
  assert.equal(mouse.sends.length, 0);
  await assert.rejects(session.disconnect(), /close timed out/);
});

test('a read before connecting keeps the session, and a second connect reads again without reopening', async () => {
  const mouse = new MouseMock();
  const open = mouse.open.bind(mouse);
  let opens = 0;
  mouse.open = () => {
    opens++;
    return open();
  };
  const session = sessionFor(mouse);
  try {
    await assert.rejects(session.read(), /请先连接/);
    assert.equal(mouse.sends.length, 0);
    assert.equal((await session.connect()).dpi.current, 800);
    const count = mouse.sends.length;
    assert.equal((await session.connect()).dpi.current, 800);
    assert.equal(opens, 1);
    assert.ok(mouse.sends.length > count);
  } finally {
    await session.disconnect();
  }
});

test('a rejected report send ends the session with the transport message', async () => {
  const mouse = new MouseMock();
  const session = sessionFor(mouse);
  try {
    await session.connect();
    const count = mouse.sends.length;
    mouse.onSend = () => {
      throw new Error('OS write failed');
    };
    await assert.rejects(session.read(), /OS write failed/);
    await assert.rejects(session.setDpi(1600, { confirm: true }));
    assert.equal(mouse.sends.length, count + 1);
    assert.equal(writes(mouse).length, 0);
  } finally {
    await session.disconnect();
  }
});

// Causal acknowledgement uses exactly the existing reads and writes in each history.
test('current DPI and independent XY consume only their own verified target transition', async () => {
  const dpiDrafts = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
  const groups = await vite.ssrLoadModule('/lib/protocols/setting-drafts.ts');
  for (const shape of ['basic', 'extended-scalar', 'xy']) {
    for (const history of ['own', 'mode-only', 'external-noop', 'external-profile', 'late-target']) {
      const mouse = shape === 'basic' ? new ReceiverMouseMock() : new ReceiverExtendedMouseMock();
      const session = sessionFor(mouse);
      try {
        const before = await session.connect();
        const store = dpiDrafts.createDpiDraftStore();
        const source = dpiDrafts.dpiScalarSource(before, 'receipt-session');
        store.dispatch({ type: 'edit', source, raw: '1600' });
        const submission = dpiDrafts.captureDpiSubmission(store, source);
        const group = before.settingGroups.find(group => group.id === 'hidpp-2202-dpi');
        const cache = new Map();
        const values = { x: 1600, y: 1500 };
        if (group)
          groups.rememberSettingDraft(
            cache,
            `group:${group.id}`,
            groups.settingDraftScope(before, 'receipt-session'),
            groups.settingGroupDraftBaseline(group),
            { fields: values, color: '' }
          );
        const submittedGroup = group && cache.get(`group:${group.id}`);
        if (history === 'external-noop') {
          mouse.profileMode = 2;
          mouse.currentDpi = 1600;
          if (shape === 'xy') mouse.y = 1500;
        } else if (history === 'external-profile') mouse.activeProfile = 4;
        else if (history === 'mode-only') {
          mouse.onSend = packet => {
            if (packet[1] === mouse.profileIndex && (packet[2] & 0xf0) === 0x10) {
              mouse.currentDpi = 1600;
              if (shape === 'xy') mouse.y = 1500;
            }
            mouse.defaultReply(packet);
          };
        } else if (history === 'late-target') {
          mouse.onSend = packet => {
            if (
              (packet[1] === mouse.dpiIndex && (packet[2] & 0xf0) === 0x30) ||
              (packet[1] === mouse.extendedIndex && (packet[2] & 0xf0) === 0x60)
            ) {
              mouse.profileMode = 1;
              mouse.activeProfile = 4;
            }
            mouse.defaultReply(packet);
          };
        }
        const result =
          shape === 'xy'
            ? await session.setSettingGroup(group.id, values, { confirm: true })
            : await session.setDpi(1600, { confirm: true });
        const ownsTransition = history !== 'external-noop' && history !== 'late-target';
        assert.equal(!!result.transition, ownsTransition, `${shape}/${history}: receipt`);
        assert.equal(modeSwitches(mouse).length, history === 'external-noop' ? 0 : 1);
        assert.equal(
          shape === 'basic' ? writes(mouse).length : extendedWrites(mouse).length,
          ['external-noop', 'mode-only'].includes(history) ? 0 : 1
        );
        if (result.transition) {
          assert.equal(
            result.transition.before.settingsTarget,
            history === 'external-profile'
              ? before.settingsTarget.replace(/:3$/, ':4')
              : before.settingsTarget
          );
          assert.equal(result.transition.before.dpi.current, 800);
          assert.equal(
            result.transition.before.telemetry.activeProfile,
            history === 'external-profile' ? 4 : 3
          );
          assert.equal(result.transition.toTarget, result.state.settingsTarget);
        }
        const shouldConsume = history === 'own' || history === 'mode-only';
        if (shape === 'xy') {
          assert.equal(
            groups.confirmSettingDraft(
              cache,
              `group:${group.id}`,
              submittedGroup,
              result.state,
              'receipt-session',
              true,
              { result, group, values }
            ),
            shouldConsume,
            `${shape}/${history}: exact group`
          );
          store.dispatch({
            type: 'confirm',
            submission,
            source: dpiDrafts.dpiScalarSource(result.state, 'receipt-session'),
            result,
            sessionId: 'receipt-session'
          });
          assert.equal(
            Object.keys(store.getSnapshot().cells).length,
            1,
            'group cannot consume scalar sibling'
          );
        } else {
          store.dispatch({
            type: 'confirm',
            submission,
            source: dpiDrafts.dpiScalarSource(result.state, 'receipt-session'),
            result,
            sessionId: 'receipt-session'
          });
          assert.equal(
            Object.keys(store.getSnapshot().cells).length,
            shouldConsume ? 0 : 1,
            `${shape}/${history}: exact scalar`
          );
          if (group)
            assert.equal(
              groups.confirmSettingDraft(
                cache,
                `group:${group.id}`,
                submittedGroup,
                result.state,
                'receipt-session',
                false,
                { result, group, values }
              ),
              false,
              'scalar cannot consume XY sibling'
            );
        }
      } finally {
        await session.disconnect();
      }
    }
  }
});

// Literal payloads from Logitech x0003_device_information_v4 Table 3; synthetic,
// not captured C092 responses and not generated by the production decoder.
const FW_MAIN = [0, 65, 66, 67, 0x12, 0x34, 0x56, 0x78, 1, 0xc0, 0x92, 0, 0, 0, 0, 0];
const FW_CHANGED = [0, 97, 66, 99, 0x34, 0x56, 0, 0, 1, 0xc0, 0x92, 0, 0, 0, 0, 0];
const FW_BOOT = [1, 66, 79, 84, 1, 2, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0];
const FW_HARDWARE = [2, 255, 0, 0, 250, 255, 171, 205, 0, 0, 0, 0, 0, 0, 0, 0];
class FirmwareMouse extends MouseMock {
  firmwareIndex = 17;
  firmwareVersion = 1;
  entities = [FW_BOOT, FW_HARDWARE, FW_MAIN].map(entity => [...entity]);
  firmwareCount;
  rejectDiscovery = false;
  rejectFirmware = false;
  defaultReply(p) {
    if (p[1] === 0 && (p[2] & 0xf0) === 0 && p[3] === 0 && p[4] === 3) {
      if (this.rejectDiscovery) return this.reply([p[0], 0x8f, p[1]], [p[2], 2]);
      return this.reply(p, [this.firmwareIndex, 0, this.firmwareVersion]);
    }
    if (
      p[1] === this.firmwareIndex &&
      this.firmwareIndex > 0 &&
      this.firmwareIndex < 254 &&
      this.firmwareIndex !== this.dpiIndex
    ) {
      if (this.onFirmware) return this.onFirmware(p);
      if (this.rejectFirmware) return this.reply([p[0], 0x8f, p[1]], [p[2], 2]);
      if ((p[2] & 0xf0) === 0) return this.reply(p, [this.firmwareCount ?? this.entities.length]);
      if ((p[2] & 0xf0) === 0x10) return this.reply(p, this.entities[p[3]]);
    }
    return super.defaultReply(p);
  }
}
const firmwareIssue = state =>
  state.featureIssues?.filter(issue => issue.feature === 'sensor' && issue.kind === 'read') ?? [];

test('direct C092 firmware is complete, fresh on read/no-op/write, case-preserving BCD with zero build', async () => {
  const mouse = new FirmwareMouse(),
    session = sessionFor(mouse);
  try {
    const initial = await session.connect();
    assert.equal(initial.telemetry.firmware, 'ABC 12.34.B5678');
    assert.equal(initial.hardwareVerified, false);
    assert.deepEqual(
      mouse.sends.filter(p => p[1] === 17).map(p => [p[2] & 240, p[3]]),
      [
        [0, 0],
        [16, 0],
        [16, 1],
        [16, 2]
      ]
    );
    mouse.entities[2] = [...FW_CHANGED];
    assert.equal((await session.read()).telemetry.firmware, 'aBc 34.56.B0000');
    assert.equal((await session.setDpi(800, { confirm: true })).state.telemetry.firmware, 'aBc 34.56.B0000');
    let written = false;
    mouse.onSend = p => {
      if (p[1] === 10 && (p[2] & 240) === 48) written = true;
      if (written) mouse.entities[2] = [...FW_MAIN];
      mouse.defaultReply(p);
    };
    assert.equal((await session.setDpi(1600, { confirm: true })).state.telemetry.firmware, 'ABC 12.34.B5678');
    mouse.rejectFirmware = true;
    const rejected = await session.read();
    assert.equal(rejected.telemetry?.firmware, undefined);
    assert.equal(firmwareIssue(rejected).length, 1);
    assert.equal(firmwareIssue(await session.read()).length, 1);
    mouse.rejectFirmware = false;
    assert.equal(firmwareIssue(await session.read()).length, 0);
    let id = 0;
    for (const packet of mouse.sends) {
      id = (id % 15) + 1;
      if (id === 1 || id === 8) id++;
      assert.equal(packet[2] & 15, id, 'one continuous software-ID owner including new GETs');
    }
  } finally {
    await session.disconnect();
  }
});

test('firmware supported versions 1..4; missing/excluded/invalid/rejected discovery omits quietly', async () => {
  for (const config of [
    { firmwareIndex: 0 },
    { firmwareIndex: 254 },
    { firmwareIndex: 255 },
    { firmwareVersion: 0 },
    { firmwareVersion: 5 },
    { rejectDiscovery: true },
    ...[1, 2, 3, 4].map(firmwareVersion => ({ firmwareVersion }))
  ]) {
    const mouse = Object.assign(new FirmwareMouse(), config),
      session = sessionFor(mouse);
    try {
      const state = await session.connect();
      const supported =
        Object.keys(config).length === 1 && config.firmwareVersion >= 1 && config.firmwareVersion <= 4;
      assert.equal(
        state.telemetry?.firmware,
        supported ? 'ABC 12.34.B5678' : undefined,
        JSON.stringify(config)
      );
      assert.equal(firmwareIssue(state).length, 0);
      assert.equal(
        mouse.sends.some(p => p[1] === 17),
        supported
      );
    } finally {
      await session.disconnect();
    }
  }
  for (const firmwareVersion of [0, 1, 5]) {
    const mouse = Object.assign(new FirmwareMouse(), { firmwareIndex: 10, firmwareVersion });
    const session = sessionFor(mouse);
    await assert.rejects(session.connect(), { code: 'protocol' });
    assert.equal(
      mouse.sends.some(p => p[1] === 10),
      false,
      'collision prevents use even for excluded version'
    );
    await session.disconnect();
  }
});

test('firmware unusable metadata removes prior version, enumerates the complete accepted list, and keeps settings', async () => {
  const mouse = new FirmwareMouse(),
    session = sessionFor(mouse);
  const cases = [
    ['zero count', m => (m.firmwareCount = 0)],
    ['oversized count', m => (m.firmwareCount = 17)],
    ['no active', m => (m.entities[2][8] = 0)],
    ['multiple active', m => (m.entities[0][8] = 1)],
    [
      'active bootloader',
      m => {
        m.entities[0][8] = 1;
        m.entities[2][8] = 0;
      }
    ],
    ['wrong PID', m => (m.entities[2][10] = 147)],
    ['reserved active bit', m => (m.entities[1][8] = 2)],
    ['unknown inactive type', m => (m.entities[1][0] = 255)],
    ['invalid ASCII', m => (m.entities[2][1] = 48)],
    ['BCD number', m => (m.entities[2][4] = 0x1a)],
    ['BCD revision', m => (m.entities[2][5] = 0xf1)],
    ['BCD build', m => (m.entities[2][7] = 0xab)],
    [
      'partial device rejection',
      m =>
        (m.onFirmware = p =>
          (p[2] & 240) === 0
            ? m.reply(p, [3])
            : p[3] === 1
              ? m.reply([p[0], 0x8f, p[1]], [p[2], 2])
              : m.reply(p, m.entities[p[3]]))
    ]
  ];
  try {
    await session.connect();
    for (const [name, mutate] of cases) {
      mouse.firmwareCount = undefined;
      mouse.onFirmware = undefined;
      mouse.entities = [FW_BOOT, FW_HARDWARE, FW_MAIN].map(e => [...e]);
      assert.equal((await session.read()).telemetry.firmware, 'ABC 12.34.B5678');
      mutate(mouse);
      const before = mouse.sends.length;
      const state = await session.read();
      assert.equal(state.telemetry?.firmware, undefined, name);
      assert.equal(firmwareIssue(state).length, 1, name);
      assert.equal(state.dpi.current, 800);
      assert.equal(state.pollingRate.current, 1000);
      if (name === 'zero count' || name === 'oversized count')
        assert.equal(mouse.sends.slice(before).filter(p => p[1] === 17).length, 1);
      else if (name !== 'partial device rejection')
        assert.deepEqual(
          mouse.sends
            .slice(before)
            .filter(p => p[1] === 17 && (p[2] & 240) === 16)
            .map(p => p[3]),
          [0, 1, 2],
          name
        );
    }
  } finally {
    await session.disconnect();
  }
});

test('firmware maximum supported count reads every one of sixteen entities', async () => {
  const mouse = new FirmwareMouse();
  mouse.entities = Array.from({ length: 16 }, (_, i) => [...(i === 15 ? FW_MAIN : FW_HARDWARE)]);
  const session = sessionFor(mouse);
  try {
    assert.equal((await session.connect()).telemetry.firmware, 'ABC 12.34.B5678');
    assert.deepEqual(
      mouse.sends.filter(p => p[1] === 17 && (p[2] & 240) === 16).map(p => p[3]),
      Array.from({ length: 16 }, (_, i) => i)
    );
  } finally {
    await session.disconnect();
  }
});

test('firmware and polling rejection preserve separate bounded read issues, then recover independently', async () => {
  const mouse = new FirmwareMouse(),
    session = sessionFor(mouse);
  try {
    await session.connect();
    mouse.rejectFirmware = true;
    mouse.onSend = p => (p[1] === 13 ? mouse.reply([p[0], 0x8f, p[1]], [p[2], 2]) : mouse.defaultReply(p));
    assert.deepEqual(
      (await session.read()).featureIssues.map(i => i.feature),
      ['polling-rate', 'sensor']
    );
    assert.equal((await session.read()).featureIssues.length, 2);
    mouse.rejectFirmware = false;
    assert.deepEqual(
      (await session.read()).featureIssues.map(i => i.feature),
      ['polling-rate']
    );
    mouse.onSend = undefined;
    assert.equal((await session.read()).featureIssues, undefined);
  } finally {
    await session.disconnect();
  }
});

test('firmware correlation, framing, timeout, send failure, cancellation and identity faults stay terminal without publication', async () => {
  for (const [name, fault, code] of [
    ['wrong target', (m, p) => m.reply([1, p[1], p[2]], FW_MAIN), 'timeout'],
    ['wrong index', (m, p) => m.reply([p[0], 18, p[2]], FW_MAIN), 'timeout'],
    ['wrong function', (m, p) => m.reply([p[0], p[1], p[2] ^ 16], FW_MAIN), 'timeout'],
    ['wrong software ID', (m, p) => m.reply([p[0], p[1], p[2] ^ 1], FW_MAIN), 'timeout'],
    ['wrong report ID', (m, p) => m.reply(p, FW_MAIN, { reportId: 1 }), 'timeout'],
    [
      'correlated short frame',
      (m, p) => m.reply(p, [], { data: new DataView(Uint8Array.from([...p.slice(0, 3), 1]).buffer) }),
      'protocol'
    ],
    ['silent', () => {}, 'timeout'],
    [
      'send rejects',
      () => {
        throw new Error('synthetic send rejection');
      },
      undefined
    ],
    ['cancel during read', (m, p, s) => s.cancel(), 'cancelled'],
    [
      'cancel after rejection',
      (m, p, s) => {
        m.reply([p[0], 0x8f, p[1]], [p[2], 2]);
        s.cancel();
      },
      'cancelled'
    ],
    [
      'identity after reply',
      (m, p) => {
        m.reply(p, [3]);
        m.productId = 0xc093;
      },
      'identity-changed'
    ]
  ]) {
    const mouse = new FirmwareMouse(),
      session = sessionFor(mouse, { timeoutMs: 20 });
    await session.connect();
    let publications = 0;
    session.addEventListener('statechange', () => publications++);
    mouse.onFirmware = p => fault(mouse, p, session);
    const reading = session.read(),
      queued = session.read();
    await assert.rejects(reading, code ? { code } : undefined, name);
    await assert.rejects(queued);
    assert.equal(publications, 0, name);
    assert.equal(mouse.closes, 1, name);
    await session.disconnect();
  }
  const mouse = new FirmwareMouse(),
    session = sessionFor(mouse);
  await session.connect();
  session.cancel();
  const before = mouse.sends.length;
  await assert.rejects(session.read(), { code: 'cancelled' });
  assert.equal(mouse.sends.length, before);
  await session.disconnect();
});

test('firmware GET faults after SET retain uncertainty, and valid firmware cannot validate an ignored SET', async () => {
  for (const mode of ['timeout', 'ignore']) {
    const mouse = new FirmwareMouse(),
      session = sessionFor(mouse, { timeoutMs: 20 });
    await session.connect();
    mouse.ignoreDpiWrite = mode === 'ignore';
    mouse.onSend = p => {
      if (p[1] === 10 && (p[2] & 240) === 48 && mode === 'timeout') mouse.onFirmware = () => {};
      mouse.defaultReply(p);
    };
    await assert.rejects(session.setDpi(1600, { confirm: true }), error => {
      assert.equal(error.code, mode === 'timeout' ? 'timeout' : 'readback-mismatch');
      assert.equal(error.mayHaveChanged, true);
      return true;
    });
    await session.disconnect();
  }
});

test('firmware codec bounds payloads and validates only the unique active main application', () => {
  for (const count of [0, 17, 255]) assert.equal(decodeFirmwareCount(Uint8Array.of(count)), undefined);
  assert.equal(decodeFirmwareCount(new Uint8Array()), undefined);
  for (const count of [1, 16]) assert.equal(decodeFirmwareCount(Uint8Array.of(count)), count);
  assert.equal(decodeFirmwareVersion([Uint8Array.from(FW_MAIN)]), 'ABC 12.34.B5678');
  assert.equal(decodeFirmwareVersion([Uint8Array.from(FW_CHANGED)]), 'aBc 34.56.B0000');
  assert.equal(decodeFirmwareVersion([]), undefined);
  for (const size of [3, 10, 11, 15, 17])
    assert.equal(decodeFirmwareVersion([Uint8Array.from([...FW_MAIN, 0].slice(0, size))]), undefined);
  assert.equal(decodeFirmwareVersion(Array(17).fill(Uint8Array.from(FW_MAIN))), undefined);
  for (let type = 0; type <= 9; type++) {
    const inactive = Uint8Array.from(FW_HARDWARE);
    inactive[0] = type;
    assert.equal(decodeFirmwareVersion([inactive, Uint8Array.from(FW_MAIN)]), 'ABC 12.34.B5678');
    if (type !== 0) {
      const active = Uint8Array.from(FW_MAIN);
      active[0] = type;
      assert.equal(decodeFirmwareVersion([active]), undefined);
    }
  }
});

test('optional firmware rejection on post-SET read clears stale firmware in a successful write result', async () => {
  const mouse = new FirmwareMouse(),
    session = sessionFor(mouse);
  try {
    assert.equal((await session.connect()).telemetry.firmware, 'ABC 12.34.B5678');
    mouse.onSend = p => {
      if (p[1] === 10 && (p[2] & 240) === 48) mouse.rejectFirmware = true;
      mouse.defaultReply(p);
    };
    const result = await session.setDpi(1600, { confirm: true });
    assert.equal(result.state.dpi.current, 1600);
    assert.equal(result.state.telemetry?.firmware, undefined);
    assert.equal(firmwareIssue(result.state).length, 1);
  } finally {
    await session.disconnect();
  }
});
