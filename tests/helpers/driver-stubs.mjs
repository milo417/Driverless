// One descriptor-matched stub device per registered mouse driver (MOUSE_DRIVERS
// in lib/protocols/registry.ts), for tests that need a connected session of
// every family without real hardware.
//
// A stub answers the reads its family's connect() makes and accepts writes.
// Where tests/helpers already has a fixture device for the family, the stub is
// that fixture. Otherwise it is a condensed copy of the fixture device in the
// family's own test file (named above each class): same descriptor, same reply
// bytes, without the assertions that test needed. Writes a condensed stub
// receives are not applied, so a write's readback does not confirm it.
//
// STUBS[driverId](load) returns {device, options}. `load` is the test's
// vite.ssrLoadModule, for the one fixture that needs a candidate table.
//
// Adding a driver:
// 1. Add STUBS[driver.id], keyed by the id in MOUSE_DRIVERS (registry.ts).
// 2. The device must resolve to that driver: its ids and descriptor are what the registry matches.
// 3. Make its connected state offer every setter the family supports, or list the setter in
//    UNOFFERED (tests/hid-core-gate-registry.test.mjs) with the reason it cannot be offered.
// 4. Add the family's write-frame rule to tests/helpers/write-frames.mjs.
// 5. For a new family, list its test files in FAMILY_FILES (tests/hid-core-write-phases.test.mjs):
//    with the gate test, they must send a write frame through every this.sending( call of its session.

import { readFile } from 'node:fs/promises';
import { AulaMemoryDevice } from './aula-memory-device.mjs';
import { classicDeviceFixture } from './compx-classic-device.mjs';
import { DarmosharkBatchDevice } from './darmoshark-batch-device.mjs';
import { EndgameProfileMemoryDevice } from './endgame-profile-memory-device.mjs';
import { FinalmouseSnapshotDevice } from './finalmouse-snapshot-device.mjs';
import { GloriousProfileDevice } from './glorious-profile-device.mjs';
import { NapeBindingsDevice } from './nape-bindings-device.mjs';
import { PwnageMemoryDevice } from './pwnage-memory-device.mjs';
import { RoccatSettingsDevice } from './roccat-settings-device.mjs';
import { ScyroxSettingsDevice } from './scyrox-settings-device.mjs';
import { AeroxDevice } from './steelseries-aerox-device.mjs';

// ----- shared shapes -----

const report = (reportId, reportCount) => ({ reportId, items: [{ reportSize: 8, reportCount }] });

function collection({ usagePage, usage, input = [], output = [], feature = [] }) {
  return {
    usagePage,
    usage,
    inputReports: input,
    outputReports: output,
    featureReports: feature,
    children: []
  };
}

/** The bytes as a DataView into a larger buffer, as a browser can deliver them. */
function viewOf(bytes) {
  const backing = new Uint8Array(bytes.length + 8);
  backing.set(bytes, 4);
  return new DataView(backing.buffer, 4, bytes.length);
}

const put16le = (bytes, offset, value) => {
  bytes[offset] = value & 255;
  bytes[offset + 1] = value >>> 8;
};

/** A device that opens and closes; each stub adds the report methods its family uses. */
class StubDevice extends EventTarget {
  opened = false;
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  /** Delivers one input report, as navigator.hid does. */
  emit(reportId, bytes) {
    this.dispatchEvent(
      Object.assign(new Event('inputreport'), { device: this, reportId, data: viewOf(bytes) })
    );
  }
}

/** The 16-byte frame checksum shared by the EEPROM16, Pulsar cMouse and G-Wolves HTX protocols: report id 8 plus all bytes is 0x55. */
function finishEepromFrame(frame) {
  frame[15] = (0x55 - 8 - frame.slice(0, 15).reduce((sum, byte) => sum + byte, 0)) & 255;
  return frame;
}

/** hid-scyrox-macro-idempotence.test.mjs seeded(): key 4 down/up in macro slot 4, bound to button 4. */
function scyroxWithMacro() {
  const device = new ScyroxSettingsDevice();
  const raw = new Uint8Array(384).fill(0xa7),
    data = [2, 0x81, 4, 0, 0, 10, 0x41, 4, 0, 0, 20];
  raw[0] = 1;
  raw[1] = 77;
  raw.set([...data, (85 - data.reduce((sum, value) => sum + value, 0)) & 255], 31);
  device.memory.set(raw, 768 + 3 * 384);
  device.memory.set([6, 3, 2, 74], 108);
  return device;
}

// ----- condensed stubs -----

