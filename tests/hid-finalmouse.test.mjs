import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/finalmouse-codec.ts');
const { matchFinalmouseAdapter, createFinalmouseSession } = await vite.ssrLoadModule(
  '/lib/protocols/finalmouse-session.ts'
);
const { canApplyHardwareValue } = await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const { canApplyHardwareCommand, performHardwareCommand } = await vite.ssrLoadModule(
  '/lib/protocols/hardware-commands.ts'
);
const channel = (family = 'slx') => ({
  usagePage: 0xff00,
  usage: 1,
  children: [],
  featureReports: [],
  outputReports: [{ reportId: family === 'slx' ? 1 : 4, items: [{ reportSize: 8, reportCount: 63 }] }],
  inputReports: [{ reportId: family === 'slx' ? 2 : 5, items: [{ reportSize: 8, reportCount: 63 }] }]
});
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function frame(command, value, length = 2) {
  const data = new Uint8Array(63);
  data.set([2 + length, command | 0x80, length]);
  new DataView(data.buffer).setUint16(3, value, true);
  return new DataView(data.buffer);
}
function firmwareFrame(value = '8.0.3', suffix = []) {
  const payload = [...new TextEncoder().encode(value), 0, ...suffix];
  const bytes = new Uint8Array(63);
  bytes.set([payload.length + 2, 0x8c, payload.length, ...payload]);
  return new DataView(bytes.buffer);
}
function colorFrame({ r, g, b }, length = 3) {
  const bytes = new Uint8Array(63);
  bytes.set([2 + length, 0xb6, length, r, g, b]);
  return new DataView(bytes.buffer);
}
function bytePayloadFrame(command, payload) {
  const bytes = new Uint8Array(63);
  bytes.set([payload.length + 2, command | 0x80, payload.length, ...payload]);
  return new DataView(bytes.buffer);
}
const u16le = value => [value & 255, (value >> 8) & 255];
const snapshotCommands = (family = 'slx', receiver = true) =>
  Array(2)
    .fill([
      ...(family === 'ulx'
        ? [0x83, 0x84, 0x95, 0x92, 0x8c, 0x97, 0x98]
        : [0x90, 0x91, 0x95, 0x92, 0x97, 0x98]),
      ...(family === 'slx' ? [0x9f, 0xb5, 0xb7] : []),
      ...(receiver ? (family === 'slx' ? [0x94, 0xb6] : [0x94]) : [])
    ])
    .flat();
