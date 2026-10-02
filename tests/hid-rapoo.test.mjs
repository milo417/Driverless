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
const codec = await vite.ssrLoadModule('/lib/protocols/rapoo-codec.ts');
const candidates = await vite.ssrLoadModule('/lib/protocols/rapoo-candidates.ts');
const { createRapooSession, matchRapooAdapter } = await vite.ssrLoadModule('/lib/protocols/rapoo-session.ts');
const yes = { confirm: true };
const report = (reportId, count) => ({ reportId, items: [{ reportSize: 8, reportCount: count }] });
const channel = () => ({
  usagePage: 0xff00,
  usage: 0x0e,
  outputReports: [report(6, 32)],
  featureReports: [report(8, 32)],
  inputReports: [],
  children: []
});
const view = bytes => {
  const backing = new Uint8Array(bytes.length + 11);
  backing.fill(0x99);
  backing.set(bytes, 5);
  return new DataView(backing.buffer, 5, bytes.length);
};

// Synthetic device behavior is authored from source facts, independently of
// the production encoder/decoder. This is not a hardware capture.
class Device extends EventTarget {
  vendorId = 0x24ae;
  productId = 0x4610;
  productName = 'Synthetic Rapoo VT0';
  collections = [channel()];
  opened = false;
  sends = [];
  gets = 0;
  busy = 0;
  memory = new Uint8Array(0x10000);
  constructor() {
    super();
    this.memory.set([2, 2, 0, 0], 0x010c);
    for (let profile = 0; profile < 8; profile++) {
      const base = 0x600 + profile * 0x400;
      this.memory.fill(0x55, base + 640, base + 665);
      this.memory[base + 640] = 1;
      this.memory[base + 662] = 2;
      this.memory[base + 663] = 0xa7;
      this.memory[base + 664] = 1;
      const data = new DataView(this.memory.buffer);
      [400, 800, 1600, 0, 0, 0, 0].forEach((dpi, index) => data.setUint16(base + 648 + index * 2, dpi, true));
      [400, 1600, 1600, 0, 0, 0, 0].forEach((dpi, index) =>
        data.setUint16(base + 712 + index * 2, dpi, true)
      );
    }
  }
  async open() {
    this.opened = true;
  }
  async close() {
    if (this.onClose) return this.onClose();
    this.opened = false;
  }
  async sendReport(id, data) {
    assert.equal(id, 6);
    assert.equal(this.opened, true);
    const request = Uint8Array.from(data);
    this.sends.push(request);
    this.pending = request;
    assert.equal(request[0], 0xff, 'wired envelope');
    if (request[1] === 0xa4) assert.equal(request.length, 5, 'read address is only two bytes');
    else {
      assert.equal(request[1], 0xa5);
      assert.equal(request.length, 7 + request[2]);
      assert.deepEqual([...request.slice(5, 7)], [0, 0]);
      if (!this.ignoreWrite) this.memory.set(request.slice(7), request[3] + request[4] * 256);
      this.afterWrite?.(request);
    }
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 8);
    assert.equal(this.opened, true);
    this.gets++;
    if (this.onGet) {
      const result = await this.onGet(this.pending);
      if (result !== undefined) return result;
    }
    if (this.busy > 0) {
      this.busy--;
      return view(Uint8Array.of(2));
    }
    if (this.pending[1] === 0xa5) return view(Uint8Array.of(this.writeStatus ?? 1));
    const request = this.pending,
      address = request[3] + request[4] * 256;
    // The official code does not interpret bytes 1..3 as report/address echoes.
    const reply = Uint8Array.of(1, 0xe1, 0xe2, 0xe3, ...this.memory.slice(address, address + request[2]));
    return view(this.transform ? this.transform(reply, request) : reply);
  }
  writes() {
    return this.sends.filter(request => request[1] === 0xa5);
  }
}
const session = (device, options = {}) => createRapooSession(device, { timeoutMs: 1000, ...options });
async function connected(options = {}) {
  const device = new Device();
  Object.assign(device, options);
  const client = session(device);
  const state = await client.connect();
  return { device, client, state };
}