/** tests/hid-valkyrie.test.mjs, class Device: VK M5, profile 2, stage 2 active. */
class ValkyrieStub extends StubDevice {
  vendorId = 0x374a;
  productId = 0xa321;
  productName = 'Stub Valkyrie VK M5';
  collections = [collection({ usagePage: 0xffff, usage: 2, feature: [report(0, 64)] })];
  command = new Uint8Array(64);
  dpi = ValkyrieStub.dpiTable();
  static dpiTable() {
    const bytes = new Uint8Array(64),
      view = new DataView(bytes.buffer);
    bytes.set([0x90, 0xa5, 1, 0xc7, 0x18, 0x2b, 0x3c, 0x4d]);
    const xs = [400, 800, 1600, 0, 3200, 6400, 0, 0],
      ys = [400, 800, 1200, 0, 3200, 6400, 0, 0];
    for (let i = 0; i < 8; i++) {
      view.setUint16(8 + i * 2, xs[i], true);
      view.setUint16(24 + i * 2, ys[i], true);
      bytes.set([i + 1, 0x55 + i, 0x90 + i], 40 + i * 3);
    }
    return bytes;
  }
  async sendFeatureReport(id, data) {
    this.command = Uint8Array.from(data);
  }
  async receiveFeatureReport() {
    const command = this.command[0];
    let reply = new Uint8Array(64);
    reply[0] = command;
    if (command === 0x8f) {
      new DataView(reply.buffer).setUint32(1, 2914, true);
      put16le(reply, 5, 0x1709);
    } else if (command === 0x82) reply[1] = 2;
    else if (command === 0x90) reply = this.dpi.slice();
    else if (command === 0x88) reply[1] = 1;
    else if (command === 0x91) reply[1] = 1;
    else if (command === 0x94) reply[1] = 1;
    return viewOf(reply);
  }
}

/** tests/hid-incott-session.test.mjs, class Device: wired G-series, six stages, profile 0. */
class IncottStub extends StubDevice {
  vendorId = 0x093a;
  productId = 0x622c;
  productName = 'Stub Incott';
  collections = [collection({ usagePage: 0xff05, usage: 1, feature: [report(9, 8)] })];
  identity = Uint8Array.of(0x8f, 1, 2, 2, 0xf0, 0xf0, 0, 0);
  stages = Array.from({ length: 6 }, (_, i) => ({
    x: Uint8Array.of(0x82, i, 7 * (i + 1), 0, 17 + i, 31 + i, 47 + i, 1),
    y: Uint8Array.of(0x82, i, 7 * (i + 1) + 1, 0, 17 + i, 31 + i, 47 + i, 2)
  }));
  pending;
  latched = new Uint8Array(8);
  async sendFeatureReport(id, data) {
    this.pending = Uint8Array.from(data);
  }
  /** A read with no command pending returns the last reply again (the drain before each command). */
  async receiveFeatureReport() {
    const command = this.pending;
    this.pending = undefined;
    if (!command || command[0] < 0x80) return viewOf(this.latched);
    if (command[0] === 0x8f) this.latched = this.identity.slice();
    else if (command[0] === 0x86) this.latched = Uint8Array.of(0x86, 9, 0, 0, 0, 0, 0, 0);
    else if (command[0] === 0x81) this.latched = Uint8Array.of(0x81, 0, 0, 0, 0, 0, 0, 0);
    else if (command[0] === 0x83) this.latched = Uint8Array.of(0x83, 6, 0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5);
    else if (command[0] === 0x82)
      this.latched = this.stages[command[1]][command[2] === 1 ? 'x' : 'y'].slice();
    return viewOf(this.latched);
  }
}

/**
 * tests/hid-koone.test.mjs, macroReceiver(): the KO-ONE receiver with the
 * captured baseline, every extended read answered, and macro slot 1 holding
 * key 4 down, 50 ms, key 4 up.
 */
class KooneStub extends StubDevice {
  vendorId = 0x373e;
  productId = 0x006b;
  productName = 'Stub KO-ONE receiver';
  collections = [collection({ usagePage: 65535, usage: 0, feature: [report(0, 64)] })];
  last = new Uint8Array(64);
  macros = { 1: [2, 4, 32, 50, 3, 4], 2: [], 3: [] };
  constructor(captures) {
    super();
    this.values = captures;
  }
  async sendFeatureReport(id, data) {
    this.last = Uint8Array.from(data);
  }
  async receiveFeatureReport() {
    const q = this.last,
      key = `${q[4]}:${q[5]}`;
    if (q[5] < 128) return viewOf(Uint8Array.from([0xa1, ...q.slice(1)]));
    const reply = new Uint8Array(64);
    if (q[4] === 4) return viewOf(this.macroReply(q));
    if (key === '3:128') {
      reply.set([0xa1, 0, 2, 15, 3, 128]);
      reply.set(q[6] === 1 ? this.values.buttons[q[7]] : [q[6], q[7], 0, 1, 1, q[7], ...Array(9).fill(0)], 6);
      return viewOf(reply);
    }
    const name = KooneStub.READS[key];
    const payload = name && this.values[name];
    if (!payload) {
      reply.set([0xa2, 0, 2, q[3], q[4], q[5]]);
      return viewOf(reply);
    }
    reply.set([0xa1, 0, 2, payload.length, q[4], q[5], ...payload]);
    return viewOf(reply);
  }
  /** Command 129 returns a slot's length, command 131 a chunk of its bytes. */
  macroReply(q) {
    const reply = new Uint8Array(64),
      slot = q[6] * 256 + q[7],
      bytes = this.macros[slot] ?? [];
    const offset = q.slice(8, 12).reduce((value, byte) => value * 256 + byte, 0);
    reply.set([0xa1, 0, 2, q[3], 4, q[5]]);
    if (q[5] === 129) reply.set([0, slot, 0, 0, bytes.length >> 8, bytes.length & 255], 6);
    else reply.set([...q.slice(6, 13), ...bytes.slice(offset, offset + q[12])], 6);
    return reply;
  }
  static READS = {
    '1:143': 'sensor',
    '0:129': 'firmware',
    '0:133': 'profile',
    '1:129': 'table',
    '1:130': 'stage',
    '1:128': 'rate',
    '0:131': 'battery',
    '0:136': 'debounce',
    '1:136': 'lod',
    '1:137': 'motionSync',
    '1:132': 'angleSnap',
    '1:148': 'angleTune',
    '0:135': 'sleep',
    '2:129': 'dpiColors',
    '1:138': 'ripple',
    '1:147': 'competitive',
    '0:153': 'wheel'
  };
}