class Device extends EventTarget {
  vendorId = 0x361d;
  productId = 0x0300;
  productName = 'Synthetic Finalmouse candidate';
  opened = false;
  opens = 0;
  closes = 0;
  sends = [];
  collections = [channel()];
  dpi = 1600;
  rate = 4000;
  lod = 1;
  motion = 0;
  battery = 255;
  firmware = '8.0.3';
  bhop = 0;
  passthrough = 500;
  ledMode = 1;
  ledColor = { r: 12, g: 34, b: 56 };
  clickModes = { left: 1, right: 1 };
  actuation = { leftUm: 630, rightUm: 630, leftHysteresisUm: 15, rightHysteresisUm: 15 };
  msp = { leftUm: 700, rightUm: 700 };
  async open() {
    this.opens++;
    this.opened = true;
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  emit(reportId, data, device = this) {
    const event = new Event('inputreport');
    Object.assign(event, { reportId, data, device });
    this.dispatchEvent(event);
  }
  async sendReport(reportId, data) {
    assert.equal(this.opened, true);
    this.sends.push({ reportId, data: [...data] });
    if (this.onSend) return this.onSend(reportId, data);
    this.respond(data);
  }
  respond(data) {
    const command = data[1] & 0x7f;
    if (command === 38) {
      this.emit(this.productId === 0x0100 ? 5 : 2, bytePayloadFrame(38, [this.battery, 0, 0]));
      return;
    }
    if (command === 12) {
      this.emit(this.productId === 0x0100 ? 5 : 2, firmwareFrame(this.firmware));
      return;
    }
    if (command === 54) {
      if (data[2] === 3) this.ledColor = { r: data[3], g: data[4], b: data[5] };
      this.emit(this.productId === 0x0100 ? 5 : 2, colorFrame(this.ledColor));
      return;
    }
    if (command === 31) {
      if (data[2] === 2) this.clickModes = { right: data[3], left: data[4] };
      this.emit(2, bytePayloadFrame(31, [this.clickModes.right, this.clickModes.left]));
      return;
    }
    if (command === 53) {
      if (data[2] === 4) {
        this.actuation.rightUm = data[3] | (data[4] << 8);
        this.actuation.leftUm = data[5] | (data[6] << 8);
      }
      this.emit(
        2,
        bytePayloadFrame(53, [
          ...u16le(this.actuation.rightUm),
          ...u16le(this.actuation.leftUm),
          ...u16le(this.actuation.rightHysteresisUm),
          ...u16le(this.actuation.leftHysteresisUm)
        ])
      );
      return;
    }
    if (command === 55) {
      this.emit(2, bytePayloadFrame(55, [...u16le(this.msp.rightUm), ...u16le(this.msp.leftUm)]));
      return;
    }
    if (data[2] === 2) {
      const value = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(3, true);
      if (command === 16) this.dpi = value;
      else this.rate = value;
    }
    if (data[2] === 1) {
      if (command === 0x15) this.lod = data[3];
      else if (command === 0x12) this.motion = data[3];
      else if (command === 23) this.bhop = data[3];
      else if (command === 24) this.passthrough = data[3] * 100;
      else if (command === 20) this.ledMode = data[3];
    }
    const value =
      command === 0x15
        ? this.lod
        : command === 0x12
          ? this.motion
          : command === 23
            ? this.bhop
            : command === 24
              ? this.passthrough / 100
              : command === 20
                ? this.ledMode
                : command === 0x10 || command === 3
                  ? this.dpi
                  : this.rate;
    this.emit(
      this.productId === 0x0100 ? 5 : 2,
      frame(command, value, [0x15, 0x12, 20, 23, 24].includes(command) ? 1 : 2)
    );
  }
}
const sessionFor = (device, options = {}) => createFinalmouseSession(device, { timeoutMs: 200, ...options });

test('encoder exposes only reviewed payload-free read commands for each family', () => {
  for (const [family, operation, command] of [
    ['ulx', 'dpi', 3],
    ['ulx', 'polling-rate', 4],
    ['slx', 'dpi', 16],
    ['slx', 'polling-rate', 17]
  ]) {
    const request = codec.encodeFinalmouseRead(family, operation);
    assert.equal(request.length, 63);
    assert.deepEqual([...request.slice(0, 3)], [2, command | 0x80, 0]);
    assert.ok(request.slice(3).every(value => value === 0));
  }
  for (const operation of ['pair', 'pairing-key', 'reset', 'firmware', '__proto__', 16, null])
    assert.throws(() => codec.encodeFinalmouseRead('slx', operation));
  assert.throws(() => codec.encodeFinalmouseRead('unknown', 'dpi'));
});

test('decoder validates command, 63-byte payload, header length and nonzero uint16LE', () => {
  assert.equal(codec.decodeFinalmouseValue(frame(16, 1600), 'slx', 'dpi'), 1600);
  for (const [offset, value] of [
    [0, 3],
    [2, 1],
    [2, 61],
    [1, 17]
  ]) {
    const reply = frame(16, 1600);
    reply.setUint8(offset, value);
    assert.throws(() => codec.decodeFinalmouseValue(reply, 'slx', 'dpi'));
  }
  for (const length of [0, 4, 62, 64, 65])
    assert.throws(() => codec.decodeFinalmouseValue(new DataView(new ArrayBuffer(length)), 'slx', 'dpi'));
  assert.throws(() => codec.decodeFinalmouseValue(frame(16, 0), 'slx', 'dpi'));
  const bytes = new Uint8Array(80);
  bytes.set(new Uint8Array(frame(4, 8000).buffer), 7);
  assert.equal(codec.decodeFinalmouseValue(new DataView(bytes.buffer, 7, 63), 'ulx', 'polling-rate'), 8000);
});

test('five exact USB identities match with unique matching report directions', () => {
  for (const pid of [0x0100, 0x0300, 0x0301, 0x0310, 0x0311]) {
    const device = new Device();
    device.productId = pid;
    device.collections = [channel(pid === 0x0100 ? 'ulx' : 'slx')];
    const match = matchFinalmouseAdapter(device);
    assert.ok(match);
    assert.equal(match.hardwareVerified, false);
    assert.equal(match.writeMode, 'experimental-device');
    assert.match(match.model, /candidate/);
    assert.equal(match.connection, pid >= 0x0310 ? 'wired' : 'receiver');
  }
});

test('unknown, bootloader, keyboard, ambiguous, protected and wrong-shape devices fail closed', () => {
  const mutations = [
    d => (d.vendorId = 0x361c),
    d => (d.productId = 0x0102),
    d => (d.productId = 0x0200),
    d => (d.productId = 0x0202),
    d => (d.collections[0].usagePage = 1),
    d => (d.collections[0].usagePage = 0xff01),
    d => (d.collections[0].inputReports[0].items[0].reportCount = 64),
    d => (d.collections[0].outputReports[0].items[0].reportCount = 62),
    d => (d.collections[0].outputReports[0].reportId = 4),
    d => (d.collections[0].inputReports[0].reportId = 5),
    d => d.collections.push(channel()),
    d => d.collections[0].inputReports.push(d.collections[0].inputReports[0]),
    d =>
      (d.collections = [
        { ...channel(), usagePage: 1, inputReports: [], outputReports: [], children: [channel()] }
      ]),
    d => (d.collections[0].outputReports[0].items = [null])
  ];
  for (const mutate of mutations) {
    const d = new Device();
    mutate(d);
    assert.equal(matchFinalmouseAdapter(d), null);
    assert.throws(() => sessionFor(d));
  }
});

test('input and output channels split across collections do not authorize probes', () => {
  const d = new Device();
  d.collections = [
    { ...channel(), inputReports: [] },
    { ...channel(), outputReports: [] }
  ];
  assert.equal(matchFinalmouseAdapter(d), null);
  const repeated = channel();
  repeated.children.push(repeated);
  d.collections = [repeated];
  assert.equal(matchFinalmouseAdapter(d), null);
});

test('SLX publishes real readback only and refreshes without inventing firmware or edit limits', async () => {
  const d = new Device();
  const s = sessionFor(d);
  let changes = 0;
  s.addEventListener('statechange', () => changes++);
  const state = await s.connect();
  assert.deepEqual(state.telemetry, { dpiX: 1600, dpiY: 1600, pollingRateHz: 4000 });
  assert.equal(state.identityVerified, false);
  assert.equal(state.hardwareVerified, false);
  assert.deepEqual(state.dpi, { current: 1600, min: 400, max: 12800, step: 100 });
  assert.equal(state.telemetry.firmware, undefined);
  state.telemetry.dpiX = 1;
  d.dpi = 800;
  assert.equal((await s.read()).telemetry.dpiX, 800);
  assert.equal(changes, 2);
  assert.deepEqual(
    d.sends.filter(s => s.data[1] !== 0xa6).map(s => [s.reportId, s.data[1]]),
    [...snapshotCommands(), ...snapshotCommands()].map(command => [1, command])
  );
  await s.disconnect();
  assert.equal(d.opened, false);
});

test('ULX uses only control channel 4/5 and legacy read command numbers', async () => {
  const d = new Device();
  d.productId = 0x0100;
  d.collections = [channel('ulx')];
  const s = sessionFor(d);
  assert.equal((await s.connect()).telemetry.pollingRateHz, 4000);
  assert.deepEqual(
    d.sends.filter(s => s.data[1] !== 0xa6).map(s => [s.reportId, s.data[1]]),
    snapshotCommands('ulx').map(command => [4, command])
  );
  await s.disconnect();
});

test('settings require confirmation and invalid values emit no packets', async () => {
  const d = new Device();
  const s = sessionFor(d);
  await s.connect();
  const before = d.sends.length;
  await assert.rejects(s.setDpi(800), /confirmation/);
  for (const value of [0, 399, 401, 12900, NaN, 800.5])
    await assert.rejects(s.setDpi(value, { confirm: true }));
  for (const value of [125, 250, 3000, 8000]) {
    if (value === 8000) continue;
    await assert.rejects(s.setPollingRate(value, { confirm: true }));
  }
  assert.equal(d.sends.length, before);
  await s.disconnect();
});

test('queued refreshes keep complete DPI/poll pairs serialized', async () => {
  const d = new Device();
  const s = sessionFor(d);
  await s.connect();
  await Promise.all([s.read(), s.read(), s.read()]);
  assert.deepEqual(
    d.sends.filter(s => s.data[1] !== 0xa6).map(s => s.data[1]),
    Array(4).fill(snapshotCommands()).flat()
  );
  await s.disconnect();
});

test('unrelated devices, firmware channel and other command notifications cannot satisfy a read', async () => {
  const d = new Device();
  d.onSend = (_, data) => {
    d.emit(2, frame(data[1], 5), new Device());
    d.emit(3, frame(data[1], 6));
    d.emit(2, frame(0x26, 7));
    d.respond(data);
  };
  const s = sessionFor(d);
  assert.equal((await s.connect()).telemetry.dpiX, 1600);
  await s.disconnect();
});

test('matching malformed reply aborts and prevents polling query', async () => {
  for (const fault of ['length', 'payload', 'zero']) {
    const d = new Device();
    d.onSend = () => {
      const reply =
        fault === 'length' ? new DataView(new ArrayBuffer(2)) : frame(16, fault === 'zero' ? 0 : 1600);
      if (fault === 'length') reply.setUint8(1, 16);
      if (fault === 'payload') reply.setUint8(2, 3);
      d.emit(2, reply);
    };
    const s = sessionFor(d);
    await assert.rejects(s.connect());
    assert.equal(d.sends.length, 1);
    await assert.rejects(s.read());
    await s.disconnect();
  }
});

test('missing reply and hanging sends time out without advancing', async () => {
  for (const hangs of [false, true]) {
    const d = new Device();
    d.onSend = () => (hangs ? new Promise(() => {}) : undefined);
    const s = sessionFor(d, { timeoutMs: 200 });
    await assert.rejects(s.connect(), /timed out/);
    assert.equal(d.sends.length, 1);
    await s.disconnect();
    assert.equal(d.opened, false);
  }
});

test('cancel rejects pending read and late response cannot publish or send again', async () => {
  const d = new Device();
  d.onSend = () => undefined;
  const s = sessionFor(d);
  let changes = 0;
  let detail;
  s.addEventListener('statechange', () => changes++);
  s.addEventListener('disconnect', event => {
    detail = event.detail;
  });
  const connected = s.connect();
  await tick();
  s.cancel();
  await assert.rejects(connected, /cancelled/);
  d.emit(2, frame(16, 800));
  await tick();
  assert.equal(changes, 0);
  assert.equal(d.sends.length, 1);
  assert.ok(detail instanceof Error);
  await s.disconnect();
});

test('identity mutation after connection blocks further packets', async () => {
  const d = new Device();
  const s = sessionFor(d);
  await s.connect();
  const before = d.sends.length;
  d.productId = 0x0310;
  await assert.rejects(s.read(), { code: 'identity-changed' });
  assert.equal(d.sends.length, before);
  await s.disconnect();
});

test('write vectors use 10/11 and uint16LE independently of legacy reads', () => {
  assert.deepEqual([...codec.encodeFinalmouseWrite('dpi', 1600).slice(0, 5)], [4, 0x90, 2, 0x40, 6]);
  assert.deepEqual([...codec.encodeFinalmouseWrite('polling-rate', 1000).slice(0, 5)], [4, 0x91, 2, 0xe8, 3]);
  assert.throws(() => codec.encodeFinalmouseWrite('pair', 400));
});
test('ULX and SLX writes wait for transport and fresh GET before publishing', async () => {
  for (const family of ['ulx', 'slx']) {
    const d = new Device();
    if (family === 'ulx') {
      d.productId = 0x0100;
      d.collections = [channel('ulx')];
    }
    const s = sessionFor(d);
    await s.connect();
    d.sends = [];
    const dpi = (await s.setDpi(1200, { confirm: true })).state;
    const rate = (await s.setPollingRate(1000, { confirm: true })).state;
    assert.equal(dpi.dpi.current, 1200);
    assert.equal(rate.pollingRate.current, 1000);
    const count = snapshotCommands(family).length;
    assert.deepEqual(
      d.sends.slice(count, count + 2).map(x => x.data.slice(0, 5)),
      [
        [4, 0x90, 2, 0xb0, 4],
        [2, family === 'ulx' ? 0x83 : 0x90, 0, 0, 0]
      ]
    );
    assert.equal(d.sends.length, 4 * count + 6);
    await s.disconnect();
  }
});
test('write readback mismatch, missing readback and cancellation fail closed', async () => {
  for (const fault of ['mismatch', 'timeout', 'cancel']) {
    const d = new Device();
    const s = sessionFor(d, { timeoutMs: 200 });
    await s.connect();
    let events = 0;
    s.addEventListener('statechange', () => events++);
    d.onSend = (_, data) => {
      if (fault === 'mismatch') {
        if (data[2] === 2) d.respond(data);
        else {
          d.dpi = 800;
          d.respond(data);
        }
      }
    };
    const writing = s.setDpi(1200, { confirm: true });
    if (fault === 'cancel') {
      await tick();
      s.cancel();
    }
    await assert.rejects(writing, /mismatch|timed out|cancelled|changed/);
    assert.equal(events, 0);
    await assert.rejects(s.read());
    await s.disconnect();
  }
});
test('8 kHz remains firmware gated when it has not been observed', async () => {
  const d = new Device();
  const s = sessionFor(d);
  await s.connect();
  const before = d.sends.length;
  await assert.rejects(s.setPollingRate(8000, { confirm: true }), /firmware evidence/);
  assert.equal(d.sends.length, before);
  await s.disconnect();
});

test('an observed 8 kHz setting remains selectable after changing rate', async () => {
  const d = new Device();
  d.rate = 8000;
  const s = sessionFor(d);
  await s.connect();
  assert.ok((await s.setPollingRate(1000, { confirm: true })).state.pollingRate.options.includes(8000));
  assert.equal((await s.setPollingRate(8000, { confirm: true })).state.pollingRate.current, 8000);
  await s.disconnect();
});

test('ULX and SLX delayed writes retry only target GETs before verifying the complete snapshot', async () => {
  for (const family of ['ulx', 'slx'])
    for (const [field, setting, setter, target, setCommand] of [
      ['dpi', 'dpi', 'setDpi', 1200, 16],
      ['rate', 'pollingRate', 'setPollingRate', 1000, 17]
    ]) {
      const d = new Device();
      if (family === 'ulx') {
        d.productId = 0x0100;
        d.collections = [channel('ulx')];
      }
      const s = sessionFor(d, { timeoutMs: 200 });
      await s.connect();
      d.sends = [];
      const getCommand = family === 'ulx' ? setCommand - 13 : setCommand;
      let written = false,
        targetReads = 0,
        changes = 0;
      s.addEventListener('statechange', () => changes++);
      d.onSend = (_, data) => {
        if (data[2]) {
          written = true;
          return;
        }
        if (written && (data[1] & 0x7f) === getCommand) {
          if (++targetReads === 3) d[field] = target;
          assert.equal(changes, 0);
        }
        d.respond(data);
      };
      const state = (await s[setter](target, { confirm: true })).state;
      assert.equal(state[setting].current, target);
      assert.equal(
        field === 'dpi' ? state.pollingRate.current : state.dpi.current,
        field === 'dpi' ? 4000 : 1600
      );
      assert.equal(changes, 1);
      assert.equal(targetReads, 5);
      assert.equal(d.sends.filter(send => send.data[2]).length, 1);
      const snapshot = snapshotCommands(family).map(command => command & 0x7f);
      assert.deepEqual(
        d.sends.filter(send => send.data[1] !== 0xa6).map(send => send.data[1] & 0x7f),
        [...snapshot, setCommand, ...Array(3).fill(getCommand), ...snapshot]
      );
      await s.disconnect();
    }
});

test('structured Finalmouse settings use the same delayed readback verification', async () => {
  for (const [id, values, command] of [
    ['receiverLedColor', { r: 4, g: 5, b: 6 }, 54],
    ['tmrClickMode', { left: 0, right: 1 }, 31],
    ['tmrLeftActuation', { actuationMm: 0.2 }, 53]
  ]) {
    const d = new Device();
    d.ledMode = 2;
    const s = sessionFor(d, { timeoutMs: 200 });
    await s.connect();
    d.sends = [];
    let write,
      targetReads = 0;
    d.onSend = (_, data) => {
      if (data[2]) {
        write = Uint8Array.from(data);
        return;
      }
      if (write && (data[1] & 0x7f) === command && ++targetReads === 2) {
        if (command === 54) d.ledColor = { r: write[3], g: write[4], b: write[5] };
        if (command === 31) d.clickModes = { right: write[3], left: write[4] };
        if (command === 53) {
          d.actuation.rightUm = write[3] | (write[4] << 8);
          d.actuation.leftUm = write[5] | (write[6] << 8);
        }
      }
      d.respond(data);
    };
    const state = (await s.setSettingGroup(id, values, { confirm: true })).state;
    const group = state.settingGroups.find(group => group.id === id);
    assert.deepEqual(Object.fromEntries(group.fields.map(field => [field.key, field.current])), values);
    assert.equal(targetReads, 4);
    assert.equal(d.sends.filter(send => send.data[2]).length, 1);
    assert.equal(state.dpi.current, 1600);
    assert.equal(state.pollingRate.current, 4000);
    await s.disconnect();
  }
});

test('permanently different readback stays bounded and reports the setting and actual values', async () => {
  for (const [setter, setting, target, observed, command] of [
    ['setDpi', 'dpi', 1200, 1600, 16],
    ['setPollingRate', 'pollingRate', 1000, 4000, 17]
  ]) {
    const d = new Device();
    const s = sessionFor(d, { timeoutMs: 70 });
    await s.connect();
    d.sends = [];
    let written = false,
      changes = 0,
      targetReads = 0;
    s.addEventListener('statechange', () => changes++);
    d.onSend = (_, data) => {
      if (data[2]) {
        written = true;
        return;
      }
      if (written && (data[1] & 0x7f) === command) targetReads++;
      d.respond(data);
    };
    await assert.rejects(s[setter](target, { confirm: true }), error => {
      assert.equal(error.code, 'readback-mismatch');
      assert.equal(error.setting, setting);
      assert.equal(error.expected, target);
      assert.equal(error.observed, observed);
      assert.match(error.message, /setting readback mismatch/);
      return true;
    });
    assert.ok(targetReads >= 2 && targetReads <= 4);
    assert.equal(changes, 0);
    assert.equal(d.sends.filter(send => send.data[2]).length, 1);
    const count = d.sends.length;
    await assert.rejects(s.read());
    assert.equal(d.sends.length, count);
    await s.disconnect();
  }
});

test('readback settling never bypasses cancellation, unplug, identity or malformed replies', async () => {
  for (const fault of ['cancel', 'unplug', 'identity', 'malformed']) {
    const d = new Device(),
      hidApi = new EventTarget();
    const s = sessionFor(d, { timeoutMs: 200, hidApi });
    await s.connect();
    d.sends = [];
    let written = false,
      targetReads = 0,
      changes = 0;
    s.addEventListener('statechange', () => changes++);
    d.onSend = (_, data) => {
      if (data[2]) {
        written = true;
        return;
      }
      if (written && (data[1] & 0x7f) === 16) {
        targetReads++;
        if (fault === 'malformed') {
          d.emit(2, frame(16, 1600, 1));
          return;
        }
        setTimeout(() => {
          if (fault === 'cancel') s.cancel();
          if (fault === 'identity') d.productId = 0x0100;
          if (fault === 'unplug') hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device: d }));
        }, 5);
      }
      d.respond(data);
    };
    await assert.rejects(
      s.setDpi(1200, { confirm: true }),
      error =>
        ['cancelled', 'disconnected', 'identity-changed'].includes(error.code) || /length/.test(error.message)
    );
    assert.equal(targetReads, 1);
    assert.equal(changes, 0);
    assert.equal(d.sends.filter(send => send.data[2]).length, 1);
    await s.disconnect();
  }
});