test('only three exact wired declarations and the official report roles match', () => {
  assert.deepEqual(
    candidates.RAPOO_CANDIDATES.map(row => [row.productId, row.model]),
    [
      [0x4610, 'Rapoo VT0'],
      [0x4611, 'Rapoo VT3S'],
      [0x4612, 'Rapoo VT3']
    ]
  );
  for (const row of candidates.RAPOO_CANDIDATES) {
    const device = new Device();
    device.productId = row.productId;
    assert.equal(matchRapooAdapter(device)?.model, row.model);
  }
  for (const pid of [0x1410, 0x1411, 0x1412, 0x4613, 0xffff]) {
    const device = new Device();
    device.productId = pid;
    assert.equal(matchRapooAdapter(device), null);
  }
  const wrongVendor = new Device();
  wrongVendor.vendorId = 0x1234;
  assert.equal(matchRapooAdapter(wrongVendor), null);
  for (const mutate of [
    d => (d.collections[0].usagePage = 1),
    d => (d.collections[0].usage = 1),
    d => (d.collections[0].featureReports = []),
    d => (d.collections[0].outputReports = []),
    d => d.collections.push(channel()),
    d => d.collections[0].featureReports.push(report(8, 32)),
    d => (d.collections[0].outputReports[0] = report(6, 8)),
    d => (d.collections[0].featureReports[0] = report(8, 27))
  ]) {
    const device = new Device();
    mutate(device);
    assert.equal(matchRapooAdapter(device), null);
  }
  const noSizes = new Device();
  noSizes.collections[0].outputReports[0].items = [];
  noSizes.collections[0].featureReports[0].items = [];
  assert.deepEqual(candidates.getRapooTransport(noSizes), { outputBytes: null, featureBytes: null });
});

test('wire vectors use a wired prefix, asymmetric address widths, and tightly scoped writes', () => {
  assert.deepEqual([...codec.encodeRapooRead(0x010c, 4)], [255, 164, 4, 12, 1]);
  assert.deepEqual([...codec.encodeRapooRead(0x1088, 14)], [255, 164, 14, 136, 16]);
  assert.deepEqual(
    [...codec.encodeRapooWrite(0x1088, Uint8Array.of(32, 3))],
    [255, 165, 2, 136, 16, 0, 0, 32, 3]
  );
  assert.deepEqual(
    [...codec.encodeRapooWrite(0x1080, Uint8Array.of(132))],
    [255, 165, 1, 128, 16, 0, 0, 132]
  );
  for (const [address, size] of [
    [-1, 1],
    [0, 0],
    [0, 25],
    [65535, 2]
  ])
    assert.throws(() => codec.encodeRapooRead(address, size));
  for (const [address, size] of [
    [0x010c, 1],
    [0x1081, 1],
    [0x1097, 1],
    [0x1089, 2],
    [0x1088, 14],
    [0x1080, 2],
    [0x1088, 1]
  ])
    assert.throws(() => codec.encodeRapooWrite(address, new Uint8Array(size)));
  assert.deepEqual([...codec.encodeRapooWrite(0x1096, Uint8Array.of(6))], [255, 165, 1, 150, 16, 0, 0, 6]);
  for (const count of [7, 255]) assert.throws(() => codec.encodeRapooWrite(0x1096, Uint8Array.of(count)));
  assert.deepEqual(codec.RAPOO_POLLING_RATES, [125, 250, 500, 1000, 2000, 4000, 8000]);
  assert.deepEqual(codec.RAPOO_POLLING_RATES.map(codec.encodeRapooPolling), [8, 4, 2, 1, 132, 130, 129]);
  assert.deepEqual([...codec.encodeRapooDpi(26000, candidates.RAPOO_CANDIDATES[0])], [144, 101]);
  for (const value of [0, 49, 51, 26001, NaN, 800.5])
    assert.throws(() => codec.encodeRapooDpi(value, candidates.RAPOO_CANDIDATES[0]));
});

