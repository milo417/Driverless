import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';
const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const c = await vite.ssrLoadModule('/lib/protocols/gwolves-codec.ts');
const { matchGwolvesAdapter, createGwolvesSession } = await vite.ssrLoadModule(
  '/lib/protocols/gwolves-session.ts'
);
const { canDispatchHardwareWrite, performHardwareWrite } = await vite.ssrLoadModule(
  '/lib/protocols/control-actions.ts'
);
const channel = () => ({
  usagePage: 0xff02,
  usage: 2,
  children: [],
  featureReports: [],
  inputReports: [{ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] }],
  outputReports: [{ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] }]
});
function scalar(bytes, offset, value) {
  bytes[offset] = value;
  bytes[offset + 1] = (85 - value) & 255;
}
function stage(bytes, index, x, y = x) {
  const a = x / 50 - 1,
    b = y / 50 - 1;
  const flags = ((a >> 8) << 2) | ((b >> 8) << 6);
  bytes.set([a & 255, b & 255, flags, (85 - (a & 255) - (b & 255) - flags) & 255], 12 + index * 4);
}
function profile() {
  const bytes = Uint8Array.from({ length: 44 }, (_, i) => i * 3);
  scalar(bytes, 0, 1);
  scalar(bytes, 2, 3);
  scalar(bytes, 4, 0);
  stage(bytes, 0, 1600);
  stage(bytes, 1, 800, 850);
  stage(bytes, 2, 12850, 26000);
  return bytes;
}
function crc(bytes) {
  bytes[15] = (85 - 8 - bytes.slice(0, 15).reduce((a, b) => a + b, 0)) & 255;
  return bytes;
}
class Device extends EventTarget {
  vendorId = 0x33e4;
  productId = 0x5618;
  productName = 'Synthetic HTX';
  collections = [channel()];
  opened = false;
  closes = 0;
  sends = [];
  bytes = profile();
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
    this.closes++;
  }
  emit(data, reportId = 8, device = this) {
    const event = new Event('inputreport');
    Object.assign(event, {
      device,
      reportId,
      data: new DataView(data.buffer, data.byteOffset, data.byteLength)
    });
    this.dispatchEvent(event);
  }
  respond(packet) {
    const response = Uint8Array.from(packet);
    const address = (packet[2] << 8) | packet[3];
    if (packet[0] === 8) response.set(this.bytes.subarray(address, address + packet[4]), 5);
    else this.bytes.set(packet.subarray(5, 5 + packet[4]), address);
    this.emit(crc(response));
  }
  async sendReport(id, data) {
    assert.equal(id, 8);
    assert.equal(this.opened, true);
    const packet = Uint8Array.from(data);
    this.sends.push(packet);
    if (this.onSend) return this.onSend(packet);
    this.respond(packet);
  }
}
const session = (d, options = {}) => createGwolvesSession(d, { timeoutMs: 200, ...options });
const writes = d => d.sends.filter(p => p[0] === 7);