test('advanced frames use exact shared commands and one-byte payloads', () => {
  for (const family of ['ulx', 'slx'])
    for (const [operation, command, values] of [
      ['lift-off-distance', 0x15, [1, 2]],
      ['motion-sync', 0x12, [0, 1]]
    ]) {
      assert.deepEqual(
        [...codec.encodeFinalmouseRead(family, operation).slice(0, 4)],
        [2, command | 0x80, 0, 0]
      );
      for (const value of values) {
        const encoded = codec.encodeFinalmouseWrite(operation, value);
        assert.equal(encoded.length, 63);
        assert.deepEqual([...encoded.slice(0, 4)], [3, command | 0x80, 1, value]);
        assert.ok(encoded.slice(4).every(byte => byte === 0));
        assert.equal(codec.decodeFinalmouseValue(frame(command, value, 1), family, operation), value);
        assert.throws(
          () => codec.decodeFinalmouseValue(frame(command, value, 2), family, operation),
          /length/
        );
      }
    }
  assert.equal(codec.decodeFinalmouseValue(frame(0x15, 255, 1), 'slx', 'lift-off-distance'), 255);
  for (const value of [-1, 0, 3, 1.5, NaN, Infinity, true])
    assert.throws(() => codec.encodeFinalmouseWrite('lift-off-distance', value));
  for (const value of [-1, 2, 1.5, NaN, Infinity, true])
    assert.throws(() => codec.encodeFinalmouseWrite('motion-sync', value));
});

test('all five exact endpoints expose and verify independent advanced controls', async () => {
  for (const pid of [0x0100, 0x0300, 0x0301, 0x0310, 0x0311]) {
    const d = new Device();
    d.productId = pid;
    d.collections = [channel(pid === 0x0100 ? 'ulx' : 'slx')];
    const s = sessionFor(d);
    const initial = await s.connect();
    assert.deepEqual(initial.liftOffDistance, { current: 1, options: [1, 2] });
    assert.deepEqual(initial.motionSync, { current: false });
    assert.equal(initial.sleepTimer, undefined);
    assert.equal(s.setSleepTimer, undefined);
    d.sends = [];
    const lod = (await s.setLiftOffDistance(2, { confirm: true })).state;
    assert.equal(lod.liftOffDistance.current, 2);
    assert.equal(lod.motionSync.current, false);
    assert.equal(lod.dpi.current, 1600);
    assert.equal(lod.pollingRate.current, 4000);
    assert.deepEqual(
      d.sends.filter(x => x.data[2]).map(x => x.data.slice(0, 4)),
      [[3, 0x95, 1, 2]]
    );
    const reads = snapshotCommands(pid === 0x0100 ? 'ulx' : 'slx', pid < 0x0310).map(
      command => command & 0x7f
    );
    assert.deepEqual(
      d.sends.filter(x => x.data[1] !== 0xa6).map(x => x.data[1] & 0x7f),
      [...reads, 21, 21, ...reads]
    );
    const motion = (await s.setMotionSync(true, { confirm: true })).state;
    assert.equal(motion.motionSync.current, true);
    assert.equal(motion.liftOffDistance.current, 2);
    assert.equal((await s.setMotionSync(false, { confirm: true })).state.motionSync.current, false);
    await s.disconnect();
  }
});

test('absent or malformed optional replies downgrade individual capabilities without breaking DPI', async () => {
  for (const operation of [0x15, 0x12])
    for (const malformed of [false, true]) {
      const d = new Device();
      d.onSend = (_, data) => {
        if ((data[1] & 0x7f) === operation) {
          if (malformed) d.emit(2, frame(operation, 1, 2));
          return;
        }
        d.respond(data);
      };
      const s = sessionFor(d, { timeoutMs: 200 });
      const state = await s.connect();
      assert.equal(state[operation === 0x15 ? 'liftOffDistance' : 'motionSync'], undefined);
      assert.ok(state[operation === 0x15 ? 'motionSync' : 'liftOffDistance']);
      const probes = d.sends.filter(x => (x.data[1] & 0x7f) === operation).length;
      d.onSend = undefined;
      d.emit(2, frame(operation, 1, 1));
      assert.equal((await s.setDpi(1200, { confirm: true })).state.dpi.current, 1200);
      assert.equal(d.sends.filter(x => (x.data[1] & 0x7f) === operation).length, probes);
      const count = d.sends.length;
      await assert.rejects(
        operation === 0x15
          ? s.setLiftOffDistance(2, { confirm: true })
          : s.setMotionSync(true, { confirm: true }),
        { code: 'unavailable' }
      );
      assert.equal(d.sends.length, count);
      await s.disconnect();
    }
});

