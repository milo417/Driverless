import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false },
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/vial-codec.ts');
const { decompressVialDefinition } = await vite.ssrLoadModule('/lib/protocols/vial-definition.ts');
const { createVialSession, createViaSession, matchVialDevice } = await vite.ssrLoadModule('/lib/protocols/via-session.ts');

const definition = { name: 'Synthetic Vial keypad', matrix: { rows: 2, cols: 2 }, layouts: { keymap: [['0,0', '0,1'], ['1,0', '1,1']] } };
// Generated with Python lzma.compress(json.dumps(definition, separators=(',', ':')).encode()).
// This is the same XZ container that vial-qmk util/vial_generate_definition.py emits.
const compressed = Uint8Array.from(Buffer.from('/Td6WFoAAATm1rRGAgAhARYAAAB0L+Wj4ABvAGRdAD2IicZUNsMXT+TmLqYROq1jokYwnz+tohlcS6Jj1rBwPYRoXHZ98/wS5+aElypOrcu5+rRnHuwAaJbjSV1Oz4BkscXF+elsB1pVsERH9Q9wP7cXFCRzFPjwRpazwd8Avwm8KwAAUpBM/GNH0GUAAYABcAAAAClJuouxxGf7AgAAAAAEWVo=', 'base64'));
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

class VialKeyboard extends EventTarget {
  vendorId = 0x1209;
  productId = 0x1234;
  productName = definition.name;
  opened = false;
  closes = 0;
  protocol = 6;
  viaProtocol = 9;
  uid = Uint8Array.from([0x10, 0x32, 0x54, 0x76, 0x98, 0xba, 0xdc, 0xfe]);
  definition = compressed.slice();
  definitionSize;
  keymap = [[[4, 5], [40, 41]], [[1, 1], [0, 0]]];
  unlocked = false;
  unlocking = false;
  rejectWrite = false;
  sent = [];
  drop;
  replacePage;
  delayMs = 0;
  inFlight = 0;
  peakInFlight = 0;
  collections = [{
    usagePage: 0xff60, usage: 0x61, children: [], featureReports: [],
    inputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] }],
    outputReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 32 }] }],
  }];
  async open() { this.opened = true; }
  async close() { this.closes++; this.opened = false; }
  emit(bytes, reportId = 0) {
    this.dispatchEvent(Object.assign(new Event('inputreport'), { reportId, data: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) }));
  }
  async sendReport(reportId, request) {
    assert.equal(reportId, 0);
    assert.equal(request.length, 32);
    assert.equal(this.opened, true);
    this.sent.push([...request]);
    if (this.drop?.(request)) return;
    this.peakInFlight = Math.max(this.peakInFlight, ++this.inFlight);
    if (this.delayMs) await new Promise(resolve => setTimeout(resolve, this.delayMs));
    const reply = new Uint8Array(request);
    if (request[0] === 0xfe) {
      switch (request[1]) {
        case 0:
          reply.fill(0);
          new DataView(reply.buffer).setUint32(0, this.protocol, true);
          reply.set(this.uid, 4);
          break;
        case 1:
          new DataView(reply.buffer).setUint32(0, this.definitionSize ?? this.definition.length, true);
          break;
        case 2: {
          const page = this.replacePage ?? request[2] + (request[3] << 8);
          reply.set(this.definition.subarray(page * 32, (page + 1) * 32));
          break;
        }
        case 5:
          reply.fill(0xff);
          reply[0] = Number(this.unlocked);
          reply[1] = Number(this.unlocking);
          reply.set([0, 0, 1, 1], 2);
          break;
        default:
          throw new Error(`Unexpected Vial command ${request[1]}`);
      }
    } else {
      switch (request[0]) {
        case 1: reply[1] = this.viaProtocol >> 8; reply[2] = this.viaProtocol & 0xff; break;
        case 17: reply[1] = this.keymap.length; break;
        case 4: {
          const value = this.keymap[request[1]][request[2]][request[3]];
          reply[4] = value >> 8; reply[5] = value & 0xff;
          break;
        }
        case 5:
          if (!this.rejectWrite) this.keymap[request[1]][request[2]][request[3]] = (request[4] << 8) | request[5];
          break;
        default: throw new Error(`Unexpected VIA command ${request[0]}`);
      }
    }
    this.inFlight--;
    this.emit(reply);
  }
}