async function kooneCaptures() {
  const artifact = name =>
    readFile(new URL(`../../research/artifacts/${name}`, import.meta.url), 'utf8').then(JSON.parse);
  const live = await artifact('koone-live-write-verified-20260908.json');
  const extended = await artifact('koone-wired-extended-verified-20260908.json');
  const buttons = await artifact('koone-wired-buttons-verified-20260908.json');
  // The same defaults as hid-koone.test.mjs basicDefaults, for reads no capture has.
  const defaults = {
    sensor: [0],
    ripple: [1, 0],
    competitive: [1, 0],
    wheel: [1, 0, 0, 100],
    dpiColors: [1, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0, 255, 0, 255, 0, 255, 255]
  };
  return { ...defaults, ...extended.baseline, ...live.baseline, buttons: buttons.baseline.buttons };
}

const be16 = value => [value >> 8, value & 255];

/**
 * tests/hid-runtime.test.mjs, class ExtendedMouseMock: extended DPI (0x2202)
 * at index 21 with independent Y and lift-off levels 1-3, report rate (0x8060)
 * at index 13. X 800 (100-44000 by 50), Y 1200 (300-3000 by 150), LOD 2.
 */
class HidppStub extends StubDevice {
  vendorId = 0x046d;
  productId = 0xc09b;
  productName = 'Stub extended DPI mouse';
  collections = [
    collection({ usagePage: 0xff00, usage: 2, input: [report(0x11, 19)], output: [report(0x11, 19)] })
  ];
  async sendReport(id, data) {
    const p = Array.from(data),
      feature = p[1],
      command = p[2] & 0xf0;
    const reply = parameters =>
      this.emit(
        0x11,
        Uint8Array.from([...p.slice(0, 3), ...parameters, ...Array(16 - parameters.length).fill(0)])
      );
    if (feature === 0 && command === 0x10) return reply([4, 2, p[5]]);
    if (feature === 0 && command === 0) {
      if (p[3] === 0x22 && p[4] === 2) return reply([21, 0, 0]);
      if (p[3] === 0x80 && p[4] === 0x60) return reply([13, 0, 0]);
      return reply([0, 0, 0]);
    }
    if (feature === 21) return reply(HidppStub.extendedDpi(command, p));
    if (feature === 13 && command === 0) return reply([0x8b]);
    if (feature === 13 && command === 0x10) return reply([1]);
    if (feature === 13 && command === 0x20) return reply([p[3]]);
  }
  static extendedDpi(command, p) {
    const ranges = [
      [100, 0xe032, 44000, 0],
      [300, 0xe096, 3000, 0]
    ];
    if (command === 0) return [1];
    if (command === 0x10) return [0, 3, 3];
    if (command === 0x20)
      return [0, p[4], p[5], ...ranges[p[4]].flatMap(be16).slice(p[5] * 13, p[5] * 13 + 13)];
    if (command === 0x40) return [0, 1, 2, 3];
    if (command === 0x50) return [0, ...be16(800), ...be16(400), ...be16(1200), ...be16(600), 2];
    return [0];
  }
}

/** tests/hid-razer.test.mjs, class Mouse: Viper V4 Pro with two stages and 8 kHz. */
class RazerStub extends StubDevice {
  vendorId = 0x1532;
  productId = 0x00e5;
  productName = 'Stub Viper V4 Pro';
  collections = [
    collection({
      usagePage: 12,
      usage: 1,
      feature: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90, usages: [0xff000002] }] }]
    })
  ];
  last = new Uint8Array(90);
  async sendFeatureReport(id, data) {
    this.last = Uint8Array.from(data);
  }
  async receiveFeatureReport() {
    const q = this.last;
    const payload = RazerStub.PAYLOADS[`${q[6]}:${q[7]}`] ?? q.slice(8, 8 + q[5]);
    const frame = q.slice();
    frame[0] = 2;
    frame.fill(0, 8, 88);
    frame.set(payload, 8);
    frame[88] = frame.subarray(2, 88).reduce((checksum, byte) => checksum ^ byte, 0);
    return new DataView(frame.buffer);
  }
  static dpiTable() {
    const bytes = new Uint8Array(80),
      view = new DataView(bytes.buffer);
    bytes.set([1, 2, 2]);
    [
      [400, 800],
      [50000, 12345]
    ].forEach(([x, y], i) => {
      bytes[3 + i * 7] = i + 1;
      view.setUint16(4 + i * 7, x);
      view.setUint16(6 + i * 7, y);
    });
    return bytes;
  }
  static PAYLOADS = {
    '0:135': [0, 0, 18, 9],
    '11:148': [1, 0, 0],
    '11:131': [0, 4, 1],
    '11:139': [0, 4, 1, 1],
    '11:133': [0, 4, 9, 8, 7, 6, 5, 4, 3, 2],
    '7:131': [300 >> 8, 300 & 255],
    '7:129': [77],
    '4:134': RazerStub.dpiTable(),
    '0:192': [1, 8],
    '7:128': [0, 128],
    '7:132': [0, 1]
  };
}