test('optional probe transport failure or hanging send fails closed even with an early valid reply', async () => {
  for (const failure of ['reject', 'hang']) {
    const d = new Device();
    d.onSend = (_, data) => {
      d.respond(data);
      if ((data[1] & 0x7f) !== 21) return;
      return failure === 'reject'
        ? Promise.reject(new Error('advanced transport failed'))
        : new Promise(() => {});
    };
    const s = sessionFor(d, { timeoutMs: 200 });
    await assert.rejects(s.connect(), /transport failed|timed out/);
    assert.equal(d.sends.length, 3);
    await s.disconnect();
  }
});

test('unknown advanced raw values remain hidden and preserved across other setting writes', async () => {
  for (const [field, value] of [
    ['lod', 0],
    ['lod', 255],
    ['motion', 255]
  ]) {
    const d = new Device();
    d[field] = value;
    const s = sessionFor(d);
    const state = await s.connect();
    assert.equal(state[field === 'lod' ? 'liftOffDistance' : 'motionSync'], undefined);
    const result = (await s.setDpi(1200, { confirm: true })).state;
    assert.equal(result.dpi.current, 1200);
    assert.equal(d[field], value);
    await s.disconnect();
  }
  const d = new Device();
  d.lod = 255;
  const s = sessionFor(d);
  await s.connect();
  d.lod = 254;
  await assert.rejects(s.setDpi(1200, { confirm: true }), /changed since/);
  assert.equal(d.sends.filter(x => x.data[2]).length, 0);
  await s.disconnect();
});

test('advanced invalid values, missing consent, and incompatible 8 kHz emit no I/O', async () => {
  const d = new Device();
  d.rate = 8000;
  const s = sessionFor(d);
  const state = await s.connect();
  assert.equal(state.motionSync, undefined);
  const count = d.sends.length;
  await assert.rejects(s.setMotionSync(true, { confirm: true }), { code: 'unavailable' });
  await assert.rejects(s.setLiftOffDistance(2), /confirmation/);
  await assert.rejects(s.setMotionSync(false), /confirmation/);
  for (const value of [0, 3, 1.5, NaN, true])
    await assert.rejects(s.setLiftOffDistance(value, { confirm: true }));
  for (const value of [0, 1, 'true', null, undefined])
    await assert.rejects(s.setMotionSync(value, { confirm: true }));
  assert.equal(d.sends.length, count);
  assert.equal((await s.setPollingRate(4000, { confirm: true })).state.motionSync.current, false);
  const enabled = (await s.setMotionSync(true, { confirm: true })).state;
  assert.ok(!enabled.pollingRate.options.includes(8000));
  const count2 = d.sends.length;
  await assert.rejects(s.setPollingRate(8000, { confirm: true }), /compatible MotionSync/);
  assert.equal(d.sends.length, count2);
  assert.ok((await s.setMotionSync(false, { confirm: true })).state.pollingRate.options.includes(8000));
  await s.disconnect();
});

