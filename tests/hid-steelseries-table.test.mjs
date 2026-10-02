import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/steelseries-codec.ts');
const { createSteelSeriesSession } = await vite.ssrLoadModule('/lib/protocols/steelseries-session.ts');
const { canApplyHardwareCommand, canDispatchHardwareCommand, performHardwareCommand } =
  await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const report = count => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
const channel = () => ({
  usagePage: 0xffc0,
  usage: 1,
  children: [],
  inputReports: [report(32)],
  outputReports: [report(32)],
  featureReports: [report(514)]
});
const pairs = (...values) => values.map(x => ({ x, y: x }));
const consent = { confirm: true };

// Synthetic transport with literal firmware command layouts.
class Device extends EventTarget {
  vendorId = 0x1038;
  productId = 0x1824;
  collections = [channel()];
  opened = false;
  count = 3;
  active = 2;
  codes = [8, 18, 36, 11, 13];
  dcpi = [0, 0, 0, 0, 0];
  poll = 1;
  sent = [];
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendReport(id, data) {
    assert.equal(id, 0);
    assert.equal(data.length, 32);
    assert.equal(this.opened, true);
    const request = Uint8Array.from(data);
    this.sent.push(request);
    if (this.onSend && (await this.onSend(request)) === false) return;
    const reply = new Uint8Array(32);
    switch (request[0]) {
      case 0x10:
        reply[0] = 0x51;
        break;
      case 0x1b:
        reply.set([0x1b, 0, this.count, this.active, ...this.codes]);
        break;
      case 0x13:
        reply.set([this.codes[request[2]], this.dcpi[request[2]], this.count - 1, this.active - 1]);
        break;
      case 0x14:
        reply[0] = this.poll;
        break;
      case 0x0b:
        this.count = request[2];
        this.active = request[3];
        this.codes = [...request.slice(4, 9)];
        return;
      case 0x04:
        this.poll = request[2];
        return;
      case 0x09:
        return;
      default:
        assert.fail('Unexpected command');
    }
    if (this.onReply) this.onReply(reply, request);
    const storage = new Uint8Array(39);
    storage.set(reply, 4);
    this.dispatchEvent(
      Object.assign(new Event('inputreport'), {
        device: this,
        reportId: 0,
        data: new DataView(storage.buffer, 4, 32)
      })
    );
  }
  writes() {
    return this.sent.filter(row => [0x0b, 0x04, 0x09].includes(row[0]));
  }
}
const session = (device, options = {}) => createSteelSeriesSession(device, { timeoutMs: 1000, ...options });
const config = () => {
  const table = new Uint8Array(32);
  table.set([0x1b, 0, 3, 2, 8, 18, 36, 11, 13]);
  return { table, pollingCode: 3, dcpi: [0, 0, 0, 0, 0] };
};

test('Rival 3 whole-table encoder uses native nonlinear codes and preserves dormant slots', () => {
  const source = config(),
    saved = structuredClone(source);
  const expanded = codec.encodeSteelSeriesDpiTable(source, pairs(200, 400, 800, 1600, 8500));
  assert.deepEqual([...expanded.frame.slice(0, 9)], [0x0b, 0, 5, 2, 4, 8, 18, 36, 197]);
  assert.ok(expanded.frame.slice(9).every(byte => byte === 0));
  assert.equal(expanded.expected.table[0], 0x1b);
  assert.equal(expanded.expected.pollingCode, 3);
  const reduced = codec.encodeSteelSeriesDpiTable(source, pairs(400, 800));
  assert.deepEqual([...reduced.frame.slice(0, 9)], [0x0b, 0, 2, 2, 8, 18, 36, 11, 13]);
  assert.deepEqual(source, saved);
  reduced.expected.dcpi[0] = 1;
  reduced.expected.table[4] = 197;
  assert.deepEqual(source, saved);
});

test('Rival 3 table input requires explicit linked values and cannot remove the active stage', () => {
  const sparse = new Array(3);
  sparse[0] = { x: 400, y: 400 };
  sparse[2] = { x: 800, y: 800 };
  for (const stages of [
    null,
    {},
    [],
    pairs(800),
    pairs(400, 800, 1600, 2000, 3000, 4000),
    sparse,
    [null, null],
    pairs(200, 8501),
    pairs(400, 850),
    [
      { x: 400, y: 400 },
      { x: 800, y: 900 }
    ],
    [
      { x: 400, y: 400 },
      { x: '800', y: '800' }
    ],
    pairs(400, NaN)
  ]) {
    assert.throws(() => codec.encodeSteelSeriesDpiTable(config(), stages));
  }
});

