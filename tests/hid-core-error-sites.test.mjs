import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { AulaMemoryDevice } from './helpers/aula-memory-device.mjs';
import { PwnageMemoryDevice } from './helpers/pwnage-memory-device.mjs';

// Throw sites that got a code, where the error is caught and turned into text
// or a result. The code must not change that text: an issue built with
// String(error) keeps the 'Error: ' prefix of the plain Error it replaced.

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
// Only vendor pacing is shortened; transport deadlines stay real.
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => realTimeout(fn, [10, 30, 80].includes(ms) ? 1 : ms, ...args);
after(async () => { globalThis.setTimeout = realTimeout; await vite.close(); });
const { createAulaSession } = await vite.ssrLoadModule('/lib/protocols/aula-session.ts');
const { createIncottSession } = await vite.ssrLoadModule('/lib/protocols/incott-session.ts');
const { createPwnageSession } = await vite.ssrLoadModule('/lib/protocols/pwnage-session.ts');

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