test('advanced stale snapshots and earlier queued edits reject before another SET', async () => {
  for (const field of ['dpi', 'rate', 'lod', 'motion']) {
    const d = new Device();
    const s = sessionFor(d);
    await s.connect();
    d[field]++;
    await assert.rejects(s.setLiftOffDistance(2, { confirm: true }), /changed since/);
    assert.equal(d.sends.filter(x => x.data[2]).length, 0);
    await s.disconnect();
  }
  const d = new Device();
  const s = sessionFor(d);
  await s.connect();
  const results = await Promise.allSettled([
    s.setLiftOffDistance(2, { confirm: true }),
    s.setMotionSync(true, { confirm: true })
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /changed since this edit/);
  assert.equal(d.sends.filter(x => x.data[2]).length, 1);
  assert.equal(d.motion, 0);
  await s.disconnect();
});

test('advanced no-op verifies the displayed full snapshot without SET', async () => {
  const d = new Device();
  const s = sessionFor(d);
  await s.connect();
  d.sends = [];
  assert.equal((await s.setLiftOffDistance(1, { confirm: true })).state.liftOffDistance.current, 1);
  assert.equal(d.sends.length, snapshotCommands().length + 1);
  assert.equal(d.sends.filter(x => x.data[2]).length, 0);
  await s.disconnect();
});

test('advanced ignored SET, corrupt final state and cancellation never publish a success', async () => {
  for (const fault of ['ignored', 'unrelated', 'target-drift', 'missing-get', 'cancel']) {
    const d = new Device();
    const s = sessionFor(d, { timeoutMs: 200 });
    await s.connect();
    let written = false;
    let targetGets = 0;
    let changes = 0;
    s.addEventListener('statechange', () => changes++);
    d.onSend = (_, data) => {
      if (data[2]) {
        written = true;
        if (fault !== 'ignored') d.respond(data);
        if (fault === 'cancel') s.cancel();
        return;
      }
      if (written && (data[1] & 0x7f) === 21) {
        targetGets++;
        if (fault === 'missing-get') return;
        if (fault === 'target-drift' && targetGets === 2) d.lod = 1;
      }
      if (written && fault === 'unrelated') d.motion = 1;
      d.respond(data);
    };
    await assert.rejects(s.setLiftOffDistance(2, { confirm: true }), error => {
      assert.match(error.message, /mismatch|differs|timed out|cancelled/);
      // Lift-off has no numbered readback text, so the error names no setting but keeps both numbers.
      if (fault === 'ignored')
        assert.deepEqual(
          [error.code, error.setting, error.expected, error.observed],
          ['readback-mismatch', undefined, 2, 1]
        );
      return true;
    });
    assert.equal(changes, 0);
    assert.equal(d.sends.filter(x => x.data[2]).length, 1);
    await assert.rejects(s.read());
    await s.disconnect();
  }
});

test('8 kHz with stored MotionSync on retains a valid current option and can lower polling through shared controls', async () => {
  for (const family of ['ulx', 'slx']) {
    const d = new Device();
    if (family === 'ulx') {
      d.productId = 0x0100;
      d.collections = [channel('ulx')];
    }
    d.rate = 8000;
    d.motion = 1;
    const s = sessionFor(d);
    const state = await s.connect();
    assert.equal(state.motionSync, undefined);
    assert.ok(state.pollingRate.options.includes(8000));
    assert.equal(canApplyHardwareValue(state, 'pollingRate', 4000), true);
    const lower = (await s.setPollingRate(4000, { confirm: true })).state;
    assert.equal(lower.pollingRate.current, 4000);
    assert.equal(d.motion, 1);
    assert.equal(lower.motionSync.current, true);
    assert.ok(!lower.pollingRate.options.includes(8000));
    assert.equal(canApplyHardwareValue(lower, 'pollingRate', 8000), false);
    const count = d.sends.length;
    await assert.rejects(s.setPollingRate(8000, { confirm: true }), /compatible MotionSync/);
    assert.equal(d.sends.length, count);
    await s.disconnect();
  }
});

test('Bhop frames use separate one-byte commands and 100 ms wire units', () => {
  for (const family of ['ulx', 'slx']) {
    assert.deepEqual([...codec.encodeFinalmouseRead(family, 'bhop-mode').slice(0, 4)], [2, 0x97, 0, 0]);
    assert.deepEqual(
      [...codec.encodeFinalmouseRead(family, 'bhop-passthrough').slice(0, 4)],
      [2, 0x98, 0, 0]
    );
    for (const value of [0, 1, 2, 3]) {
      assert.deepEqual([...codec.encodeFinalmouseWrite('bhop-mode', value).slice(0, 4)], [3, 0x97, 1, value]);
      assert.equal(codec.decodeFinalmouseValue(frame(23, value, 1), family, 'bhop-mode'), value);
    }
    for (const [ms, raw] of [
      [100, 1],
      [500, 5],
      [1000, 10],
      [1500, 15]
    ]) {
      const encoded = codec.encodeFinalmouseWrite('bhop-passthrough', ms);
      assert.deepEqual([...encoded.slice(0, 4)], [3, 0x98, 1, raw]);
      assert.ok(encoded.slice(4).every(byte => byte === 0));
      assert.equal(codec.decodeFinalmouseValue(frame(24, raw, 1), family, 'bhop-passthrough'), ms);
    }
    assert.equal(codec.decodeFinalmouseValue(frame(24, 3, 1), family, 'bhop-passthrough'), 300);
    assert.throws(() => codec.decodeFinalmouseValue(frame(24, 5, 2), family, 'bhop-passthrough'), /length/);
  }
  for (const value of [-1, 4, 1.5, NaN, Infinity, true])
    assert.throws(() => codec.encodeFinalmouseWrite('bhop-mode', value));
  for (const value of [0, 250, 1600, NaN, true])
    assert.throws(() => codec.encodeFinalmouseWrite('bhop-passthrough', value));
  assert.throws(() => codec.encodeFinalmouseWrite('mouse-firmware', 803));
});

test('CMD12 firmware preserves complete payload and compares numeric version segments', () => {
  assert.deepEqual([...codec.encodeFinalmouseRead('ulx', 'mouse-firmware').slice(0, 4)], [2, 0x8c, 0, 0]);
  for (const [version, supported] of [
    ['8.0.2', false],
    ['8.0.3', true],
    ['8.0.10', true],
    ['8.1.0', true],
    ['10.0.0', true],
    ['7.99.99', false],
    ['8.0.3-build.2', true],
    ['8.0', false],
    ['8.0.x', false],
    ['v8.0.3', false],
    ['', false],
    ['9007199254740992.0.0', false]
  ]) {
    const decoded = codec.decodeFinalmouseFirmware(firmwareFrame(version, [0xaa, 0xbb]), 'ulx');
    assert.deepEqual(decoded.raw, [...new TextEncoder().encode(version), 0, 0xaa, 0xbb]);
    assert.equal(codec.finalmouseFirmwareSupportsBhop(decoded), supported, version);
    assert.equal(decoded.text, decoded.version ? version : null);
  }
  const raw = firmwareFrame('8.0.3');
  raw.setUint8(3, 0xff);
  assert.equal(codec.decodeFinalmouseFirmware(raw, 'ulx').version, null);
  for (const [offset, value] of [
    [0, 1],
    [2, 0],
    [2, 61],
    [1, 0x8b]
  ]) {
    const reply = firmwareFrame();
    reply.setUint8(offset, value);
    assert.throws(() => codec.decodeFinalmouseFirmware(reply, 'ulx'));
  }
  const original = new Uint8Array(firmwareFrame().buffer),
    bytes = new Uint8Array(80);
  bytes.set(original, 7);
  assert.deepEqual(
    codec.decodeFinalmouseFirmware(new DataView(bytes.buffer, 7, 63), 'ulx').version,
    [8, 0, 3]
  );
});

test('five exact endpoints expose separate Bhop groups and shared commands verify one SET per edit', async () => {
  for (const pid of [0x0100, 0x0300, 0x0301, 0x0310, 0x0311]) {
    const d = new Device();
    d.productId = pid;
    d.collections = [channel(pid === 0x0100 ? 'ulx' : 'slx')];
    const s = sessionFor(d);
    const state = await s.connect();
    assert.deepEqual(
      state.settingGroups.filter(group => group.id.startsWith('bhop')).map(group => group.id),
      ['bhopMode', 'bhopPassthrough']
    );
    assert.equal(state.telemetry.firmware, pid === 0x0100 ? '8.0.3' : undefined);
    const command = { kind: 'settingGroup', groupId: 'bhopMode', values: { mode: 2 } };
    assert.equal(canApplyHardwareCommand(state, command), true);
    d.sends = [];
    const changed = (await performHardwareCommand(s, command)).state;
    assert.equal(changed.settingGroups[0].fields[0].current, 2);
    assert.equal(changed.settingGroups[1].fields[0].current, 500);
    assert.equal(changed.dpi.current, 1600);
    assert.equal(changed.pollingRate.current, 4000);
    assert.equal(changed.liftOffDistance.current, 1);
    assert.equal(changed.motionSync.current, false);
    assert.deepEqual(
      d.sends.filter(x => x.data[2]).map(x => x.data.slice(0, 4)),
      [[3, 0x97, 1, 2]]
    );
    const reads = snapshotCommands(pid === 0x0100 ? 'ulx' : 'slx', pid < 0x0310);
    assert.deepEqual(
      d.sends.filter(x => x.data[1] !== 0xa6).map(x => x.data[1]),
      [...reads, 0x97, 0x97, ...reads]
    );
    const window = (await s.setSettingGroup('bhopPassthrough', { passthroughMs: 1500 }, { confirm: true }))
      .state;
    assert.equal(window.settingGroups[1].fields[0].current, 1500);
    assert.equal(d.bhop, 2);
    assert.ok(d.sends.every(x => x.reportId === (pid === 0x0100 ? 4 : 1)));
    await s.disconnect();
  }
});

test('ULX Bhop requires observed complete supported firmware, while exact SLX does not query CMD12', async () => {
  for (const fault of ['old', 'unknown', 'missing', 'malformed']) {
    const d = new Device();
    d.productId = 0x0100;
    d.collections = [channel('ulx')];
    d.firmware = fault === 'old' ? '8.0.2' : '8.0';
    if (fault === 'missing' || fault === 'malformed')
      d.onSend = (_, data) => {
        if ((data[1] & 0x7f) === 12) {
          if (fault === 'malformed') d.emit(5, frame(12, 0, 0));
          return;
        }
        d.respond(data);
      };
    const s = sessionFor(d, { timeoutMs: 200 });
    const state = await s.connect();
    assert.equal(state.settingGroups?.some(group => group.id.startsWith('bhop')) ?? false, false);
    assert.equal(state.dpi.current, 1600);
    assert.equal(state.telemetry.firmware, fault === 'old' ? '8.0.2' : undefined);
    assert.equal(
      d.sends.some(x => [0x97, 0x98].includes(x.data[1])),
      false
    );
    const count = d.sends.length;
    await assert.rejects(s.setSettingGroup('bhopMode', { mode: 1 }, { confirm: true }), {
      code: 'unavailable'
    });
    assert.equal(d.sends.length, count);
    assert.equal((await s.setDpi(1200, { confirm: true })).state.dpi.current, 1200);
    await s.disconnect();
  }
  const d = new Device();
  d.firmware = 'unrecognized';
  const s = sessionFor(d);
  assert.equal((await s.connect()).settingGroups.filter(group => group.id.startsWith('bhop')).length, 2);
  assert.equal(
    d.sends.some(x => x.data[1] === 0x8c),
    false
  );
  await s.disconnect();
});

test('unknown firmware bytes remain part of preservation and supported firmware drift blocks SET', async () => {
  for (const fault of ['unknown-change', 'downgrade', 'trailing-byte']) {
    const d = new Device();
    d.productId = 0x0100;
    d.collections = [channel('ulx')];
    let suffix = 1;
    if (fault === 'unknown-change') d.firmware = 'custom-build';
    if (fault === 'trailing-byte')
      d.onSend = (_, data) => {
        if ((data[1] & 0x7f) === 12) d.emit(5, firmwareFrame(d.firmware, [suffix]));
        else d.respond(data);
      };
    const s = sessionFor(d);
    await s.connect();
    if (fault === 'unknown-change') d.firmware = 'custom-other';
    else if (fault === 'downgrade') d.firmware = '8.0.2';
    else suffix = 2;
    await assert.rejects(s.setDpi(1200, { confirm: true }), /changed since/);
    assert.equal(d.sends.filter(x => x.data[2]).length, 0);
    await s.disconnect();
  }
});

test('unknown Bhop values hide only their group and are preserved across unrelated edits', async () => {
  for (const [field, raw, id] of [
    ['bhop', 7, 'bhopMode'],
    ['passthrough', 300, 'bhopPassthrough']
  ]) {
    const d = new Device();
    d[field] = raw;
    const s = sessionFor(d);
    const state = await s.connect();
    assert.equal(
      state.settingGroups.some(group => group.id === id),
      false
    );
    assert.equal(state.settingGroups.filter(group => group.id.startsWith('bhop')).length, 1);
    assert.equal((await s.setDpi(1200, { confirm: true })).state.dpi.current, 1200);
    assert.equal(d[field], raw);
    d[field] = field === 'bhop' ? 8 : 400;
    await assert.rejects(s.setLiftOffDistance(2, { confirm: true }), /changed since/);
    assert.equal(d.sends.filter(x => x.data[2]).length, 1);
    await s.disconnect();
  }
});

test('established firmware and Bhop replies fail closed on later missing or malformed reads', async () => {
  for (const command of [12, 23, 24])
    for (const malformed of [false, true]) {
      const d = new Device();
      d.productId = 0x0100;
      d.collections = [channel('ulx')];
      const s = sessionFor(d, { timeoutMs: 200 });
      await s.connect();
      d.onSend = (_, data) => {
        if ((data[1] & 0x7f) === command) {
          if (malformed) d.emit(5, frame(command, 0, 0));
          return;
        }
        d.respond(data);
      };
      await assert.rejects(s.read(), /length|timed out/);
      await assert.rejects(s.setSettingGroup('bhopMode', { mode: 1 }, { confirm: true }));
      await s.disconnect();
    }
});

test('Bhop groups reject invalid or incomplete input without I/O and capture values at invocation', async () => {
  const d = new Device();
  const s = sessionFor(d);
  const state = await s.connect();
  const count = d.sends.length;
  for (const [id, values] of [
    ['unknown', { mode: 1 }],
    ['bhopMode', {}],
    ['bhopMode', { mode: 1, extra: 0 }],
    ['bhopMode', null],
    ['bhopMode', []],
    ['bhopMode', { mode: true }],
    ['bhopMode', { mode: 4 }],
    ['bhopMode', { mode: 1.5 }],
    ['bhopPassthrough', { passthroughMs: 300 }]
  ]) {
    await assert.rejects(s.setSettingGroup(id, values, { confirm: true }));
    assert.equal(canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: id, values }), false);
  }
  await assert.rejects(s.setSettingGroup('bhopMode', { mode: 1 }), /confirmation/);
  assert.equal(d.sends.length, count);
  const values = { mode: 1 };
  const writing = s.setSettingGroup('bhopMode', values, { confirm: true });
  values.mode = 3;
  assert.equal((await writing).state.settingGroups[0].fields[0].current, 1);
  await s.disconnect();
});

