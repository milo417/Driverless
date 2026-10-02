import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const c = await vite.ssrLoadModule('/lib/protocols/steelseries-codec.ts');
const { STEELSERIES_DPI_CODES } = await vite.ssrLoadModule('/lib/protocols/steelseries-candidates.ts');
const { createSteelSeriesSession, matchSteelSeriesAdapter } = await vite.ssrLoadModule(
  '/lib/protocols/steelseries-session.ts'
);
const report = count => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
const channel = () => ({
  usagePage: 0xffc0,
  usage: 1,
  children: [],
  inputReports: [report(32)],
  outputReports: [report(32)],
  featureReports: [report(514)]
});
class Device extends EventTarget {
  vendorId = 0x1038;
  productId = 0x1824;
  productName = 'Synthetic Rival 3';
  collections = [channel()];
  opened = false;
  closes = 0;
  sends = [];
  count = 3;
  active = 2;
  slots = [8, 18, 36, 0, 0];
  dcpi = [0, 0, 0, 0, 0];
  poll = 1;
  fw = 81;
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
    this.closes++;
  }
  emit(bytes, id = 0) {
    const event = new Event('inputreport');
    const storage = new Uint8Array(40);
    storage.set(bytes, 3);
    Object.assign(event, { device: this, reportId: id, data: new DataView(storage.buffer, 3, bytes.length) });
    this.dispatchEvent(event);
  }
  async sendReport(id, data) {
    assert.equal(id, 0);
    assert.equal(data.length, 32);
    const bytes = Uint8Array.from(data);
    this.sends.push(bytes);
    if (this.onSend && (await this.onSend(bytes)) === false) return;
    const reply = new Uint8Array(32);
    switch (bytes[0]) {
      case 0x10:
        reply[0] = this.fw;
        break;
      case 0x1b:
        reply.set([0x1b, 0, this.count, this.active, ...this.slots]);
        break;
      case 0x13:
        reply.set([this.slots[bytes[2]], this.dcpi[bytes[2]], this.count - 1, this.active - 1]);
        break;
      case 0x14:
        reply[0] = this.poll;
        break;
      case 0x0b:
        this.count = bytes[2];
        this.active = bytes[3];
        this.slots = Array.from(bytes.slice(4, 9));
        return;
      case 0x04:
        assert.ok(bytes[2] >= 1 && bytes[2] <= 4, 'Never use setter as query');
        this.poll = bytes[2];
        return;
      case 0x09:
        return;
      default:
        throw new Error('Unknown command');
    }
    if (this.onReply) await this.onReply(reply, bytes);
    this.emit(reply);
  }
}
const session = (d, options = {}) => createSteelSeriesSession(d, { timeoutMs: 200, ...options });
const mutations = d => d.sends.filter(b => [0x0b, 0x04, 0x09].includes(b[0]));
test('exact official identity and isolated descriptor required; protected and duplicate channels rejected', () => {
  const d = new Device();
  assert.equal(matchSteelSeriesAdapter(d).hardwareVerified, false);
  for (const mutate of [
    d => (d.productId = 0x184c),
    d => (d.vendorId = 1),
    d => (d.collections[0].usagePage = 1),
    d => (d.collections[0].usagePage = 0xff00),
    d => (d.collections[0].usage = 2),
    d => d.collections[0].children.push(channel()),
    d => d.collections.push(channel()),
    d => (d.collections[0].inputReports[0].reportId = 1),
    d => (d.collections[0].inputReports[0].items[0].reportCount = 64),
    d => d.collections[0].outputReports.push(report(32)),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 513)
  ]) {
    const x = new Device();
    mutate(x);
    assert.equal(matchSteelSeriesAdapter(x), null);
    assert.throws(() => createSteelSeriesSession(x));
  }
});
test('codec verifies every DPI mapping and rejects guessed values and malformed tables', () => {
  assert.equal(STEELSERIES_DPI_CODES.length, 84);
  for (let i = 0; i < 84; i++) {
    const v = 200 + i * 100;
    assert.equal(c.steelSeriesDpi(c.steelSeriesDpiCode(v)), v);
  }
  for (const v of [0, 199, 250, 8501, NaN]) assert.throws(() => c.steelSeriesDpiCode(v));
  const table = new Uint8Array(32);
  table.set([0x1b, 0, 3, 2, 8, 18, 36, 0, 0]);
  const config = { table, pollingCode: 1, dcpi: [0, 0, 0, 0, 0] };
  const { frame, expected } = c.encodeSteelSeriesDpi(config, 2, 1600);
  assert.deepEqual(Array.from(frame.slice(0, 9)), [0x0b, 0, 3, 2, 8, 36, 36, 0, 0]);
  for (let i = 0; i < 32; i++) if (i !== 5) assert.equal(table[i], expected.table[i]);
  for (const change of [
    t => (t[0] = 0),
    t => (t[1] = 1),
    t => (t[2] = 0),
    t => (t[3] = 4),
    t => (t[4] = 7),
    t => (t[31] = 1)
  ]) {
    const x = table.slice();
    change(x);
    assert.throws(() => c.decodeSteelSeriesTable(x));
  }
  assert.throws(() => c.steelSeriesInput(new DataView(new ArrayBuffer(33))));
  assert.equal(c.readSteelSeriesPolling(new Uint8Array(32)).code, null);
  // The tolerant readers still reject framing, echo and padding.
  for (const change of [t => (t[0] = 0), t => (t[1] = 1), t => (t[31] = 1)]) {
    const x = table.slice();
    change(x);
    assert.throws(() => c.readSteelSeriesTable(x), /Invalid SteelSeries DPI table reply\./);
  }
  assert.throws(() => c.readSteelSeriesTable(table.slice(0, 31)), /Invalid SteelSeries DPI table reply\./);
  const polling = new Uint8Array(32);
  polling[0] = 1;
  polling[5] = 1;
  assert.throws(() => c.readSteelSeriesPolling(polling), /Invalid SteelSeries polling reply\./);
});
test('consent gates all I/O; firmware and hardware GETs precede first state', async () => {
  const x = new Device();
  const s = session(x);
  const state = await s.connect();
  assert.equal(state.dpi.current, 800);
  assert.equal(state.pollingRate.current, 1000);
  assert.equal(state.telemetry.activeStage, 2);
  assert.equal(state.telemetry.firmware, '0.81');
  assert.equal(mutations(x).length, 0);
  assert.ok(x.sends.some(b => b[0] === 0x14));
  await assert.rejects(s.setDpi(1600), /confirmation/);
  assert.equal(mutations(x).length, 0);
  await s.disconnect();
});
test('unreviewed firmware, recovery silence, malformed replies and hidden DCPI fail closed', async () => {
  // 'unknown' (an unreviewed DPI code) moved out of this list deliberately: it is a value,
  // and the firmware's own 1B handler sends whatever is in RAM without checking it. It now
  // costs the settings instead of the device - see the tolerant-read test below.
  for (const mode of ['firmware', 'silent', 'short', 'dcpi']) {
    const d = new Device();
    if (mode === 'firmware') d.fw = 37;
    if (mode === 'silent') d.onSend = () => false;
    if (mode === 'short')
      d.onSend = () => {
        d.emit(new Uint8Array(31));
        return false;
      };
    if (mode === 'dcpi') d.dcpi[4] = 0xaa;
    const s = session(d);
    let states = 0;
    s.addEventListener('statechange', () => states++);
    await assert.rejects(s.connect());
    assert.equal(states, 0);
    assert.equal(mutations(d).length, 0);
    assert.equal(d.opened, false);
  }
});
test('DPI write preserves other slots, active/count, verifies live then saves and independently reads', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  const result = await s.setDpi(1600, { confirm: true });
  assert.equal(result.dpi.current, 1600);
  assert.deepEqual(d.slots, [8, 36, 36, 0, 0]);
  assert.equal(d.active, 2);
  assert.equal(d.count, 3);
  assert.deepEqual(
    mutations(d).map(b => b[0]),
    [0x0b, 0x09]
  );
  const save = d.sends.findIndex(b => b[0] === 0x09);
  assert.ok(d.sends.slice(save + 1).some(b => b[0] === 0x1b));
  assert.ok(d.sends.slice(save + 1).some(b => b[0] === 0x14));
  await s.disconnect();
});
test('polling writes validated code, no-op never stores', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  await s.setDpi(800, { confirm: true });
  await s.setPollingRate(1000, { confirm: true });
  assert.equal(mutations(d).length, 0);
  const result = await s.setPollingRate(125, { confirm: true });
  assert.equal(result.pollingRate.current, 125);
  assert.deepEqual(
    mutations(d).map(b => Array.from(b.slice(0, 3))),
    [
      [4, 0, 4],
      [9, 0, 0]
    ]
  );
  await s.disconnect();
});
test('queued edits retain invocation snapshot and cannot adopt first edit silently', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  const results = await Promise.allSettled([
    s.setDpi(1600, { confirm: true }),
    s.setPollingRate(500, { confirm: true })
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /displayed/);
  assert.equal(d.poll, 1);
  assert.deepEqual(
    mutations(d).map(b => b[0]),
    [0x0b, 0x09]
  );
});
test('stale UI rejects before write and live readback mismatch prevents flash and publication', async () => {
  for (const mode of ['stale', 'live', 'save']) {
    const d = new Device();
    const s = session(d);
    let states = 0;
    s.addEventListener('statechange', () => states++);
    await s.connect();
    if (mode === 'stale') d.active = 1;
    if (mode === 'live') d.onSend = b => (b[0] === 0x0b ? false : undefined);
    if (mode === 'save')
      d.onSend = b => {
        if (b[0] === 9) d.poll = 2;
      };
    await assert.rejects(s.setDpi(1600, { confirm: true }));
    assert.equal(states, 1);
    assert.equal(d.opened, false);
    assert.equal(d.sends.filter(b => b[0] === 9).length, mode === 'save' ? 1 : 0);
  }
});
test('timeout, cancellation and unplug reject queued operations without followup writes', async () => {
  for (const mode of ['timeout', 'cancel', 'unplug']) {
    const d = new Device();
    const hid = new EventTarget();
    const s = session(d, { hidApi: hid });
    await s.connect();
    d.onSend = () => {
      if (mode === 'cancel') s.cancel();
      if (mode === 'unplug') {
        const e = new Event('disconnect');
        Object.assign(e, { device: d });
        hid.dispatchEvent(e);
      }
      return false;
    };
    const results = await Promise.allSettled([s.read(), s.setDpi(1600, { confirm: true })]);
    assert.ok(results.every(r => r.status === 'rejected'));
    assert.equal(mutations(d).length, 0);
    assert.equal(d.opened, false);
  }
});
test('ownership survives late open until cleanup and competitors do not close the owner', async () => {
  const d = new Device();
  const owner = session(d);
  await owner.connect();
  await assert.rejects(session(d).connect(), /already open/);
  assert.equal(d.opened, true);
  await owner.disconnect();
  const late = new Device();
  let finish;
  late.open = () =>
    new Promise(resolve => {
      finish = () => {
        late.opened = true;
        resolve();
      };
    });
  const s = session(late);
  await assert.rejects(s.connect(), /timed out/);
  await assert.rejects(session(late).connect(), /already open/);
  finish();
  await new Promise(r => setTimeout(r, 5));
  assert.equal(late.opened, false);
  assert.equal(late.sends.length, 0);
});
test('unsolicited or wrong-report input closes session and descriptor mutation stops I/O', async () => {
  for (const mode of ['unsolicited', 'wrong', 'descriptor']) {
    const d = new Device();
    const s = session(d);
    await s.connect();
    if (mode === 'unsolicited') d.emit(new Uint8Array(32));
    if (mode === 'wrong')
      d.onSend = () => {
        d.emit(new Uint8Array(32), 1);
        return false;
      };
    if (mode === 'descriptor') d.collections[0].usagePage = 1;
    await assert.rejects(s.read());
    assert.equal(d.opened, false);
    assert.equal(mutations(d).length, 0);
  }
});