/** tests/hid-pulsar.test.mjs, class Receiver: eS Xlite receiver with a paired 0x9604 mouse. */
class PulsarVStub extends StubDevice {
  vendorId = 0x3710;
  productId = 0x5602;
  productName = 'Stub Pulsar eS Xlite';
  collections = [collection({ usagePage: 0xff05, usage: 1, feature: [report(14, 63)] })];
  last = new Uint8Array(63);
  async sendFeatureReport(id, data) {
    this.last = Uint8Array.from(data);
  }
  async receiveFeatureReport() {
    const q = this.last;
    const payloads = {
      10: [0x04, 0x96],
      15: [1],
      20: [1],
      1: [0x12, 0x02],
      2: [2, 2],
      3: [
        [1, 255, 0, 0],
        [2, 0, 255, 0]
      ][q[4] - 1],
      4: [
        [1, 1, 144, 1, 144, 1],
        [2, 0, 64, 6, 32, 3]
      ][q[4] - 1],
      7: [4],
      8: [1, 0],
      9: [2],
      28: [0],
      24: [0, 0],
      11: [17],
      16: [0]
    };
    const data = q[2] === 2 ? [] : payloads[q[1]];
    const reply = new Uint8Array(63);
    reply.set([0xa5, q[1], data ? 0 : 4, data?.length ?? 0, ...(data ?? [])]);
    return new DataView(reply.buffer);
  }
}

/** tests/hid-pulsar-cmouse.test.mjs, class Mouse: 3506 with the Pulsar X1 sensor layout. */
class PulsarCStub extends StubDevice {
  vendorId = 0x3710;
  productId = 0x3506;
  productName = 'Stub Pulsar mouse';
  collections = [
    collection({ usagePage: 0xff02, usage: 2, input: [report(8, 16)], output: [report(8, 16)] })
  ];
  memory = new Uint8Array(7000);
  constructor() {
    super();
    const record = data => [...data, (0x55 - data.reduce((a, b) => a + b, 0)) & 255];
    this.memory.set([1, 84, 3, 82, 1, 84, 0xaa, 0xbb, 0xcc, 0xdd, 1, 84]);
    const rows = [
      [39, 39, 0],
      [79, 159, 0],
      [159, 159, 0]
    ];
    for (let index = 0; index < 8; index++) {
      this.memory.set(record(rows[index % 3]), 12 + index * 4);
      this.memory.set(record([index * 20, 10, 50]), 44 + index * 4);
      this.memory.set(record(index === 1 ? [31, 3, 63, 6, 0] : [143, 1, 143, 1, 0]), 6912 + index * 6);
    }
    this.memory.set([5, 80, 0, 85, 6, 79, 0, 85, 0, 85], 169);
  }
  async sendReport(id, data) {
    const q = Uint8Array.from(data),
      reply = new Uint8Array(16),
      address = (q[2] << 8) + q[3];
    reply.set([q[0], 0, q[2], q[3], q[0] === 8 ? q[4] : 0]);
    if (q[0] === 1) reply.set([0, 0, 0, 0, 87, 1, 3, 0], 5);
    else if (q[0] === 3) reply.set([1, 1, 2, 3, 0], 5);
    else if (q[0] === 14) reply[5] = 0;
    else if (q[0] === 8) reply.set(this.memory.slice(address, address + q[4]), 5);
    else if (q[0] === 7) {
      reply[3] = 0;
      reply[4] = 0;
    }
    this.emit(8, finishEepromFrame(reply));
  }
}

/**
 * tests/hid-mchose.test.mjs, class Device: receiver 3837:100b with mouse 4021
 * online, the button records of buttonDevice() and the 1 degree angle of
 * hid-mchose-advanced.test.mjs. Frames are inverted on the wire.
 */
class MchoseStub extends StubDevice {
  vendorId = 0x3837;
  productId = 0x100b;
  productName = 'Stub MCHOSE receiver';
  collections = [collection({ usagePage: 0xff01, usage: 1, feature: [report(0x11, 64), report(0x12, 64)] })];
  command = 0;
  raw = MchoseStub.settings();
  static settings() {
    const bytes = Uint8Array.from({ length: 63 }, (_, index) => (index * 13 + 31) & 255),
      view = new DataView(bytes.buffer);
    bytes[0] = 2;
    bytes[1] = 0x31;
    bytes[2] = 0x22;
    bytes[16] = 4;
    bytes[17] = 0xd4;
    bytes[18] = 9;
    bytes[19] = 17;
    bytes[49] = 1;
    [400, 800, 1600, 3200, 6400, 42000].forEach((value, index) => view.setUint16(4 + index * 2, value, true));
    [450, 850, 1650, 3250, 6450, 41950].forEach((value, index) =>
      view.setUint16(51 + index * 2, value, true)
    );
    // Default left/middle/right/DPI, keyboard F9/F10 on forward/back.
    bytes.set(
      [0, 0, 0, 0, 0x10, 0, 0, 0, 0x20, 0, 0, 0, 0x32, 0, 0x42, 0, 0x42, 0, 0x43, 0, 0x50, 0, 0, 0],
      20
    );
    return bytes;
  }
  async sendFeatureReport(id, frame) {
    this.command = frame[0] ^ 255;
  }
  async receiveFeatureReport(id) {
    let body = this.raw;
    if (this.command === 0x06) {
      body = new Uint8Array(11);
      put16le(body, 0, 0x3837);
      put16le(body, 2, 0x4021);
      new DataView(body.buffer).setUint32(4, 0xdeadc0de, true);
      body[8] = (1 << 5) | (1 << 4);
      body[9] = 83;
      body[10] = 1;
    }
    const response = new Uint8Array(65).fill(0xad);
    response[0] = id;
    response[1] = this.command ^ 255;
    body.forEach((value, index) => {
      response[2 + index] = value ^ 255;
    });
    return viewOf(response);
  }
}

