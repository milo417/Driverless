import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// A Rival 3 answers each command with exactly one input report. These pin what
// the session does with any other input, before and after the shared core.
const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { createSteelSeriesSession } = await vite.ssrLoadModule('/lib/protocols/steelseries-session.ts');

const report = count => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
const channel = () => ({ usagePage: 0xffc0, usage: 1, children: [], inputReports: [report(32)], outputReports: [report(32)], featureReports: [report(514)] });

class Device extends EventTarget {
  vendorId = 0x1038; productId = 0x1824; productName = 'Synthetic Rival 3'; collections = [channel()];
  opened = false; closes = 0; sent = []; repliesPerCommand = new Map();
  async open() { this.opened = true; }
  async close() { this.opened = false; this.closes++; }
  emit(bytes, reportId = 0) {
    this.dispatchEvent(Object.assign(new Event('inputreport'), { device: this, reportId, data: new DataView(Uint8Array.from(bytes).buffer) }));
  }
  async sendReport(id, data) {
    const request = Uint8Array.from(data);
    this.sent.push(request[0]);
    const reply = new Uint8Array(32);
    if (request[0] === 0x10) reply[0] = 81;
    if (request[0] === 0x1b) reply.set([0x1b, 0, 3, 2, 8, 18, 36, 0, 0]);
    if (request[0] === 0x13) reply.set([[8, 18, 36, 0, 0][request[2]], 0, 2, 1]);
    if (request[0] === 0x14) reply[0] = 1;
    const replies = this.repliesPerCommand.get(request[0]) ?? 1;
    for (let i = 0; i < replies; i++) this.emit(reply);
  }
}

const session = device => createSteelSeriesSession(device, { confirmRead: true, timeoutMs: 100 });

test('a second reply to one command ends the session before anything else is sent', async () => {
  const device = new Device();
  device.repliesPerCommand.set(0x14, 2);
  const s = session(device);
  let disconnects = 0;
  s.addEventListener('disconnect', () => disconnects++);
  await assert.rejects(s.connect(), /Unexpected SteelSeries input report\./);
  assert.equal(disconnects, 1);
  assert.deepEqual(device.sent, [0x10, 0x1b, 0x13, 0x13, 0x13, 0x13, 0x13, 0x14]);
  await s.disconnect();
  assert.equal(device.opened, false);
  assert.equal(device.closes, 1);
});

test('one reply per command connects normally', async () => {
  const device = new Device();
  const s = session(device);
  const state = await s.connect();
  assert.equal(state.dpi.current, 800);
  assert.equal(device.sent.filter(command => command === 0x14).length, 2);
  await s.disconnect();
});
