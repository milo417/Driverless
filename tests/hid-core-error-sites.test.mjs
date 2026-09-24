import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { AulaMemoryDevice } from './helpers/aula-memory-device.mjs';
import { classicDeviceFixture, makeFrame } from './helpers/compx-classic-device.mjs';
import { PwnageMemoryDevice } from './helpers/pwnage-memory-device.mjs';

// Error sites where giving an error a code could change what the caller sees.
// Text built with String(error) keeps the 'Error: ' prefix of the plain Error
// it replaced, and a code names what actually happened at that site.

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
// Only vendor pacing is shortened; transport deadlines stay real.
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => realTimeout(fn, [10, 30, 80].includes(ms) ? 1 : ms, ...args);
after(async () => { globalThis.setTimeout = realTimeout; await vite.close(); });
const { createAulaSession } = await vite.ssrLoadModule('/lib/protocols/aula-session.ts');
const { createIncottSession } = await vite.ssrLoadModule('/lib/protocols/incott-session.ts');
const { createPwnageSession } = await vite.ssrLoadModule('/lib/protocols/pwnage-session.ts');
const { createMchoseSession } = await vite.ssrLoadModule('/lib/protocols/mchose-session.ts');
const { createCompxSession } = await vite.ssrLoadModule('/lib/protocols/compx-session.ts');
const { COMPX_CONFIG_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/compx-candidates.ts');
const CompxClassicDevice = classicDeviceFixture(COMPX_CONFIG_CANDIDATES);

const issueTexts = state => (state.featureIssues ?? []).map(issue => `${issue.feature}: ${issue.message}`);

/** A wired Incott that answers the identity GET and reports no Feature read support for every other GET. */
class IncottIdentityOnly extends EventTarget {
  vendorId = 0x093a; productId = 0x622c; productName = 'Synthetic Incott'; opened = false;
  collections = [{ usagePage: 0xff05, usage: 1, children: [], inputReports: [], outputReports: [], featureReports: [{ reportId: 9, items: [{ reportSize: 8, reportCount: 8 }] }] }];
  async open() { this.opened = true; }
  async close() { this.opened = false; }
  async sendFeatureReport(id, bytes) { this.request = Uint8Array.from(bytes); }
  async receiveFeatureReport() {
    const request = this.request;
    this.request = undefined;
    // The read before each command drains a stale reply.
    if (!request) return new DataView(new ArrayBuffer(8));
    if (request[0] === 0x8f) return new DataView(Uint8Array.of(0x8f, 1, 2, 2, 0xf0, 0xf0, 0, 0).buffer);
    throw new DOMException('Feature reads are not supported.', 'NotSupportedError');
  }
}

/** An MCHOSE receiver with an A7 V2 Ultra+ that answers the identity and settings GETs; every frame and reply byte is inverted. */
class MchoseReceiver extends EventTarget {
  vendorId = 0x3837; productId = 0x100b; productName = 'Synthetic MCHOSE'; opened = false;
  collections = [{ usagePage: 0xff01, usage: 1, children: [], inputReports: [], outputReports: [], featureReports: [0x11, 0x12].map(reportId => ({ reportId, items: [{ reportSize: 8, reportCount: 64 }] })) }];
  settings = mchoseSettings();
  /** Changes a settings byte after every settings read, so no two reads agree. */
  unstable = false;
  async open() { this.opened = true; }
  async close() { this.opened = false; }
  async sendFeatureReport(id, frame) { this.command = frame[0] ^ 255; }
  async receiveFeatureReport(id) {
    const body = this.command === 0x06 ? mchoseIdentity() : this.settings.slice();
    if (this.command === 0x67 && this.unstable) this.settings[44] ^= 1;
    const reply = new Uint8Array(65).fill(0xad);
    reply[0] = id;
    reply[1] = this.command ^ 255;
    body.forEach((value, index) => { reply[2 + index] = value ^ 255; });
    return new DataView(reply.buffer);
  }
}
function mchoseIdentity() {
  const body = new DataView(new ArrayBuffer(11));
  body.setUint16(0, 0x3837, true);
  body.setUint16(2, 0x4021, true);
  body.setUint32(4, 0xdeadc0de, true);
  body.setUint8(8, (1 << 5) | (1 << 4));
  body.setUint8(9, 83);
  body.setUint8(10, 1);
  return new Uint8Array(body.buffer);
}
function mchoseSettings() {
  const bytes = Uint8Array.from({ length: 63 }, (_, index) => (index * 13 + 31) & 255);
  const view = new DataView(bytes.buffer);
  bytes.set([2, 0x31, 0x22], 0);
  bytes.set([4, 0xd4, 9, 17], 16);
  [400, 800, 1600, 3200, 6400, 42000].forEach((value, index) => view.setUint16(4 + index * 2, value, true));
  [450, 850, 1650, 3250, 6450, 41950].forEach((value, index) => view.setUint16(51 + index * 2, value, true));
  return bytes;
}

test('AULA: an unreadable page keeps its issue text', async () => {
  const device = new AulaMemoryDevice();
  device.failedPages.add(170);
  const session = createAulaSession(device, { confirmRead: true, timeoutMs: 35 });
  try {
    const state = await session.connect();
    assert.equal(state.motionSync, undefined);
    assert.deepEqual(issueTexts(state), [
      'sensor: Error: AULA motion-sync page is unavailable.',
      'sensor: Error: AULA angle-snapping page is unavailable.',
      'sensor: Error: AULA ripple page is unavailable.',
      'sensor: Error: AULA debounce page is unavailable.',
      'power: Error: AULA sleep page is unavailable.',
    ]);
  } finally { await session.disconnect(); }
});

test('Incott: an optional read the device cannot answer keeps its issue text', async () => {
  const session = createIncottSession(new IncottIdentityOnly(), { confirmRead: true, timeoutMs: 100 });
  try {
    const state = await session.connect();
    assert.equal(state.writeMode, 'read-only');
    const missing = 'Error: Incott query returned an unavailable or malformed reply.';
    assert.deepEqual(issueTexts(state), [`profile: ${missing}`, `polling-rate: ${missing}`, `dpi: ${missing}`]);
  } finally { await session.disconnect(); }
});

test('Pwnage: a sleep step the mouse ignored keeps its error text', async () => {
  const device = new PwnageMemoryDevice();
  device.productId = 0x2005;
  device.lightSleepSupported = true;
  device.profiles.forEach(profile => { profile.sleep = 1800; });
  const session = createPwnageSession(device, { confirmRead: true, timeoutMs: 100 });
  try {
    await session.connect();
    // The light sleep SET (command 0:22) is dropped, so its independent readback differs.
    device.onSend = frame => frame[4] === 0 && frame[5] === 22 ? false : undefined;
    await assert.rejects(session.setSettingGroup('pwnage-power', { lightSeconds: 600, deepEnabled: 1, deepSeconds: 3600 }, { confirm: true }), {
      code: 'write-unconfirmed',
      message: 'Pwnage sleep step 1/2 was not confirmed. No SET was repeated; refresh to inspect the partial result. Error: Independent sleep readback differs.',
    });
  } finally { await session.disconnect(); }
});

test('MCHOSE: a DPI stage edit rejected before its write keeps the code of the rejection', async () => {
  const device = new MchoseReceiver();
  const session = createMchoseSession(device, { confirmRead: true, pollDelayMs: 0, settleAfterWriteMs: 0, sleepSettleMs: 0, timeoutMs: 120 });
  try {
    await session.connect();
    // The fresh read before the write never settles.
    device.unstable = true;
    await assert.rejects(session.setDpiStage(1, 1000, { confirm: true }), {
      code: 'device-not-ready',
      message: 'MCHOSE did not return stable settings. Wake the mouse and reconnect.',
    });
  } finally { await session.disconnect(); }
});

test('CompX: a readback that cannot be fully decoded leaves the write unconfirmed', async () => {
  const device = new CompxClassicDevice();
  const session = createCompxSession(device, { confirmRead: true, timeoutMs: 100 });
  try {
    await session.connect();
    // After the binding write the battery reads 101 %, so the readback is read-only.
    device.afterWrite = () => { device.onRead = frame => frame[4] === 0 && frame[5] === 131 ? makeFrame(frame, [0, 101]) : device.response(frame); };
    await assert.rejects(session.setMacroBinding(4, { slot: 1, mode: 'hold', repeat: 1 }, { confirm: true }), {
      code: 'write-unconfirmed',
      message: 'CompX writes need a fully decoded writable snapshot; a read-only state cannot confirm a write.',
      mayHaveChanged: true,
    });
  } finally { await session.disconnect(); }
});