test('only wired HTX PID matches unique FF02 input/output report8 exactly16 payload bytes', () => {
  assert.ok(matchGwolvesAdapter(new Device()));
  for (const mutate of [
    d => (d.productId = 0x3854),
    d => (d.productId = 0x5619),
    d => (d.vendorId = 0x1234),
    d => (d.collections[0].usagePage = 0xff01),
    d => (d.collections[0].usage = 65536),
    d => (d.collections[0].inputReports[0].items[0].reportCount = 17),
    d => (d.collections[0].outputReports = []),
    d => d.collections.push(channel()),
    d => d.collections[0].outputReports.push(d.collections[0].outputReports[0])
  ]) {
    const d = new Device();
    mutate(d);
    assert.equal(matchGwolvesAdapter(d), null);
    assert.throws(() => session(d));
  }
  const d = new Device();
  d.collections[0].children.push({ ...channel(), children: [] });
  assert.equal(matchGwolvesAdapter(d), null);
});
test('captured1650 DPI packet independently matches encoder and exact echoed acknowledgement', () => {
  const expected = [7, 0, 0, 12, 4, 32, 32, 0, 21, 0, 0, 0, 0, 0, 0, 225];
  const result = c.encodeGWolvesDpi(c.decodeGWolvesProfile(profile()), { x: 1650, y: 1650 });
  assert.deepEqual([...result.frame], expected);
  assert.deepEqual(
    [...c.decodeGWolvesReply(new DataView(Uint8Array.from(expected).buffer), result.frame)],
    []
  );
  for (let i = 0; i < 44; i++) if (i < 12 || i > 15) assert.equal(result.expected[i], profile()[i]);
});
test('actual captured read response proves scalar0 plus checksum85, not active-stage85', () => {
  const request = c.encodeGWolvesRead(4, 2);
  assert.deepEqual([...request], [8, 0, 0, 4, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 63]);
  const response = Uint8Array.from([8, 0, 0, 4, 2, 0, 85, 0, 0, 0, 0, 0, 0, 0, 0, 234]);
  assert.deepEqual([...c.decodeGWolvesReply(new DataView(response.buffer), request)], [0, 85]);
});
test('only reviewed read ranges accepted; strict framing/checksum/status reject invalid replies; SET does not require unproven echo', () => {
  for (const [address, length] of [
    [-1, 1],
    [44, 1],
    [0, 11],
    [0, 0],
    [NaN, 1],
    [40, 5]
  ])
    assert.throws(() => c.encodeGWolvesRead(address, length));
  const request = c.encodeGWolvesRead(0, 2);
  const response = crc(Uint8Array.from(request));
  for (const len of [0, 15, 17, 64])
    assert.throws(() => c.decodeGWolvesReply(new DataView(new ArrayBuffer(len)), request));
  const bad = Uint8Array.from(response);
  bad[15] ^= 1;
  assert.throws(() => c.decodeGWolvesReply(new DataView(bad.buffer), request), /checksum/);
  bad[1] = 1;
  crc(bad);
  assert.throws(() => c.decodeGWolvesReply(new DataView(bad.buffer), request), /rejected/);
  const stale = Uint8Array.from(response);
  stale[3] = 2;
  crc(stale);
  assert.equal(c.decodeGWolvesReply(new DataView(stale.buffer), request), null);
  const write = c.encodeGWolvesDpi(c.decodeGWolvesProfile(profile()), { x: 1650, y: 1650 }).frame;
  const wrong = Uint8Array.from(write);
  wrong[5]++;
  crc(wrong);
  assert.deepEqual([...c.decodeGWolvesReply(new DataView(wrong.buffer), write)], []);
});
test('profile scalar/stage validation never falls back to800 DPI or1000 Hz', () => {
  for (const mutate of [
    p => (p[1] ^= 1),
    p => scalar(p, 0, 3),
    p => scalar(p, 2, 0),
    p => scalar(p, 2, 8),
    p => scalar(p, 4, 3),
    p => (p[15] ^= 1),
    p => {
      p[14] = 1;
      p[15] = (85 - p[12] - p[13] - 1) & 255;
    },
    p => stage(p, 0, 32050),
    p => stage(p, 1, 800, 32050)
  ]) {
    const p = profile();
    mutate(p);
    assert.throws(() => c.decodeGWolvesProfile(p));
  }
  const parsed = c.decodeGWolvesProfile(profile());
  assert.deepEqual(parsed.stages[1], { x: 800, y: 850 });
  assert.deepEqual(parsed.stages[2], { x: 12850, y: 26000 });
  assert.equal(parsed.activeStage, 0);
});
test('DPI high bits and all seven rate codes preserve every unrelated byte', () => {
  const parsed = c.decodeGWolvesProfile(profile());
  // FIX-01 raised the ceiling to 32000; FIX-04 made a bare number mean "set X and
  // keep the device's Y". Integration runs the wider range through both meanings:
  // the scalar form must leave stage 0's original Y of 1600 untouched.
  for (const value of [50, 12800, 12850, 25600, 26000, 26050, 30000, 32000]) {
    const single = c.decodeGWolvesProfile(c.encodeGWolvesDpi(parsed, value).expected).stages[0];
    assert.equal(single.x, value);
    assert.equal(single.y, 1600);
    const paired = c.decodeGWolvesProfile(c.encodeGWolvesDpi(parsed, { x: value, y: value }).expected)
      .stages[0];
    assert.equal(paired.x, value);
    assert.equal(paired.y, value);
  }
  for (const value of [0, 51, 32050, NaN, 1.5]) {
    assert.throws(() => c.encodeGWolvesDpi(parsed, value));
    assert.throws(() => c.encodeGWolvesDpi(parsed, { x: value, y: value }));
  }
  for (const [rate, code] of [
    [125, 8],
    [250, 4],
    [500, 2],
    [1000, 1],
    [2000, 16],
    [4000, 32],
    [8000, 64]
  ]) {
    const e = c.encodeGWolvesPolling(parsed, rate);
    assert.equal(e.expected[0], code);
    assert.equal(e.expected[1], (85 - code) & 255);
    assert.equal(c.decodeGWolvesProfile(e.expected).pollingRateHz, rate);
    assert.deepEqual(e.expected.slice(2), parsed.bytes.slice(2));
  }
  assert.throws(() => c.encodeGWolvesPolling(parsed, 3000));
});
test('all seven enabled DPI records can be addressed without changing selection or other bytes', () => {
  const bytes = profile();
  scalar(bytes, 2, 7);
  scalar(bytes, 4, 3);
  for (let index = 0; index < 7; index++) stage(bytes, index, (index + 1) * 400);
  const parsed = c.decodeGWolvesProfile(bytes);
  for (let selected = 1; selected <= 7; selected++) {
    const { frame, expected } = c.encodeGWolvesDpi(parsed, { x: 26000, y: 26000 }, selected),
      offset = 12 + (selected - 1) * 4;
    assert.equal(frame[2], 0);
    assert.equal(frame[3], offset);
    assert.equal(frame[4], 4);
    const after = c.decodeGWolvesProfile(expected);
    assert.deepEqual(after.stages[selected - 1], { x: 26000, y: 26000 });
    assert.equal(after.activeStage, 3);
    for (let index = 0; index < bytes.length; index++)
      if (index < offset || index > offset + 3) assert.equal(expected[index], bytes[index]);
  }
  for (const selected of [0, 8, -1, 1.5, NaN])
    assert.throws(() => c.encodeGWolvesDpi(parsed, 800, selected), /stage/);
});
test('per-write consent required, returned state mutation cannot change stored snapshot', async () => {
  const d = new Device();
  const s = session(d);
  const state = await s.connect();
  assert.equal(state.hardwareVerified, false);
  assert.equal(state.identityVerified, false);
  assert.equal(state.dpi.current, 1600);
  assert.equal(state.telemetry.dpiStages[1].y, 850);
  state.dpi.current = 600;
  state.telemetry.dpiStages[0].x = 600;
  await assert.rejects(s.setDpi(800), /confirmation/);
  await assert.rejects(s.setPollingRate(500), /confirmation/);
  assert.equal(writes(d).length, 0);
  await s.disconnect();
});
test('DPI transaction targets actual active stage, confirms full snapshot, publishes only afterward', async () => {
  const d = new Device();
  scalar(d.bytes, 4, 1);
  const original = Uint8Array.from(d.bytes);
  const s = session(d);
  let published = 0;
  s.addEventListener('statechange', () => published++);
  await s.connect();
  const state = (await s.setDpi(26000, { confirm: true })).state;
  assert.equal(published, 2);
  assert.equal(state.dpi.current, 26000);
  assert.equal(state.telemetry.dpiY, 850);
  assert.equal(writes(d).length, 1);
  assert.equal(writes(d)[0][3], 16);
  for (let i = 0; i < 44; i++) if (i < 16 || i > 19) assert.equal(d.bytes[i], original[i]);
  assert.equal(d.sends.length, 31);
  await s.disconnect();
});
test('HTXU MID05 connects with a high inactive stage, writes 32000 and rejects 32050 before sending', async () => {
  const d = new Device();
  stage(d.bytes, 1, 30000, 32000);
  const original = d.bytes.slice(),
    s = session(d);
  try {
    const connected = await s.connect();
    assert.equal(connected.dpi.current, 1600);
    assert.equal(connected.dpi.max, 32000);
    assert.deepEqual(connected.telemetry.dpiStages[1], { x: 30000, y: 32000 });
    assert.equal(writes(d).length, 0);
    // FIX-01's ceiling reached through FIX-04's semantics: a bare number sets X
    // and preserves the stage's own Y, which stage 0 holds at 1600.
    const updated = (await s.setDpi(32000, { confirm: true })).state;
    assert.equal(updated.dpi.current, 32000);
    assert.equal(updated.telemetry.dpiY, 1600);
    assert.equal(writes(d).length, 1);
    const paired = (await s.setDpi({ x: 32000, y: 32000 }, { confirm: true })).state;
    assert.equal(paired.dpi.current, 32000);
    assert.equal(paired.telemetry.dpiY, 32000);
    for (let i = 0; i < 44; i++) if (i < 12 || i > 15) assert.equal(d.bytes[i], original[i]);
    const sent = d.sends.length;
    await assert.rejects(s.setDpi(32050, { confirm: true }), /Unsupported/);
    await assert.rejects(s.setDpiStage(2, 32050, { confirm: true }), /Unsupported/);
    assert.equal(d.sends.length, sent);
    assert.equal(d.opened, true);
  } finally {
    await s.disconnect();
  }
});
test('shared controls can edit inactive stages and retain actual active DPI, stage count and unrelated bytes', async () => {
  const d = new Device(),
    s = session(d);
  let state = await s.connect();
  assert.deepEqual(state.dpi.editableStages, [1, 2, 3]);
  assert.equal(state.telemetry.activeStage, 1);
  assert.deepEqual(state.activeDpiStage, { current: 1, options: [1, 2, 3] });
  assert.equal(typeof s.setActiveDpiStage, 'function');
  // A scalar edit changes X only. Equal X is a no-op even when Y differs.
  for (const [selected, value] of [
    [2, 800],
    [3, 26000]
  ]) {
    const before = d.bytes.slice(),
      offset = 12 + (selected - 1) * 4;
    assert.equal(state.dpi.axes, 'x');
    assert.equal(canDispatchHardwareWrite(state, s, 'dpiStage', value, selected), selected !== 2);
    state = (await performHardwareWrite(s, 'dpiStage', value, selected)).state;
    assert.deepEqual(state.telemetry.dpiStages[selected - 1], { x: value, y: selected === 2 ? 850 : 26000 });
    assert.equal(state.telemetry.activeStage, 1);
    assert.equal(state.dpi.current, 1600);
    assert.equal(state.pollingRate.current, 1000);
    for (let index = 0; index < before.length; index++)
      if (index < offset || index > offset + 3) assert.equal(d.bytes[index], before[index]);
  }
  assert.equal(writes(d).length, 1);
  await s.setDpiStage(2, 800, { confirm: true });
  assert.equal(writes(d).length, 1);
  const sent = d.sends.length;
  for (const selected of [undefined, 0, 4, NaN, 1.5])
    await assert.rejects(s.setDpiStage(selected, 800, { confirm: true }), { code: 'unavailable' });
  await assert.rejects(s.setDpiStage(2, 900), /confirmation/);
  assert.equal(d.sends.length, sent);
  await s.disconnect();
});
test('inactive-stage writes reject stale selection and ignored or unrelated readback changes', async () => {
  for (const fault of ['stale-active', 'ignored', 'unrelated-stage']) {
    const d = new Device(),
      s = session(d);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    await s.connect();
    if (fault === 'stale-active') scalar(d.bytes, 4, 1);
    else
      d.onSend = packet => {
        if (packet[0] !== 7) return d.respond(packet);
        if (fault === 'ignored') d.emit(packet);
        else {
          d.respond(packet);
          stage(d.bytes, 0, 3200);
        }
      };
    await assert.rejects(s.setDpiStage(3, 6400, { confirm: true }), /changed|readback/);
    assert.equal(publications, 1);
    assert.equal(writes(d).length, fault === 'stale-active' ? 0 : 1);
    await s.disconnect();
  }
});
test('polling writes preserve DPI; no-op never sendsSET', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  await s.setDpi(1600, { confirm: true });
  await s.setPollingRate(1000, { confirm: true });
  assert.equal(writes(d).length, 0);
  const a = (await s.setDpi(800, { confirm: true })).state;
  const b = (await s.setPollingRate(8000, { confirm: true })).state;
  assert.equal(a.dpi.current, 800);
  assert.equal(b.dpi.current, 800);
  assert.equal(b.pollingRate.current, 8000);
  assert.equal(writes(d).length, 2);
  await s.disconnect();
});
test('external stable change after display and unstable reads reject before anySET', async () => {
  for (const kind of ['stale', 'unstable']) {
    const d = new Device();
    const s = session(d);
    await s.connect();
    let n = 0;
    if (kind === 'stale') d.bytes[8] ^= 1;
    else
      d.onSend = p => {
        if (++n === 6) d.bytes[8] ^= 1;
        d.respond(p);
      };
    await assert.rejects(s.setDpi(800, { confirm: true }), /changed/);
    assert.equal(writes(d).length, 0);
    assert.equal(d.opened, false);
  }
});
test('ACK failure, ignored write and unrelated postwrite changes never publish success', async () => {
  for (const kind of ['ack', 'ignored', 'unrelated']) {
    const d = new Device();
    const s = session(d);
    let published = 0;
    s.addEventListener('statechange', () => published++);
    await s.connect();
    d.onSend = p => {
      if (p[0] !== 7) return d.respond(p);
      if (kind === 'ack') {
        const bad = Uint8Array.from(p);
        bad[1] = 1;
        d.emit(crc(bad));
      } else if (kind === 'ignored') d.emit(p);
      else {
        d.respond(p);
        d.bytes[8] ^= 1;
      }
    };
    await assert.rejects(s.setDpi(800, { confirm: true }));
    assert.equal(published, 1);
    assert.equal(d.opened, false);
  }
});
test('wrong device/report/command/address cannot resolve transaction; proper matching reply does', async () => {
  const d = new Device();
  d.onSend = p => {
    d.emit(p, 7);
    d.emit(p, 8, {});
    const unrelated = Uint8Array.from(p);
    unrelated[0] = 4;
    d.emit(crc(unrelated));
    const stale = Uint8Array.from(p);
    stale[3] ^= 1;
    d.emit(crc(stale));
    d.respond(p);
  };
  const s = session(d);
  assert.equal((await s.connect()).dpi.current, 1600);
  await s.disconnect();
});
test('timeout, unplug and descriptor mutation abort queued writes and close the owned handle', async () => {
  for (const kind of ['timeout', 'unplug', 'descriptor']) {
    const d = new Device();
    const hid = new EventTarget();
    const s = session(d, { hidApi: hid });
    await s.connect();
    d.onSend = p => {
      if (kind === 'unplug') {
        const e = new Event('disconnect');
        Object.assign(e, { device: d });
        hid.dispatchEvent(e);
      }
      if (kind === 'descriptor') {
        d.collections[0].usagePage = 0xff00;
        d.respond(p);
      }
    };
    const results = await Promise.allSettled([s.read(), s.setDpi(800, { confirm: true })]);
    assert.ok(results.every(r => r.status === 'rejected'));
    assert.equal(writes(d).length, 0);
    assert.equal(d.opened, false);
  }
});
test('hung send remains bounded even with early reply; cancellation stops followup and competing owner is rejected', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  await assert.rejects(session(d).connect(), /already open/);
  assert.equal(d.opened, true);
  d.onSend = p => {
    d.respond(p);
    return new Promise(() => {});
  };
  await assert.rejects(s.read(), /timed out/);
  assert.equal(d.opened, false);
  const d2 = new Device();
  const s2 = session(d2);
  await s2.connect();
  d2.onSend = p => {
    d2.respond(p);
    if (p[0] === 7) s2.cancel();
  };
  await assert.rejects(s2.setDpi(800, { confirm: true }), /cancelled/);
  assert.equal(d2.sends.at(-1)[0], 7);
  assert.equal(d2.opened, false);
});