test('feature replies start with status, honor DataView bounds and preserve unknown header bytes', () => {
  assert.deepEqual([...codec.decodeRapooRead(view(Uint8Array.of(1, 8, 99, 77, 32, 3)), 2)], [32, 3]);
  for (const bytes of [
    [8, 1, 0, 0, 0, 32, 3],
    [0, 0, 0, 0, 32, 3],
    [2, 0, 0, 0, 32, 3],
    [1, 0, 0, 0, 32]
  ])
    assert.throws(() => codec.decodeRapooRead(view(Uint8Array.from(bytes)), 2));
  assert.throws(() => codec.rapooReplyStatus(view(new Uint8Array())));
  assert.doesNotThrow(() => codec.decodeRapooAck(view(Uint8Array.of(1))));
});

test('wired 4610 reads profile-relative settings without writes', async () => {
  const { device, client, state } = await connected({ productId: 0x4610 });
  try {
    assert.equal(state.dpi.current, 800);
    assert.equal(state.dpi.axes, 'x');
    assert.equal(state.telemetry.dpiY, 1600);
    assert.equal(state.activeDpiStage.current, 2);
    assert.equal(state.telemetry.activeProfile, 3);
    assert.equal(state.settingsTarget, 'profile:2');
    assert.equal(state.pollingRate.current, 1000);
    assert.equal(state.hardwareVerified, false);
    assert.equal(state.writeMode, 'experimental-device');
    assert.deepEqual(state.dpi.stageAxes, { 1: 'xy', 2: 'x', 3: 'xy' });
    assert.equal(device.writes().length, 0);
    assert.deepEqual(state.dpi.editableStages, [1, 2, 3]);
    assert.equal(Object.hasOwn(state, 'dpiStageControls'), false);
    assert.deepEqual(state.activeDpiStage.options, [1, 2, 3]);
    assert.equal(state.telemetry.dpiStages.length, 3);
    assert.deepEqual(
      device.sends.map(r => r[3] + r[4] * 256),
      [0x10c, 0x1080, 0x1098, 0x10c8, 0x10c, 0x10c, 0x1080, 0x1098, 0x10c8, 0x10c]
    );
    state.dpi.current = 999;
    state.telemetry.dpiStages[1].y = 999;
    assert.equal((await client.read()).dpi.current, 800);
  } finally {
    await client.disconnect();
  }
});

test('independent-axis DPI writes exactly the active X pair and verifies preserved Y and neighbors', async () => {
  const { device, client } = await connected();
  const expected = device.memory.slice();
  try {
    const state = await client.setDpi(1200, yes);
    assert.equal(state.dpi.current, 1200);
    assert.equal(state.telemetry.dpiY, 1600);
    assert.equal(device.writes().length, 1);
    assert.deepEqual([...device.writes()[0]], [255, 165, 2, 138, 16, 0, 0, 176, 4]);
    expected.set([176, 4], 0x108a);
    assert.deepEqual(device.memory, expected);
  } finally {
    await client.disconnect();
  }
});

test('coupled stage edits write X and Y separately with verification between writes', async () => {
  const { device, client } = await connected();
  const expected = device.memory.slice();
  try {
    const state = await client.setDpiStage(1, 600, yes);
    assert.deepEqual(state.telemetry.dpiStages[0], { x: 600, y: 600 });
    assert.equal(state.dpi.current, 800);
    const writes = device.writes();
    assert.equal(writes.length, 2);
    assert.deepEqual(
      writes.map(r => r[3] + r[4] * 256),
      [0x1088, 0x10c8]
    );
    const first = device.sends.indexOf(writes[0]),
      second = device.sends.indexOf(writes[1]);
    assert.equal(second - first, 11);
    expected.set([88, 2], 0x1088);
    expected.set([88, 2], 0x10c8);
    assert.deepEqual(device.memory, expected);
  } finally {
    await client.disconnect();
  }
});

test('8000 Hz uses the official one-byte rate code with readback', async () => {
  const { device, client } = await connected();
  try {
    const state = await client.setPollingRate(8000, yes);
    assert.equal(state.pollingRate.current, 8000);
    assert.deepEqual([...device.writes()[0]], [255, 165, 1, 128, 16, 0, 0, 129]);
  } finally {
    await client.disconnect();
  }
});