/** tests/hid-corsair.test.mjs, class Device: NIGHTSWORD with four enabled stages. */
class CorsairStub extends StubDevice {
  vendorId = 0x1b1c;
  productId = 0x1b5c;
  productName = 'Stub NIGHTSWORD';
  collections = [collection({ usagePage: 0xffc2, usage: 4, feature: [report(0, 64)] })];
  last = new Uint8Array(64);
  stages = [
    [400, 400, 1, 2, 3],
    [800, 800, 230, 12, 38],
    [2400, 2600, 61, 78, 99],
    [5700, 5700, 0, 40, 240],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0]
  ];
  async sendFeatureReport(id, data) {
    this.last = Uint8Array.from(data);
  }
  async receiveFeatureReport() {
    const q = this.last,
      p = new Uint8Array(64),
      view = new DataView(p.buffer);
    p.set(q.slice(0, 4));
    if (q[1] === 1) {
      view.setUint16(8, 0x341, true);
      view.setUint16(10, 0x308, true);
      view.setUint16(12, this.vendorId, true);
      view.setUint16(14, this.productId, true);
      p[16] = 1;
    } else if (q[2] === 5) p[4] = 15;
    else if (q[2] === 3) p[4] = 3;
    else if (q[2] === 4) p[4] = 0;
    else {
      const slot = q[2] === 2 ? 1 : q[2] & 15,
        [x, y, r, g, b] = this.stages[slot];
      p[4] = q[2] === 2 ? slot : 0;
      view.setUint16(5, x);
      view.setUint16(7, y);
      p.set([r, g, b], 9);
    }
    return viewOf(p);
  }
}

/** tests/hid-rapoo.test.mjs, class Device: VT0 wired, eight profiles of three stages. */
class RapooStub extends StubDevice {
  vendorId = 0x24ae;
  productId = 0x4610;
  productName = 'Stub Rapoo VT0';
  collections = [
    collection({ usagePage: 0xff00, usage: 0x0e, output: [report(6, 32)], feature: [report(8, 32)] })
  ];
  memory = new Uint8Array(0x10000);
  pending = new Uint8Array(32);
  constructor() {
    super();
    const view = new DataView(this.memory.buffer);
    this.memory.set([2, 2, 0, 0], 0x010c);
    for (let profile = 0; profile < 8; profile++) {
      const base = 0x600 + profile * 0x400;
      this.memory.fill(0x55, base + 640, base + 665);
      this.memory[base + 640] = 1;
      this.memory[base + 662] = 2;
      this.memory[base + 663] = 0xa7;
      this.memory[base + 664] = 1;
      [400, 800, 1600, 0, 0, 0, 0].forEach((dpi, index) => view.setUint16(base + 648 + index * 2, dpi, true));
      [400, 1600, 1600, 0, 0, 0, 0].forEach((dpi, index) =>
        view.setUint16(base + 712 + index * 2, dpi, true)
      );
    }
  }
  async sendReport(id, data) {
    this.pending = Uint8Array.from(data);
  }
  async receiveFeatureReport() {
    const q = this.pending,
      address = q[3] + q[4] * 256;
    if (q[1] === 0xa5) return viewOf(Uint8Array.of(1));
    return viewOf(Uint8Array.of(1, 0xe1, 0xe2, 0xe3, ...this.memory.slice(address, address + q[2])));
  }
}

/** tests/hid-asus.test.mjs, class Device: ROG Gladius II Origin (two stages, stage selection). */
class AsusStub extends StubDevice {
  vendorId = 0x0b05;
  productId = 0x1877;
  productName = 'Stub ASUS Gladius II Origin';
  collections = [
    collection({ usagePage: 0xff01, usage: 1, input: [report(0, 64)], output: [report(0, 64)] })
  ];
  settings = new Uint8Array(64);
  constructor() {
    super();
    this.settings.set([0x12, 4, 0, 0, 3, 0, 7, 0, 3, 0, 2, 0, 1]);
    for (let i = 20; i < 64; i++) this.settings[i] = (i * 17 + 31) & 255;
  }
  profileReply() {
    const p = new Uint8Array(64);
    p.set([0x12, 0, 0, 0, 7, 0, 1]);
    p[10] = 1;
    p[11] = 2;
    p.set([9, 4, 2], 13);
    return p;
  }
  async sendReport(id, data) {
    const q = Uint8Array.from(data);
    const reply = q[0] !== 0x12 ? q : q[1] === 0 ? this.profileReply() : this.settings.slice();
    this.emit(0, reply);
  }
}

