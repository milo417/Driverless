import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { createPulsarVSession } = await vite.ssrLoadModule('/lib/protocols/pulsar-vmouse-session.ts');
// Synthetic reply bytes follow the independent fixture in hid-pulsar.test.mjs.
class Mouse extends EventTarget {
  vendorId = 0x3710;
  productId = 0x5602;
  opened = false;
  sends = [];
  rate = 4;
  battery = 17;
  charging = 0;
  colors = [
    [1, 255, 0, 0],
    [2, 0, 255, 0]
  ];
  collections = [
    {
      usagePage: 0xff05,
      usage: 1,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: [{ reportId: 14, items: [{ reportSize: 8, reportCount: 63 }] }]
    }
  ];
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id, data) {
    assert.equal(id, 14);
    assert.equal(data.length, 63);
    assert.equal(this.opened, true);
    this.sends.push([...data]);
    if (data[2] === 2) {
      assert.equal(data[1], 3);
      this.colors[data[4] - 1] = [...data.slice(4, 8)];
    }
    this.onSend?.(data);
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 14);
    const q = this.sends.at(-1);
    assert.equal(q[2], 1, 'SET is not its own readback');
    const p = {
      10: [4, 150],
      15: [1],
      20: [1],
      1: [18, 2],
      2: [2, 2],
      3: this.colors[q[4] - 1],
      4: [
        [1, 1, 144, 1, 144, 1],
        [2, 0, 64, 6, 32, 3]
      ][q[4] - 1],
      7: [this.rate],
      8: [1, 0],
      9: [2],
      28: [0],
      24: [0, 0],
      11: [this.battery],
      16: [this.charging],
      30: [1],
      31: [1, 7]
    }[q[1]];
    assert.ok(p);
    const bytes = new Uint8Array(75);
    bytes.set([165, q[1], 0, p.length, ...p], 7);
    return new DataView(bytes.buffer, 7, 63);
  }
  get writes() {
    return this.sends.filter(q => q[2] === 2);
  }
}
const create = d => createPulsarVSession(d, { timeoutMs: 1000, commandIntervalMs: 0 });
const edit = s => s.setDpiColor(1, { r: 1, g: 2, b: 3 }, { confirm: true });
test('Pulsar color healthy write uses one SET and independent complete readback', async () => {
  const d = new Mouse(),
    s = create(d);
  try {
    await s.connect();
    const next = await edit(s);
    assert.equal(next.writeMode, 'experimental-device');
    assert.deepEqual(next.dpiColors.colors[0], { r: 1, g: 2, b: 3 });
    assert.equal(d.writes.length, 1);
    const i = d.sends.findIndex(q => q[2] === 2);
    assert.ok(d.sends.slice(i + 1).some(q => q[1] === 3 && q[2] === 1));
  } finally {
    await s.disconnect();
  }
});
for (const [field, value] of [
  ['battery', 30],
  ['charging', 2]
])
  test(`Pulsar color fresh ${field} readonly prevents SET`, async () => {
    const d = new Mouse(),
      s = create(d);
    try {
      await s.connect();
      d[field] = value;
      let published = 0;
      s.addEventListener('statechange', () => published++);
      await assert.rejects(edit(s), /read-only/);
      assert.equal(d.writes.length, 0);
      assert.equal(published, 0);
    } finally {
      await s.disconnect();
    }
  });
test('Pulsar color cancellation prevents queued SET and a late response publication', async () => {
  const d = new Mouse(),
    s = create(d);
  try {
    await s.connect();
    let published = 0;
    s.addEventListener('statechange', () => published++);
    d.onSend = q => {
      if (q[2] === 1 && q[1] === 10) s.cancel();
    };
    const results = await Promise.allSettled([edit(s), edit(s)]);
    assert.deepEqual(
      results.map(r => r.status),
      ['rejected', 'rejected']
    );
    assert.equal(d.writes.length, 0);
    assert.equal(published, 0);
  } finally {
    await s.disconnect();
  }
});