test('failed close retains the actual session until explicit retry and never closes a replacement', async () => {
  const device = new Device();
  const first = session(device);
  await first.connect();
  const finishClose = device.close.bind(device);
  device.close = async () => {
    throw new Error('OS refused close');
  };
  await assert.rejects(first.disconnect(), /OS refused close/);
  assert.equal(device.opened, true);
  const competing = session(device);
  await assert.rejects(competing.connect());
  await competing.disconnect();
  assert.equal(device.opened, true);
  device.close = finishClose;
  await first.disconnect();
  assert.equal(device.opened, false);
  const replacement = session(device);
  await replacement.connect();
  await first.disconnect();
  assert.equal(device.opened, true);
  await replacement.disconnect();
  assert.equal(device.opened, false);
});

test('active-stage encoder changes only the one-based selector and preserves all five codes', () => {
  const table = new Uint8Array(32);
  table.set([0x1b, 0, 3, 2, 8, 18, 36, 8, 18]);
  const config = { table, pollingCode: 4, dcpi: [0, 0, 0, 0, 0] },
    saved = structuredClone(config);
  const { frame, expected } = c.encodeSteelSeriesActiveStage(config, 1);
  assert.deepEqual([...frame.slice(0, 9)], [0x0b, 0, 3, 1, 8, 18, 36, 8, 18]);
  assert.ok(frame.slice(9).every(value => value === 0));
  for (let i = 0; i < 32; i++) {
    assert.equal(frame[i], i === 0 ? 0x0b : i === 3 ? 1 : table[i]);
    assert.equal(expected.table[i], i === 3 ? 1 : table[i]);
  }
  assert.equal(expected.pollingCode, 4);
  assert.deepEqual(expected.dcpi, [0, 0, 0, 0, 0]);
  assert.deepEqual(config, saved);
  expected.dcpi[0] = 1;
  expected.table[4] = 0;
  assert.deepEqual(config, saved);
  for (const value of [0, 4, 1.5, NaN, Infinity, '1', null])
    assert.throws(() => c.encodeSteelSeriesActiveStage(config, value));
  const malformed = table.slice();
  malformed[31] = 1;
  assert.throws(() => c.encodeSteelSeriesActiveStage({ ...config, table: malformed }, 1));
});
test('active-stage switch publishes actual DPI, preserves hidden slots and verifies before and after save', async () => {
  const d = new Device();
  d.slots[3] = 8;
  d.slots[4] = 18;
  d.poll = 3;
  const s = session(d);
  try {
    const initial = await s.connect();
    assert.deepEqual(initial.activeDpiStage, { current: 2, options: [1, 2, 3] });
    const slots = [...d.slots];
    const result = await s.setActiveDpiStage(1, { confirm: true });
    assert.deepEqual(result.activeDpiStage, { current: 1, options: [1, 2, 3] });
    assert.equal(result.telemetry.activeStage, 1);
    assert.equal(result.dpi.current, 400);
    assert.equal(result.telemetry.dpiX, 400);
    assert.equal(result.telemetry.dpiY, 400);
    assert.deepEqual(d.slots, slots);
    assert.deepEqual(d.dcpi, [0, 0, 0, 0, 0]);
    assert.equal(d.count, 3);
    assert.equal(d.poll, 3);
    assert.deepEqual(result.telemetry.dpiStages, initial.telemetry.dpiStages);
    assert.deepEqual(
      mutations(d).map(bytes => bytes[0]),
      [0x0b, 0x09]
    );
    const set = d.sends.findIndex(bytes => bytes[0] === 0x0b),
      save = d.sends.findIndex(bytes => bytes[0] === 0x09);
    for (const commands of [d.sends.slice(set + 1, save), d.sends.slice(save + 1)]) {
      assert.equal(commands.filter(bytes => bytes[0] === 0x1b).length, 2);
      assert.equal(commands.filter(bytes => bytes[0] === 0x13).length, 10);
      assert.equal(commands.filter(bytes => bytes[0] === 0x14).length, 2);
    }
    assert.equal((await s.setActiveDpiStage(3, { confirm: true })).dpi.current, 1600);
  } finally {
    await s.disconnect();
  }
});
test('active-stage invalid values and absent consent do zero I/O; no-op never writes or saves', async () => {
  const d = new Device(),
    s = session(d);
  try {
    await assert.rejects(s.setActiveDpiStage(1, { confirm: true }), /Connect/);
    assert.equal(d.sends.length, 0);
    await s.connect();
    const sends = d.sends.length;
    await assert.rejects(s.setActiveDpiStage(1), /confirmation/);
    for (const stage of [0, 4, -1, 2.5, NaN, Infinity, '1', null])
      await assert.rejects(s.setActiveDpiStage(stage, { confirm: true }));
    assert.equal(d.sends.length, sends);
    assert.equal(d.opened, true);
    const state = await s.setActiveDpiStage(2, { confirm: true });
    assert.equal(state.activeDpiStage.current, 2);
    assert.equal(mutations(d).length, 0);
  } finally {
    await s.disconnect();
  }
});
test('active-stage writes reject stale snapshots and inconsistent per-slot active replies before save', async () => {
  await Promise.all(
    ['stale', 'slot-active', 'ignored'].map(async mode => {
      const d = new Device(),
        s = session(d);
      let states = 0;
      s.addEventListener('statechange', () => states++);
      try {
        await s.connect();
        if (mode === 'stale') d.active = 1;
        if (mode === 'ignored') d.onSend = bytes => (bytes[0] === 0x0b ? false : undefined);
        if (mode === 'slot-active')
          d.onReply = (reply, bytes) => {
            if (bytes[0] === 0x13 && mutations(d).some(frame => frame[0] === 0x0b)) reply[3] = 1;
          };
        await assert.rejects(
          s.setActiveDpiStage(3, { confirm: true }),
          /displayed|preset changed|live readback/
        );
        assert.equal(states, 1);
        assert.equal(
          d.sends.some(bytes => bytes[0] === 0x09),
          false
        );
        assert.equal(mutations(d).length, mode === 'stale' ? 0 : 1);
        assert.equal(d.opened, false);
      } finally {
        await s.disconnect();
      }
    })
  );
});
test('active-stage post-save mutation never publishes success and queued edits retain invocation state', async () => {
  const d = new Device(),
    s = session(d);
  let states = 0;
  s.addEventListener('statechange', () => states++);
  try {
    await s.connect();
    d.onSend = bytes => {
      if (bytes[0] === 0x09) d.active = 2;
    };
    await assert.rejects(s.setActiveDpiStage(1, { confirm: true }), /post-save readback/);
    assert.equal(states, 1);
    assert.deepEqual(
      mutations(d).map(bytes => bytes[0]),
      [0x0b, 0x09]
    );
  } finally {
    await s.disconnect();
  }
  const queued = new Device(),
    q = session(queued);
  try {
    await q.connect();
    const results = await Promise.allSettled([
      q.setDpi(1600, { confirm: true }),
      q.setActiveDpiStage(1, { confirm: true })
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /displayed/);
    assert.equal(queued.active, 2);
    assert.deepEqual(
      mutations(queued).map(bytes => bytes[0]),
      [0x0b, 0x09]
    );
  } finally {
    await q.disconnect();
  }
});

test('a SteelSeries value this build cannot read costs the settings, not the device', async () => {
  // Evidence is the firmware itself. Its 1B handler at file offset 0x1230 reads seven bytes
  // out of RAM, adds one to two of them and sends; it validates nothing. Its 0B setter at
  // 0x1108 is where `cmp #5 / bls` lives, and even there the five DPI codes are stored raw.
  const code = new Device();
  code.slots[0] = 7; // an unreviewed DPI code in an enabled stage
  {
    const d = code;
    const s = session(d);
    const state = await s.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(d.opened, true, 'the device stays open');
    assert.equal(state.dpi, undefined);
    assert.equal(state.activeDpiStage, undefined);
    assert.equal(state.telemetry.dpiStages, undefined);
    assert.equal(state.dpiTable, undefined);
    assert.ok(
      state.featureIssues.some(issue => /DPI code 7/.test(issue.message)),
      JSON.stringify(state.featureIssues)
    );
    // The polling rate came from a different reply and is unaffected.
    assert.equal(state.pollingRate.current, 1000);
    await assert.rejects(s.setDpi(1600, { confirm: true }), /read-only/);
    await assert.rejects(s.setActiveDpiStage(1, { confirm: true }), /read-only/);
    assert.equal(mutations(d).length, 0);
    await s.disconnect();
  }

  const count = new Device();
  count.count = 6;
  count.active = 6; // above the 5 the firmware's setter allows
  {
    const s = session(count);
    const state = await s.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.dpi, undefined);
    assert.ok(state.featureIssues.some(issue => /stage count 6/.test(issue.message)));
    assert.equal(mutations(count).length, 0);
    await s.disconnect();
  }

  const poll = new Device();
  poll.poll = 5; // the firmware names 1, 2, 4 and 8 only
  {
    const s = session(poll);
    const state = await s.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(state.pollingRate, undefined);
    assert.equal(state.telemetry.pollingRateHz, undefined);
    assert.ok(state.featureIssues.some(issue => /polling code 5/.test(issue.message)));
    // The DPI table came from a different reply and is unaffected.
    assert.equal(state.dpi.current, 800);
    await assert.rejects(s.setPollingRate(1000, { confirm: true }), /read-only/);
    assert.equal(mutations(poll).length, 0);
    await s.disconnect();
  }
});

test('a device that stops decoding after display refuses the edit as stale and ends the session', async () => {
  const d = new Device();
  const s = session(d);
  const ended = [];
  s.addEventListener('disconnect', event => ended.push(event.detail));
  try {
    assert.equal((await s.connect()).writeMode, 'experimental-device');
    d.slots[0] = 7; // an unreviewed DPI code in an enabled stage: the fresh read no longer decodes
    const refusal = await s.setDpi(1600, { confirm: true }).then(
      () => assert.fail('the edit was accepted'),
      error => error
    );
    assert.equal(refusal.code, 'stale');
    assert.equal(mutations(d).length, 0);
    assert.equal(ended.length, 1);
    assert.equal(ended[0], refusal);
    assert.equal(d.opened, false);
  } finally {
    await s.disconnect();
  }
});