test('active stage is zero based on the wire and one based in the UI', async () => {
  const { device, client } = await connected();
  try {
    const state = await client.setActiveDpiStage(3, yes);
    assert.equal(state.activeDpiStage.current, 3);
    assert.equal(state.dpi.current, 1600);
    assert.deepEqual([...device.writes()[0]], [255, 165, 1, 152, 16, 0, 0, 2]);
  } finally {
    await client.disconnect();
  }
});

test('busy polls retry feature GET only, without resending a command', async () => {
  const { device, client } = await connected({ busy: 2 });
  try {
    assert.equal(device.gets, 12);
    assert.equal(device.sends.length, 10);
    assert.equal(device.writes().length, 0);
  } finally {
    await client.disconnect();
  }
});
test('busy exhaustion ends the session after five replies and one send', async () => {
  const device = new Device();
  device.busy = 9;
  const client = session(device);
  await assert.rejects(client.connect(), /busy/i);
  assert.equal(device.gets, 5);
  assert.equal(device.sends.length, 1);
  await client.disconnect();
});

test('invalid edits and missing confirmation have no I/O and no-op edits have no EEPROM write', async () => {
  const { device, client } = await connected();
  try {
    for (const edit of [
      () => client.setDpi(801, yes),
      () => client.setDpi(900, {}),
      () => client.setDpiStage(4, 800, yes),
      () => client.setActiveDpiStage(0, yes),
      () => client.setPollingRate(750, yes)
    ]) {
      const count = device.sends.length;
      await assert.rejects(edit());
      assert.equal(device.sends.length, count);
    }
    await client.setDpi(800, yes);
    await client.setPollingRate(1000, yes);
    await client.setActiveDpiStage(2, yes);
    assert.equal(device.writes().length, 0);
  } finally {
    await client.disconnect();
  }
});

for (const [name, mutate] of [
  ['profile', d => d.memory[0x10c]++],
  ['profile record', d => (d.memory[0x10d] ^= 1)],
  ['reserved byte', d => (d.memory[0x1097] ^= 1)],
  ['Y axis', d => (d.memory[0x10ca] += 50)]
])
  test(`${name} drift rejects the stale displayed edit before writing`, async () => {
    const { device, client } = await connected();
    mutate(device);
    await assert.rejects(client.setDpi(1200, yes), /changed|DPI/i);
    assert.equal(device.writes().length, 0);
    await client.disconnect();
  });

for (const [name, mutate] of [
  ['ignored write', d => (d.ignoreWrite = true)],
  ['neighbor changed', d => (d.afterWrite = () => (d.memory[0x1081] ^= 1))],
  ['profile changed', d => (d.afterWrite = () => d.memory[0x10c]++)],
  ['rejected ACK', d => (d.writeStatus = 0)]
])
  test(`${name} never publishes success or sends a second coupled-axis write`, async () => {
    const { device, client } = await connected();
    mutate(device);
    let publications = 0;
    client.addEventListener('statechange', () => publications++);
    await assert.rejects(client.setDpiStage(1, 600, yes), /readback|changed|rejected/i);
    assert.equal(device.writes().length, 1);
    assert.equal(publications, 0);
    await client.disconnect();
  });

// The four value cases that used to be in this list - stage count, active stage, polling
// code and an enabled stage's DPI - moved into the tolerant-read test below. The vendor's
// own module reads all four raw, so they are values and now cost the settings rather than
// the device. What is left here is framing and identity, which still block.
for (const [name, mutate] of [
  ['profile outside table', d => (d.memory[0x10c] = 8)],
  ['truncated reply', d => (d.transform = r => r.slice(0, 4))],
  ['report-ID-prefixed reply', d => (d.transform = r => Uint8Array.of(8, ...r))]
])
  test(`${name} blocks settings publication`, async () => {
    const device = new Device();
    mutate(device);
    const client = session(device);
    let publications = 0;
    client.addEventListener('statechange', () => publications++);
    await assert.rejects(client.connect());
    assert.equal(device.writes().length, 0);
    assert.equal(publications, 0);
    await client.disconnect();
  });