test('receiver indicator frames use direct CMD20 mode and CMD54 RGB readback', () => {
  for (const family of ['ulx', 'slx']) {
    assert.deepEqual([...codec.encodeFinalmouseRead(family, 'indicator-mode').slice(0, 4)], [2, 0x94, 0, 0]);
    assert.deepEqual([...codec.encodeFinalmouseRead(family, 'indicator-color').slice(0, 4)], [2, 0xb6, 0, 0]);
    for (const mode of [0, 1, 2, 4]) {
      assert.deepEqual(
        [...codec.encodeFinalmouseWrite('indicator-mode', mode).slice(0, 4)],
        [3, 0x94, 1, mode]
      );
      assert.equal(codec.decodeFinalmouseValue(frame(20, mode, 1), family, 'indicator-mode'), mode);
    }
    assert.deepEqual(codec.decodeFinalmouseColor(colorFrame({ r: 12, g: 34, b: 56 }), family), {
      r: 12,
      g: 34,
      b: 56
    });
  }
  assert.deepEqual(
    [...codec.encodeFinalmouseColorWrite({ r: 1, g: 127, b: 255 }).slice(0, 7)],
    [5, 0xb6, 3, 1, 127, 255, 0]
  );
  for (const bad of [
    { r: -1, g: 0, b: 0 },
    { r: 0, g: 256, b: 0 },
    { r: 0, g: 0, b: 1.5 },
    { r: 0, g: 0 },
    { r: 0, g: 0, b: 0, x: 1 },
    null
  ])
    assert.throws(() => codec.encodeFinalmouseColorWrite(bad));
  for (const length of [0, 1, 2, 4])
    assert.throws(
      () => codec.decodeFinalmouseColor(colorFrame({ r: 1, g: 2, b: 3 }, length), 'slx'),
      /length/
    );
});

test('receiver indicator capability follows exact receiver and family gates', async () => {
  for (const pid of [0x0100, 0x0300, 0x0301, 0x0310, 0x0311]) {
    const d = new Device();
    d.productId = pid;
    d.collections = [channel(pid === 0x0100 ? 'ulx' : 'slx')];
    d.ledMode = 2;
    const s = sessionFor(d);
    const state = await s.connect();
    const groups = state.settingGroups ?? [];
    const mode = groups.find(group => group.id === 'receiverLedMode'),
      color = groups.find(group => group.id === 'receiverLedColor');
    if (pid === 0x0100) {
      assert.deepEqual(mode.fields[0].options, [0, 1, 2]);
      assert.equal(color, undefined);
    } else if (pid < 0x0310) {
      assert.deepEqual(mode.fields[0].options, [0, 1, 2, 4]);
      assert.deepEqual(
        color.fields.map(field => [field.key, field.current]),
        [
          ['r', 12],
          ['g', 34],
          ['b', 56]
        ]
      );
    } else {
      assert.equal(mode, undefined);
      assert.equal(color, undefined);
    }
    const commands = d.sends.filter(send => send.data[1] !== 0xa6).map(send => send.data[1] & 0x7f);
    assert.equal(commands.includes(20), pid < 0x0310);
    assert.equal(commands.includes(54), pid === 0x0300 || pid === 0x0301);
    await s.disconnect();
  }
});

test('receiver indicator mode and RGB use complete preflight, independent target GET and final snapshot', async () => {
  const d = new Device();
  d.ledMode = 2;
  const s = sessionFor(d);
  let state = await s.connect();
  assert.equal(
    canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: 'receiverLedMode', values: { mode: 4 } }),
    true
  );
  d.sends = [];
  state = (
    await performHardwareCommand(s, {
      kind: 'settingGroup',
      groupId: 'receiverLedMode',
      values: { mode: 4 }
    })
  ).state;
  assert.equal(state.settingGroups.find(group => group.id === 'receiverLedMode').fields[0].current, 4);
  assert.equal(
    state.settingGroups.some(group => group.id === 'receiverLedColor'),
    false
  );
  assert.deepEqual(
    d.sends.filter(send => send.data[2]).map(send => send.data.slice(0, 6)),
    [[3, 0x94, 1, 4, 0, 0]]
  );
  assert.deepEqual(
    d.sends.filter(send => send.data[1] !== 0xa6).map(send => send.data[1] & 0x7f),
    [...snapshotCommands().map(x => x & 0x7f), 20, 20, ...snapshotCommands().map(x => x & 0x7f)]
  );
  await s.setSettingGroup('receiverLedMode', { mode: 2 }, { confirm: true });
  d.sends = [];
  state = (await s.setSettingGroup('receiverLedColor', { r: 4, g: 5, b: 6 }, { confirm: true })).state;
  assert.deepEqual(
    state.settingGroups.find(group => group.id === 'receiverLedColor').fields.map(field => field.current),
    [4, 5, 6]
  );
  assert.deepEqual(
    d.sends.filter(send => send.data[2]).map(send => send.data.slice(0, 7)),
    [[5, 0xb6, 3, 4, 5, 6, 0]]
  );
  assert.deepEqual(
    d.sends.filter(send => send.data[1] !== 0xa6).map(send => send.data[1] & 0x7f),
    [...snapshotCommands().map(x => x & 0x7f), 54, 54, ...snapshotCommands().map(x => x & 0x7f)]
  );
  await s.disconnect();
});

test('receiver indicator unknowns and absent first color stay hidden and preserved', async () => {
  const d = new Device();
  d.ledMode = 3;
  const s = sessionFor(d);
  const initial = await s.connect();
  assert.equal(
    initial.settingGroups.some(group => group.id.startsWith('receiverLed')),
    false
  );
  assert.equal((await s.setDpi(1200, { confirm: true })).state.dpi.current, 1200);
  assert.equal(d.ledMode, 3);
  d.ledMode = 1;
  await assert.rejects(s.setLiftOffDistance(2, { confirm: true }), /changed since/);
  await s.disconnect();

  const missing = new Device();
  missing.ledMode = 2;
  missing.onSend = (_, data) => {
    if ((data[1] & 0x7f) !== 54) missing.respond(data);
  };
  const missingSession = sessionFor(missing, { timeoutMs: 200 });
  const missingState = await missingSession.connect();
  assert.ok(missingState.settingGroups.some(group => group.id === 'receiverLedMode'));
  assert.equal(
    missingState.settingGroups.some(group => group.id === 'receiverLedColor'),
    false
  );
  const count = missing.sends.length;
  await assert.rejects(
    missingSession.setSettingGroup('receiverLedColor', { r: 1, g: 2, b: 3 }, { confirm: true }),
    { code: 'unavailable' }
  );
  assert.equal(missing.sends.length, count);
  await missingSession.disconnect();
});

test('SLX TMR codecs preserve side order, calibration and hysteresis', () => {
  for (const operation of ['click-mode', 'tmr-actuation', 'tmr-msp'])
    assert.deepEqual(
      [...codec.encodeFinalmouseRead('slx', operation).slice(0, 4)],
      [2, { 'click-mode': 0x9f, 'tmr-actuation': 0xb5, 'tmr-msp': 0xb7 }[operation], 0, 0]
    );
  const click = codec.encodeFinalmouseClickModesWrite({ left: 0, right: 1 });
  assert.deepEqual([...click.slice(0, 6)], [4, 0x9f, 2, 1, 0, 0]);
  assert.deepEqual(codec.decodeFinalmouseClickModes(bytePayloadFrame(31, [1, 0]), 'slx'), {
    left: 0,
    right: 1
  });
  const act = codec.encodeFinalmouseActuationWrite({ leftUm: 444, rightUm: 630 });
  assert.deepEqual([...act.slice(0, 8)], [6, 0xb5, 4, 0x76, 0x02, 0xbc, 0x01, 0]);
  assert.deepEqual(
    codec.decodeFinalmouseActuation(
      bytePayloadFrame(53, [...u16le(630), ...u16le(444), ...u16le(15), ...u16le(16)]),
      'slx'
    ),
    { leftUm: 444, rightUm: 630, leftHysteresisUm: 16, rightHysteresisUm: 15 }
  );
  assert.deepEqual(codec.decodeFinalmouseMsp(bytePayloadFrame(55, [...u16le(710), ...u16le(700)]), 'slx'), {
    leftUm: 700,
    rightUm: 710
  });
  assert.equal(codec.finalmouseActuationMmToUm(0.01, 700), 90);
  assert.equal(codec.finalmouseActuationMmToUm(0.3, 700), 630);
  assert.equal(codec.finalmouseActuationMmToUm(0.4, 700), 700);
  for (let hundredths = 1; hundredths <= 40; hundredths++) {
    const mm = hundredths / 100;
    assert.equal(codec.finalmouseActuationUmToMm(codec.finalmouseActuationMmToUm(mm, 700), 700), mm);
  }
  for (const bad of [{ left: 2, right: 1 }, { left: 1 }, { left: 1, right: 1, x: 0 }, null])
    assert.throws(() => codec.encodeFinalmouseClickModesWrite(bad));
  for (const bad of [
    { leftUm: 0, rightUm: 1 },
    { leftUm: 1, rightUm: 851 },
    { leftUm: 1.5, rightUm: 2 },
    { leftUm: 1, rightUm: 2, x: 3 },
    null
  ])
    assert.throws(() => codec.encodeFinalmouseActuationWrite(bad));
  for (const bad of [0, 0.015, 0.41, NaN]) assert.throws(() => codec.finalmouseActuationMmToUm(bad, 700));
});