/** tests/hid-ninjutso.test.mjs, class NinjutsoDevice: receiver AE8C with a paired AE11, four stages, one macro. */
class NinjutsoStub extends StubDevice {
  vendorId = 0x1915;
  productId = 0xae8c;
  productName = 'Stub Ninjutso receiver';
  collections = [collection({ usagePage: 0xff00, usage: 1, feature: [report(5, 31), report(4, 73)] })];
  last = { id: 5, data: new Uint8Array(31) };
  async sendFeatureReport(id, data) {
    this.last = { id, data: Uint8Array.from(data) };
  }
  async receiveFeatureReport(id) {
    const q = this.last.data;
    if (id === 4 && q[0] === 16) {
      const raw = new Uint8Array(74);
      raw[0] = 4;
      raw.set(q.slice(0, 8), 1);
      raw.set(q[5] === 0 ? NinjutsoStub.MACRO : [0], 9);
      return viewOf(raw);
    }
    if (id === 4) return viewOf(NinjutsoStub.config());
    const raw = new Uint8Array(32);
    raw[0] = 5;
    raw[1] = q[0];
    raw.set({ 9: [5, 1, 1, 0xae], 13: [0], 21: [83, 0, 0, 1], 40: [0x11, 0xae] }[q[0]] ?? [], 9);
    return viewOf(raw);
  }
  /** ninjaBytes() in the test: key 4 after 10 ms, released after 20 ms, stored as macro slot 1 of profile 0. */
  static MACRO = [2, 128, 10, 0, 4, 0, 20, 0, 4];
  /** configFrame() in the test: stages 400/800/1600/3200, stage 3 active, with its checksum. */
  static config() {
    const raw = new Uint8Array(74);
    raw.set([4, 38]);
    raw[16] = 83;
    raw[19] = 1;
    raw[20] = 4;
    raw.set([7, 0, 15, 0, 31, 0, 63, 0], 21);
    raw.set([2, 1, 2, 1, 3, 2], 29);
    const sum = raw.subarray(0, raw.length - 3).reduce((total, byte) => total + byte, 0);
    raw[raw.length - 2] = sum & 255;
    raw[raw.length - 1] = (sum >> 8) & 255;
    return raw;
  }
}

/** tests/hid-eeprom16.test.mjs, class Mouse: VGN F2 Master 3554:fb57 with three stages and putMacro() in slots 1 and 2. */
class Eeprom16Stub extends StubDevice {
  vendorId = 0x3554;
  productId = 0xfb57;
  productName = 'Stub VGN F2 Master';
  collections = [
    collection({ usagePage: 0xff02, usage: 2, input: [report(8, 16)], output: [report(8, 16)] })
  ];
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
    this.memory.set(
      [
        7, 7, 0, 0x47, 15, 15, 0, 0x37, 31, 31, 0, 0x17, 3, 3, 0, 0x4f, 1, 1, 0, 0x53, 2, 2, 0, 0x51, 4, 4, 0,
        0x4d, 5, 5, 0, 0x4b
      ],
      12
    );
    // putMacro(): key 4 down, 100 ms, key 4 up, 1 ms. VGN binds button n to slot n only.
    for (const slot of [1, 2]) this.putMacro(slot);
  }
  putMacro(slot) {
    const at = 768 + (slot - 1) * 384;
    this.memory.fill(255, at, at + 31);
    this.memory.set([2, 77, 49], at);
    this.memory.set([2, 129, 4, 0, 0, 100, 65, 4, 0, 0, 1, 36], at + 31);
  }
  /** Writes (opcode 7) get no reply, as in the test fixture. */
  async sendReport(id, data) {
    const q = Uint8Array.from(data);
    if (q[0] === 7) return;
    const body =
      {
        1: [...q.slice(5, 9), 109, 28, 2, 0],
        3: [1, 0x11, 0x22, 0x33],
        14: [1],
        16: [109, 28, 0, 0, 0, 0, 1, 2, 3, 4],
        8: this.memory.slice(q[2] * 256 + q[3], q[2] * 256 + q[3] + q[4])
      }[q[0]] ?? [];
    const reply = new Uint8Array(16);
    reply.set([q[0], 0, q[2], q[3], body.length, ...body]);
    this.emit(8, finishEepromFrame(reply));
  }
}

/** tests/hid-endgame.test.mjs, class Device: OP1 8k with a 1024-byte configuration block. */
class EndgameStub extends StubDevice {
  vendorId = 0x3367;
  productId = 0x1964;
  productName = 'Stub Endgame OP1 8k';
  collections = [
    collection({ usagePage: 0xff01, usage: 2, feature: [report(0xa0, 1040), report(0xa1, 63)] })
  ];
  bytes = EndgameStub.body();
  static body() {
    const bytes = Uint8Array.from({ length: 1024 }, (_, i) => i % 251),
      view = new DataView(bytes.buffer);
    bytes[5] = 8;
    bytes[9] = 1;
    bytes[12] = 0;
    bytes[14] = 3;
    bytes[111] = 0;
    bytes[113] = 0;
    for (let i = 0; i < 4; i++) {
      bytes[35 + i * 5] = i === 1 ? 1 : 0;
      view.setUint16(36 + i * 5, 400 * (i + 1), true);
      view.setUint16(38 + i * 5, 400 * (i + 1) + (i === 1 ? 50 : 0), true);
    }
    return bytes;
  }
  async sendFeatureReport() {}
  async receiveFeatureReport(id) {
    const data = new Uint8Array(id === 0xa0 ? 1040 : 63);
    data[0] = 1;
    if (id === 0xa0) data.set(this.bytes, 15);
    return new DataView(data.buffer);
  }
}

