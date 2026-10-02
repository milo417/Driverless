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
const codec = await vite.ssrLoadModule('/lib/protocols/scyrox-codec.ts');
const buttons = await vite.ssrLoadModule('/lib/protocols/scyrox-button-codec.ts');
const macros = await vite.ssrLoadModule('/lib/protocols/scyrox-macro-codec.ts');
const { canApplyHardwareCommand, hasHardwareCommandChange } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const candidates = await vite.ssrLoadModule('/lib/protocols/scyrox-candidates.ts');
const { matchScyroxAdapter, createScyroxSession } = await vite.ssrLoadModule(
  '/lib/protocols/scyrox-session.ts'
);
const consent = { confirm: true };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

// BEGIN_SCYROX_FIXTURE -- independent source-derived bytes; browser reusable.
function scyroxFinish(bytes) {
  bytes[15] = (85 - 8 - bytes.slice(0, 15).reduce((sum, byte) => sum + byte, 0)) & 255;
  return bytes;
}
function scyroxReply(request, body, status = 0) {
  const frame = new Uint8Array(16);
  frame.set([request[0], status, request[2], request[3], body.length]);
  frame.set(body, 5);
  return scyroxFinish(frame);
}
function scyroxDescriptor() {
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
class ScyroxFixture extends EventTarget {
  vendorId = 0x3554;
  productId = 0xf5f4;
  productName = 'Synthetic Scyrox';
  collections = [scyroxDescriptor()];
  opened = false;
  opens = 0;
  closes = 0;
  cid = 62;
  mid = 1;
  transport = 5;
  profile = 2;
  online = 1;
  rfid = [0x42, 0x53, 0x64];
  io = [];
  memory = new Uint8Array(0x1b30);
  failClose = 0;
  constructor({
    sensor = '3950',
    mid = sensor === '3955' ? 5 : 1,
    receiver = true,
    fixedProfile = false
  } = {}) {
    super();
    this.mid = mid;
    this.productId = receiver ? 0xf5f4 : 0xf5f6;
    this.transport = receiver ? 5 : 3;
    this.fixedProfile = fixedProfile;
    this.memory.fill(0xa5);
    this.memory.set([1, 84, 3, 82, 1, 84, 0xde, 0xad, 0, 85, 1, 84]);
    this.memory.set([8, 77, 1, 84, 6, 79, 0, 85, 0, 85], 169);
    this.memory.set([1, 84, 6, 79, 0, 85], 181);
    this.memory.set([0, 85], 225);
    this.memory.set([1, 1, 0, 83, 1, 2, 0, 82, 1, 4, 0, 80, 1, 8, 0, 76, 1, 16, 0, 68, 2, 1, 0, 82], 96);
    // 3950 x/y: 400/400, 800/1000, 1600/1600. Disabled bytes are deliberate.
    this.memory.set([7, 7, 0, 71, 15, 19, 0, 51, 31, 31, 0, 23], 12);
    if (sensor === '3955') {
      // 3955 is (raw + 1) DPI: 400, 800/801, 1600 at address 0x1b00.
      this.memory.set([143, 1, 143, 1, 0, 53, 31, 3, 32, 3, 0, 16, 63, 6, 63, 6, 0, 203], 0x1b00);
      this.memory.set([3, 82], 10);
    }
  }
  async open() {
    this.opens++;
    if (this.onOpen) await this.onOpen();
    this.opened = true;
  }
  async close() {
    this.closes++;
    if (this.failClose) {
      this.failClose--;
      throw new Error('Synthetic close failure');
    }
    this.opened = false;
  }
  emit(frame, id = 8, device = this) {
    const backing = new Uint8Array(frame.length + 9);
    backing.fill(0xcc);
    backing.set(frame, 4);
    const event = new Event('inputreport');
    Object.assign(event, { device, reportId: id, data: new DataView(backing.buffer, 4, frame.length) });
    this.dispatchEvent(event);
  }
  response(request) {
    if (request[0] === 1)
      return scyroxReply(request, [0x91, 0x82, 0x73, 0x64, this.cid, this.mid, this.transport, 0]);
    if (request[0] === 3) return scyroxReply(request, [this.online, ...this.rfid]);
    if (request[0] === 4) return scyroxReply(request, [67, 0, 0x0e, 0x74]);
    if (request[0] === 18) return scyroxReply(request, [2, 0x22]);
    if (request[0] === 14)
      return scyroxReply(request, this.fixedProfile ? [] : [this.profile], this.fixedProfile ? 1 : 0);
    if (request[0] === 8) {
      const address = request[2] * 256 + request[3];
      return scyroxReply(request, this.memory.slice(address, address + request[4]));
    }
    throw new Error(`Unexpected Scyrox opcode ${request[0]}`);
  }
  async sendReport(id, payload) {
    const request = Uint8Array.from(payload);
    if (
      id !== 8 ||
      request.length !== 16 ||
      !this.opened ||
      (request.reduce((sum, byte) => sum + byte, 8) & 255) !== 85
    )
      throw new Error('Invalid synthetic Scyrox transport frame.');
    this.io.push(request.slice());
    if (this.onSend && (await this.onSend(request)) === false) return;
    if (request[0] === 7) {
      const address = request[2] * 256 + request[3];
      if (!this.ignoreWrite) this.memory.set(request.slice(5, 5 + request[4]), address);
      await this.afterWrite?.(request);
      this.emit(scyroxReply(request, request.slice(5, 5 + request[4])));
      return;
    }
    let frame = this.response(request);
    if (this.transform) frame = await this.transform(frame, request);
    this.emit(frame);
  }
  writes() {
    return this.io.filter(request => request[0] === 7);
  }
}
// END_SCYROX_FIXTURE
const sessionFor = (device, options = {}) =>
  createScyroxSession(device, { timeoutMs: 200, settleMs: 0, ...options });
async function connected(options = {}) {
  const device = new ScyroxFixture(options),
    session = sessionFor(device);
  const state = await session.connect();
  return { device, session, state };
}

test('source candidate routes and every CID/MID branch use the confirmed sensor layout', async () => {
  assert.equal(candidates.SCYROX_CANDIDATES.length, 5);
  assert.equal(candidates.SCYROX_MODELS.flatMap(row => row.mids).length, 17);
  for (const model of candidates.SCYROX_MODELS)
    for (const mid of model.mids) {
      const { device, session, state } = await connected({ sensor: model.sensor, mid });
      try {
        assert.equal(state.dpi.current, 800);
        assert.equal(state.dpi.max, model.maxDpi);
        assert.equal(state.debounce.max, model.maxDebounce);
        assert.equal(state.liftOffDistance.current, model.sensor === '3950' ? 1 : 1.2);
        assert.equal(state.hardwareVerified, false);
        assert.equal(device.writes().length, 0);
        if (model.sensor === '3955') assert.match(state.model, new RegExp(`MID ${mid}`));
      } finally {
        await session.disconnect();
      }
    }
});
test('DPI boundary vectors follow 3950 and 3955 formulas independently', () => {
  const [narrow, , wide] = candidates.SCYROX_MODELS;
  for (const [model, value, bytes] of [
    [narrow, 50, [0, 0, 0, 85]],
    [narrow, 800, [15, 15, 0, 55]],
    [narrow, 30000, [87, 87, 136, 31]],
    [wide, 1, [0, 0, 0, 0, 0, 85]],
    [wide, 800, [31, 3, 31, 3, 0, 17]],
    [wide, 42000, [15, 164, 15, 164, 0, 239]],
    [wide, 42002, [8, 82, 8, 82, 17, 144]],
    [wide, 50000, [167, 97, 167, 97, 17, 52]]
  ]) {
    assert.deepEqual([...codec.encodeScyroxDpi(value, value, model)], bytes);
    assert.deepEqual(codec.decodeScyroxDpi(Uint8Array.from(bytes), model), { x: value, y: value });
  }
  for (const [model, value] of [
    [narrow, 49],
    [narrow, 30050],
    [wide, 0],
    [wide, 42001],
    [wide, 49999],
    [wide, 50002]
  ])
    assert.throws(() => codec.encodeScyroxDpi(value, value, model));
  const options = codec.scyroxDpiValues(wide);
  assert.equal(options.length, 46000);
  assert.equal(options.at(-1), 50000);
  assert.equal(options.includes(42001), false);
  assert.throws(() => codec.decodeScyroxDpi(Uint8Array.of(0, 0, 0, 0, 2, 83), wide));
  assert.throws(() => codec.decodeScyroxDpi(Uint8Array.of(0, 0, 0, 84), narrow));
  // The tolerant readers still reject a bad checksum or length: that is not a reading at all.
  assert.throws(
    () => codec.readScyroxDpi(Uint8Array.of(7, 7, 0, 70), narrow),
    /Invalid Scyrox DPI record checksum\./
  );
  assert.throws(
    () => codec.readScyroxDpi(Uint8Array.of(7, 7, 0), narrow),
    /Invalid Scyrox DPI record checksum\./
  );
  assert.throws(
    () => codec.readScyroxSnapshot(new Uint8Array(255), new Uint8Array(), null, narrow),
    /Invalid Scyrox configuration length\./
  );
});
test('exact restricted writes include only reviewed setting and button records, without pairing or firmware', () => {
  assert.deepEqual(
    [...codec.encodeScyroxWrite(0x1b06, Uint8Array.of(31, 3, 31, 3, 0, 17))],
    [7, 0, 27, 6, 6, 31, 3, 31, 3, 0, 17, 0, 0, 0, 0, 202]
  );
  for (const [address, data] of [
    [3, [3, 82]],
    [96, [1, 84]],
    [0x1b01, [0, 0, 0, 0, 0, 85]],
    [0, [1, 2]],
    [12, [0, 85]]
  ])
    assert.throws(() => codec.encodeScyroxWrite(address, Uint8Array.from(data)));
});
test('descriptor guard admits only unique vendor report-8 16-byte input/output pairs', () => {
  for (const row of candidates.SCYROX_CANDIDATES) {
    const device = new ScyroxFixture();
    Object.assign(device, row);
    assert.ok(matchScyroxAdapter(device));
  }
  for (const mutate of [
    d => d.vendorId++,
    d => (d.productId = 0xffff),
    d => (d.collections[0].usagePage = 1),
    d => d.collections.push(scyroxDescriptor()),
    d => (d.collections[0].inputReports[0].items[0].reportCount = 17),
    d => d.collections[0].inputReports.push({ reportId: 9, items: [{ reportSize: 8, reportCount: 16 }] }),
    d => d.collections[0].children.push(d.collections[0]),
    d =>
      (d.collections = [
        { ...scyroxDescriptor(), usagePage: 1, inputReports: [], outputReports: [], children: d.collections }
      ])
  ]) {
    const device = new ScyroxFixture();
    mutate(device);
    assert.equal(matchScyroxAdapter(device), null);
    assert.throws(() => sessionFor(device));
    assert.equal(device.opens, 0);
  }
});
test('connect reads two complete profile/identity-bracketed snapshots, including non-target bytes', async () => {
  for (const sensor of ['3950', '3955'])
    for (const fixedProfile of [false, true]) {
      const { device, session, state } = await connected({ sensor, fixedProfile });
      try {
        assert.equal(device.io.filter(q => q[0] === 1).length, 4);
        assert.equal(device.io.filter(q => q[0] === 14).length, 4);
        assert.equal(device.io.filter(q => q[0] === 8).length, sensor === '3950' ? 140 : 150);
        assert.equal(device.writes().length, 0);
        assert.equal(state.telemetry.dpiY, sensor === '3950' ? 1000 : 801);
        assert.equal(state.telemetry.sleepTimeoutSeconds, 60);
        assert.equal(state.telemetry.activeProfile, fixedProfile ? undefined : 2);
        assert.equal(state.sleepTimeout.current, 1);
        state.telemetry.dpiStages[1].x = 99999;
        await session.setDpi(1200, consent);
        assert.equal((await session.read()).dpi.current, 1200);
      } finally {
        await session.disconnect();
      }
    }
});
for (const sensor of ['3950', '3955'])
  test(`${sensor} DPI, rate and active-stage writes preserve all unrelated bytes`, async () => {
    const { device, session } = await connected({ sensor });
    try {
      const before = device.memory.slice(),
        wide = sensor === '3955';
      let state = await session.setDpi(1600, consent);
      assert.equal(state.dpi.current, 1600);
      assert.equal(state.telemetry.dpiY, 1600);
      const expected = before.slice();
      expected.set(wide ? [63, 6, 63, 6, 0, 203] : [31, 31, 0, 23], wide ? 0x1b06 : 16);
      assert.deepEqual(device.memory, expected);
      assert.equal(device.writes().length, 1);
      const writeIndex = device.io.findIndex(q => q[0] === 7);
      assert.equal(device.io[writeIndex + 1][0], 8);
      state = await session.setDpiStage(3, wide ? 50000 : 30000, consent);
      assert.equal(state.telemetry.dpiStages[2].x, wide ? 50000 : 30000);
      state = await session.setActiveDpiStage(3, consent);
      assert.equal(state.activeDpiStage.current, 3);
      state = await session.setPollingRate(8000, consent);
      assert.equal(state.pollingRate.current, 8000);
      assert.equal(device.memory[0], 64);
      assert.equal(device.memory[4], 2);
      assert.equal(device.memory[6], 0xde);
      assert.equal(device.memory[200], 0xa5);
    } finally {
      await session.disconnect();
    }
  });
test('source controls and coupled sleep fields retain non-target state', async () => {
  const { device, session } = await connected();
  try {
    await session.setLiftOffDistance(0.7, consent);
    assert.deepEqual([...device.memory.slice(10, 12)], [3, 82]);
    await session.setDebounce(0, consent);
    assert.deepEqual([...device.memory.slice(169, 171)], [0, 85]);
    await session.setMotionSync(false, consent);
    assert.equal(device.memory[171], 0);
    await session.setAngleSnapping(true, consent);
    assert.equal(device.memory[175], 1);
    await session.setSettingGroup('rippleControl', { enabled: 1 }, consent);
    assert.equal(device.memory[177], 1);
    await session.setSettingGroup('sensorMode', { mode: 1 }, consent);
    assert.equal(device.memory[185], 1);
    await session.setSettingGroup('scanning20k', { enabled: 1 }, consent);
    assert.equal(device.memory[8], 1);
    const writes = device.writes().length,
      state = await session.setSleepTimeout(30, consent);
    assert.equal(device.writes().length, writes + 2);
    assert.deepEqual([...device.memory.slice(173, 175)], [180, 161]);
    assert.deepEqual([...device.memory.slice(183, 185)], [180, 161]);
    assert.equal(state.sleepTimeout.current, 30);
    assert.equal(state.telemetry.sleepTimeoutSeconds, 1800);
    assert.equal(device.memory[179], 0xa5);
    assert.equal(device.memory[200], 0xa5);
  } finally {
    await session.disconnect();
  }
});
test('performance dependencies and invalid controls reject before any I/O', async () => {
  const { device, session } = await connected({ receiver: false });
  try {
    await session.setSettingGroup('competitiveMode', { enabled: 0 }, consent);
    const count = device.io.length;
    for (const op of [
      () => session.setSettingGroup('scanning20k', { enabled: 1 }, consent),
      () => session.setSettingGroup('sensorMode', { mode: 1 }, consent),
      () => session.setSettingGroup('rippleControl', { enabled: 1, extra: 1 }, consent),
      () => session.setDpi(801, consent),
      () => session.setDpiStage(4, 800, consent),
      () => session.setPollingRate(750, consent),
      () => session.setDebounce(31, consent),
      () => session.setSleepTimeout(2, consent),
      () => session.setMotionSync(1, consent),
      () => session.setDpi(800, {})
    ])
      await assert.rejects(op());
    assert.equal(device.io.length, count);
    assert.equal((await session.read()).dpi.current, 800);
  } finally {
    await session.disconnect();
  }
});
test('unknown model, mismatched transport, offline receiver and malformed identity never enable writes', async () => {
  for (const mutate of [
    d => (d.cid = 61),
    d => (d.mid = 4),
    d => (d.transport = 2),
    d => (d.transport = 6),
    d => (d.online = 0),
    d => (d.transform = (frame, q) => (q[0] === 1 ? scyroxReply(q, [62, 1]) : frame))
  ]) {
    const device = new ScyroxFixture();
    mutate(device);
    const session = sessionFor(device);
    await assert.rejects(session.connect());
    assert.equal(device.writes().length, 0);
    await session.disconnect();
  }
});
test('a changed receiver pairing, MID or transport prevents edits even with an unchanged USB endpoint', async () => {
  for (const mutate of [d => d.rfid[0]++, d => (d.mid = 10), d => (d.transport = 1)]) {
    const { device, session } = await connected();
    mutate(device);
    await assert.rejects(session.setDpi(1200, consent), /changed/i);
    assert.equal(device.writes().length, 0);
    await session.disconnect();
  }
});
test('stale full snapshots require refresh and queued edits cannot inherit a newer display', async () => {
  const { device, session } = await connected();
  try {
    device.memory[200]++;
    await assert.rejects(session.setDpi(1200, consent), /changed/i);
    assert.equal(device.writes().length, 0);
    await assert.rejects(session.setDpi(1200, consent), /refresh/i);
    await session.read();
    const results = await Promise.allSettled([
      session.setDpi(1200, consent),
      session.setPollingRate(500, consent)
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(device.writes().length, 1);
  } finally {
    await session.disconnect();
  }
});
test('post-write GET detects a lying echo, non-target drift and receiver swap without retries', async () => {
  for (const mutate of [
    d => (d.ignoreWrite = true),
    d => (d.afterWrite = () => d.memory[200]++),
    d => (d.afterWrite = () => d.rfid[0]++)
  ]) {
    const { device, session } = await connected();
    mutate(device);
    await assert.rejects(session.setDpi(1200, consent), /retain|changed/i);
    assert.equal(device.writes().length, 1);
    await session.disconnect();
  }
});
test('coupled sleep edit stops before the second write if its intermediate readback changed', async () => {
  const { device, session } = await connected();
  device.afterWrite = () => device.memory[200]++;
  await assert.rejects(session.setSleepTimeout(5, consent), /changed/i);
  assert.equal(device.writes().length, 1);
  assert.equal(device.memory[173], 30);
  assert.equal(device.memory[183], 6);
  await session.disconnect();
});
test('wrong report/device/address is ignored; corrupt reply bounds/status/checksum fail closed', async () => {
  const device = new ScyroxFixture();
  device.onSend = q => {
    const frame = device.response(q);
    device.emit(frame, 9);
    device.emit(frame, 8, {});
    if (q[0] === 8) {
      const wrong = frame.slice();
      wrong[3] ^= 1;
      device.emit(scyroxFinish(wrong));
    }
  };
  const session = sessionFor(device);
  await session.connect();
  await session.disconnect();
  for (const corrupt of [
    frame => frame.slice(1),
    frame => {
      frame[15] ^= 1;
      return frame;
    },
    frame => {
      frame[1] = 1;
      return scyroxFinish(frame);
    },
    frame => new Uint8Array([...frame, 0])
  ]) {
    const device = new ScyroxFixture();
    device.transform = corrupt;
    const session = sessionFor(device);
    await assert.rejects(session.connect());
    assert.equal(device.writes().length, 0);
    await session.disconnect();
  }
});
test('read instability and profile movement fail before a state is published', async () => {
  for (const variant of ['config', 'profile']) {
    const device = new ScyroxFixture();
    let starts = 0;
    device.onSend = q => {
      if (q[0] === 8 && q[2] === 0 && q[3] === 0 && ++starts === (variant === 'config' ? 2 : 1)) {
        if (variant === 'config') device.memory[200]++;
        else device.profile++;
      }
    };
    const session = sessionFor(device);
    await assert.rejects(session.connect(), /changed/i);
    assert.equal(device.writes().length, 0);
    await session.disconnect();
  }
});
test('simultaneous ownership, cancel during open and close retry protect the handle', async () => {
  const { device, session } = await connected();
  const duplicate = sessionFor(device);
  await assert.rejects(duplicate.connect(), /already/);
  assert.equal(device.closes, 0);
  await duplicate.disconnect();
  assert.equal((await session.read()).dpi.current, 800);
  device.failClose = 1;
  await assert.rejects(session.disconnect(), /close/i);
  await session.disconnect();
  assert.equal(device.opened, false);
  const late = new ScyroxFixture();
  let opened;
  late.onOpen = () => new Promise(resolve => (opened = resolve));
  const cancelled = sessionFor(late);
  const promise = cancelled.connect();
  await tick();
  cancelled.cancel();
  opened();
  await assert.rejects(promise, /cancelled/);
  await cancelled.disconnect();
  assert.equal(late.opened, false);
  assert.equal(late.io.length, 0);
});
test('timeout and unplug invalidate queued commands without retrying a write', async () => {
  const stuck = new ScyroxFixture();
  stuck.onSend = () => false;
  const waiting = sessionFor(stuck, { timeoutMs: 200 });
  await assert.rejects(waiting.connect(), { code: 'timeout' });
  await waiting.disconnect();
  const hidApi = new EventTarget(),
    device = new ScyroxFixture(),
    session = sessionFor(device, { hidApi });
  await session.connect();
  device.afterWrite = () => {
    const event = new Event('disconnect');
    Object.assign(event, { device });
    hidApi.dispatchEvent(event);
  };
  const results = await Promise.allSettled([
    session.setDpi(1200, consent),
    session.setPollingRate(500, consent)
  ]);
  assert.ok(results.every(row => row.status === 'rejected'));
  assert.equal(device.writes().length, 1);
  await session.disconnect();
});

test('Scyrox button and shortcut vectors have independent endian, checksum and address checks', () => {
  assert.deepEqual([...buttons.encodeScyroxButtonRecord(1, 0x0100)], [1, 1, 0, 83]);
  assert.deepEqual([...buttons.encodeScyroxButtonRecord(11, 0x0200)], [11, 2, 0, 72]);
  assert.deepEqual([...buttons.encodeScyroxMedia(0xcd)], [2, 130, 205, 0, 66, 205, 0, 245]);
  assert.deepEqual(
    [...buttons.encodeScyroxKeyboard({ usage: 6, modifiers: 1 })],
    [4, 128, 1, 0, 129, 6, 0, 65, 6, 0, 64, 1, 0, 193]
  );
  assert.deepEqual(
    [...buttons.encodeScyroxKeyboard({ usage: 41, modifiers: 3 })],
    [6, 128, 1, 0, 128, 2, 0, 129, 41, 0, 65, 41, 0, 64, 2, 0, 64, 1, 0, 181]
  );
  const frame = buttons.encodeScyroxShortcutWrite(5, 0, Uint8Array.from([2, 130, 205, 0, 66, 205, 0, 245]));
  assert.deepEqual([...frame.slice(0, 13)], [7, 0, 1, 128, 8, 2, 130, 205, 0, 66, 205, 0, 245]);
  assert.equal(frame.reduce((a, b) => a + b, 8) & 255, 85);
  for (const args of [
    [0, 0, [1]],
    [7, 0, [1]],
    [1, -1, [1]],
    [1, 31, [1, 2]],
    [1, 0, new Array(11).fill(0)]
  ])
    assert.throws(() => buttons.encodeScyroxShortcutWrite(args[0], args[1], Uint8Array.from(args[2])));
  for (const binding of [
    { usage: 0, modifiers: 0 },
    { usage: 50, modifiers: 0 },
    { usage: 88, modifiers: 0 },
    { usage: 4, modifiers: 7 },
    { usage: 4, modifiers: 16 },
    null
  ])
    assert.equal(buttons.validScyroxKeyboard(binding), false);
});

test('Scyrox exposes source-defined physical buttons with last-left and readable-record gates', async () => {
  {
    const { device, session, state } = await connected();
    assert.deepEqual(
      state.buttonActions.buttons.map(row => row.current),
      ['mouse.left', 'mouse.right', 'mouse.middle', 'mouse.back', 'mouse.forward', 'dpi.cycle']
    );
    assert.deepEqual(state.buttonActions.buttons[0].options, ['mouse.left']);
    assert.equal(state.buttonActions.keyboard.usages.length, 94);
    assert.deepEqual(state.buttonActions.keyboard.modifierOptions, [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12]);
    assert.equal(
      canApplyHardwareCommand(state, { kind: 'buttonAction', button: 5, actionId: 'mouse.right' }),
      true
    );
    assert.equal(
      canApplyHardwareCommand(state, {
        kind: 'keyboardBinding',
        button: 5,
        binding: { usage: 6, modifiers: 3 }
      }),
      true
    );
    assert.equal(
      canApplyHardwareCommand(state, {
        kind: 'keyboardBinding',
        button: 5,
        binding: { usage: 6, modifiers: 7 }
      }),
      false
    );
    assert.equal(
      hasHardwareCommandChange(state, { kind: 'buttonAction', button: 1, actionId: 'mouse.left' }),
      false
    );
    const sent = device.io.length;
    await assert.rejects(session.setButtonAction(1, 'mouse.right', consent), /left-click/);
    await assert.rejects(session.setKeyboardBinding(1, { usage: 4, modifiers: 0 }, consent), /left-click/);
    assert.equal(device.io.length, sent);
    await session.disconnect();
  }
  const d = new ScyroxFixture();
  d.memory[115] ^= 1;
  const s = sessionFor(d),
    state = await s.connect();
  assert.deepEqual(state.buttonActions.buttons[4].options, []);
  await assert.rejects(s.setButtonAction(5, 'mouse.right', consent), /not readable/);
  assert.equal(d.writes().length, 0);
  assert.ok(state.dpi);
  await s.disconnect();
});

test('all fixed Scyrox actions and all six buttons preserve other keys, macro refs and configuration', async () => {
  const vectors = [
    ['mouse.left', 1, 0x100],
    ['mouse.right', 1, 0x200],
    ['mouse.middle', 1, 0x400],
    ['mouse.back', 1, 0x800],
    ['mouse.forward', 1, 0x1000],
    ['mouse.disabled', 0, 0],
    ['mouse.scroll-left', 3, 0x100],
    ['mouse.scroll-right', 3, 0x200],
    ['mouse.scroll-up', 11, 0x100],
    ['mouse.scroll-down', 11, 0x200],
    ['dpi.cycle', 2, 0x100],
    ['dpi.up', 2, 0x200],
    ['dpi.down', 2, 0x300],
    ['polling.cycle', 7, 0]
  ];
  assert.deepEqual(
    buttons.SCYROX_BUTTON_ACTIONS.map(row => [row.id, row.type, row.value]),
    vectors
  );
  for (const receiver of [true, false])
    for (const sensor of ['3950', '3955']) {
      const d = new ScyroxFixture({ sensor, receiver });
      d.memory.set([6, 5, 64, 10], 116);
      const s = sessionFor(d);
      await s.connect();
      const expected = d.memory.slice();
      for (const [id, type, value] of vectors) {
        const state = await s.setButtonAction(5, id, consent);
        const data = [type, value >>> 8, value & 255];
        data.push((85 - data.reduce((a, b) => a + b, 0)) & 255);
        expected.set(data, 112);
        assert.deepEqual(d.memory, expected);
        assert.equal(state.buttonActions.buttons[4].current, id);
        const packet = d.writes().at(-1);
        assert.deepEqual([...packet.slice(0, 9)], [7, 0, 0, 112, 4, ...data]);
      }
      assert.equal(d.writes().length, vectors.length);
      await s.disconnect();
    }
  for (let id = 1; id <= 6; id++) {
    const d = new ScyroxFixture();
    d.memory.set([1, 1, 0, 83], 112);
    const s = sessionFor(d);
    await s.connect();
    const expected = d.memory.slice();
    await s.setButtonAction(id, 'mouse.disabled', consent);
    expected.set([0, 0, 0, 85], 96 + (id - 1) * 4);
    assert.deepEqual(d.memory, expected);
    await s.disconnect();
  }
});

test('all media actions use the button own shortcut slot, bind after data, and preserve unused slot tails', async () => {
  const expectedUsages = [
    0x183, 0xcd, 0xb5, 0xb6, 0xb7, 0xe2, 0xe9, 0xea, 0x18a, 0x192, 0x194, 0x223, 0x221, 0x225, 0x224, 0x226,
    0x227, 0x22a
  ];
  assert.deepEqual(
    buttons.SCYROX_MEDIA_ACTIONS.map(row => row.usage),
    expectedUsages
  );
  const { device: d, session: s } = await connected(),
    expected = d.memory.slice();
  for (let i = 0; i < expectedUsages.length; i++) {
    const action = buttons.SCYROX_MEDIA_ACTIONS[i],
      usage = expectedUsages[i],
      data = [2, 130, usage & 255, usage >>> 8, 66, usage & 255, usage >>> 8];
    data.push((85 - data.reduce((a, b) => a + b, 0)) & 255);
    const before = d.writes().length,
      state = await s.setButtonAction(5, action.id, consent);
    expected.set(data, 384);
    expected.set([5, 0, 0, 80], 112);
    assert.deepEqual(d.memory, expected);
    assert.equal(state.buttonActions.buttons[4].current, action.id);
    assert.deepEqual([...d.writes()[before].slice(0, 5)], [7, 0, 1, 128, 8]);
    if (i === 0) assert.deepEqual([...d.writes()[before + 1].slice(0, 9)], [7, 0, 0, 112, 4, 5, 0, 0, 80]);
    else assert.equal(d.writes().length, before + 1, 'already bound shortcut does not rewrite the binding');
  }
  const written = d.writes().length;
  await s.setButtonAction(5, 'media.favorites', consent);
  assert.equal(d.writes().length, written);
  await s.disconnect();
});

test('keyboard shortcuts copy caller values, preserve other storage, and accept reversed modifier order readback', async () => {
  const { device: d, session: s } = await connected(),
    expected = d.memory.slice(),
    binding = { usage: 41, modifiers: 3 };
  const pending = s.setKeyboardBinding(4, binding, consent);
  binding.usage = 4;
  binding.modifiers = 0;
  const state = await pending;
  expected.set([6, 128, 1, 0, 128, 2, 0, 129, 41, 0, 65, 41, 0, 64, 2, 0, 64, 1, 0, 181], 352);
  expected.set([5, 0, 0, 80], 108);
  assert.deepEqual(d.memory, expected);
  assert.deepEqual(state.buttonActions.buttons[3].keyboard, { usage: 41, modifiers: 3 });
  assert.deepEqual(
    d.writes().map(row => row[2] * 256 + row[3]),
    [352, 362, 108]
  );
  // The vendor keeps checkbox order; either Ctrl/Shift press order is valid.
  d.memory.set([6, 128, 2, 0, 128, 1, 0, 129, 41, 0, 65, 41, 0, 64, 1, 0, 64, 2, 0, 181], 352);
  assert.deepEqual((await s.read()).buttonActions.buttons[3].keyboard, { usage: 41, modifiers: 3 });
  d.memory[365] = 0; // break the matching modifier release without losing base readability
  assert.match((await s.read()).buttonActions.buttons[3].current, /^custom-/);
  await s.disconnect();
});

test('Scyrox button stale/queued edits and shortcut changes cannot reuse an old full snapshot', async () => {
  const { device: d, session: s } = await connected();
  d.memory[400] ^= 1;
  await assert.rejects(s.setButtonAction(5, 'mouse.right', consent), /changed since/);
  assert.equal(d.writes().length, 0);
  await s.read();
  const result = await Promise.allSettled([
    s.setButtonAction(5, 'mouse.right', consent),
    s.setKeyboardBinding(4, { usage: 6, modifiers: 1 }, consent)
  ]);
  assert.equal(result[0].status, 'fulfilled');
  assert.equal(result[1].status, 'rejected');
  assert.equal(d.writes().length, 1);
  await s.read();
  const sent = d.io.length;
  for (const args of [
    [0, 'mouse.right', consent],
    [7, 'mouse.right', consent],
    [5, 'macro.binding', consent],
    [5, 'mouse.right', undefined]
  ])
    await assert.rejects(s.setButtonAction(...args));
  assert.equal(d.io.length, sent);
  await s.disconnect();
});

test('button writes stop after ignored SET, opaque drift, receiver handoff or shortcut-stage failure', async () => {
  for (const fault of ['ignored', 'opaque', 'shortcut-tail', 'handoff', 'second-stage']) {
    const { device: d, session: s } = await connected();
    let published = 0;
    s.addEventListener('statechange', () => published++);
    if (fault === 'ignored') d.ignoreWrite = true;
    if (fault === 'opaque') d.afterWrite = () => d.memory[200]++;
    if (fault === 'shortcut-tail') d.afterWrite = () => d.memory[414]++;
    if (fault === 'handoff') d.afterWrite = () => d.rfid[0]++;
    if (fault === 'second-stage')
      d.afterWrite = () => {
        if (d.writes().length === 1) d.ignoreWrite = true;
      };
    await assert.rejects(
      fault === 'second-stage'
        ? s.setKeyboardBinding(5, { usage: 41, modifiers: 3 }, consent)
        : s.setButtonAction(5, 'media.play-pause', consent),
      /retain|changed/i
    );
    assert.equal(published, 0);
    assert.equal(d.writes().length, fault === 'second-stage' ? 2 : 1);
    assert.equal(d.memory[112], 1, 'binding SET must not follow an unverified data write');
    await assert.rejects(s.read());
    await s.disconnect();
  }
});

test('keyboard vocabulary and modifier combinations round-trip the real session with no encoded key aliases', async () => {
  const { device: d, session: s } = await connected();
  for (const { usage, label } of buttons.SCYROX_KEYBOARD_USAGES) {
    assert.equal(typeof label.en, 'string');
    const state = await s.setKeyboardBinding(5, { usage, modifiers: 0 }, consent);
    assert.deepEqual(state.buttonActions.buttons[4].keyboard, { usage, modifiers: 0 });
  }
  for (const modifiers of buttons.SCYROX_KEYBOARD_MODIFIERS) {
    const state = await s.setKeyboardBinding(5, { usage: 6, modifiers }, consent);
    assert.deepEqual(state.buttonActions.buttons[4].keyboard, { usage: 6, modifiers });
  }
  assert.ok(d.writes().every(row => row[0] === 7));
  await s.disconnect();
});

// Literal native records from Scyrox oy/u6: count, tag, value LE, delay BE,
// and sum-to-0x55 checksum. No Driverless encoder is used to seed these slots.
const scyroxMacroTap = [
  { type: 'key', usage: 4, pressed: true },
  { type: 'delay', milliseconds: 250 },
  { type: 'key', usage: 4, pressed: false },
  { type: 'delay', milliseconds: 0 }
];
function seedScyroxMacros(device, { bound = true } = {}) {
  device.memory.fill(0, 768, 3072);
  const slot = new Uint8Array(43);
  slot.fill(255, 0, 31);
  slot.set([4, 84, 101, 115, 116]);
  slot.set([2, 0x81, 4, 0, 0, 250, 0x41, 4, 0, 0, 0, 143], 31);
  device.memory.set(slot, 768 + 3 * 384);
  if (bound) device.memory.set([6, 3, 1, 75], 108);
}
async function connectedMacros(options = {}) {
  const device = new ScyroxFixture(options);
  seedScyroxMacros(device, options);
  const session = sessionFor(device),
    state = await session.connect();
  return { device, session, state };
}
test('Scyrox native macro and per-button binding vectors keep their own range limits', () => {
  assert.deepEqual(
    [...macros.encodeScyroxMacroEvents(scyroxMacroTap)],
    [2, 129, 4, 0, 0, 250, 65, 4, 0, 0, 0, 143]
  );
  const d = new ScyroxFixture();
  seedScyroxMacros(d);
  assert.deepEqual(macros.decodeScyroxMacro(d.memory.slice(1920, 1963)), scyroxMacroTap);
  assert.deepEqual(
    [...macros.encodeScyroxMacroBinding(4, { slot: 4, mode: 'repeat', repeat: 250 })],
    [6, 3, 250, 82]
  );
  assert.deepEqual(
    [...macros.encodeScyroxMacroBinding(4, { slot: 4, mode: 'hold', repeat: 1 })],
    [6, 3, 254, 78]
  );
  assert.deepEqual(
    [...macros.encodeScyroxMacroBinding(4, { slot: 4, mode: 'toggle', repeat: 1 })],
    [6, 3, 253, 79]
  );
  for (const binding of [
    { slot: 3, mode: 'repeat', repeat: 1 },
    { slot: 4, mode: 'repeat', repeat: 251 },
    { slot: 4, mode: 'hold', repeat: 2 }
  ])
    assert.throws(() => macros.encodeScyroxMacroBinding(4, binding));
  for (const [slot, offset, length] of [
    [0, 0, 1],
    [7, 0, 1],
    [1, -1, 1],
    [1, 383, 2],
    [1, 0, 11]
  ])
    assert.throws(() => macros.encodeScyroxMacroWrite(slot, offset, new Uint8Array(length)));
  for (const events of [
    [{ type: 'delay', milliseconds: 10 }],
    scyroxMacroTap.slice(0, 3),
    [
      { type: 'wheel', delta: 1 },
      { type: 'delay', milliseconds: 10 }
    ],
    [
      { type: 'key', usage: 88, pressed: true },
      { type: 'delay', milliseconds: 0 }
    ],
    [
      { type: 'key', usage: 4, pressed: true },
      { type: 'delay', milliseconds: 65536 }
    ]
  ])
    assert.throws(() => macros.encodeScyroxMacroEvents(events));
  assert.equal(
    macros.encodeScyroxMacroEvents(Array.from({ length: 70 }, () => scyroxMacroTap.slice(0, 2)).flat())
      .length,
    352
  );
  assert.throws(() =>
    macros.encodeScyroxMacroEvents(Array.from({ length: 71 }, () => scyroxMacroTap.slice(0, 2)).flat())
  );
});
test('Scyrox exposes six native macro slots, paired timing, and its own repeat ceiling', async () => {
  const { session, state, device } = await connectedMacros();
  try {
    assert.equal(state.macros.slots.length, 6);
    assert.deepEqual(state.macros.slots[3].events, scyroxMacroTap);
    assert.equal(state.macros.slots[3].references, 1);
    assert.equal(state.macros.maxBytes, 350);
    assert.equal(state.macros.repeat.max, 250);
    assert.deepEqual(state.macros.storageLayout, { kind: 'eeprom16', wheel: 'none', minDelayMs: 0 });
    assert.deepEqual(state.buttonActions.buttons[3].macro, { slot: 4, mode: 'repeat', repeat: 1 });
    assert.deepEqual(state.buttonActions.buttons[3].macroSlots, [4]);
    assert.equal(device.writes().length, 0);
  } finally {
    await session.disconnect();
  }
});
test('Scyrox macro save disables its live binding, retains exact actions/timing, and restores only after readback', async () => {
  const { session, device } = await connectedMacros();
  try {
    const before = device.memory.slice(),
      events = structuredClone(scyroxMacroTap);
    events[0].usage = 5;
    events[2].usage = 5;
    events[1].milliseconds = 65535;
    const state = await session.setMacro(4, events, consent),
      writes = device.writes();
    assert.deepEqual([...writes[0].slice(2, 9)], [0, 108, 4, 0, 0, 0, 85]);
    assert.deepEqual([...writes.at(-1).slice(2, 9)], [0, 108, 4, 6, 3, 1, 75]);
    assert.deepEqual(state.macros.slots[3].events, events);
    assert.equal(state.macros.slots[3].references, 1);
    const expected = before.slice();
    expected.set([2, 129, 5, 0, 255, 255, 65, 5, 0, 0, 0, 137], 1951);
    assert.deepEqual(device.memory, expected);
    for (let i = 0; i < device.io.length; i++)
      if (device.io[i][0] === 7) assert.equal(device.io[i + 1][0], 8);
  } finally {
    await session.disconnect();
  }
});
test('Scyrox saves an empty slot before binding, supports repeat 250, and deletes with all 384 bytes cleared', async () => {
  const { session, device } = await connectedMacros({ bound: false });
  try {
    let state = await session.setMacro(5, scyroxMacroTap, consent);
    assert.deepEqual(state.macros.slots[4].events, scyroxMacroTap);
    const writes = device.writes(),
      countWrite = writes.findLast(q => q[2] * 256 + q[3] === 768 + 4 * 384 + 31);
    assert.equal(countWrite[4], 1);
    assert.equal(countWrite[5], 2);
    assert.equal(writes.at(-1), countWrite);
    state = await session.setMacroBinding(5, { slot: 5, mode: 'repeat', repeat: 250 }, consent);
    assert.equal(state.buttonActions.buttons[4].macro.repeat, 250);
    state = await session.deleteMacro(5, consent);
    assert.deepEqual(state.macros.slots[4].events, []);
    assert.equal(state.buttonActions.buttons[4].current, 'mouse.disabled');
    assert.ok(device.memory.slice(2304, 2688).every(byte => byte === 0));
  } finally {
    await session.disconnect();
  }
});
test('Scyrox macro invalid arguments and unavailable native modes cannot emit I/O', async () => {
  const { session, device } = await connectedMacros();
  try {
    const count = device.io.length;
    for (const run of [
      () => session.setMacro(7, scyroxMacroTap, consent),
      () => session.setMacro(4, scyroxMacroTap, {}),
      () => session.setMacro(4, [{ type: 'delay', milliseconds: 10 }], consent),
      () => session.setMacroBinding(5, { slot: 4, mode: 'repeat', repeat: 1 }, consent),
      () => session.setMacroBinding(4, { slot: 4, mode: 'repeat', repeat: 251 }, consent),
      () => session.setMacroBinding(1, { slot: 1, mode: 'hold', repeat: 1 }, consent)
    ])
      await assert.rejects(run());
    assert.equal(device.io.length, count);
  } finally {
    await session.disconnect();
  }
  for (const raw of [
    [6, 3, 255, 77],
    [6, 2, 1, 76],
    [6, 3, 1, 74],
    [255, 0, 0, 86]
  ]) {
    const device = new ScyroxFixture();
    seedScyroxMacros(device);
    device.memory.set(raw, 108);
    const session = sessionFor(device);
    try {
      const state = await session.connect();
      assert.ok(state.macros.slots.every(slot => !slot.editable));
      const count = device.io.length;
      await assert.rejects(session.setMacro(4, scyroxMacroTap, consent));
      assert.equal(device.io.length, count);
    } finally {
      await session.disconnect();
    }
  }
});
test('Scyrox macro bytes participate in all preflights and queued edits cannot inherit a new display', async () => {
  const { session, device } = await connectedMacros();
  try {
    device.memory[1921]++;
    await assert.rejects(session.setDpi(1200, consent), /changed/);
    assert.equal(device.writes().length, 0);
    await session.read();
    const events = structuredClone(scyroxMacroTap);
    events[1].milliseconds = 500;
    const results = await Promise.allSettled([
      session.setMacro(4, events, consent),
      session.setMacroBinding(4, { slot: 4, mode: 'hold', repeat: 1 }, consent)
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(device.memory[110], 1);
  } finally {
    await session.disconnect();
  }
});
test('Scyrox macro failures stop before later packets or binding restoration', async () => {
  for (const mutate of [
    d => (d.ignoreWrite = true),
    d => (d.afterWrite = () => d.memory[200]++),
    d => (d.afterWrite = () => d.rfid[0]++)
  ]) {
    const { session, device } = await connectedMacros();
    mutate(device);
    const events = structuredClone(scyroxMacroTap);
    events[1].milliseconds = 500;
    try {
      await assert.rejects(session.setMacro(4, events, consent));
      assert.equal(device.writes().length, 1);
      await assert.rejects(session.setMacro(4, events, consent));
      assert.equal(device.writes().length, 1);
    } finally {
      await session.disconnect();
    }
  }
});

test('Scyrox full-slot confirmation rejects byte 383 before restoring macro references', async () => {
  const { session, device } = await connectedMacros();
  let published = 0;
  device.memory[2303] = 0xa6;
  session.addEventListener('statechange', () => published++);
  let damaged = false;
  device.afterWrite = q => {
    const at = q[2] * 256 + q[3];
    if (!damaged && at >= 1920 && at < 2304) {
      damaged = true;
      device.memory[2303] ^= 1;
    }
  };
  try {
    const events = structuredClone(scyroxMacroTap);
    events[1].milliseconds = 500;
    await assert.rejects(session.setMacro(4, events, consent), /slot|macro|changed/i);
    assert.equal(damaged, true);
    assert.equal(published, 0);
    assert.deepEqual([...device.memory.slice(108, 112)], [0, 0, 0, 85]);
    assert.equal(
      device.writes().some(q => q[2] * 256 + q[3] === 108 && q[5] === 6),
      false
    );
  } finally {
    await session.disconnect();
  }
});
test('Scyrox delete rejects a later packet damaging an already cleared macro region', async () => {
  const { session, device } = await connectedMacros();
  device.memory.fill(0xa6, 1963, 2304);
  let published = 0;
  session.addEventListener('statechange', () => published++);
  let damaged = false;
  device.afterWrite = q => {
    if (q[2] * 256 + q[3] === 1951 && q[5] === 0) {
      damaged = true;
      device.memory[2120] = 1;
    }
  };
  try {
    await assert.rejects(session.deleteMacro(4, consent), /slot|macro|changed/i);
    assert.equal(damaged, true);
    assert.equal(published, 0);
    assert.deepEqual([...device.memory.slice(108, 112)], [0, 0, 0, 85]);
  } finally {
    await session.disconnect();
  }
});

for (const fault of ['profile', 'references'])
  test(`Scyrox narrowed macro guard stops ${fault} drift after the first packet`, async () => {
    const { session, device } = await connectedMacros();
    let published = 0;
    session.addEventListener('statechange', () => published++);
    device.afterWrite = () => {
      if (fault === 'profile') device.profile++;
      else device.memory.set([6, 4, 1, 74], 112);
    };
    try {
      const events = structuredClone(scyroxMacroTap);
      events[1].milliseconds = 500;
      await assert.rejects(session.setMacro(4, events, consent), /changed/i);
      assert.equal(device.writes().length, 1);
      assert.equal(published, 0);
      assert.deepEqual([...device.memory.slice(108, 112)], [0, 0, 0, 85]);
    } finally {
      await session.disconnect();
    }
  });
test('Scyrox final full-slot read is followed by a fresh reference check', async () => {
  const { session, device } = await connectedMacros();
  let published = 0,
    changed = false;
  session.addEventListener('statechange', () => published++);
  device.onSend = q => {
    if (
      !changed &&
      q[0] === 8 &&
      q[2] * 256 + q[3] === 2300 &&
      q[4] === 4 &&
      device.writes().some(w => w[2] * 256 + w[3] === 108 && w[5] === 6)
    ) {
      changed = true;
      device.memory.set([0, 0, 0, 85], 108);
    }
  };
  try {
    const events = structuredClone(scyroxMacroTap);
    events[1].milliseconds = 500;
    await assert.rejects(session.setMacro(4, events, consent), /changed/i);
    assert.equal(changed, true);
    assert.equal(published, 0);
  } finally {
    await session.disconnect();
  }
});

test('Scyrox another macro changing during a data write blocks reference restoration', async () => {
  const device = new ScyroxFixture();
  seedScyroxMacros(device);
  device.memory.copyWithin(768, 1920, 2304);
  const session = sessionFor(device);
  let published = 0,
    changed = false;
  try {
    await session.connect();
    session.addEventListener('statechange', () => published++);
    device.afterWrite = q => {
      const at = q[2] * 256 + q[3];
      if (!changed && at >= 1920 && at < 2304) {
        changed = true;
        device.memory[770] = 102;
      }
    };
    const events = structuredClone(scyroxMacroTap);
    events[1].milliseconds = 500;
    await assert.rejects(session.setMacro(4, events, consent), /changed/i);
    assert.equal(changed, true);
    assert.equal(published, 0);
    assert.deepEqual([...device.memory.slice(108, 112)], [0, 0, 0, 85]);
    assert.equal(
      device.writes().some(q => q[2] * 256 + q[3] === 108 && q[5] === 6),
      false
    );
  } finally {
    await session.disconnect();
  }
});
test('Scyrox seventy-record macro still verifies the final slot byte', async () => {
  const device = new ScyroxFixture();
  seedScyroxMacros(device);
  const raw = new Uint8Array(352);
  raw[0] = 70;
  for (let i = 0; i < 70; i++) raw.set([129, 4, 0, 0, 1], 1 + i * 5);
  raw[351] = (85 - raw.slice(0, 351).reduce((sum, byte) => sum + byte, 0)) & 255;
  device.memory.set(raw, 1951);
  device.memory[2303] = 0xa6;
  const session = sessionFor(device);
  let changed = false;
  try {
    await session.connect();
    device.afterWrite = q => {
      const at = q[2] * 256 + q[3];
      if (!changed && at >= 1920 && at < 2304) {
        changed = true;
        device.memory[2303] ^= 1;
      }
    };
    const events = Array.from({ length: 70 }, () => [
      { type: 'key', usage: 6, pressed: true },
      { type: 'delay', milliseconds: 1 }
    ]).flat();
    await assert.rejects(session.setMacro(4, events, consent), /slot/i);
    assert.equal(changed, true);
    assert.equal(
      device.writes().some(q => q[2] * 256 + q[3] === 108 && q[5] === 6),
      false
    );
  } finally {
    await session.disconnect();
  }
});

test('a Scyrox value this build cannot read costs the settings, not the device', async () => {
  // The vendor reads eight DPI records at constant offsets whatever the count says (d5()),
  // computes any DPI from any mode bits without a bound (S0()), and clamps an out-of-range
  // rate instead of rejecting it (V2()). None of the four conditions below is the device's.
  const unknownRate = new ScyroxFixture();
  unknownRate.memory.set([3, 82], 0);
  {
    const session = sessionFor(unknownRate);
    const state = await session.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.pollingRate, undefined);
    assert.equal(state.telemetry.pollingRateHz, undefined);
    assert.ok(
      state.featureIssues.some(issue => /polling-rate/.test(issue.message)),
      JSON.stringify(state.featureIssues)
    );
    // The DPI stages arrived in the same read and are unaffected.
    assert.equal(state.dpi.current, 800); // the fixture stores active stage 2
    assert.equal(state.telemetry.dpiStages.length, 3);
    // Both edits are refused before the queue, so the device is not even read.
    const stored = unknownRate.memory.slice(),
      calls = unknownRate.io.length;
    await assert.rejects(session.setPollingRate(1000, consent), { code: 'read-only' });
    await assert.rejects(session.setDpiStage(1, 800, consent), { code: 'read-only' });
    assert.deepEqual(unknownRate.memory, stored);
    assert.equal(unknownRate.io.length, calls);
  }

  const badCount = new ScyroxFixture();
  badCount.memory.set([9, 76], 2);
  {
    const session = sessionFor(badCount);
    const state = await session.connect();
    assert.equal(state.writeMode, 'read-only');
    // Withheld whole: a three-row table under a count of 9 would read as if stage 9's
    // value belonged to stage 3.
    assert.equal(state.dpi, undefined);
    assert.equal(state.activeDpiStage, undefined);
    assert.equal(state.telemetry.dpiStages, undefined);
    assert.ok(state.featureIssues.some(issue => /stage count 9/.test(issue.message)));
    assert.equal(state.pollingRate.current, 1000);
    const stored = badCount.memory.slice(),
      calls = badCount.io.length;
    await assert.rejects(session.setActiveDpiStage(1, consent), { code: 'read-only' });
    await assert.rejects(session.setMotionSync(true, consent), { code: 'read-only' });
    assert.deepEqual(badCount.memory, stored);
    assert.equal(badCount.io.length, calls);
  }

  // Stage 2's record is [15, 19, 0, 51] at address 16; set its mode bit and re-sum.
  const modeBit = new ScyroxFixture();
  modeBit.memory.set([15, 19, 2, (0x55 - 15 - 19 - 2) & 255], 16);
  {
    const session = sessionFor(modeBit);
    const state = await session.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.dpi, undefined);
    assert.ok(
      state.featureIssues.some(issue => /stage 2/.test(issue.message) && /mode bit/.test(issue.message)),
      JSON.stringify(state.featureIssues)
    );
  }

  // Transport index 0 reports a 1000 Hz receiver; store the 8000 Hz code against it.
  const overRate = new ScyroxFixture();
  overRate.transport = 0;
  overRate.memory.set([64, 21], 0);
  {
    const session = sessionFor(overRate);
    const state = await session.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.pollingRate, undefined);
    // The vendor would clamp to 1000 here. That number is never published as the reading.
    assert.equal(state.telemetry.pollingRateHz, undefined);
    assert.ok(
      state.featureIssues.some(issue => /8000 Hz is above the 1000 Hz/.test(issue.message)),
      JSON.stringify(state.featureIssues)
    );
  }
});