test('queued writes retain the original displayed snapshot and reject after an earlier edit changes it', async () => {
  const d = new Device();
  const s = session(d);
  await s.connect();
  const results = await Promise.allSettled([
    s.setDpi(800, { confirm: true }),
    s.setPollingRate(8000, { confirm: true })
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.match(results[1].reason.message, /queued/);
  assert.equal(writes(d).length, 1);
  assert.equal(d.opened, false);
});

test('non-echo SET acknowledgements require independently correct full-profile readback', async () => {
  for (const applied of [true, false]) {
    const d = new Device();
    const s = session(d);
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    await s.connect();
    d.onSend = p => {
      if (p[0] !== 7) return d.respond(p);
      if (applied) d.bytes.set(p.subarray(5, 5 + p[4]), (p[2] << 8) | p[3]);
      const ack = new Uint8Array(16);
      ack[0] = 7;
      ack[2] = 99;
      ack[3] = 88;
      ack[4] = 77;
      ack[5] = 66;
      d.emit(crc(ack));
    };
    if (applied) {
      const state = (await s.setPollingRate(500, { confirm: true })).state;
      assert.equal(state.pollingRate.current, 500);
      assert.equal(publications, 2);
      await s.disconnect();
    } else {
      await assert.rejects(s.setPollingRate(500, { confirm: true }), /readback mismatch/);
      assert.equal(publications, 1);
      assert.equal(d.opened, false);
    }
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

test('FIX-04 explicit axes use the vendor four-byte record with independent high bits', () => {
  const p = c.decodeGWolvesProfile(profile());
  const result = c.encodeGWolvesDpi(p, { x: 12850, y: 26000 }, 2);
  assert.deepEqual([...result.frame], [7, 0, 0, 16, 4, 0, 7, 132, 202, 0, 0, 0, 0, 0, 0, 221]);
  assert.deepEqual(c.decodeGWolvesProfile(result.expected).stages[1], { x: 12850, y: 26000 });
  for (let i = 0; i < p.bytes.length; i++) if (i < 16 || i > 19) assert.equal(result.expected[i], p.bytes[i]);
  for (const x of [50, 12800, 12850, 25600, 26000])
    for (const y of [50, 12800, 12850, 25600, 26000]) {
      const decoded = c.decodeGWolvesProfile(c.encodeGWolvesDpi(p, { x, y }).expected);
      assert.deepEqual(decoded.stages[0], { x, y });
    }
});

test('FIX-04 paired writes copy caller values, preserve other stages and require consent', async () => {
  const d = new Device(),
    s = session(d);
  await s.connect();
  const pair = { x: 12850, y: 26000 };
  await assert.rejects(s.setDpiStage(2, pair), /confirmation/);
  assert.equal(writes(d).length, 0);
  const pending = s.setDpiStage(2, pair, { confirm: true });
  pair.x = 50;
  pair.y = 50;
  let state = (await pending).state;
  assert.deepEqual(state.telemetry.dpiStages[1], { x: 12850, y: 26000 });
  assert.equal(state.telemetry.activeStage, 1);
  assert.equal(state.dpi.current, 1600);
  state = (await s.setDpi({ x: 800, y: 850 }, { confirm: true })).state;
  assert.equal(state.telemetry.dpiX, 800);
  assert.equal(state.telemetry.dpiY, 850);
  state = (await s.setDpi(900, { confirm: true })).state;
  assert.equal(state.telemetry.dpiX, 900);
  assert.equal(state.telemetry.dpiY, 850);
  state = (await s.setDpi({ x: 900, y: 950 }, { confirm: true })).state;
  assert.equal(state.telemetry.dpiX, 900);
  assert.equal(state.telemetry.dpiY, 950);
  assert.equal(writes(d).length, 4);
  await s.disconnect();
});

test('FIX-04 invalid paired values reject before I/O and leave the device usable', async () => {
  const d = new Device(),
    s = session(d);
  await s.connect();
  const count = d.sends.length;
  // 32050 rather than 26050: FIX-01 raised the ceiling, so the old sentinel is legal now.
  for (const pair of [
    null,
    {},
    [800, 850],
    { x: 800 },
    { x: 800, y: 51 },
    { x: 32050, y: 800 },
    { x: 800, y: 32050 },
    { x: NaN, y: 800 }
  ]) {
    await assert.rejects(s.setDpi(pair, { confirm: true }));
    await assert.rejects(s.setDpiStage(2, pair, { confirm: true }));
  }
  assert.equal(d.sends.length, count);
  assert.equal(d.opened, true);
  await s.disconnect();
});

// IG-output8-read-failure: one unreadable field used to kill the whole session,
// because enqueue() routes any decode throw into end(). Reads must degrade; writes
// must still refuse a record this decoder does not fully understand.
function modeBit(bytes, index, mask) {
  const o = 12 + index * 4;
  bytes[o + 2] |= mask;
  bytes[o + 3] = (85 - bytes[o] - bytes[o + 1] - bytes[o + 2]) & 255;
}

test('an unreviewed mode bit on one stage degrades that stage instead of losing the device', async () => {
  const d = new Device();
  modeBit(d.bytes, 1, 0x01);
  const s = session(d);
  const state = await s.connect();
  assert.equal(state.dpi.current, 1600);
  // The stage table is withheld rather than shortened: [stage1, stage3] would read as
  // if stage 3's value belonged to stage 2.
  assert.equal(state.telemetry.dpiStages, undefined);
  assert.deepEqual(state.dpi.editableStages, []);
  assert.equal(state.writeMode, 'read-only');
  const issue = (state.featureIssues ?? []).find(item => item.feature === 'dpi');
  assert.ok(issue, 'a dpi featureIssue must explain the undecoded stage');
  assert.equal(issue.kind, 'limitation');
  assert.match(issue.message, /stage 2 of 3/);
  await assert.rejects(s.setDpi(800, { confirm: true }), /read-only|not enabled|Connect/);
  await assert.rejects(s.setDpiStage(2, 800, { confirm: true }), /read-only|not enabled|Connect/);
  assert.equal(writes(d).length, 0);
  await s.disconnect();
});

test('an unknown polling code leaves DPI readable and reports only the rate as unavailable', async () => {
  const d = new Device();
  scalar(d.bytes, 0, 3);
  const s = session(d);
  const state = await s.connect();
  assert.equal(state.dpi.current, 1600);
  assert.equal(state.pollingRate, undefined);
  const issue = (state.featureIssues ?? []).find(item => item.feature === 'polling-rate');
  assert.ok(issue, 'a polling-rate featureIssue must explain the unknown code');
  assert.equal(state.writeMode, 'read-only');
  await assert.rejects(s.setPollingRate(1000, { confirm: true }), /read-only|Unsupported|Connect/);
  assert.equal(writes(d).length, 0);
  await s.disconnect();
});

test('R47 legacy polling transactions cover every reviewed rate with complete readback', async () => {
  const d = new Device(),
    s = session(d);
  await s.connect();
  for (const rate of [125, 250, 500, 1000, 2000, 4000, 8000]) {
    const before = d.bytes.slice();
    const result = await s.setPollingRate(rate, { confirm: true });
    assert.equal(result.state.pollingRate.current, rate);
    assert.deepEqual(d.bytes.slice(2), before.slice(2));
  }
  assert.equal(writes(d).length, 7);
  await s.disconnect();
});

function sevenStageProfile(count = 7, selected = 1) {
  const bytes = profile();
  scalar(bytes, 2, count);
  scalar(bytes, 4, selected - 1);
  for (let i = 0; i < 7; i++) stage(bytes, i, (i + 1) * 800, (i + 1) * 850);
  return bytes;
}
const selectionPackets = [
  [7, 0, 0, 4, 2, 0, 85, 0, 0, 0, 0, 0, 0, 0, 0, 235],
  [7, 0, 0, 4, 2, 1, 84, 0, 0, 0, 0, 0, 0, 0, 0, 235],
  [7, 0, 0, 4, 2, 2, 83, 0, 0, 0, 0, 0, 0, 0, 0, 235],
  [7, 0, 0, 4, 2, 3, 82, 0, 0, 0, 0, 0, 0, 0, 0, 235],
  [7, 0, 0, 4, 2, 4, 81, 0, 0, 0, 0, 0, 0, 0, 0, 235],
  [7, 0, 0, 4, 2, 5, 80, 0, 0, 0, 0, 0, 0, 0, 0, 235],
  [7, 0, 0, 4, 2, 6, 79, 0, 0, 0, 0, 0, 0, 0, 0, 235]
];

test('R47 active codec uses literal EB packets for every enabled stage/count and preserves 42 bytes', () => {
  for (let count = 1; count <= 7; count++) {
    const bytes = sevenStageProfile(count);
    const parsed = c.decodeGWolvesProfile(bytes);
    for (let selected = 1; selected <= count; selected++) {
      const { frame, expected } = c.encodeGWolvesActiveStage(parsed, selected);
      assert.deepEqual([...frame], selectionPackets[selected - 1]);
      assert.notEqual(expected, bytes);
      assert.equal(expected[4], selected - 1);
      assert.equal(expected[5], 86 - selected);
      for (let i = 0; i < 44; i++) if (i !== 4 && i !== 5) assert.equal(expected[i], bytes[i]);
      assert.deepEqual(c.decodeGWolvesProfile(expected).stages, parsed.stages);
    }
    for (const invalid of [undefined, null, 0, -1, 1.5, NaN, Infinity, count + 1, '1', {}])
      assert.throws(() => c.encodeGWolvesActiveStage(parsed, invalid), /stage/);
  }
  for (const mutate of [p => scalar(p, 0, 3), p => modeBit(p, 1, 1)]) {
    const bytes = sevenStageProfile();
    mutate(bytes);
    assert.throws(() => c.encodeGWolvesActiveStage({ bytes }, 2));
  }
});

test('R47 active selection publishes asymmetric observed rows only after full readback with status-only ACK', async () => {
  for (const [from, to] of [
    [1, 2],
    [2, 7],
    [7, 1]
  ]) {
    const d = new Device();
    const before = sevenStageProfile(7, from),
      after = sevenStageProfile(7, to);
    d.bytes = before.slice();
    const s = session(d),
      phases = [],
      publications = [];
    s.addEventListener('writephasechange', e => phases.push(e.detail));
    s.addEventListener('statechange', e => publications.push(e.detail));
    const state = await s.connect();
    assert.deepEqual(state.activeDpiStage, { current: from, options: [1, 2, 3, 4, 5, 6, 7] });
    d.onSend = packet => {
      if (packet[0] === 8) return d.respond(packet);
      assert.deepEqual([...packet], selectionPackets[to - 1]);
      assert.equal(publications.length, 1);
      // Prepared independently; the fake never copies SET data into the read image.
      d.bytes = after.slice();
      d.emit(Uint8Array.from([7, 0, 99, 88, 77, 66, 0, 0, 0, 0, 0, 0, 0, 0, 0, 252]));
    };
    const confirmed = (await s.setActiveDpiStage(to, { confirm: true })).state;
    assert.deepEqual(phases, ['checking', 'sending', 'verifying']);
    assert.equal(publications.length, 2);
    assert.equal(confirmed.activeDpiStage.current, to);
    assert.equal(confirmed.telemetry.activeStage, to);
    assert.equal(confirmed.dpi.current, to * 800);
    assert.equal(confirmed.telemetry.dpiY, to * 850);
    assert.deepEqual(confirmed.telemetry.dpiStages, state.telemetry.dpiStages);
    assert.equal(confirmed.hardwareVerified, false);
    assert.equal(confirmed.identityVerified, false);
    assert.equal(d.sends.length, 31);
    assert.equal(writes(d).length, 1);
    for (const p of d.sends.filter(p => p[0] === 8))
      assert.ok(
        [
          [0, 10],
          [10, 10],
          [20, 10],
          [30, 10],
          [40, 4]
        ].some(([a, n]) => p[3] === a && p[4] === n)
      );
    await s.disconnect();
  }
});

test('R47 active invalid/missing values and consent send no I/O; shown capability and request are captured', async () => {
  const unopened = new Device(),
    unconnected = session(unopened);
  await assert.rejects(unconnected.setDpi(NaN, { confirm: true }), { code: 'invalid-value' });
  await assert.rejects(unconnected.setPollingRate(3000, { confirm: true }), { code: 'invalid-value' });
  await assert.rejects(unconnected.setDpi(800, { confirm: true }), { code: 'not-connected' });
  assert.equal(unopened.sends.length, 0);
  await unconnected.disconnect();
  const d = new Device(),
    s = session(d);
  const shown = await s.connect(),
    count = d.sends.length;
  for (const invalid of [undefined, null, 0, -1, 1.5, NaN, Infinity, 4, '2', {}])
    await assert.rejects(s.setActiveDpiStage(invalid, { confirm: true }), { code: 'unavailable' });
  await assert.rejects(s.setActiveDpiStage(2), { code: 'consent-required' });
  assert.equal(d.sends.length, count);
  assert.equal(d.opened, true);
  shown.activeDpiStage.current = 3;
  shown.activeDpiStage.options.push(4);
  shown.telemetry.dpiStages[1].x = 50;
  await assert.rejects(s.setActiveDpiStage(4, { confirm: true }), { code: 'unavailable' });
  let requested = 2;
  const pending = s.setActiveDpiStage(requested, { confirm: true });
  requested = 3;
  shown.activeDpiStage.options.length = 0;
  const result = (await pending).state;
  assert.equal(result.activeDpiStage.current, 2);
  assert.equal(result.dpi.current, 800);
  await s.disconnect();
});

test('R47 active degraded profiles omit selection and refuse every write; unreadable active record stays fatal', async () => {
  for (const mutate of [p => modeBit(p, 1, 1), p => scalar(p, 0, 3)]) {
    const d = new Device();
    mutate(d.bytes);
    const s = session(d),
      state = await s.connect(),
      count = d.sends.length;
    assert.equal(state.activeDpiStage, undefined);
    assert.equal(state.writeMode, 'read-only');
    assert.deepEqual(state.dpi.editableStages, []);
    await assert.rejects(s.setActiveDpiStage(2, { confirm: true }), { code: 'read-only' });
    assert.equal(d.sends.length, count);
    await s.disconnect();
  }
  const d = new Device();
  modeBit(d.bytes, 0, 1);
  const s = session(d);
  await assert.rejects(s.connect(), /active DPI stage/);
  assert.equal(d.opened, false);
});

test('R47 active same-stage no-op still observes ten fresh full-profile GETs and zero SETs', async () => {
  const d = new Device(),
    s = session(d);
  await s.connect();
  const result = (await s.setActiveDpiStage(1, { confirm: true })).state;
  assert.equal(result.activeDpiStage.current, 1);
  assert.equal(d.sends.length, 20);
  assert.equal(writes(d).length, 0);
  await s.disconnect();
});

test('R47 active stale display includes external selection/count/axes/rate/opaque bytes and queued edits', async () => {
  for (const mutate of [
    p => scalar(p, 4, 1),
    p => scalar(p, 2, 2),
    p => stage(p, 1, 900),
    p => scalar(p, 0, 2),
    p => (p[43] ^= 1)
  ]) {
    const d = new Device(),
      s = session(d);
    await s.connect();
    mutate(d.bytes);
    await assert.rejects(s.setActiveDpiStage(2, { confirm: true }), { code: 'stale' });
    assert.equal(writes(d).length, 0);
    assert.equal(d.opened, false);
  }
  for (const first of ['selection', 'polling']) {
    const d = new Device(),
      s = session(d);
    await s.connect();
    const results = await Promise.allSettled([
      first === 'selection'
        ? s.setActiveDpiStage(2, { confirm: true })
        : s.setPollingRate(500, { confirm: true }),
      s.setActiveDpiStage(3, { confirm: true })
    ]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.match(results[1].reason.message, /queued/);
    assert.equal(writes(d).length, 1);
  }
});

test('R47 active ignored/wrong-stage/unrelated/unstable/malformed/error replies never publish success', async () => {
  for (const fault of [
    'ignored',
    'wrong-stage',
    'unrelated',
    'unstable-pre',
    'unstable-post',
    'short',
    'checksum',
    'error'
  ]) {
    const d = new Device(),
      s = session(d);
    let publications = 0,
      reads = 0,
      didSet = false;
    s.addEventListener('statechange', () => publications++);
    await s.connect();
    d.onSend = p => {
      if (p[0] === 8) {
        reads++;
        if (
          (fault === 'unstable-pre' || (fault === 'unstable-post' && didSet)) &&
          reads === (didSet ? 16 : 6)
        )
          d.bytes[43] ^= 1;
        return d.respond(p);
      }
      didSet = true;
      if (fault === 'wrong-stage') scalar(d.bytes, 4, 2);
      else if (fault !== 'ignored') scalar(d.bytes, 4, 1);
      if (fault === 'unrelated') d.bytes[40] ^= 1;
      const ack = crc(Uint8Array.from([7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
      if (fault === 'short') d.emit(ack.slice(0, 15));
      else if (fault === 'checksum') {
        ack[15] ^= 1;
        d.emit(ack);
      } else if (fault === 'error') {
        ack[1] = 1;
        d.emit(crc(ack));
      } else d.emit(ack);
    };
    await assert.rejects(s.setActiveDpiStage(2, { confirm: true }), e => {
      assert.equal(!!e.mayHaveChanged, fault !== 'unstable-pre');
      return /readback|changed|response|checksum|rejected/.test(e.message);
    });
    assert.equal(publications, 1);
    assert.equal(writes(d).length, fault === 'unstable-pre' ? 0 : 1);
    assert.equal(d.opened, false);
  }
});

test('R47 active lifecycle retains bounded hangs, cancellation, transport failure, unplug, descriptor and ownership', async () => {
  for (const fault of ['reject', 'hang', 'cancel', 'unplug', 'descriptor']) {
    const d = new Device(),
      hid = new EventTarget(),
      s = session(d, { hidApi: hid });
    await s.connect();
    const competing = session(d);
    await assert.rejects(competing.connect(), /already open/);
    await competing.disconnect();
    assert.equal(d.opened, true);
    d.onSend = p => {
      if (p[0] !== 7) return d.respond(p);
      if (fault === 'reject') throw new Error('synthetic transport failure');
      d.respond(p);
      if (fault === 'hang') return new Promise(() => {});
      if (fault === 'cancel') s.cancel();
      if (fault === 'unplug') {
        const event = new Event('disconnect');
        Object.assign(event, { device: d });
        hid.dispatchEvent(event);
      }
      if (fault === 'descriptor') d.collections[0].usagePage = 0xff00;
    };
    await assert.rejects(s.setActiveDpiStage(2, { confirm: true }), e => e.mayHaveChanged === true);
    assert.equal(writes(d).length, 1);
    assert.equal(d.opened, false);
  }
});

test('R47 active shared dispatch uses offered observed rows and confirmed selection without changing stored values', async () => {
  const d = new Device(),
    s = session(d),
    state = await s.connect();
  assert.equal(canDispatchHardwareWrite(state, s, 'activeDpiStage', 1), false);
  assert.equal(canDispatchHardwareWrite(state, s, 'activeDpiStage', 2), true);
  assert.equal(canDispatchHardwareWrite(state, s, 'activeDpiStage', 4), false);
  assert.equal(canDispatchHardwareWrite({ ...state, telemetry: {} }, s, 'activeDpiStage', 2), false);
  const result = await performHardwareWrite(s, 'activeDpiStage', 2);
  assert.equal(result.state.activeDpiStage.current, 2);
  assert.deepEqual(result.state.telemetry.dpiStages, state.telemetry.dpiStages);
  await s.disconnect();
});

test('R47 active G-Wolves SSR renders the confirmed stage and scalar X editor from observed session state', async () => {
  const { createAliasedTestServer } = await import('./helpers/vite.mjs');
  const ui = await createAliasedTestServer(import.meta.url);
  const { default: React } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const d = new Device(),
    s = session(d);
  try {
    const { HardwareControls } = await ui.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
    const { hardwareControlsProps } = await ui.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
    const render = state =>
      renderToStaticMarkup(
        React.createElement(HardwareControls, {
          ...hardwareControlsProps(),
          state,
          connected: true
        })
      );
    const before = await s.connect();
    const html = render(before);
    assert.match(html, /aria-label="档位 1，1600 DPI"[^>]*aria-pressed="true"/);
    assert.match(html, /aria-label="档位 1 DPI"[^>]*value="1600"/);
    assert.doesNotMatch(html, /aria-label="档位 1 Y"/);
    const after = (await s.setActiveDpiStage(2, { confirm: true })).state;
    const confirmed = render(after);
    assert.match(confirmed, /aria-label="档位 2，800 DPI"[^>]*aria-pressed="true"/);
    assert.match(confirmed, /aria-label="档位 2 DPI"[^>]*value="800"/);
    assert.match(confirmed, /Y 850/);
  } finally {
    await s.disconnect();
    await ui.close();
  }
});