test('TMR groups and direct probes are limited to the four exact SLX endpoints', async () => {
  for (const pid of [0x0100, 0x0300, 0x0301, 0x0310, 0x0311]) {
    const d = new Device();
    d.productId = pid;
    d.collections = [channel(pid === 0x0100 ? 'ulx' : 'slx')];
    const s = sessionFor(d);
    const state = await s.connect();
    const ids = (state.settingGroups ?? []).map(group => group.id);
    for (const id of ['tmrClickMode', 'tmrLeftActuation', 'tmrRightActuation'])
      assert.equal(ids.includes(id), pid !== 0x0100, `${pid.toString(16)} ${id}`);
    for (const command of [31, 53, 55])
      assert.equal(
        d.sends.some(send => (send.data[1] & 0x7f) === command),
        pid !== 0x0100
      );
    await s.disconnect();
  }
});

test('TMR click-mode changes write both sides and reveal only calibrated analog sides', async () => {
  const d = new Device();
  const s = sessionFor(d);
  let state = await s.connect();
  d.sends = [];
  const command = { kind: 'settingGroup', groupId: 'tmrClickMode', values: { left: 0, right: 1 } };
  assert.equal(canApplyHardwareCommand(state, command), true);
  state = (await performHardwareCommand(s, command)).state;
  assert.deepEqual(d.clickModes, { left: 0, right: 1 });
  assert.equal(
    state.settingGroups.some(group => group.id === 'tmrLeftActuation'),
    false
  );
  assert.ok(state.settingGroups.some(group => group.id === 'tmrRightActuation'));
  assert.deepEqual(
    d.sends.filter(send => send.data[2]).map(send => send.data.slice(0, 6)),
    [[4, 0x9f, 2, 1, 0, 0]]
  );
  assert.deepEqual(
    d.sends.filter(send => send.data[1] !== 0xa6).map(send => send.data[1] & 0x7f),
    [...snapshotCommands().map(x => x & 0x7f), 31, 31, ...snapshotCommands().map(x => x & 0x7f)]
  );
  await s.disconnect();
});

test('per-side TMR actuation uses current MSP and preserves the other threshold and both hysteresis values', async () => {
  const d = new Device();
  const s = sessionFor(d);
  await s.connect();
  d.sends = [];
  let state = (await s.setSettingGroup('tmrLeftActuation', { actuationMm: 0.2 }, { confirm: true })).state;
  assert.equal(d.actuation.leftUm, 444);
  assert.equal(d.actuation.rightUm, 630);
  assert.equal(d.actuation.leftHysteresisUm, 15);
  assert.equal(d.actuation.rightHysteresisUm, 15);
  assert.equal(state.settingGroups.find(group => group.id === 'tmrLeftActuation').fields[0].current, 0.2);
  assert.deepEqual(
    d.sends.filter(send => send.data[2]).map(send => send.data.slice(0, 8)),
    [[6, 0xb5, 4, 0x76, 0x02, 0xbc, 0x01, 0]]
  );
  state = (await s.setSettingGroup('tmrRightActuation', { actuationMm: 0.4 }, { confirm: true })).state;
  assert.equal(d.actuation.rightUm, 700);
  assert.equal(d.actuation.leftUm, 444);
  assert.equal(state.settingGroups.find(group => group.id === 'tmrRightActuation').fields[0].current, 0.4);
  await s.disconnect();
});

test('missing calibration or an unknown TMR value hides only the dependent control', async () => {
  const d = new Device();
  d.msp.leftUm = 0;
  d.actuation.rightUm = 900;
  const s = sessionFor(d);
  const state = await s.connect();
  assert.ok(state.settingGroups.some(group => group.id === 'tmrClickMode'));
  assert.equal(
    state.settingGroups.some(group => group.id === 'tmrLeftActuation'),
    false
  );
  assert.equal(
    state.settingGroups.some(group => group.id === 'tmrRightActuation'),
    false
  );
  const before = d.sends.length;
  await assert.rejects(s.setSettingGroup('tmrLeftActuation', { actuationMm: 0.2 }, { confirm: true }), {
    code: 'unavailable'
  });
  assert.equal(d.sends.length, before);
  assert.equal((await s.setDpi(1200, { confirm: true })).state.dpi.current, 1200);
  assert.equal(d.msp.leftUm, 0);
  assert.equal(d.actuation.rightUm, 900);
  await s.disconnect();
});

test('TMR input validation, invocation capture and stale calibration fail before unsafe SETs', async () => {
  const d = new Device();
  const s = sessionFor(d);
  const state = await s.connect();
  let count = d.sends.length;
  for (const [id, values] of [
    ['tmrClickMode', { left: 2, right: 1 }],
    ['tmrClickMode', { left: 1 }],
    ['tmrLeftActuation', { actuationMm: 0.015 }],
    ['tmrLeftActuation', { actuationMm: 0.2, extra: 1 }]
  ]) {
    await assert.rejects(s.setSettingGroup(id, values, { confirm: true }));
    assert.equal(canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: id, values }), false);
  }
  assert.equal(d.sends.length, count);
  const values = { left: 0, right: 1 },
    writing = s.setSettingGroup('tmrClickMode', values, { confirm: true });
  values.left = 1;
  assert.deepEqual(
    (await writing).state.settingGroups
      .find(group => group.id === 'tmrClickMode')
      .fields.map(field => field.current),
    [0, 1]
  );
  count = d.sends.filter(send => send.data[2]).length;
  d.msp.leftUm = 710;
  await assert.rejects(
    s.setSettingGroup('tmrRightActuation', { actuationMm: 0.4 }, { confirm: true }),
    /changed since/
  );
  assert.equal(d.sends.filter(send => send.data[2]).length, count);
  await s.disconnect();
});

test('TMR independent readback rejects ignored writes and unrelated calibration drift', async () => {
  for (const fault of ['ignored', 'msp-drift']) {
    const d = new Device();
    const s = sessionFor(d);
    await s.connect();
    let wrote = false;
    d.onSend = (_, data) => {
      const command = data[1] & 0x7f;
      if (data[2] && command === 53) {
        wrote = true;
        if (fault !== 'ignored') {
          d.actuation.rightUm = data[3] | (data[4] << 8);
          d.actuation.leftUm = data[5] | (data[6] << 8);
        }
        return;
      }
      if (wrote && fault === 'msp-drift') d.msp.rightUm = 710;
      d.respond(data);
    };
    await assert.rejects(
      s.setSettingGroup('tmrLeftActuation', { actuationMm: 0.2 }, { confirm: true }),
      error => {
        assert.match(error.message, /mismatch|differs/);
        // An actuation readback is not a number, so the error carries neither a setting nor values.
        if (fault === 'ignored')
          assert.deepEqual(
            [error.code, error.setting, error.expected, error.observed],
            ['readback-mismatch', undefined, undefined, undefined]
          );
        return true;
      }
    );
    await assert.rejects(s.read());
    await s.disconnect();
  }
});

test('battery codec preserves SOC boundaries, ignores voltage and accepts coherent extended payloads', () => {
  for (const family of ['ulx', 'slx']) {
    assert.deepEqual(
      [...codec.encodeFinalmouseRead(family, 'battery-status')],
      [2, 0xa6, 0, ...Array(60).fill(0)]
    );
    for (const soc of [0, 73, 100, 101, 255])
      for (const length of [3, 9, 60]) {
        const payload = [soc, 0, 255, ...Array(length - 3).fill(211)];
        const raw = new Uint8Array(77);
        raw.set(new Uint8Array(bytePayloadFrame(38, payload).buffer), 7);
        assert.equal(
          codec.decodeFinalmouseBattery(new DataView(raw.buffer, 7, 63), family),
          soc <= 100 ? soc : undefined
        );
      }
    for (const length of [0, 1, 2, 61, 255]) {
      const reply = bytePayloadFrame(38, [73, 0, 0]);
      reply.setUint8(2, length);
      reply.setUint8(0, (length + 2) & 255);
      assert.throws(() => codec.decodeFinalmouseBattery(reply, family));
    }
    for (const [offset, value] of [
      [0, 4],
      [1, 0xa7]
    ]) {
      const reply = bytePayloadFrame(38, [73, 0, 0]);
      reply.setUint8(offset, value);
      assert.throws(() => codec.decodeFinalmouseBattery(reply, family));
    }
    for (const length of [0, 62, 64])
      assert.throws(() => codec.decodeFinalmouseBattery(new DataView(new ArrayBuffer(length)), family));
  }
  assert.throws(() => codec.encodeFinalmouseWrite('battery-status', 73));
});

test('all five battery publications append one exact GET after settings, including no-op and successful writes', async () => {
  for (const pid of [0x0100, 0x0300, 0x0301, 0x0310, 0x0311]) {
    const d = new Device();
    d.productId = pid;
    d.collections = [channel(pid === 0x0100 ? 'ulx' : 'slx')];
    d.battery = 73;
    const s = sessionFor(d);
    try {
      const commands = snapshotCommands(pid === 0x0100 ? 'ulx' : 'slx', pid < 0x0310);
      const reportId = pid === 0x0100 ? 4 : 1;
      assert.equal((await s.connect()).telemetry.batteryPercent, 73);
      const expectedRead = command => ({ reportId, data: [2, command, 0, ...Array(60).fill(0)] });
      assert.deepEqual(d.sends, [...commands, 0xa6].map(expectedRead));
      d.sends = [];
      d.battery = 0;
      assert.equal((await s.read()).telemetry.batteryPercent, 0);
      assert.deepEqual(d.sends, [...commands, 0xa6].map(expectedRead));
      d.sends = [];
      d.battery = 100;
      assert.equal((await s.setDpi(1600, { confirm: true })).state.telemetry.batteryPercent, 100);
      assert.deepEqual(d.sends, [...commands, 0xa6].map(expectedRead));
      d.sends = [];
      d.battery = 42;
      const state = (await s.setDpi(1200, { confirm: true })).state;
      assert.equal(state.dpi.current, 1200);
      assert.equal(state.pollingRate.current, 4000);
      assert.equal(state.telemetry.batteryPercent, 42);
      assert.equal(state.hardwareVerified, false);
      assert.equal(state.identityVerified, false);
      assert.deepEqual(d.sends, [
        ...commands.map(expectedRead),
        { reportId, data: [4, 0x90, 2, 0xb0, 4, ...Array(58).fill(0)] },
        expectedRead(pid === 0x0100 ? 0x83 : 0x90),
        ...commands.map(expectedRead),
        expectedRead(0xa6)
      ]);
    } finally {
      await s.disconnect();
    }
  }
});

