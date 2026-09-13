import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false },
});
after(() => vite.close());

const codec = await vite.ssrLoadModule('/lib/protocols/via-codec.ts');
const { createViaSession, matchViaDevice } = await vite.ssrLoadModule('/lib/protocols/via-session.ts');
const definition = { name: 'Synthetic test keypad', vendorId: 0x1209, productId: 0xabcd, matrix: { rows: 2, cols: 2 } };
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

class Keyboard extends EventTarget {
  vendorId = definition.vendorId;
  productId = definition.productId;
  productName = definition.name;
  opened = false;
  closes = 0;
  protocol = 13;
  keymap = [[[0x0004, 0x0005], [0x0028, 0x0101]], [[0x0001, 0x0001], [0x0000, 0x0000]]];
  sent = [];
  drop = false;
  rejectWrite = false;
  collections = [{
    usagePage: 0xff60,
    usage: 0x61,
    children: [],
    featureReports: [],
    inputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] }],
    outputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] }],
  }];

  async open() {
    this.opened = true;
  }

  async close() {
    this.closes++;
    this.opened = false;
  }

  emit(bytes, reportId = 0) {
    this.dispatchEvent(Object.assign(new Event('inputreport'), { reportId, data: new DataView(bytes.buffer) }));
  }

  async sendReport(reportId, bytes) {
    assert.equal(reportId, 0);
    assert.equal(bytes.length, 32);
    assert.equal(this.opened, true);
    this.sent.push([...bytes]);
    if (this.drop) {
      return;
    }
    const reply = new Uint8Array(bytes);
    switch (bytes[0]) {
      case 0x01:
        reply[1] = this.protocol >> 8;
        reply[2] = this.protocol & 0xff;
        break;
      case 0x11:
        reply[1] = this.keymap.length;
        break;
      case 0x04: {
        const key = this.keymap[bytes[1]][bytes[2]][bytes[3]];
        reply[4] = key >> 8;
        reply[5] = key & 0xff;
        break;
      }
      case 0x05:
        if (!this.rejectWrite) {
          this.keymap[bytes[1]][bytes[2]][bytes[3]] = (bytes[4] << 8) | bytes[5];
        }
        break;
      default:
        throw new Error(`Unexpected command: ${bytes[0]}`);
    }
    this.emit(reply);
  }
}

function session(device, options = {}) {
  return createViaSession(device, definition, { confirmRead: true, timeoutMs: 60, ...options });
}

test('VIA definition validation and Raw HID selection reject mismatched devices', () => {
  const parsed = codec.parseViaDefinition({ ...definition, vendorId: '0x1209', productId: '0xabcd' });
  assert.deepEqual(parsed, definition);
  const device = new Keyboard();
  assert.equal(matchViaDevice(device, parsed), true);
  assert.equal(matchViaDevice(device, { ...parsed, productId: 1 }), false);
  device.collections[0].usagePage = 1;
  assert.equal(matchViaDevice(device, parsed), false);
  assert.throws(() => createViaSession(device, definition), /Raw HID/);
  assert.throws(() => codec.parseViaDefinition({ ...definition, matrix: { rows: 32, cols: 32 } }), /256/);
  assert.throws(() => codec.parseViaDefinition({ ...definition, vendorId: '1209junk' }), /vendor/);
});

test('VIA keycodes use a 32-byte report and big-endian key values', () => {
  const request = codec.encodeViaKeycode(2, 3, 4, 0x1234);
  assert.deepEqual([...request.slice(0, 6)], [0x05, 2, 3, 4, 0x12, 0x34]);
  assert.equal(request.length, 32);
  const wrong = new Uint8Array(request);
  wrong[3] = 5;
  assert.throws(() => codec.decodeViaReply(new DataView(wrong.buffer), request), /different/);
  assert.throws(() => codec.decodeViaReply(new DataView(new ArrayBuffer(31)), request), /length/);
});

test('reviewed protocols read actual layers and every key without changing configuration', async () => {
  for (const version of codec.VIA_SUPPORTED_VERSIONS) {
    const device = new Keyboard();
    device.protocol = version;
    const current = session(device);
    const state = await current.connect();
    assert.equal(state.protocolVersion, version);
    assert.equal(state.layerCount, 2);
    assert.deepEqual(state.keymap, device.keymap);
    assert.equal(state.hardwareVerified, false);
    assert.equal(state.writeMode, 'experimental-persistent');
    assert.deepEqual(device.sent.map(report => report[0]), [1, 17, 4, 4, 4, 4, 4, 4, 4, 4]);
    await current.disconnect();
  }
});

test('one confirmed key write checks its baseline, sends one edit and reads it back', async () => {
  const device = new Keyboard();
  const current = session(device);
  await current.connect();
  const before = device.sent.length;
  await assert.rejects(current.setKeycode(0, 0, 0, 0x29), /Confirm/);
  assert.equal(device.sent.length, before);
  const state = await current.setKeycode(0, 0, 0, 0x29, { confirm: true, expectedKeycode: 4 });
  assert.deepEqual(device.sent.slice(before).map(report => report.slice(0, 6)), [
    [4, 0, 0, 0, 0, 0],
    [5, 0, 0, 0, 0, 0x29],
    [4, 0, 0, 0, 0, 0],
  ]);
  assert.equal(state.keymap[0][0][0], 0x29);
  assert.equal(state.keymap[0][0][1], 5);
  await current.disconnect();
});