function session(device, options = {}) {
  return createVialSession(device, { confirmRead: true, timeoutMs: 250, ...options });
}

test('Vial encodes little-endian definition pages and decodes full-payload replies', () => {
  assert.deepEqual([...codec.encodeVialQuery('definitionPage', 0x1234).slice(0, 4)], [0xfe, 2, 0x34, 0x12]);
  assert.throws(() => codec.encodeVialQuery('definitionPage', 65536), /page/);
  const data = new Uint8Array(32).fill(0xff);
  assert.deepEqual(codec.decodeVialReply(new DataView(data.buffer)), data);
  assert.throws(() => codec.decodeVialReply(new DataView(new ArrayBuffer(31))), /length/);
  const identity = new Uint8Array(32);
  identity[0] = 6;
  identity.set([0x10, 0x32, 0x54, 0x76, 0x98, 0xba, 0xdc, 0xfe], 4);
  assert.deepEqual(codec.decodeVialIdentity(identity), { protocolVersion: 6, keyboardId: 'fedcba9876543210' });
});

test('Vial definitions use WebHID accessor USB identity and bound matrix geometry', () => {
  const hidIdentity = Object.create({ get vendorId() { return 0x1209; }, get productId() { return 0x1234; } });
  const parsed = codec.parseVialDefinition(definition, hidIdentity);
  assert.equal(parsed.definition.vendorId, 0x1209);
  assert.equal(parsed.definition.productId, 0x1234);
  assert.deepEqual(parsed.source, definition);
  assert.throws(() => codec.parseVialDefinition({ ...definition, matrix: { rows: 33, cols: 1 } }, hidIdentity), /matrix rows/);
  assert.throws(() => codec.parseVialDefinition({ ...definition, layouts: {} }, hidIdentity), /physical key layout/);
  const security = new Uint8Array(32).fill(0xff); security[0] = 1; security[1] = 0;
  assert.deepEqual(codec.decodeVialSecurity(security, definition.matrix), { unlocked: true, unlockInProgress: false, unlockKeys: [] });
  security[2] = 2; security[3] = 0;
  assert.throws(() => codec.decodeVialSecurity(security, definition.matrix), /physical unlock keys/);
  security[0] = 2;
  assert.throws(() => codec.decodeVialSecurity(security, definition.matrix), /unlock status/);
});

test('the browser XZ decoder reads real compressed JSON and rejects corrupt, truncated and oversized output', async () => {
  assert.deepEqual(await decompressVialDefinition(compressed), definition);
  const corrupt = compressed.slice(); corrupt[60] ^= 1;
  await assert.rejects(decompressVialDefinition(corrupt), /could not be decoded/);
  await assert.rejects(decompressVialDefinition(compressed.slice(0, -8)), /could not be decoded/);
  await assert.rejects(decompressVialDefinition(new Uint8Array(64)), /invalid XZ/);
  const oversize = Uint8Array.from(Buffer.from('/Td6WFoAAATm1rRGAgAhARYAAAB0L+Wj8AAAANpdABAMM//f/1HWr5AcG0yqPXso5Hp0vOWoSmMJU99k33aFQiG3f8mUtkDRBZ/X3uO4eh5eJFr+jHgY1bspudaf9oXeTiI5wEIfue2gLAxvH6tPr522HMv+GXMRPaB+SPTQdFaDnARuzL3Z6Iqtly3/LuuaHbrOsScYXFmG6WZSWL7pdqxZ5OVbBQj5x9qt/PtSK3TNHlsgQvndUz34KWQJO4DLKmzftTvwxL0uX6oPPktmQpATDv8Qk/hxeFn4C83/lShGD6n8fN77mjAuVsCPhfODgcBlw+bb9F0AAAAA8r3LmeHAqAAAAfYBgYBAALKCV3mxxGf7AgAAAAAEWVo=', 'base64'));
  await assert.rejects(decompressVialDefinition(oversize), /exceeds the supported size/);
  const aborter = new AbortController(); aborter.abort();
  await assert.rejects(decompressVialDefinition(compressed, aborter.signal), /abort/i);
  assert.deepEqual(await decompressVialDefinition(compressed), definition, 'failed decoding releases the shared WASM decoder');
});