test('battery stays optional after success, clears stale telemetry and retries on later publication', async () => {
  for (const unavailable of [
    'missing',
    'malformed',
    'unknown101',
    'unknown255',
    'echo',
    'wrong-report',
    'wrong-command',
    'wrong-device'
  ]) {
    const d = new Device();
    d.battery = 73;
    const s = sessionFor(d, { timeoutMs: 60 });
    try {
      assert.equal((await s.connect()).telemetry.batteryPercent, 73);
      d.onSend = (reportId, data) => {
        if (data[1] !== 0xa6) return d.respond(data);
        if (unavailable === 'malformed') d.emit(2, bytePayloadFrame(38, [73]));
        else if (unavailable.startsWith('unknown'))
          d.emit(2, bytePayloadFrame(38, [Number(unavailable.slice(7)), 0, 0]));
        else if (unavailable === 'echo') d.emit(2, new DataView(Uint8Array.from(data).buffer));
        else if (unavailable === 'wrong-report') d.emit(5, bytePayloadFrame(38, [73, 0, 0]));
        else if (unavailable === 'wrong-command') d.emit(2, bytePayloadFrame(39, [73, 0, 0]));
        else if (unavailable === 'wrong-device') d.emit(2, bytePayloadFrame(38, [73, 0, 0]), new Device());
      };
      const absent = (await s.setDpi(1200, { confirm: true })).state;
      assert.equal(absent.dpi.current, 1200);
      assert.equal(Object.hasOwn(absent.telemetry, 'batteryPercent'), false);
      assert.equal(d.sends.filter(send => send.data[2]).length, 1);
      d.onSend = undefined;
      d.battery = 0;
      assert.equal((await s.read()).telemetry.batteryPercent, 0);
      assert.equal(d.sends.filter(send => send.data[1] === 0xa6).length, 3);
    } finally {
      await s.disconnect();
    }
  }
});

test('first missing or malformed battery can recover, and malformed followed by valid settles the current sample', async () => {
  for (const first of ['missing', 'malformed', 'malformed-then-valid']) {
    const d = new Device();
    d.onSend = (_, data) => {
      if (data[1] !== 0xa6) return d.respond(data);
      if (first !== 'missing') d.emit(2, bytePayloadFrame(38, [73, 0]));
      if (first === 'malformed-then-valid') d.emit(2, bytePayloadFrame(38, [73, 255, 255, 13]));
    };
    const s = sessionFor(d, { timeoutMs: 60 });
    try {
      const initial = await s.connect();
      assert.equal(initial.telemetry.batteryPercent, first === 'malformed-then-valid' ? 73 : undefined);
      d.onSend = undefined;
      d.battery = 100;
      assert.equal((await s.read()).telemetry.batteryPercent, 100);
      assert.equal(d.sends.filter(send => send.data[1] === 0xa6).length, 2);
    } finally {
      await s.disconnect();
    }
  }
});

test('failed settings reads, stale preflight and failed verification never query battery', async () => {
  for (const phase of ['connect', 'preflight', 'verification']) {
    const d = new Device();
    const s = sessionFor(d, { timeoutMs: 60 });
    try {
      if (phase !== 'connect') await s.connect();
      d.sends = [];
      if (phase === 'preflight') d.dpi = 800;
      else
        d.onSend = (_, data) => {
          if (phase === 'connect' || (data[2] === 0 && d.sends.some(send => send.data[2]))) return;
          d.respond(data);
        };
      await assert.rejects(phase === 'connect' ? s.connect() : s.setDpi(1200, { confirm: true }));
      assert.equal(
        d.sends.some(send => send.data[1] === 0xa6),
        false
      );
    } finally {
      await s.disconnect();
    }
  }
});

test('battery rejection and hanging send remain terminal despite early valid or unknown reply', async () => {
  for (const phase of ['connect', 'postwrite'])
    for (const fault of ['reject', 'hang'])
      for (const soc of [73, 255]) {
        const d = new Device();
        const s = sessionFor(d, { timeoutMs: 60 });
        if (phase === 'postwrite') await s.connect();
        let changes = 0;
        s.addEventListener('statechange', () => changes++);
        d.onSend = (_, data) => {
          if (data[1] !== 0xa6) return d.respond(data);
          d.emit(2, bytePayloadFrame(38, [soc, 0, 0]));
          return fault === 'reject'
            ? Promise.reject(Error('battery transport rejected'))
            : new Promise(() => {});
        };
        const work = phase === 'connect' ? s.connect() : s.setDpi(1200, { confirm: true });
        const queued = s.read();
        try {
          const results = await Promise.allSettled([work, queued]);
          assert.equal(results[0].status, 'rejected');
          assert.equal(results[1].status, 'rejected');
          assert.match(results[0].reason.message, /rejected|timed out/);
          assert.equal(results[0].reason.mayHaveChanged === true, phase === 'postwrite');
          assert.equal(changes, 0);
          assert.equal(d.sends.filter(send => send.data[1] === 0xa6).length, phase === 'postwrite' ? 2 : 1);
          const count = d.sends.length;
          d.emit(2, bytePayloadFrame(38, [42, 0, 0]));
          await assert.rejects(s.read());
          assert.equal(d.sends.length, count);
          assert.equal(changes, 0);
        } finally {
          await s.disconnect();
        }
      }
});

test('battery cancellation, disconnect and identity loss retire queued publications and late replies', async () => {
  for (const phase of ['connect', 'postwrite'])
    for (const fault of ['cancel', 'unplug', 'disconnect', 'identity']) {
      const d = new Device();
      const hidApi = new EventTarget();
      hidApi.getDevices = async () => [d];
      const s = sessionFor(d, { timeoutMs: 100, hidApi });
      if (phase === 'postwrite') await s.connect();
      let sampled;
      const waiting = new Promise(resolve => {
        sampled = resolve;
      });
      d.onSend = (_, data) => {
        if (data[1] !== 0xa6) return d.respond(data);
        sampled();
      };
      let changes = 0;
      s.addEventListener('statechange', () => changes++);
      const work = phase === 'connect' ? s.connect() : s.setDpi(1200, { confirm: true });
      const queued = s.read();
      const resultsPromise = Promise.allSettled([work, queued]);
      await waiting;
      if (fault === 'cancel') s.cancel();
      else if (fault === 'unplug')
        hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device: d }));
      else if (fault === 'disconnect') await s.disconnect();
      else {
        d.productId = 0x0310;
        d.emit(2, bytePayloadFrame(38, [73, 0, 0]));
      }
      try {
        const results = await resultsPromise;
        assert.ok(results.every(result => result.status === 'rejected'));
        assert.equal(results[0].reason.mayHaveChanged === true, phase === 'postwrite');
        assert.equal(changes, 0);
        const count = d.sends.length;
        d.emit(2, bytePayloadFrame(38, [42, 0, 0]));
        await assert.rejects(s.read());
        assert.equal(d.sends.length, count);
        assert.equal(d.sends.filter(send => send.data[1] === 0xa6).length, phase === 'postwrite' ? 2 : 1);
      } finally {
        await s.disconnect();
      }
    }
});

test('coherent unknown battery resolves before the optional timeout', async () => {
  for (const soc of [101, 255]) {
    const d = new Device();
    const s = sessionFor(d, { timeoutMs: 200 });
    let watchdog;
    d.onSend = (_, data) => {
      if (data[1] !== 0xa6) return d.respond(data);
      watchdog = setTimeout(() => s.cancel(), 50);
      d.emit(2, bytePayloadFrame(38, [soc, 255, 0]));
    };
    try {
      const state = await s.connect();
      assert.equal(Object.hasOwn(state.telemetry, 'batteryPercent'), false);
    } finally {
      clearTimeout(watchdog);
      await s.disconnect();
    }
  }
});

test('an early battery value waits for send completion and rechecks identity before publication', async () => {
  const d = new Device();
  const s = sessionFor(d);
  let release;
  let sampled;
  const waiting = new Promise(resolve => {
    sampled = resolve;
  });
  d.onSend = (_, data) => {
    if (data[1] !== 0xa6) return d.respond(data);
    d.emit(2, bytePayloadFrame(38, [73, 0, 0]));
    sampled();
    return new Promise(resolve => {
      release = resolve;
    });
  };
  let changes = 0;
  s.addEventListener('statechange', () => changes++);
  const work = s.connect();
  const queued = s.read();
  const resultsPromise = Promise.allSettled([work, queued]);
  await waiting;
  await tick();
  assert.equal(changes, 0);
  const count = d.sends.length;
  d.productId = 0x0310;
  release();
  try {
    const results = await resultsPromise;
    assert.ok(results.every(result => result.status === 'rejected'));
    assert.equal(results[0].reason.code, 'identity-changed');
    assert.equal(d.sends.length, count);
    assert.equal(changes, 0);
  } finally {
    await s.disconnect();
  }
});