test('stale confirmation never writes and a failed readback is never reported as success', async () => {
  const staleDevice = new Keyboard();
  const stale = session(staleDevice);
  await stale.connect();
  staleDevice.keymap[0][0][0] = 9;
  await assert.rejects(stale.setKeycode(0, 0, 0, 8, { confirm: true, expectedKeycode: 4 }), /changed since/);
  assert.ok(staleDevice.sent.every(report => report[0] !== 5));
  await stale.disconnect();

  const device = new Keyboard();
  const current = session(device);
  await current.connect();
  device.rejectWrite = true;
  await assert.rejects(current.setKeycode(0, 0, 0, 8, { confirm: true, expectedKeycode: 4 }), /could not be verified/);
  assert.equal(device.keymap[0][0][0], 4);
  await assert.rejects(current.read(), /could not be verified/);
  await current.disconnect();
});

test('unknown firmware and unhandled commands stop before any keymap operation', async () => {
  const device = new Keyboard();
  device.protocol = 99;
  const current = session(device);
  await assert.rejects(current.connect(), /protocol 99/);
  assert.equal(device.sent.length, 1);
  await current.disconnect();

  const unsupported = new Keyboard();
  unsupported.sendReport = async () => unsupported.emit(Uint8Array.from([0xff, ...new Array(31).fill(0)]));
  const rejected = session(unsupported);
  await assert.rejects(rejected.connect(), /did not handle/);
  await rejected.disconnect();
});

test('cancel and physical disconnect reject pending transfers and prevent later packets', async () => {
  for (const action of ['cancel', 'unplug']) {
    const device = new Keyboard();
    const hidApi = new EventTarget();
    const current = session(device, { hidApi });
    await current.connect();
    device.drop = true;
    const reading = current.read();
    await tick();
    const sent = device.sent.length;
    if (action === 'cancel') {
      current.cancel();
    } else {
      hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
    }
    await assert.rejects(reading, /cancelled|disconnected/);
    device.emit(Uint8Array.from([1, 0, 13, ...new Array(29).fill(0)]));
    await assert.rejects(current.read(), /cancelled|disconnected/);
    assert.equal(device.sent.length, sent);
    await current.disconnect();
  }
});

test('a missing response has a finite timeout and closes the session', async () => {
  const device = new Keyboard();
  device.drop = true;
  const current = session(device, { timeoutMs: 25 });
  await assert.rejects(current.connect(), /timed out/);
  await current.disconnect();
  assert.equal(device.opened, false);
  assert.equal(device.sent.length, 1);
});

test('cancelled late opens retain ownership until cleanup', async () => {
  const device = new Keyboard();
  let finishOpen;
  device.open = () => new Promise(resolve => {
    finishOpen = () => {
      device.opened = true;
      resolve();
    };
  });
  const first = session(device);
  const opening = first.connect();
  await tick();
  first.cancel();
  await assert.rejects(opening, /cancelled/);
  const second = session(device);
  await assert.rejects(second.connect(), /already open/);
  finishOpen();
  await tick();
  assert.equal(device.closes, 1);
  assert.equal(device.sent.length, 0);
  await first.disconnect();
  await second.disconnect();
});

test('reading without connecting never uses or closes another open session', async () => {
  const device = new Keyboard();
  device.opened = true;
  const current = session(device);
  await assert.rejects(current.read(), /Connect the VIA keyboard first/);
  await current.disconnect();
  assert.equal(device.sent.length, 0);
  assert.equal(device.closes, 0);
});

test('a failed VIA close remains owned until an explicit successful retry', async () => {
  const device = new Keyboard(), first = session(device); await first.connect();
  device.close = async () => { device.closes++; if (device.closes === 1) throw Error('OS refused close'); device.opened = false; };
  await assert.rejects(first.disconnect(), /OS refused close/);
  assert.equal(device.opened, true); assert.equal(device.closes, 1);
  const denied = session(device); await assert.rejects(denied.connect(), /already open/); await denied.disconnect();
  assert.equal(device.opened, true); assert.equal(device.closes, 1);
  await first.disconnect(); assert.equal(device.opened, false); assert.equal(device.closes, 2);
  const replacement = session(device); await replacement.connect();
  await first.disconnect(); assert.equal(device.opened, true); assert.equal(device.closes, 2);
  await replacement.disconnect(); assert.equal(device.closes, 3);
});

test('VIA close timeouts retain one pending OS attempt and never report success', async () => {
  const device = new Keyboard(), first = session(device, { timeoutMs: 25 }); await first.connect();
  let finish;
  device.close = () => { device.closes++; return new Promise(resolve => { finish = () => { device.opened = false; resolve(); }; }); };
  await assert.rejects(first.disconnect(), /close timed out/);
  await assert.rejects(first.disconnect(), /close timed out/);
  assert.equal(device.closes, 1); assert.equal(device.opened, true);
  const denied = session(device); await assert.rejects(denied.connect(), /already open/); await denied.disconnect();
  const retry = first.disconnect(); finish(); await retry;
  assert.equal(device.closes, 1); assert.equal(device.opened, false);
});

test('VIA close resolving while still open remains a retryable failure', async () => {
  const device = new Keyboard(), first = session(device); await first.connect();
  device.close = async () => { device.closes++; };
  await assert.rejects(first.disconnect(), /remained open/);
  assert.equal(device.opened, true);
  device.close = async () => { device.closes++; device.opened = false; };
  await first.disconnect(); assert.equal(device.closes, 2);
});

test('a queued key edit revalidates layer bounds after an earlier refresh', async () => {
  const device = new Keyboard();
  const current = session(device);
  await current.connect();
  device.keymap.pop();
  const reading = current.read();
  const writing = current.setKeycode(1, 0, 0, 4, { confirm: true, expectedKeycode: 1 });
  await reading;
  await assert.rejects(writing, /valid matrix position/);
  assert.ok(device.sent.every(report => report[0] !== 5));
  await current.disconnect();
});