test('Vial discovers on-device layout without manual USB IDs and reads every actual layer without writes', async () => {
  for (const protocol of codec.VIAL_SUPPORTED_VERSIONS) {
    const device = new VialKeyboard(); device.protocol = protocol;
    const current = session(device);
    const state = await current.connect();
    assert.equal(state.adapterId, 'vial-keyboard');
    assert.equal(state.model, definition.name);
    assert.equal(state.protocolVersion, 9);
    assert.deepEqual(state.definition, definition);
    assert.deepEqual(state.keymap, device.keymap);
    assert.deepEqual(state.vial, { protocolVersion: protocol, keyboardId: 'fedcba9876543210', unlocked: false, unlockInProgress: false, unlockKeys: [{ row: 0, col: 0 }, { row: 1, col: 1 }] });
    assert.equal(state.hardwareVerified, false);
    assert.deepEqual(device.sent.filter(request => request[0] === 0xfe && request[1] === 2).map(request => request[2]), [0, 1, 2, 3, 4, 5]);
    assert.ok(device.sent.every(request => request[0] !== 5));
    state.definition.name = 'mutated';
    state.keymap[0][0][0] = 99;
    const reread = await current.read();
    assert.equal(reread.model, definition.name);
    assert.equal(reread.keymap[0][0][0], 4);
    assert.equal(device.sent.filter(request => request[0] === 0xfe && request[1] === 2).length, 6, 'stable definition is cached within the session');
    await current.disconnect();
  }
});

test('locked Vial permits ordinary remaps with preflight and an independent device readback', async () => {
  const device = new VialKeyboard(); const current = session(device);
  await current.connect(); const before = device.sent.length;
  const state = await current.setKeycode(1, 0, 1, 0x28, { confirm: true, expectedKeycode: 1 });
  assert.equal(state.keymap[1][0][1], 0x28);
  assert.equal(state.vial.unlocked, false);
  assert.deepEqual(device.sent.slice(before).map(request => request.slice(0, 6)), [
    [0xfe, 0, 0, 0, 0, 0], [0xfe, 5, 0, 0, 0, 0],
    [4, 1, 0, 1, 0, 0], [5, 1, 0, 1, 0, 0x28], [4, 1, 0, 1, 0, 0],
  ]);
  assert.ok(device.sent.every(request => request[0] !== 0xfe || ![6, 7, 8].includes(request[1])), 'never starts, polls or bypasses a physical unlock');
  await current.disconnect();
});

test('Vial does not assign a locked bootloader key for old or new keycode generations', async () => {
  for (const protocol of [0, 5, 6]) {
    const device = new VialKeyboard(); device.protocol = protocol;
    const current = session(device); await current.connect();
    await assert.rejects(current.setKeycode(0, 0, 0, protocol >= 6 ? 0x7c00 : 0x5c00, { confirm: true, expectedKeycode: 4 }), /Unlock.*physically/);
    assert.ok(device.sent.every(request => request[0] !== 5));
    assert.equal(device.keymap[0][0][0], 4);
    await current.disconnect();
  }
});

test('Vial respects physical unlock status but never treats an acknowledged rejected write as successful', async () => {
  const device = new VialKeyboard(); device.unlocked = true;
  const current = session(device); await current.connect();
  const written = await current.setKeycode(0, 0, 0, 0x7c00, { confirm: true, expectedKeycode: 4 });
  assert.equal(written.keymap[0][0][0], 0x7c00);
  device.rejectWrite = true;
  await assert.rejects(current.setKeycode(0, 0, 1, 9, { confirm: true, expectedKeycode: 5 }), /could not be verified/);
  await current.disconnect();
});

test('changed key baselines and device identities cannot write', async () => {
  for (const change of ['key', 'uid', 'version']) {
    const device = new VialKeyboard(); const current = session(device); await current.connect();
    if (change === 'key') device.keymap[0][0][0] = 6;
    if (change === 'uid') device.uid[0] = 42;
    if (change === 'version') device.protocol = 5;
    await assert.rejects(current.setKeycode(0, 0, 0, 7, { confirm: true, expectedKeycode: 4 }), /changed since|identity changed/);
    assert.ok(device.sent.every(request => request[0] !== 5));
    await current.disconnect();
  }
});