test('a profile switch or settings change during repeated reads is not published', async () => {
  for (const profile of [true, false]) {
    const device = new Device();
    let reads = 0;
    device.onGet = q => {
      if (q[3] === 0x80 && q[4] === 0x10 && ++reads === 2) device.memory[profile ? 0x10c : 0x1081] ^= 1;
    };
    const client = session(device);
    await assert.rejects(client.connect(), /changed/i);
    assert.equal(device.writes().length, 0);
    await client.disconnect();
  }
});
test('queued edits remain attached to the original displayed snapshot', async () => {
  const { device, client } = await connected();
  try {
    const result = await Promise.allSettled([client.setDpi(1200, yes), client.setPollingRate(500, yes)]);
    assert.equal(result[0].status, 'fulfilled');
    assert.equal(result[1].status, 'rejected');
    assert.equal(device.writes().length, 1);
  } finally {
    await client.disconnect();
  }
});
test('a queued refresh cannot authorize an edit requested against stale settings', async () => {
  const { device, client } = await connected();
  device.memory[0x1080] = 2;
  try {
    const result = await Promise.allSettled([client.read(), client.setDpi(1200, yes)]);
    assert.equal(result[0].status, 'fulfilled');
    assert.equal(result[1].status, 'rejected');
    assert.equal(device.writes().length, 0);
  } finally {
    await client.disconnect();
  }
});

test('a Rapoo value this build cannot read costs the settings, not the device', async () => {
  // useDPI-sKWMo2oA.js reads all four raw: getGears pushes every LE16 with `enable:!0` and
  // no range or step check, getCurrentGear and getEnableGear each `return n.getUint8(3+s)`,
  // and setDeviceGears is where `[e.length-1]` - the 1..7 range - actually lives.
  for (const [name, mutate, expect] of [
    ['stage count', d => (d.memory[0x1096] = 255), /enabled stage count 256/],
    ['active stage', d => (d.memory[0x1098] = 6), /active stage 6/],
    ['enabled DPI', d => (d.memory[0x1088] = 0), /stage 1 reports X as 256/]
  ]) {
    const device = new Device();
    mutate(device);
    const client = session(device);
    const state = await client.connect();
    assert.equal(state.writeMode, 'read-only', name);
    assert.equal(state.dpi, undefined, name);
    assert.equal(state.activeDpiStage, undefined, name);
    assert.equal(state.dpiTable, undefined, name);
    assert.equal(state.telemetry.dpiStages, undefined, name);
    assert.ok(
      state.featureIssues.some(issue => expect.test(issue.message)),
      `${name}: ${JSON.stringify(state.featureIssues)}`
    );
    // The polling code came out of the same snapshot and is unaffected.
    assert.equal(state.pollingRate.current, 1000, name);
    await assert.rejects(client.setDpiStage(1, 1600, yes), /read-only/, name);
    await assert.rejects(client.setPollingRate(500, yes), /read-only/, name);
    assert.equal(device.writes().length, 0, name);
    await client.disconnect();
  }

  const rate = new Device();
  rate.memory[0x1080] = 3;
  const client = session(rate);
  const state = await client.connect();
  assert.equal(state.writeMode, 'read-only');
  assert.equal(state.pollingRate, undefined);
  assert.equal(state.telemetry.pollingRateHz, undefined);
  assert.ok(
    state.featureIssues.some(issue => /polling code 3/.test(issue.message)),
    JSON.stringify(state.featureIssues)
  );
  // The DPI table came out of the same snapshot and is unaffected.
  assert.equal(state.dpi.current, 800);
  await assert.rejects(client.setPollingRate(500, yes), /read-only/);
  assert.equal(rate.writes().length, 0);
  await client.disconnect();
});

test('a device that stops decoding after display refuses the edit as stale and keeps the session', async () => {
  const device = new Device();
  const client = session(device);
  let disconnects = 0;
  client.addEventListener('disconnect', () => disconnects++);
  try {
    assert.equal((await client.connect()).writeMode, 'experimental-device');
    device.memory[0x1098] = 6; // an active stage the table does not have: the fresh read no longer decodes
    await assert.rejects(client.setPollingRate(500, yes), { code: 'stale', keepSession: true });
    assert.equal(device.writes().length, 0);
    assert.equal(disconnects, 0);
    assert.equal(device.opened, true);
    assert.equal((await client.read()).writeMode, 'read-only');
  } finally {
    await client.disconnect();
  }
});