/** tests/hid-keychron.test.mjs, class Mouse: wired M6 with five stages. */
class KeychronStub extends StubDevice {
  vendorId = 0x3434;
  productId = 0xd060;
  productName = 'Stub Keychron M6';
  collections = [
    collection({
      usagePage: 0xffc1,
      usage: 1,
      input: [report(0xb4, 63), report(0xb6, 20)],
      output: [report(0xb3, 63), report(0xb5, 20)]
    })
  ];
  status = KeychronStub.initial();
  static initial() {
    const b = new Uint8Array(63);
    b[0] = 6;
    b[2] = 0x13;
    b[15] = 0x55;
    b[18] = 10;
    b[19] = 75;
    b.set([0, 1, 2], 43);
    b[49] = 3;
    b[35] = 0x96;
    b[52] = 1;
    [400, 800, 1600, 3200, 5000].forEach((value, index) => put16le(b, 5 + 2 * index, value));
    return b;
  }
  async sendReport(id, data) {
    const b = Uint8Array.from(data);
    if (id === 0xb3 && b[0] === 6) return this.emit(0xb4, this.status.slice());
    if (id === 0xb3) return this.emit(0xb4, Uint8Array.of(0xe4, 0, 0x42, ...Array(60).fill(0)));
    if (b[0] === 3)
      return this.emit(0xb6, Uint8Array.of(3, 1, 0x34, 0x34, 0x60, 0xd0, 1, ...Array(13).fill(0)));
    if (b[0] === 0x0a && b[1] === 2)
      return this.emit(0xb6, Uint8Array.of(0x0a, 0, this.status[18], ...Array(17).fill(0)));
    // Every SET is acknowledged: its command (0xe4 for the sleep SET) and filler.
    const ack = new Uint8Array(20).fill(0x77);
    ack[0] = b[0] === 0x0a ? 0xe4 : b[0];
    if (b[0] === 0x0a) ack[2] = 0x0a;
    this.emit(0xb6, ack);
  }
}

/** tests/hid-gwolves.test.mjs, class Device: HTX Ultra wired, three stages. */
class GwolvesStub extends StubDevice {
  vendorId = 0x33e4;
  productId = 0x5618;
  productName = 'Stub G-Wolves HTX';
  collections = [
    collection({ usagePage: 0xff02, usage: 2, input: [report(8, 16)], output: [report(8, 16)] })
  ];
  bytes = GwolvesStub.profile();
  static profile() {
    const bytes = Uint8Array.from({ length: 44 }, (_, i) => i * 3);
    const scalar = (offset, value) => {
      bytes[offset] = value;
      bytes[offset + 1] = (85 - value) & 255;
    };
    const stage = (index, x, y = x) => {
      const a = x / 50 - 1,
        b = y / 50 - 1,
        flags = ((a >> 8) << 2) | ((b >> 8) << 6);
      bytes.set([a & 255, b & 255, flags, (85 - (a & 255) - (b & 255) - flags) & 255], 12 + index * 4);
    };
    scalar(0, 1);
    scalar(2, 3);
    scalar(4, 0);
    stage(0, 1600);
    stage(1, 800, 850);
    stage(2, 12850, 26000);
    return bytes;
  }
  async sendReport(id, data) {
    const reply = Uint8Array.from(data),
      address = (reply[2] << 8) | reply[3];
    if (reply[0] === 8) reply.set(this.bytes.subarray(address, address + reply[4]), 5);
    this.emit(8, finishEepromFrame(reply));
  }
}

/** tests/hid-gwolves-htm.test.mjs, class Device: legacy HTM, profile 2 active. */
class HtmStub extends StubDevice {
  vendorId = 0x33e4;
  productId = 0x6101;
  productName = 'Stub legacy HTM';
  collections = [
    collection({ usagePage: 0xff00, usage: 1, feature: [report(5, 5)] }),
    collection({ usagePage: 0xff00, usage: 1, feature: [report(6, 519)] })
  ];
  payload = HtmStub.profile();
  static profile() {
    const bytes = Uint8Array.from({ length: 519 }, (_, i) => (i * 13 + 7) & 255),
      body = bytes.subarray(7, 507);
    body[0] = 100;
    body[1] = 6;
    body[2] = 0x84;
    body[3] = 0x23;
    for (let i = 0; i < 3; i++) {
      body[5 + i] = [0, 7, 119][i];
      body[15 + i] = 0;
      body[25 + i] = [1, 15, 59][i];
      body[35 + i] = 0;
    }
    return bytes;
  }
  async sendFeatureReport() {}
  async receiveFeatureReport(id) {
    return viewOf(id === 5 ? Uint8Array.of(0x99, 2, 0x55, 0xaa, 0xee) : this.payload);
  }
}

/** tests/hid-steelseries.test.mjs, class Device: Rival 3 firmware 0.81, three stages. */
class SteelSeriesStub extends StubDevice {
  vendorId = 0x1038;
  productId = 0x1824;
  productName = 'Stub Rival 3';
  collections = [
    collection({
      usagePage: 0xffc0,
      usage: 1,
      input: [report(0, 32)],
      output: [report(0, 32)],
      feature: [report(0, 514)]
    })
  ];
  slots = [8, 18, 36, 0, 0];
  /** Setters (0x0b table, 0x04 polling, 0x09 save) get no reply, as in the test fixture. */
  async sendReport(id, data) {
    const b = Uint8Array.from(data),
      reply = new Uint8Array(32);
    if (b[0] === 0x10) reply[0] = 81;
    else if (b[0] === 0x1b) reply.set([0x1b, 0, 3, 2, ...this.slots]);
    else if (b[0] === 0x13) reply.set([this.slots[b[2]], 0, 2, 1]);
    else if (b[0] === 0x14) reply[0] = 1;
    else return;
    this.emit(0, reply);
  }
}