test('Rival 3 full-table command is routed through the unified editor and verified before and after SAVE', async () => {
  const d = new Device(),
    s = session(d);
  try {
    const initial = await s.connect(),
      command = { kind: 'dpiTable', stages: pairs(200, 400, 800, 1600, 8500) };
    assert.deepEqual(initial.dpiTable, {
      min: 200,
      max: 8500,
      step: 100,
      minStages: 1,
      maxStages: 5,
      axes: 'linked'
    });
    assert.equal(canApplyHardwareCommand(initial, command), true);
    assert.equal(canDispatchHardwareCommand(initial, s, command), true);
    const state = await performHardwareCommand(s, command);
    assert.equal(state.dpi.current, 400);
    assert.equal(state.activeDpiStage.current, 2);
    assert.deepEqual(state.telemetry.dpiStages, command.stages);
    assert.deepEqual(d.codes, [4, 8, 18, 36, 197]);
    assert.deepEqual(
      d.writes().map(row => row[0]),
      [0x0b, 0x09]
    );
    const set = d.sent.findIndex(row => row[0] === 0x0b),
      save = d.sent.findIndex(row => row[0] === 0x09);
    for (const requests of [d.sent.slice(set + 1, save), d.sent.slice(save + 1)]) {
      assert.equal(requests.filter(row => row[0] === 0x1b).length, 2);
      assert.equal(requests.filter(row => row[0] === 0x13).length, 10);
      assert.equal(requests.filter(row => row[0] === 0x14).length, 2);
    }
    assert.equal(state.hardwareVerified, false);
  } finally {
    await s.disconnect();
  }
});

test('Rival 3 table shrink retains hidden values and stage selection remains explicit', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const original = [...d.codes];
    let state = await s.setDpiTable(pairs(400, 800), consent);
    assert.equal(d.count, 2);
    assert.equal(d.active, 2);
    assert.deepEqual(d.codes, original);
    const sent = d.sent.length;
    assert.equal(canApplyHardwareCommand(state, { kind: 'dpiTable', stages: pairs(400) }), false);
    await assert.rejects(s.setDpiTable(pairs(400), consent));
    assert.equal(d.sent.length, sent);
    await s.setActiveDpiStage(1, consent);
    state = await s.setDpiTable(pairs(400), consent);
    assert.equal(state.activeDpiStage.current, 1);
    assert.equal(d.count, 1);
    assert.deepEqual(d.codes, original);
  } finally {
    await s.disconnect();
  }
});

test('Rival 3 table invalid input and absent consent do zero I/O; unchanged tables do not save', async () => {
  const d = new Device(),
    s = session(d);
  try {
    const state = await s.connect(),
      sent = d.sent.length;
    await assert.rejects(s.setDpiTable(pairs(400, 800)));
    for (const values of [
      null,
      [],
      pairs(400),
      pairs(400, 850),
      [
        { x: 400, y: 400 },
        { x: 800, y: 900 }
      ]
    ])
      await assert.rejects(s.setDpiTable(values, consent));
    assert.equal(d.sent.length, sent);
    await s.setDpiTable(state.telemetry.dpiStages, consent);
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});

test('Rival 3 table captures input at invocation and rejects queued edits against an older display', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await s.connect();
    const requested = pairs(400, 1600, 3200, 6400);
    const first = s.setDpiTable(requested, consent),
      second = s.setPollingRate(500, consent);
    requested[1].x = 200;
    requested[1].y = 200;
    requested.pop();
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[0].value.dpi.current, 1600);
    assert.equal(d.count, 4);
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.poll, 1);
    assert.deepEqual(
      d.writes().map(row => row[0]),
      [0x0b, 0x09]
    );
  } finally {
    await s.disconnect();
  }
});

for (const fault of ['stale', 'ignored', 'slot-count', 'post-save', 'cancel'])
  test(`Rival 3 table ${fault} does not publish success or repeat a setting write`, async () => {
    const d = new Device(),
      s = session(d);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    try {
      await s.connect();
      if (fault === 'stale') d.codes[4] = 18;
      d.onSend = request => {
        if (fault === 'ignored' && request[0] === 0x0b) return false;
        if (fault === 'post-save' && request[0] === 0x09) d.poll = 2;
        if (fault === 'cancel' && request[0] === 0x0b) {
          s.cancel();
          return false;
        }
      };
      if (fault === 'slot-count')
        d.onReply = (reply, request) => {
          if (request[0] === 0x13 && d.writes().length) reply[2] ^= 1;
        };
      await assert.rejects(s.setDpiTable(pairs(400, 1600, 3200, 6400), consent));
      assert.equal(publications, 1);
      assert.equal(d.sent.filter(row => row[0] === 0x0b).length, fault === 'stale' ? 0 : 1);
      assert.equal(d.sent.filter(row => row[0] === 0x09).length, fault === 'post-save' ? 1 : 0);
    } finally {
      await s.disconnect();
    }
  });
