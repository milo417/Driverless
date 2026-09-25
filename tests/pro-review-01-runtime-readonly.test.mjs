import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite = await createServer({root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  appType: 'custom', optimizeDeps: {noDiscovery: true, include: []},
  server: {middlewareMode: true, hmr: false, ws: false}});
after(() => vite.close());
const {createNinjutsoSession} = await vite.ssrLoadModule('/lib/protocols/ninjutso-session.ts');
const {createMchoseSession} = await vite.ssrLoadModule('/lib/protocols/mchose-session.ts');
const consent = {confirm: true};

// Synthetic fixtures only. Wire layouts are independently pinned by the existing
// hid-ninjutso and hid-mchose suites. No encoder under test constructs replies.
function view(bytes) {
  const storage = new Uint8Array(bytes.length + 11);
  storage.set(bytes, 7);
  return new DataView(storage.buffer, 7, bytes.length);
}
function ninjaChecksum(bytes) {
  const sum = bytes.subarray(0, bytes.length - 3).reduce((a, b) => a + b, 0);
  bytes[bytes.length - 2] = sum & 255;
  bytes[bytes.length - 1] = sum >>> 8;
  return bytes;
}
function ninjaSettings() {
  const raw = new Uint8Array(704);
  raw[0] = 4; raw[1] = 38; raw[16] = 83; raw[19] = 1; raw[20] = 4;
  raw.set([7, 0, 15, 0, 31, 0, 63, 0], 21);
  raw[29] = 2; raw[30] = 1; raw[31] = 2; raw[32] = 1; raw[33] = 3; raw[34] = 2;
  return ninjaChecksum(raw);
}
const macroEvents = [
  {type: 'delay', milliseconds: 0}, {type: 'key', usage: 5, pressed: true},
  {type: 'delay', milliseconds: 0}, {type: 'key', usage: 5, pressed: false},
];
class Ninja extends EventTarget {
  vendorId = 0x1915; productId = 0xae8c; opened = false; sends = [];
  raw = ninjaSettings(); macros = new Map([[0, [2, 128, 0, 0, 4, 0, 0, 0, 4]]]);
  collections = [{usagePage: 0xff00, usage: 1, children: [], inputReports: [], outputReports: [],
    featureReports: [{reportId: 5, items: [{reportSize: 8, reportCount: 31}]},
      {reportId: 4, items: [{reportSize: 8, reportCount: 703}]}]}];
  async open() {this.opened = true;}
  async close() {this.opened = false;}
  async sendFeatureReport(id, data) {
    assert.equal(this.opened, true);
    assert.equal(data.length, id === 4 ? 703 : 31);
    this.sends.push({id, data: [...data]});
    if (id === 4 && data[0] === 7) this.macros.set(data[5], [...data.slice(8, 9 + data[8] * 4)]);
    if (id !== 5) return;
    if (data[0] === 1) {
      if (data[1] === 0) this.buttonBuffer = new Uint8Array(66);
      this.buttonBuffer.set(data.slice(8, 30), data[1] * 22);
      if (data[1] === 2) {
        this.raw.set(this.buttonBuffer.slice(0, 28), 35);
        const ids = [];
        for (let i = 0; i < 7; i++) if (this.buttonBuffer[i * 4] === 5 && !ids.includes(this.buttonBuffer[i * 4 + 1])) ids.push(this.buttonBuffer[i * 4 + 1]);
        this.raw.set([ids.length, ...ids, ...Array(6 - ids.length).fill(0)], 63);
      }
    }
    if (data[0] === 5) {this.raw[20] = data[8]; this.raw.set(data.slice(9, 17), 21);}
    const offsets = {6: 33, 10: 31, 14: 29, 23: 32, 36: 34};
    if (offsets[data[0]] !== undefined) this.raw[offsets[data[0]]] = data[8];
  }
  async receiveFeatureReport(id) {
    const q = this.sends.at(-1);
    assert.equal(q.id, id);
    let raw;
    if (id === 4 && q.data[0] === 16) {
      raw = new Uint8Array(704); raw[0] = 4; raw.set(q.data.slice(0, 8), 1);
      raw.set(this.macros.get(q.data[5]) ?? [0], 9);
    } else if (id === 4 && q.data[0] === 38) raw = ninjaChecksum(this.raw.slice());
    else {
      const payload = {9: [5, 1, 1, 0xae], 13: [0], 21: [83, 0, 0, 1], 40: [0x11, 0xae]}[q.data[0]];
      assert.ok(payload, 'A SET is never accepted as its own readback');
      raw = new Uint8Array(32); raw[0] = 5; raw[1] = q.data[0]; raw.set(payload, 9);
    }
    return view(raw);
  }
  writes() {return this.sends.filter(q => [1, 5, 6, 7, 10, 14, 23, 36].includes(q.data[0]));}
}
const ninjaSession = device => createNinjutsoSession(device, {confirmRead: true, commandIntervalMs: 0, timeoutMs: 200});
const ninjaEdits = [
  ['dpi', s => s.setDpi(1200, consent)],
  ['dpi-slot', s => s.setDpiStage(1, 1200, consent)],
  ['active-slot', s => s.setActiveDpiStage(2, consent)],
  ['rate', s => s.setPollingRate(2000, consent)],
  ['lod', s => s.setLiftOffDistance(1, consent)],
  ['motion-sync', s => s.setMotionSync(false, consent)],
  ['setting-group', s => s.setSettingGroup('slamClick', {level: 1}, consent)],
  ['button-action', s => s.setButtonAction(2, 'mouse.middle', consent)],
  ['button-mapping', s => s.setButtonMapping(2, 3, consent)],
  ['keyboard', s => s.setKeyboardBinding(2, {usage: 4, modifiers: 0}, consent)],
  ['macro-binding', s => s.setMacroBinding(2, {slot: 1, mode: 'repeat', repeat: 1}, consent)],
  ['macro-replace', s => s.setMacro(1, macroEvents, consent)],
  ['macro-delete', s => s.deleteMacro(1, consent)],
];
for (const [name, edit] of ninjaEdits) {
  test(`runtime readonly: Ninjutso healthy ${name} still writes and independently reads`, async () => {
    const device = new Ninja(), session = ninjaSession(device);
    try {
      assert.equal((await session.connect()).writeMode, 'experimental-device');
      const state = await edit(session);
      assert.equal(state.writeMode, 'experimental-device');
      assert.ok(device.writes().length > 0);
      const lastSet = device.sends.findLastIndex(q => device.writes().includes(q));
      assert.ok(device.sends.slice(lastSet + 1).some(q => q.id === 4 && q.data[0] === 38));
    } finally {await session.disconnect();}
  });
  test(`runtime readonly: Ninjutso displayed readonly ${name} rejects with zero I/O`, async () => {
    const device = new Ninja(); device.raw[33] = 4;
    const session = ninjaSession(device);
    try {
      assert.equal((await session.connect()).writeMode, 'read-only');
      const count = device.sends.length;
      await assert.rejects(edit(session), /read-only/);
      assert.equal(device.sends.length, count);
      assert.equal(device.writes().length, 0);
      assert.equal(device.opened, true, 'Capability refusal does not disconnect the readable device');
    } finally {await session.disconnect();}
  });
  for (const [field, offset, value] of [['battery', 16, 101], ['charging', 17, 2]]) {
    test(`runtime readonly: Ninjutso fresh ${field} degradation stops ${name} before SET`, async () => {
      const device = new Ninja(), session = ninjaSession(device);
      try {
        assert.equal((await session.connect()).writeMode, 'experimental-device');
        device.raw[offset] = value;
        let published = 0; session.addEventListener('statechange', () => published++);
        await assert.rejects(edit(session), /read-only/);
        assert.equal(device.writes().length, 0);
        assert.equal(published, 0);
      } finally {await session.disconnect();}
    });
  }
}