test('Vial rejects invalid protocol, definition size and corrupt pages before keymap I/O', async () => {
  for (const fault of ['unknownVersion', 'noVial', 'hugeDefinition', 'emptyDefinition', 'wrongPages']) {
    const device = new VialKeyboard();
    if (fault === 'unknownVersion') device.protocol = 99;
    if (fault === 'noVial') device.protocol = 0xff;
    if (fault === 'hugeDefinition') device.definitionSize = 0x10001;
    if (fault === 'emptyDefinition') device.definitionSize = 0;
    if (fault === 'wrongPages') device.replacePage = 0;
    const current = session(device);
    await assert.rejects(current.connect(), /not been reviewed|size|could not be decoded/);
    assert.ok(device.sent.every(request => request[0] !== 4 && request[0] !== 5));
    if (fault === 'hugeDefinition' || fault === 'emptyDefinition') assert.equal(device.sent.length, 2);
    await current.disconnect();
  }
});

test('Vial unlock-in-progress never reads or writes matrix keys', async () => {
  const device = new VialKeyboard(); device.unlocking = true;
  const current = session(device);
  await assert.rejects(current.connect(), /physical unlock is in progress/);
  assert.ok(device.sent.every(request => request[0] === 0xfe));
  await current.disconnect();
});

test('VIA and Vial sessions share endpoint ownership and descriptor validation', async () => {
  const device = new VialKeyboard(); const current = session(device); await current.connect();
  const other = createViaSession(device, { ...definition, vendorId: device.vendorId, productId: device.productId }, { confirmRead: true });
  await assert.rejects(other.connect(), /already open/);
  assert.equal(device.opened, true);
  await other.disconnect();
  assert.equal(device.closes, 0);
  await current.disconnect();
  device.collections.push(structuredClone(device.collections[0]));
  assert.equal(matchVialDevice(device), false);
  assert.throws(() => session(device), /Raw HID/);
});

test('a Vial close failure blocks both protocols until the retained owner is retried', async () => {
  const device = new VialKeyboard(), current = session(device); await current.connect();
  device.close = async () => { device.closes++; if (device.closes === 1) throw Error('Synthetic Vial close failure'); device.opened = false; };
  await assert.rejects(current.disconnect(), /Synthetic Vial close failure/);
  assert.equal(device.opened, true); assert.equal(device.closes, 1);
  const via = createViaSession(device, { ...definition, vendorId: device.vendorId, productId: device.productId }, { confirmRead: true });
  await assert.rejects(via.connect(), /already open/); await via.disconnect();
  const vial = session(device); await assert.rejects(vial.connect(), /already open/); await vial.disconnect();
  assert.equal(device.closes, 1);
  await current.disconnect(); assert.equal(device.closes, 2); assert.equal(device.opened, false);
  const replacement = session(device); await replacement.connect(); await replacement.disconnect();
});

test('Vial transfers and queued edits stay serialized', async () => {
  const device = new VialKeyboard(); device.delayMs = 1;
  const current = session(device); await current.connect();
  await Promise.all([
    current.setKeycode(0, 0, 0, 8, { confirm: true, expectedKeycode: 4 }),
    current.setKeycode(0, 0, 1, 9, { confirm: true, expectedKeycode: 5 }),
  ]);
  assert.equal(device.peakInFlight, 1);
  assert.deepEqual(device.keymap[0][0], [8, 9]);
  await current.disconnect();
});

test('cancel and timeout during definition download stop later pages and all writes', async () => {
  for (const cause of ['cancel', 'timeout', 'unplug']) {
    const device = new VialKeyboard(); const hidApi = new EventTarget();
    device.drop = request => request[0] === 0xfe && request[1] === 2;
    const current = session(device, { hidApi, timeoutMs: 25 });
    const connecting = current.connect(); await tick();
    if (cause === 'cancel') current.cancel();
    if (cause === 'unplug') hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device }));
    await assert.rejects(connecting, /cancelled|timed out|disconnected/);
    const sent = device.sent.length;
    device.emit(compressed.slice(0, 32));
    await assert.rejects(current.read(), /cancelled|timed out|disconnected/);
    assert.equal(device.sent.length, sent);
    assert.ok(device.sent.every(request => request[0] !== 5));
    await current.disconnect();
    assert.equal(device.opened, false);
  }
});
