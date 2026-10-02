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
const yes = { confirm: true };
function reply(q, payload, status = 0) {
  const raw = new Uint8Array(77);
  raw.set([165, q[1], status, payload.length, ...payload], 7);
  return new DataView(raw.buffer, 7, 63);
}
// Literal synthetic frames. No production encoder constructs a reply.
class Mouse extends EventTarget {
  vendorId = 0x3710;
  productId = 0x5602;
  opened = false;
  sends = [];
  mouse = [1, 7];
  dongle = 1;
  profile = 1;
  rate = 4;
  battery = 17;
  charging = 0;
  pid = 0x9604;
  firmware = [18, 2];
  sensor = [1, 0];
  colors = [
    [1, 255, 0, 0],
    [2, 0, 255, 0]
  ];
  stages = [
    [1, 1, 144, 1, 144, 1],
    [2, 0, 64, 6, 32, 3]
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
    const q = [...data];
    this.sends.push(q);
    if (q[2] === 2) {
      assert.ok([3, 30, 31].includes(q[1]));
      if (q[1] === 31) this.mouse = q.slice(4, 6);
      if (q[1] === 30) this.dongle = q[4];
      if (q[1] === 3) this.colors[q[4] - 1] = q.slice(4, 8);
    }
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 14);
    const q = this.sends.at(-1);
    assert.equal(q[2], 1, 'Readback needs an independent GET');
    return this.response(q);
  }
  response(q) {
    if (q[1] === 30 || q[1] === 31) {
      const value = q[1] === 30 ? (this.dongle === undefined ? undefined : [this.dongle]) : this.mouse;
      return reply(q, value ?? [], value === undefined ? 4 : 0);
    }
    const p = {
      10: [this.pid & 255, this.pid >>> 8],
      15: [1],
      20: [this.profile],
      1: this.firmware,
      2: [2, 2],
      3: this.colors[q[4] - 1],
      4: this.stages[q[4] - 1],
      7: [this.rate],
      8: this.sensor,
      9: [2],
      28: [0],
      24: [0, 0],
      11: [this.battery],
      16: [this.charging]
    }[q[1]];
    assert.ok(p, `Unsupported fixture command ${q[1]}`);
    return reply(q, p);
  }
  get writes() {
    return this.sends.filter(q => q[2] === 2);
  }
}
const create = (d, options = {}) =>
  createPulsarVSession(d, { timeoutMs: 1000, commandIntervalMs: 0, ...options });
const apply = (s, id = 'mouseLed') =>
  s.setSettingGroup(id, id === 'mouseLed' ? { enabled: 0, brightness: 3 } : { enabled: 0 }, yes);

for (const id of ['mouseLed', 'dongleLed'])
  for (const [field, value] of [
    ['battery', 30],
    ['charging', 2]
  ])
    test(`Pulsar LED ${id} fresh ${field} readonly blocks SET`, async () => {
      const d = new Mouse(),
        s = create(d);
      try {
        await s.connect();
        d[field] = value;
        let states = 0;
        s.addEventListener('statechange', () => states++);
        await assert.rejects(apply(s, id), /read-only/);
        assert.equal(d.writes.length, 0);
        assert.equal(states, 0);
      } finally {
        await s.disconnect();
      }
    });