const put16 = (bytes, offset, value) => new DataView(bytes.buffer).setUint16(offset, value, true);
class Mchose extends EventTarget {
  vendorId = 0x3837; productId = 0x100b; opened = false; sent = []; linkStatus = 1;
  collections = [{usagePage: 0xff01, usage: 1, children: [], inputReports: [], outputReports: [],
    featureReports: [0x11, 0x12].map(reportId => ({reportId, items: [{reportSize: 8, reportCount: 64}]}))}];
  raw = (() => {
    const raw = new Uint8Array(63); raw[0] = 2; raw[1] = 0x31; raw[2] = 0x22;
    raw[16] = 4; raw[17] = 0xd4; raw[18] = 9; raw[19] = 17;
    [400, 800, 1600, 3200, 6400, 42000].forEach((v, i) => {put16(raw, 4 + i * 2, v); put16(raw, 51 + i * 2, v + (i === 5 ? -50 : 50));});
    for (let i = 0; i < 6; i++) raw[20 + i * 4] = i << 4;
    return raw;
  })();
  async open() {this.opened = true;}
  async close() {this.opened = false;}
  async sendFeatureReport(id, frame) {
    assert.equal(this.opened, true);
    const bytes = Uint8Array.from(frame, value => value ^ 255);
    this.sent.push({id, bytes}); this.command = bytes[0];
    if (this.command === 0x57) this.raw = bytes.slice(1, 64);
    if (this.command === 0x52) this.raw.set([(bytes[1] << 4) | bytes[3], ...bytes.slice(4, 7)], 20 + bytes[1] * 4);
  }
  async receiveFeatureReport(id) {
    let body = this.raw;
    if (this.command === 6) {
      body = new Uint8Array(11); put16(body, 0, 0x3837); put16(body, 2, 0x4021);
      body[8] = 0x20 | (this.linkStatus << 4); body[9] = 83; body[10] = 1;
    } else assert.equal(this.command, 0x67, 'Readback requires a new GET');
    const response = new Uint8Array(65).fill(0xad); response[0] = id; response[1] = this.command ^ 255;
    body.forEach((value, index) => response[2 + index] = value ^ 255);
    return view(response);
  }
  writes() {return this.sent.filter(row => [0x57, 0x42, 0x0a, 0x52].includes(row.bytes[0]));}
}
const mchoseSession = device => createMchoseSession(device, {confirmRead: true, timeoutMs: 200,
  pollDelayMs: 0, settleAfterWriteMs: 0, sleepSettleMs: 0});