/** tests/hid-ksnake.test.mjs, class Mouse: X11 receiver, six stages. */
class KsnakeStub extends StubDevice {
  vendorId = 0xa8a5;
  productId = 0x2255;
  productName = 'USB Receiver';
  collections = [
    collection({ usagePage: 0xff01, usage: 16, input: [report(0, 64)], output: [report(0, 64)] })
  ];
  /** Setters (15 configuration, 9 keys) get no reply, as in the test fixture. */
  async sendReport(id, bytes) {
    const reply = new Uint8Array(64);
    if (bytes[1] === 14) {
      reply.set([0xaa, 0x0e, 0x73, 0x2c, 0x81, 2, 3, 4]);
      reply.set([2, 4, 6, 3, 0x20, 3, 0xb0, 4, 0x40, 6, 0x80, 12, 0x88, 19, 0xe0, 46], 9);
      reply.set([0, 1, 53, 2, 10, 0], 48);
      reply[55] = 0x12;
    } else if (bytes[1] === 8) {
      reply.set([0xaa, 8]);
      reply.set(
        [32, 1, 0, 0, 32, 2, 0, 0, 32, 4, 0, 0, 32, 8, 0, 0, 112, 0, 1, 3, 33, 85, 0, 0, 33, 56, 1, 0],
        8
      );
    } else if (bytes[1] === 3) reply.set([50, 49, 55], 23);
    else if (bytes[1] === 48) reply[8] = 81;
    else return;
    this.emit(0, reply);
  }
}

/** tests/hid-zaunkoenig.test.mjs, class Device: M3K firmware 0.8.0. */
class ZaunkoenigStub extends StubDevice {
  vendorId = 0x0483;
  productId = 0xa462;
  productName = 'Stub Zaunkoenig M3K';
  collections = [collection({ usagePage: 0xff00, usage: 1, feature: [report(2, 48), report(3, 4)] })];
  async sendFeatureReport() {}
  async receiveFeatureReport(id) {
    if (id === 2)
      return viewOf(Uint8Array.from([2, ...new TextEncoder().encode('parawizard new v0.8.0'), 0, 0]));
    const config = new Uint8Array(5);
    config[0] = 3;
    put16le(config, 1, 0xa20f);
    return viewOf(config);
  }
}

// ----- the table -----

export const STUBS = {
  valkyrie: () => ({ device: new ValkyrieStub() }),
  scyrox: () => ({ device: scyroxWithMacro() }),
  darmoshark: () => ({ device: new DarmosharkBatchDevice() }),
  incott: () => ({ device: new IncottStub() }),
  pwnage: () => ({ device: new PwnageMemoryDevice() }),
  aula: () => ({ device: new AulaMemoryDevice() }),
  koone: async () => ({ device: new KooneStub(await kooneCaptures()) }),
  hidpp: () => ({ device: new HidppStub() }),
  compx: async load => {
    const { COMPX_CONFIG_CANDIDATES } = await load('/lib/protocols/compx-candidates.ts');
    const Device = classicDeviceFixture(COMPX_CONFIG_CANDIDATES);
    const device = new Device();
    device.settings.dpiXy = 1; // independent X/Y, so the DPI table is offered
    return { device };
  },
  finalmouse: () => ({ device: new FinalmouseSnapshotDevice() }),
  razer: () => ({ device: new RazerStub() }),
  pulsar: () => ({ device: new PulsarVStub(), options: { commandIntervalMs: 0 } }),
  'pulsar-cmouse': () => ({ device: new PulsarCStub() }),
  mchose: () => ({
    device: new MchoseStub(),
    options: { pollDelayMs: 0, settleAfterWriteMs: 0, sleepSettleMs: 0 }
  }),
  corsair: () => ({ device: new CorsairStub(), options: { settleMs: 0 } }),
  rapoo: () => ({ device: new RapooStub() }),
  asus: () => ({ device: new AsusStub(), options: { settleAfterSaveMs: 0 } }),
  roccat: () => ({ device: new RoccatSettingsDevice(), options: { pollIntervalMs: 0, busyDelayMs: 0 } }),
  ninjutso: () => ({ device: new NinjutsoStub(), options: { commandIntervalMs: 0 } }),
  eeprom16: () => ({ device: new Eeprom16Stub() }),
  endgame: () => ({ device: new EndgameStub() }),
  'endgame-profile': () => ({ device: new EndgameProfileMemoryDevice() }),
  'keychron-m6': () => ({ device: new KeychronStub() }),
  gwolves: () => ({ device: new GwolvesStub() }),
  'gwolves-htm': () => ({ device: new HtmStub() }),
  steelseries: () => ({ device: new SteelSeriesStub() }),
  'steelseries-aerox3': () => ({ device: new AeroxDevice() }),
  'keychron-nape': () => ({ device: new NapeBindingsDevice() }),
  glorious: () => ({ device: new GloriousProfileDevice() }),
  ksnake: () => ({ device: new KsnakeStub(), options: { settleAfterWriteMs: 0 } }),
  zaunkoenig: () => ({ device: new ZaunkoenigStub() })
};
