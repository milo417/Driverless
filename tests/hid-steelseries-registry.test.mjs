import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { AeroxDevice, aeroxChannel } from './helpers/steelseries-aerox-device.mjs';

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const registry = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const aerox = await vite.ssrLoadModule('/lib/protocols/steelseries-aerox-session.ts');
const rival = await vite.ssrLoadModule('/lib/protocols/steelseries-session.ts');
const hid = await vite.ssrLoadModule('/lib/hid.ts');
const options = { confirmRead: true, timeoutMs: 100, hidApi: new EventTarget() };

class RivalDevice extends EventTarget {
  vendorId = 0x1038; productId = 0x1824; productName = 'Synthetic Rival 3'; opened = false; sent = [];
  collections = [aeroxChannel()];
  constructor() {
    super();
    for (const key of ['inputReports', 'outputReports']) this.collections[0][key][0].items[0].reportCount = 32;
  }
  async open() { this.opened = true; }
  async close() { this.opened = false; }
  async sendReport(id, data) {
    assert.equal(id, 0); assert.equal(data.length, 32);
    const request = Uint8Array.from(data); this.sent.push(request);
    const reply = new Uint8Array(32), codes = [8, 18, 36, 0, 0];
    switch (request[0]) {
      case 0x10: reply[0] = 0x51; break;
      case 0x1b: reply.set([0x1b, 0, 3, 2, ...codes]); break;
      case 0x13: reply.set([codes[request[2]], 0, 2, 1]); break;
      case 0x14: reply[0] = 1; break;
      default: assert.fail('Registry read test must never write');
    }
    this.dispatchEvent(Object.assign(new Event('inputreport'), { device: this, reportId: 0, data: new DataView(reply.buffer) }));
  }
}

test('formal registry references the exact Aerox exports and preserves the Rival driver', () => {
  const entry = registry.MOUSE_DRIVERS.find(item => item.id === 'steelseries-aerox3');
  assert.ok(entry); assert.equal(entry.match, aerox.matchSteelSeriesAerox3Adapter); assert.equal(entry.create, aerox.createSteelSeriesAerox3Session);
  assert.deepEqual(entry.adapterIds, ['steelseries-aerox3']); assert.ok(Object.isFrozen(entry));
  const existing = registry.MOUSE_DRIVERS.find(item => item.id === 'steelseries');
  assert.equal(existing.match, rival.matchSteelSeriesAdapter); assert.equal(existing.create, rival.createSteelSeriesSession);
  assert.deepEqual(existing.adapterIds, ['steelseries-rival3']);
});

test('formal registry and public HID exports resolve exact Aerox without I/O or product-name reliance', () => {
  const d = new AeroxDevice(); d.productName = 'Untrusted arbitrary name';
  assert.equal(registry.resolveMouseDriver(d)?.driver.id, 'steelseries-aerox3');
  assert.equal(hid.matchRuntimeAdapter(d)?.adapterId, 'steelseries-aerox3');
  assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0);
  const selected = registry.prepareMouseChooserSelection([d]);
  assert.equal(selected.length, 1); assert.equal(selected[0], d); assert.equal(d.sent.length, 0);
});

test('registry rejects nearby SteelSeries IDs, bootloader, sync and malformed descriptors', () => {
  const mutations = [
    d => d.vendorId = 0x1039, d => d.productId = 0x1837, d => d.productId = 0x1838,
    d => d.productId = 0x1824, d => d.collections[0].usagePage = 0xff00,
    d => d.collections[0].usage = 2, d => d.collections.push(aeroxChannel()),
    d => d.collections[0].children.push(aeroxChannel()),
    d => d.collections[0].inputReports[0].items[0].reportCount = 32,
    d => d.collections[0].outputReports[0].reportId = 1,
    d => d.collections[0].featureReports[0].items[0].reportCount = 513,
    d => d.collections[0].inputReports[0].items = [null],
    d => d.collections[0].inputReports[0].items = { length: 1, 0: { reportSize: 8, reportCount: 64 } },
    d => d.collections[0].inputReports = [null],
  ];
  for (const mutate of mutations) {
    const d = new AeroxDevice(); mutate(d);
    assert.equal(registry.matchRuntimeAdapter(d), null); assert.throws(() => registry.createMouseSession(d, options));
    assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0);
  }
});

test('registry factory retains explicit read confirmation before opening the device', async () => {
  const d = new AeroxDevice(), s = registry.createMouseSession(d);
  try { await assert.rejects(s.connect(), /confirmation/); assert.equal(d.openCalls, 0); assert.equal(d.sent.length, 0); }
  finally { await s.disconnect(); }
});

test('public ordinary connection path verifies full firmware and preserves independent readback', async () => {
  const d = new AeroxDevice(), selected = hid.prepareMouseChooserSelection([d]);
  const s = hid.createMouseSession(selected[0], options);
  try {
    const initial = await s.connect();
    assert.equal(initial.adapterId, 'steelseries-aerox3'); assert.equal(initial.telemetry.firmware, '1.0.22 +1922679c');
    assert.equal(initial.hardwareVerified, false); assert.equal(d.sent[0][0], 0x90); assert.equal(d.writes().length, 0);
    await assert.rejects(s.setPollingRate(500), /confirmation/);
    const next = await s.setPollingRate(500, { confirm: true });
    assert.equal(next.pollingRate.current, 500); assert.deepEqual(d.writes().map(row => row[0]), [0x2b, 0x11]);
    const save = d.sent.findIndex(row => row[0] === 0x11);
    assert.equal(d.sent.slice(save + 1).filter(row => row[0] === 0xab).length, 2);
  } finally { await s.disconnect(); }
});

test('registry candidate with wrong firmware cannot publish settings or send SET', async () => {
  for (const version of ['1.0.21 +1922679c', '1.0.22 +00000000', '1.0.22']) {
    const d = new AeroxDevice(); d.firmware = version;
    const s = registry.createMouseSession(d, options); let states = 0;
    s.addEventListener('statechange', () => states++);
    try { await assert.rejects(s.connect(), /firmware/); assert.equal(states, 0); assert.deepEqual(d.sent.map(row => row[0]), [0x90]); }
    finally { await s.disconnect(); }
  }
});

test('existing Rival 3 still routes to its original factory and reads 32-byte firmware 0.81', async () => {
  const d = new RivalDevice();
  assert.equal(registry.resolveMouseDriver(d)?.driver.id, 'steelseries');
  const s = registry.createMouseSession(d, options);
  try {
    const state = await s.connect();
    assert.equal(state.adapterId, 'steelseries-rival3'); assert.equal(state.telemetry.firmware, '0.81'); assert.equal(state.dpi.current, 800);
    assert.ok(d.sent.every(row => row.length === 32)); assert.equal(aerox.matchSteelSeriesAerox3Adapter(d), null);
  } finally { await s.disconnect(); }
});