const mchoseEdits = [
  ['dpi', s => s.setDpi(1200, consent)],
  ['dpi-operation', s => s.setDpiStage(1, 1200, consent)],
  ['debounce', s => s.setDebounce(5, consent)],
  ['button', s => s.setButtonAction(2, 'mouse.middle', consent)],
  ['keyboard', s => s.setKeyboardBinding(2, {usage: 4, modifiers: 0}, consent)],
];
for (const [name, edit] of mchoseEdits) {
  test(`runtime readonly: MCHOSE healthy ${name} still writes`, async () => {
    const device = new Mchose(), session = mchoseSession(device);
    try {await session.connect(); assert.equal((await edit(session)).writeMode, 'experimental-device'); assert.equal(device.writes().length, 1);}
    finally {await session.disconnect();}
  });
  test(`runtime readonly: MCHOSE fresh link degradation stops ${name} before SET and can refresh`, async () => {
    const device = new Mchose(), session = mchoseSession(device);
    try {
      assert.equal((await session.connect()).writeMode, 'experimental-device');
      device.linkStatus = 0;
      await assert.rejects(edit(session), /read-only/);
      assert.equal(device.writes().length, 0);
      assert.equal((await session.read()).writeMode, 'read-only');
      device.linkStatus = 1; await session.read();
      assert.equal((await edit(session)).writeMode, 'experimental-device');
      assert.equal(device.writes().length, 1);
    } finally {await session.disconnect();}
  });
}
