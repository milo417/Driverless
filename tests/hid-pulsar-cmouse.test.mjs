import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/pulsar-cmouse-codec.ts');
const candidates = await vite.ssrLoadModule('/lib/protocols/pulsar-cmouse-candidates.ts');
const { matchPulsarCAdapter, createPulsarCSession } = await vite.ssrLoadModule(
  '/lib/protocols/pulsar-cmouse-session.ts'
);
const yes = { confirm: true };
// Synthetic fixtures use independently stated official packet/EEPROM facts.
// No vendor application or device firmware is executed by these tests.
function finish(data) {
  data[15] = (0x55 - 8 - data.slice(0, 15).reduce((a, b) => a + b, 0)) & 255;
  return data;
}
function reply(q, data = [], status = 0) {
  const b = new Uint8Array(16);
  b.set([q[0], status, q[2], q[3], q[0] === 8 ? q[4] : 0]);
  b.set(data, 5);
  return finish(b);
}
function record(data) {
  return [...data, (0x55 - data.reduce((a, b) => a + b, 0)) & 255];
}
function channel() {
  const r = () => [{ reportId: 8, items: [{ reportSize: 8, reportCount: 16 }] }];
  return {
    usagePage: 0xff02,
    usage: 2,
    inputReports: r(),
    outputReports: r(),
    featureReports: [],
    children: []
  };
}
class Mouse extends EventTarget {
  vendorId = 0x3710;
  productId = 0x3506;
  productName = 'Pulsar mouse';
  collections = [channel()];
  opened = false;
  sent = [];
  mid = 1;
  cid = 87;
  type = 3;
  profile = 0;
  online = 1;
  busy = 0;
  rfid = [1, 2, 3];
  memory = new Uint8Array(7000);
  constructor(sensor = 'pulsar x1') {
    super();
    this.mid = sensor === '3955' ? 101 : sensor === '3950' ? 68 : 1;
    this.memory.set([1, 84, 3, 82, 1, 84, 0xaa, 0xbb, 0xcc, 0xdd, 1, 84]);
    const rows =
      sensor === 'pulsar x1'
        ? [
            [39, 39, 0],
            [79, 159, 0],
            [159, 159, 0]
          ]
        : [
            [7, 7, 0],
            [15, 31, 0],
            [31, 31, 0]
          ];
    for (let index = 0; index < 8; index++) {
      this.memory.set(record(rows[index % 3]), 12 + index * 4);
      this.memory.set(record([index * 20, 10, 50]), 44 + index * 4);
      this.memory.set(record(index === 1 ? [31, 3, 63, 6, 0] : [143, 1, 143, 1, 0]), 6912 + index * 6);
    }
    this.memory.set([5, 80, 0, 85, 6, 79, 0, 85, 0, 85], 169);
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  emit(frame, id = 8) {
    const backing = new Uint8Array(30);
    backing.set(frame, 5);
    const event = new Event('inputreport');
    Object.assign(event, { device: this, reportId: id, data: new DataView(backing.buffer, 5, frame.length) });
    this.dispatchEvent(event);
  }
  response(q) {
    switch (q[0]) {
      case 1:
        return reply(q, [0, 0, 0, 0, this.cid, this.mid, this.type, 0]);
      case 3:
        return reply(q, [this.online, ...this.rfid, this.busy]);
      case 4:
        return reply(q, [this.battery ?? 63, 0, 0, 0]);
      case 14:
        return reply(q, [this.profile], this.fixedProfile ? 1 : 0);
      case 8:
        return reply(
          q,
          this.memory.slice((q[2] << 8) + q[3], (q[2] << 8) + q[3] + q[4]),
          this.noControls && q[2] === 0 && q[3] === 169 ? 1 : 0
        );
      case 7: {
        const ack = reply(q);
        ack[3] = 0;
        ack[4] = 0;
        return finish(ack);
      }
      default:
        assert.fail(`Unexpected cMouse command ${q[0]}`);
    }
  }
  async sendReport(id, data) {
    assert.equal(id, 8);
    assert.equal(this.opened, true);
    const q = Uint8Array.from(data);
    assert.equal(q.length, 16);
    assert.equal(q.reduce((a, b) => a + b, 8) & 255, 0x55);
    this.sent.push([...q]);
    if (this.onSend && (await this.onSend(q)) === false) return;
    if (q[0] === 7) {
      if (!this.ignoreWrite) this.memory.set(q.slice(5, 5 + q[4]), (q[2] << 8) + q[3]);
      this.afterWrite?.(q);
    }
    this.emit(this.transform ? this.transform(this.response(q), q) : this.response(q));
  }
  writes() {
    return this.sent.filter(q => q[0] === 7);
  }
}
const sessionFor = (mouse, options = {}) => createPulsarCSession(mouse, { timeoutMs: 200, ...options });
async function connected(sensor = 'pulsar x1', options = {}) {
  const d = new Mouse(sensor);
  Object.assign(d, options);
  const s = sessionFor(d);
  const state = await s.connect();
  return { d, s, state };
}

test('current official cMouse candidates are protocol candidates, not asserted model verification', () => {
  assert.equal(candidates.PULSAR_C_CANDIDATES.length, 62);
  assert.equal(candidates.PULSAR_C_IDENTITIES.length, 136);
  for (const row of candidates.PULSAR_C_CANDIDATES) {
    const d = new Mouse();
    d.productId = row.productId;
    assert.equal(matchPulsarCAdapter(d)?.adapterId, 'pulsar-cmouse-config');
  }
  for (const row of candidates.PULSAR_C_IDENTITIES)
    assert.deepEqual(candidates.getPulsarCIdentity(row.cid, row.mid), row);
  for (const [vid, pid] of [
    [0x3554, 0xf517],
    [0x3710, 0xffff],
    [0x1234, 0x3506]
  ]) {
    const d = new Mouse();
    d.vendorId = vid;
    d.productId = pid;
    assert.equal(matchPulsarCAdapter(d), null);
  }
  const d = new Mouse();
  d.collections[0].usagePage = 0xff88;
  d.collections[0].usage = 19;
  d.collections[0].inputReports[0].items = [];
  assert.ok(matchPulsarCAdapter(d));
  d.collections[0].outputReports = [];
  assert.equal(matchPulsarCAdapter(d), null);
});
test('request bytes include report ID in checksum and use big-endian address', () => {
  assert.deepEqual(
    [...codec.encodePulsarCRead(0x1b00, 6)],
    [8, 0, 27, 0, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 36]
  );
  assert.deepEqual(
    [...codec.encodePulsarCHandshake(Uint8Array.of(1, 2, 3, 4))],
    [1, 0, 0, 0, 8, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0, 58]
  );
  assert.equal(codec.encodePulsarCOnline(true)[4], 0);
  assert.equal(codec.encodePulsarCOnline(true)[5], 1);
  for (const [address, count] of [
    [0, 0],
    [65535, 2],
    [-1, 4],
    [0, 11]
  ])
    assert.throws(() => codec.encodePulsarCRead(address, count));
  for (const [address, length] of [
    [2, 2],
    [10, 2],
    [76, 4],
    [6913, 6],
    [0, 8]
  ])
    assert.throws(() =>
      codec.encodePulsarCWrite(address, Uint8Array.from(record(new Array(length - 1).fill(0))))
    );
});
test('source boundary vectors cover all three distinct sensor layouts', () => {
  const x1 = candidates.getPulsarCIdentity(87, 1),
    p50 = candidates.getPulsarCIdentity(87, 68),
    p55 = candidates.getPulsarCIdentity(87, 101);
  for (const [value, raw] of [
    [10, [0, 0, 0, 85]],
    [10000, [231, 231, 204, 187]],
    [10050, [0, 0, 34, 51]],
    [30000, [143, 143, 102, 209]],
    [30100, [100, 100, 51, 90]],
    [32000, [119, 119, 51, 52]]
  ]) {
    assert.deepEqual([...codec.encodePulsarCDpi(value, value, x1)], raw);
    assert.deepEqual(codec.decodePulsarCDpi(Uint8Array.from(raw), x1), { x: value, y: value });
  }
  assert.deepEqual([...codec.encodePulsarCDpi(800, 1600, p50)], [15, 31, 0, 39]);
  assert.deepEqual([...codec.encodePulsarCDpi(32000, 32000, p50)], [63, 63, 85, 130]);
  assert.deepEqual([...codec.encodePulsarCDpi(800, 1600, p55)], [31, 3, 63, 6, 0, 238]);
  assert.deepEqual([...codec.encodePulsarCDpi(42000, 50, p55)], [15, 164, 49, 0, 0, 113]);
  for (const value of [0, 10001, 10010, 30050, 32001])
    assert.throws(() => codec.encodePulsarCDpi(value, value, x1));
  for (const value of [49, 30050, 30150, 32001])
    assert.throws(() => codec.encodePulsarCDpi(value, value, p50));
  for (const value of [49, 42001, 800.5]) assert.throws(() => codec.encodePulsarCDpi(value, value, p55));
});
// targeted-cmouse-value-audit-61bcfae3262b graded five value checks 已证实: the rate
// code (C68), the model range (C83), the x1 and 3950 editor-segment gaps (C89/C91) and
// the canonical-raw re-encode (C93). None of them selects an offset: the record base and
// stride come from the already-decoded sensor type, so an axis this build cannot express
// leaves every other field's byte positions intact. Identity, record length and checksum
// stay fatal and are asserted separately above.
test('a value this build cannot express is reported, not thrown away', () => {
  const x1 = candidates.getPulsarCIdentity(87, 1),
    p50 = candidates.getPulsarCIdentity(87, 68),
    p55 = candidates.getPulsarCIdentity(87, 101);
  // C93: x1 raw=1005 mode=0 computes 10060, which re-encodes to 0.2; 3950 raw=602 mode=0
  // computes 30150, which re-encodes to 300.5. Both are source-level reachable.
  for (const [identity, bytes, axis] of [
    [x1, record([1005 & 255, 39, (1005 >> 8) << 2]), 'x'],
    [p50, record([602 & 255, 7, (602 >> 8) << 2]), 'x']
  ]) {
    const reading = codec.readPulsarCDpi(Uint8Array.from(bytes), identity);
    assert.equal(reading[axis], null, 'an unread axis must not be published as a value');
    assert.equal(reading.issues.length, 1);
    assert.equal(reading.issues[0].axis, axis);
    assert.equal(reading.issues[0].code, 'step');
    assert.throws(
      () => codec.decodePulsarCDpi(Uint8Array.from(bytes), identity),
      /Unsupported Pulsar DPI step\./
    );
  }
  // C89/C91: the editor-segment gaps. x1 raw=1 mode=2 computes 10100... choose a raw that
  // lands inside the gap instead: x1 raw=1000 mode=0 computes 10010.
  const gap = codec.readPulsarCDpi(Uint8Array.from(record([1000 & 255, 39, (1000 >> 8) << 2])), x1);
  assert.equal(gap.x, null);
  assert.equal(gap.issues[0].code, 'gap');
  assert.throws(
    () => codec.readPulsarCDpi(Uint8Array.from([0, 0, 0, 0]), x1),
    /checksum/,
    'record length and checksum stay fatal'
  );
  assert.throws(() => codec.readPulsarCDpi(Uint8Array.from(record([39, 39, 0, 0])), x1), /checksum/);
  // A fully readable record is unchanged and carries no issues.
  const good = codec.readPulsarCDpi(Uint8Array.from([31, 3, 63, 6, 0, 238]), p55);
  assert.deepEqual([good.x, good.y, good.issues], [800, 1600, []]);
  // The audit grades C93 unreachable for 3955: its raw is assembled from an 18-bit field
  // and every mode multiplies by two, so the re-encode is always whole. Only the model
  // range can reject a 3955 axis, and reporting a 3955 'step' would misstate the audit.
  const modes = [...Array(16).keys()].map(nibble =>
    codec.readPulsarCDpi(Uint8Array.from(record([15, 164, 49, 0, nibble])), p55)
  );
  assert.equal(modes.flatMap(m => m.issues).filter(issue => issue.code === 'step').length, 0);
  assert.deepEqual(modes[0].issues, []);
  assert.equal(modes[0].x, 42000);
  assert.equal(modes[1].issues[0].code, 'range');
  assert.equal(modes[1].x, null);
  assert.equal(modes[1].y, 50, 'a rejected X leaves Y readable');
  // C68: the rate. 0x18 computes 3000 Hz, which is not one of the seven.
  assert.equal(codec.readPulsarCRate(Uint8Array.from([1, 84])).hz, 1000);
  const rate = codec.readPulsarCRate(Uint8Array.from([0x18, (0x55 - 0x18) & 255]));
  assert.equal(rate.hz, null);
  assert.equal(rate.code, 0x18);
  assert.match(rate.issue, /3000/);
  assert.throws(
    () => codec.readPulsarCRate(Uint8Array.from([1, 1])),
    /scalar checksum/,
    'the scalar checksum stays fatal'
  );
  assert.match(
    codec.readPulsarCRate(Uint8Array.from([0, 85])).issue,
    /divides to no frequency/,
    'code 0 must not be printed as Infinity Hz'
  );
  // The strict wrapper's three messages are a shared contract and are unchanged.
  assert.throws(
    () => codec.decodePulsarCDpi(Uint8Array.from(record([232, 39, 12])), x1),
    /Unsupported Pulsar DPI range\./
  );
  assert.throws(
    () => codec.decodePulsarCDpi(Uint8Array.from(record([255, 39, 255 & ~0x30])), x1),
    /Unsupported Pulsar DPI\./
  );
  // The write boundary holds even without the session's read-only guard: an unread Y
  // cannot be re-encoded, and axis coupling cannot be decided from it.
  const splitY = record([79, 1005 & 255, ((1005 >> 8) << 6) | 0]);
  const split = codec.readPulsarCDpi(Uint8Array.from(splitY), x1);
  assert.equal(split.x, 800);
  assert.equal(split.y, null);
  assert.equal(split.issues[0].axis, 'y');
  assert.throws(() => codec.decodePulsarCDpi(Uint8Array.from(splitY), x1), /Unsupported Pulsar DPI step\./);
  // The encoder is untouched: every write-side range, gap, step and bit-width guard holds.
  for (const value of [0, 10001, 10010, 30050, 32001])
    assert.throws(() => codec.encodePulsarCDpi(value, value, x1));
  for (const value of [49, 30050, 30150, 32001])
    assert.throws(() => codec.encodePulsarCDpi(value, value, p50));
  for (const value of [49, 42001, 800.5]) assert.throws(() => codec.encodePulsarCDpi(value, value, p55));
  for (const value of [750, 3000, 0]) assert.throws(() => codec.encodePulsarCRate(value));
});
test('an unreadable DPI stage costs the whole table and the writes, not the device', async () => {
  const d = new Mouse('pulsar x1');
  // Stage 3 holds an x1 raw of 1005, which computes 10060 and does not re-encode.
  d.memory.set(record([1005 & 255, 39, (1005 >> 8) << 2]), 12 + 2 * 4);
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(
      state.dpi,
      undefined,
      'a shortened table would read stage 3 as stage 3 with another stage\u2019s value'
    );
    assert.equal(state.telemetry.dpiStages, undefined);
    assert.equal(state.telemetry.dpiX, undefined);
    assert.equal(state.telemetry.dpiY, undefined);
    assert.equal(
      state.activeDpiStage.current,
      2,
      'the stage scalar is checked separately and stays readable'
    );
    assert.equal(state.pollingRate.current, 1000);
    const issue = state.featureIssues.find(entry => entry.feature === 'dpi');
    assert.equal(issue.kind, 'limitation');
    assert.match(issue.message, /stage 3/);
    assert.match(issue.message, /10060/);
    for (const operation of [
      () => s.setDpi(1200, yes),
      () => s.setDpiStage(1, 600, yes),
      () => s.setPollingRate(500, yes),
      () => s.setActiveDpiStage(1, yes)
    ]) {
      const before = d.sent.length;
      await assert.rejects(operation(), /read-only|cannot be read/i);
      assert.equal(d.sent.length, before);
    }
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});
test('an unread Y axis withholds the table it would otherwise be re-encoded from', async () => {
  const d = new Mouse('pulsar x1');
  // Active stage 2 keeps a readable X of 800 and a Y that does not re-encode. Publishing
  // X alone would let dpiPatch read the axes as split and write back a Y it never read.
  d.memory.set(record([79, 1005 & 255, ((1005 >> 8) << 6) | 0]), 12 + 1 * 4);
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.dpi, undefined);
    assert.equal(state.telemetry.dpiX, undefined);
    assert.match(state.featureIssues.find(entry => entry.feature === 'dpi').message, /stage 2 y/);
    await assert.rejects(s.setDpi(1200, yes), /read-only/i);
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});
test('an unreadable polling rate costs the rate, not the DPI table', async () => {
  const d = new Mouse('3950');
  d.memory.set([0x18, (0x55 - 0x18) & 255], 0);
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.equal(
      state.pollingRate,
      undefined,
      'a capped or default rate would state something the device never sent'
    );
    assert.equal(state.telemetry.pollingRateHz, undefined);
    assert.equal(state.telemetry.storedPollingRateHz, undefined);
    assert.equal(state.dpi.current, 800, 'the DPI table is independent of the rate scalar');
    assert.deepEqual(state.telemetry.dpiStages[1], { x: 800, y: 1600 });
    const issue = state.featureIssues.find(entry => entry.feature === 'polling-rate');
    assert.equal(issue.kind, 'limitation');
    assert.match(issue.message, /3000/);
  } finally {
    await s.disconnect();
  }
});
test('simple reply count zero retains identity bytes and DataView bounds; malformed replies fail', () => {
  const q = codec.encodePulsarCHandshake(Uint8Array.of(1, 2, 3, 4)),
    r = reply(q, [9, 9, 9, 9, 87, 101, 5, 0]);
  const backing = new Uint8Array(30);
  backing.set(r, 7);
  const decoded = codec.decodePulsarCReply(new DataView(backing.buffer, 7, 16), q);
  assert.equal(codec.decodePulsarCIdentity(decoded).sensor, '3955');
  assert.equal(codec.decodePulsarCIdentity(decoded).maxRate, 8000);
  for (const index of [0, 1, 2, 15]) {
    const bad = r.slice();
    bad[index] ^= 1;
    if (index !== 15) finish(bad);
    assert.throws(() => codec.decodePulsarCReply(new DataView(bad.buffer), q));
  }
  assert.throws(() => codec.decodePulsarCReply(new DataView(new ArrayBuffer(15)), q));
  const read = codec.encodePulsarCRead(12, 4),
    data = reply(read, [1, 2, 3, 4]);
  data[3]++;
  finish(data);
  assert.throws(() => codec.decodePulsarCReply(new DataView(data.buffer), read));
});
for (const sensor of ['pulsar x1', '3950', '3955'])
  test(`${sensor} connects through actual identity and independent-axis settings reads`, async () => {
    const { d, s, state } = await connected(sensor);
    try {
      assert.equal(state.dpi.current, 800);
      assert.equal(state.telemetry.dpiY, 1600);
      assert.equal(state.telemetry.sensor, sensor);
      assert.equal(state.hardwareVerified, false);
      assert.equal(state.identityVerified, false);
      assert.equal(state.dpi.axes, 'x');
      assert.deepEqual(state.dpi.stageAxes, { 1: 'xy', 2: 'x', 3: 'xy' });
      assert.equal(state.activeDpiStage.current, 2);
      assert.equal(state.pollingRate.current, 1000);
      assert.equal(d.writes().length, 0);
      assert.equal(d.sent.at(-1)[0], 3);
      assert.equal(d.sent.at(-1)[5], 0);
      state.dpi.current = 999;
      state.telemetry.receiverAddress[0] = 99;
      assert.equal((await s.read()).dpi.current, 800);
    } finally {
      await s.disconnect();
    }
  });
for (const sensor of ['pulsar x1', '3950', '3955'])
  test(`${sensor} writes one active DPI record and verifies every preserved byte`, async () => {
    const { d, s } = await connected(sensor);
    const before = d.memory.slice();
    try {
      const state = (await s.setDpi(1200, yes)).state;
      assert.equal(state.dpi.current, 1200);
      assert.equal(state.telemetry.dpiY, 1600);
      assert.equal(state.dpi.axes, 'x');
      assert.equal(d.writes().length, 1);
      const q = d.writes()[0],
        address = (q[2] << 8) + q[3];
      assert.equal(address, sensor === '3955' ? 6918 : 16);
      assert.equal(q[4], sensor === '3955' ? 6 : 4);
      before.set(q.slice(5, 5 + q[4]), address);
      assert.deepEqual(d.memory, before);
      assert.ok(d.sent.slice(d.sent.findIndex(r => r[0] === 7) + 1).some(r => r[0] === 8));
    } finally {
      await s.disconnect();
    }
  });
for (const sensor of ['pulsar x1', '3950', '3955'])
  test(`${sensor} ordinary stage edits preserve split Y and keep equal axes coupled`, async () => {
    const { d, s } = await connected(sensor);
    try {
      let state = (await s.setDpiStage(2, 1000, yes)).state;
      assert.deepEqual(state.telemetry.dpiStages[1], { x: 1000, y: 1600 });
      assert.equal(state.dpi.stageAxes[2], 'x');
      state = (await s.setDpiStage(1, 600, yes)).state;
      assert.deepEqual(state.telemetry.dpiStages[0], { x: 600, y: 600 });
      assert.equal(state.dpi.stageAxes[1], 'xy');
      assert.equal(d.writes().length, 2);
    } finally {
      await s.disconnect();
    }
  });
for (const [name, run, address, value] of [
  ['inactive DPI', s => s.setDpiStage(3, 2000, yes), 20, undefined],
  ['stage', s => s.setActiveDpiStage(3, yes), 4, 2],
  ['polling', s => s.setPollingRate(500, yes), 0, 2],
  ['color', s => s.setDpiColor(2, { r: 1, g: 2, b: 3 }, yes), 48, 1],
  ['debounce', s => s.setDebounce(8, yes), 169, 8],
  ['Motion Sync', s => s.setMotionSync(true, yes), 171, 1],
  ['angle snapping', s => s.setAngleSnapping(true, yes), 175, 1]
])
  test(`${name} writes precisely the permitted field with checked readback`, async () => {
    const { d, s } = await connected();
    const before = d.memory.slice();
    try {
      await run(s);
      assert.equal(d.writes().length, 1);
      const q = d.writes()[0];
      assert.equal((q[2] << 8) + q[3], address);
      if (value !== undefined) assert.equal(q[5], value);
      before.set(q.slice(5, 5 + q[4]), address);
      assert.deepEqual(d.memory, before);
    } finally {
      await s.disconnect();
    }
  });
test('fixed profile and unsupported optional controls preserve core configuration access', async () => {
  const { s, state } = await connected('3955', { fixedProfile: true, noControls: true });
  try {
    assert.equal(state.telemetry.activeProfile, undefined);
    assert.equal(state.debounce, undefined);
    assert.equal(state.motionSync, undefined);
    assert.equal((await s.setDpi(901, yes)).state.dpi.current, 901);
  } finally {
    await s.disconnect();
  }
});
test('generic status-1 optional flash replies need no address/count echo and leave core writes usable', async () => {
  const d = new Mouse();
  d.transform = (r, q) =>
    q[0] === 8 && q[2] === 0 && q[3] === 169
      ? finish(Uint8Array.of(8, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0))
      : r;
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.debounce, undefined);
    assert.equal(state.angleSnapping, undefined);
    assert.equal((await s.setDpi(1200, yes)).state.dpi.current, 1200);
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
  const q = codec.encodePulsarCRead(169, 10),
    r = finish(Uint8Array.of(8, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0));
  assert.equal(codec.decodePulsarCReply(new DataView(r.buffer), q, true), null);
  assert.throws(() => codec.decodePulsarCReply(new DataView(r.buffer), q));
  r[15] ^= 1;
  assert.throws(() => codec.decodePulsarCReply(new DataView(r.buffer), q, true));
});
test('transport identity supplies actual connection/rate ceiling, without firmware allowlist', async () => {
  for (const [type, connection, maxRate] of [
    [0, 'receiver', 1000],
    [1, 'receiver', 4000],
    [2, 'wired', 1000],
    [3, 'wired', 8000],
    [4, 'receiver', 2000],
    [5, 'receiver', 8000]
  ]) {
    const { s, state } = await connected('pulsar x1', { type });
    try {
      assert.equal(state.connection, connection);
      assert.equal(state.pollingRate.options.at(-1), maxRate);
    } finally {
      await s.disconnect();
    }
  }
});
test('invalid edits and missing consent cause no I/O and retain the session', async () => {
  const { d, s } = await connected();
  try {
    for (const operation of [
      () => s.setDpi(801, yes),
      () => s.setDpi(900, {}),
      () => s.setPollingRate(750, yes),
      () => s.setDpiStage(4, 1000, yes),
      () => s.setDebounce(16, yes),
      () => s.setMotionSync(1, yes),
      () => s.setDpiColor(1, { r: 256, g: 0, b: 0 }, yes)
    ]) {
      const before = d.sent.length;
      await assert.rejects(operation());
      assert.equal(d.sent.length, before);
    }
    assert.equal((await s.read()).dpi.current, 800);
  } finally {
    await s.disconnect();
  }
});
for (const name of [
  'profile',
  'address',
  'sensor',
  'active stage',
  'unrelated byte',
  'disabled DPI',
  'optional control'
])
  test(`${name} drift since display rejects before SET`, async () => {
    const { d, s } = await connected();
    if (name === 'profile') d.profile++;
    else if (name === 'address') d.rfid[0]++;
    else if (name === 'sensor') d.mid = 2;
    else if (name === 'active stage') d.memory.set([2, 83], 4);
    else if (name === 'unrelated byte') d.memory[9] ^= 1;
    else if (name === 'disabled DPI') d.memory[40] ^= 1;
    else d.memory.set([1, 84], 171);
    await assert.rejects(s.setDpi(1200, yes), /changed|stale/i);
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  });
for (const name of ['ignored SET', 'collateral byte', 'profile'])
  test(`${name} fails readback and never publishes write success`, async () => {
    const { d, s } = await connected();
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    if (name === 'ignored SET') d.ignoreWrite = true;
    else
      d.afterWrite = () => {
        if (name === 'profile') d.profile++;
        else d.memory[9] ^= 1;
      };
    await assert.rejects(s.setDpi(1200, yes), /readback|changed/i);
    assert.equal(d.writes().length, 1);
    assert.equal(publications, 0);
    await s.disconnect();
  });
test('queued writes remain tied to the snapshot displayed when each was requested', async () => {
  const { d, s } = await connected();
  try {
    const result = await Promise.allSettled([s.setDpi(1200, yes), s.setPollingRate(500, yes)]);
    assert.equal(result[0].status, 'fulfilled');
    assert.equal(result[1].status, 'rejected');
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
test('a refresh queued before a write cannot reauthorize an old displayed snapshot', async () => {
  const { d, s } = await connected();
  d.memory.set([2, 83], 0);
  try {
    const result = await Promise.allSettled([s.read(), s.setDpi(1200, yes)]);
    assert.equal(result[0].status, 'fulfilled');
    assert.equal(result[1].status, 'rejected');
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});
test('no-op setting does not issue a flash write', async () => {
  const { d, s } = await connected();
  try {
    await s.setPollingRate(1000, yes);
    assert.equal(d.writes().length, 0);
  } finally {
    await s.disconnect();
  }
});
for (const name of ['offline', 'unknown CID', 'unknown MID', 'unknown transport', 'corrupt packet'])
  test(`${name} rejects configuration discovery`, async () => {
    const d = new Mouse();
    if (name === 'offline') d.online = 0;
    else if (name === 'unknown CID') d.cid = 1;
    else if (name === 'unknown MID') d.mid = 255;
    else if (name === 'unknown transport') d.type = 9;
    else
      d.transform = r => {
        r[15] ^= 1;
        return r;
      };
    const s = sessionFor(d);
    await assert.rejects(s.connect());
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  });
test('settings changing within a repeated read never become a published snapshot', async () => {
  const d = new Mouse();
  let reads = 0;
  d.onSend = q => {
    if (q[0] === 8 && q[2] === 0 && q[3] === 0 && ++reads === 2) d.memory.set([2, 83], 0);
  };
  const s = sessionFor(d);
  let publications = 0;
  s.addEventListener('statechange', () => publications++);
  await assert.rejects(s.connect(), /changed/i);
  assert.equal(publications, 0);
  await s.disconnect();
});
test('receiver handoff on the final control release prevents publication', async () => {
  const d = new Mouse();
  d.onSend = q => {
    if (q[0] === 3 && q[5] === 0) d.rfid[0]++;
  };
  const s = sessionFor(d);
  let publications = 0;
  s.addEventListener('statechange', () => publications++);
  await assert.rejects(s.connect(), /receiver changed/i);
  assert.equal(publications, 0);
  await s.disconnect();
});
test('unsupported optional controls do not convert missing responses into support', async () => {
  const d = new Mouse();
  d.onSend = q => (q[0] === 8 && q[2] === 0 && q[3] === 169 ? false : undefined);
  const s = sessionFor(d, { timeoutMs: 200 });
  await assert.rejects(s.connect(), /timed out/i);
  assert.equal(d.writes().length, 0);
  await s.disconnect();
});

test('battery GET and raw decoder preserve endpoints without voltage, count or charging gates', () => {
  const q = codec.encodePulsarCQuery('battery');
  assert.deepEqual([...q], [4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x49]);
  assert.equal(codec.decodePulsarCBattery(q.slice(), q), null);
  assert.equal(codec.decodePulsarCBattery(null, q), null);
  for (const soc of [0, 63, 100, 101, 255]) {
    const r = reply(q, [soc, 0, 0, 0, 1]);
    // Distinguish zero from the complete request without requiring any marker.
    r[4] = 255;
    finish(r);
    const backing = new Uint8Array(31);
    backing.set(r, 7);
    const validated = codec.decodePulsarCReply(new DataView(backing.buffer, 7, 16), q, true);
    assert.equal(codec.decodePulsarCBattery(validated, q), soc <= 100 ? soc : null);
  }
  const unsupported = reply(q, [], 1);
  unsupported[2] = 11;
  unsupported[3] = 12;
  unsupported[4] = 255;
  finish(unsupported);
  assert.equal(codec.decodePulsarCReply(new DataView(unsupported.buffer), q, true), null);
});

test('exact target reads battery once inside control then full identity and release, with all existing transport types', async () => {
  for (const type of [0, 1, 2, 3, 4, 5]) {
    const d = new Mouse();
    d.productId = 0x3414;
    d.type = type;
    const s = sessionFor(d);
    try {
      const state = await s.connect();
      assert.equal(state.telemetry.batteryPercent, 63);
      assert.equal(state.writeMode, 'experimental-device');
      assert.equal(state.hardwareVerified, false);
      assert.equal(state.identityVerified, false);
      assert.equal(state.telemetry.charging, undefined);
      assert.equal(state.telemetry.batteryVoltage, undefined);
      assert.equal(d.sent.filter(q => q[0] === 4).length, 1);
      assert.deepEqual(
        d.sent.slice(-3).map(q => q[0]),
        [4, 1, 3]
      );
      assert.equal(d.sent.at(-1)[5], 0);
      const batteryIndex = d.sent.findIndex(q => q[0] === 4);
      assert.equal(d.sent[batteryIndex - 1][0], 3);
      assert.equal(d.sent[batteryIndex - 1][5], 1);
      d.battery = 48;
      assert.equal((await s.read()).telemetry.batteryPercent, 48);
      assert.equal(d.sent.filter(q => q[0] === 4).length, 2);
      assert.deepEqual(
        d.sent.filter(q => q[0] === 4),
        Array(2).fill([4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x49])
      );
    } finally {
      await s.disconnect();
    }
  }
});

test('battery valid, unavailable and valid refreshes replace telemetry and power issues without revoking writes', async () => {
  for (const absent of ['unknown101', 'unknown255', 'unsupported', 'echo']) {
    const d = new Mouse();
    d.productId = 0x3414;
    const s = sessionFor(d);
    try {
      assert.equal((await s.connect()).telemetry.batteryPercent, 63);
      d.transform = (r, q) =>
        q[0] !== 4
          ? r
          : absent === 'echo'
            ? q.slice()
            : reply(q, [Number(absent.slice(7)) || 0], absent === 'unsupported' ? 1 : 0);
      const state = await s.read();
      assert.equal(Object.hasOwn(state.telemetry, 'batteryPercent'), false);
      assert.equal(state.writeMode, 'experimental-device');
      assert.equal(state.featureIssues.filter(issue => issue.feature === 'power').length, 1);
      assert.equal(state.pollingRate.current, 1000);
      assert.equal(state.dpi.current, 800);
      d.sent = [];
      const written = (await s.setDpi(1200, yes)).state;
      assert.equal(written.dpi.current, 1200);
      assert.equal(written.telemetry.batteryPercent, undefined);
      assert.equal(written.featureIssues?.some(issue => issue.feature === 'power') ?? false, false);
      assert.equal(
        d.sent.some(q => q[0] === 4),
        false
      );
      assert.equal(d.writes().length, 1);
      d.transform = undefined;
      d.battery = 42;
      const recovered = await s.read();
      assert.equal(recovered.telemetry.batteryPercent, 42);
      assert.equal(recovered.featureIssues?.some(issue => issue.feature === 'power') ?? false, false);
    } finally {
      await s.disconnect();
    }
  }
});

test('target no-op and verified writes clear unsampled battery and preserve exact write/readback behavior', async () => {
  const d = new Mouse();
  d.productId = 0x3414;
  const s = sessionFor(d);
  try {
    assert.equal((await s.connect()).telemetry.batteryPercent, 63);
    d.battery = 48;
    d.sent = [];
    const noop = (await s.setDpi(800, yes)).state;
    assert.equal(Object.hasOwn(noop.telemetry, 'batteryPercent'), false);
    assert.equal(
      d.sent.some(q => q[0] === 4),
      false
    );
    assert.equal(d.writes().length, 0);
    assert.equal((await s.read()).telemetry.batteryPercent, 48);
    const before = d.memory.slice();
    d.battery = 101;
    d.sent = [];
    const written = (await s.setDpi(1200, yes)).state;
    assert.equal(written.dpi.current, 1200);
    assert.equal(written.telemetry.dpiY, 1600);
    assert.equal(Object.hasOwn(written.telemetry, 'batteryPercent'), false);
    assert.equal(
      d.sent.some(q => q[0] === 4),
      false
    );
    assert.equal(d.writes().length, 1);
    assert.deepEqual(d.writes()[0].slice(0, 5), [7, 0, 0, 16, 4]);
    before.set(d.writes()[0].slice(5, 9), 16);
    assert.deepEqual(d.memory, before);
    assert.ok(d.sent.slice(d.sent.findIndex(q => q[0] === 7) + 1).some(q => q[0] === 8));
  } finally {
    await s.disconnect();
  }
});

test('out-of-scope existing endpoint and handshake identities have no battery query or limitation', async () => {
  for (const [pid, sensor] of [
    [0x3506, 'pulsar x1'],
    [0x3414, '3950'],
    [0x3414, '3955']
  ]) {
    const d = new Mouse(sensor);
    d.productId = pid;
    const s = sessionFor(d);
    try {
      for (const state of [await s.connect(), await s.read()]) {
        assert.equal(Object.hasOwn(state.telemetry, 'batteryPercent'), false);
        assert.equal(state.featureIssues?.some(issue => issue.feature === 'power') ?? false, false);
      }
      assert.equal(
        d.sent.some(q => q[0] === 4),
        false
      );
    } finally {
      await s.disconnect();
    }
  }
});

test('distinct zero and 100 battery replies remain valid with zero voltage and charging', async () => {
  for (const soc of [0, 100]) {
    const d = new Mouse();
    d.productId = 0x3414;
    d.transform = (r, q) => (q[0] === 4 ? reply(q, [soc, 0, 0, 0, 1]) : r);
    const s = sessionFor(d);
    try {
      assert.equal((await s.connect()).telemetry.batteryPercent, soc);
    } finally {
      await s.disconnect();
    }
  }
});

test('wrong battery report and command can be ignored in favor of the later valid reply', async () => {
  const d = new Mouse();
  d.productId = 0x3414;
  d.onSend = q => {
    if (q[0] !== 4) return;
    d.emit(reply(q, [31]), 9);
    d.emit(reply(Uint8Array.of(14, ...Array(15).fill(0)), [22]));
  };
  const s = sessionFor(d);
  try {
    assert.equal((await s.connect()).telemetry.batteryPercent, 63);
  } finally {
    await s.disconnect();
  }
});

for (const fault of ['missing', 'wrong-report', 'wrong-command', 'checksum', 'length', 'status', 'address'])
  test(`battery ${fault} remains terminal with no publication or queued advance`, async () => {
    const d = new Mouse();
    d.productId = 0x3414;
    d.onSend = q => {
      if (q[0] !== 4) return;
      const r = reply(q, [63]);
      if (fault === 'missing') return false;
      if (fault === 'wrong-report') d.emit(r, 9);
      else if (fault === 'wrong-command') {
        r[0] = 14;
        d.emit(finish(r));
      } else if (fault === 'checksum') {
        r[15] ^= 1;
        d.emit(r);
      } else if (fault === 'length') d.emit(r.slice(0, 15));
      else if (fault === 'status') {
        r[1] = 2;
        d.emit(finish(r));
      } else {
        r[2] = 1;
        d.emit(finish(r));
      }
      return false;
    };
    const s = sessionFor(d, { timeoutMs: 60 });
    let changes = 0;
    s.addEventListener('statechange', () => changes++);
    const results = await Promise.allSettled([s.connect(), s.read()]);
    try {
      assert.ok(results.every(result => result.status === 'rejected'));
      assert.equal(changes, 0);
      assert.equal(d.sent.filter(q => q[0] === 4).length, 1);
      assert.equal(d.sent.at(-1)[0], 4);
      const count = d.sent.length;
      d.emit(reply(Uint8Array.of(4, ...Array(15).fill(0)), [42]));
      await assert.rejects(s.read());
      assert.equal(d.sent.length, count);
    } finally {
      await s.disconnect();
    }
  });

test('early battery replies do not excuse rejecting or hanging sends', async () => {
  for (const fault of ['reject', 'hang'])
    for (const response of ['value', 'echo', 'unsupported']) {
      const d = new Mouse();
      d.productId = 0x3414;
      d.onSend = q => {
        if (q[0] !== 4) return;
        d.emit(response === 'echo' ? q : reply(q, [63], response === 'unsupported' ? 1 : 0));
        return fault === 'reject' ? Promise.reject(Error('battery send rejected')) : new Promise(() => {});
      };
      const s = sessionFor(d, { timeoutMs: 60 });
      let changes = 0;
      s.addEventListener('statechange', () => changes++);
      try {
        const results = await Promise.allSettled([s.connect(), s.read()]);
        assert.ok(results.every(result => result.status === 'rejected'));
        assert.match(results[0].reason.message, /rejected|timed out/i);
        assert.equal(changes, 0);
        assert.equal(d.sent.at(-1)[0], 4);
        assert.equal(d.sent.filter(q => q[0] === 4).length, 1);
      } finally {
        await s.disconnect();
      }
    }
});

test('accepted battery reply waits for completed send before identity, release and publication', async () => {
  const d = new Mouse();
  d.productId = 0x3414;
  let release;
  let sampled;
  const waiting = new Promise(resolve => {
    sampled = resolve;
  });
  d.onSend = q => {
    if (q[0] !== 4) return;
    d.emit(reply(q, [63]));
    sampled();
    return new Promise(resolve => {
      release = () => resolve(false);
    });
  };
  const s = sessionFor(d);
  let changes = 0;
  s.addEventListener('statechange', () => changes++);
  const connect = s.connect();
  await waiting;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(changes, 0);
  assert.equal(d.sent.at(-1)[0], 4);
  release();
  try {
    assert.equal((await connect).telemetry.batteryPercent, 63);
    assert.deepEqual(
      d.sent.slice(-3).map(q => q[0]),
      [4, 1, 3]
    );
    assert.equal(changes, 1);
  } finally {
    await s.disconnect();
  }
});

test('battery cancellation, disconnect and USB identity loss prevent publication and late sample reuse', async () => {
  for (const fault of ['cancel', 'disconnect', 'unplug', 'identity']) {
    const d = new Mouse();
    d.productId = 0x3414;
    const hidApi = new EventTarget();
    hidApi.getDevices = async () => [d];
    let sampled;
    const waiting = new Promise(resolve => {
      sampled = resolve;
    });
    d.onSend = q => {
      if (q[0] === 4) {
        sampled();
        return false;
      }
    };
    const s = sessionFor(d, { hidApi });
    let changes = 0;
    s.addEventListener('statechange', () => changes++);
    const resultsPromise = Promise.allSettled([s.connect(), s.read()]);
    await waiting;
    if (fault === 'cancel') s.cancel();
    else if (fault === 'disconnect') await s.disconnect();
    else if (fault === 'unplug') hidApi.dispatchEvent(Object.assign(new Event('disconnect'), { device: d }));
    else {
      d.productId = 0x3506;
      d.emit(reply(Uint8Array.of(4, ...Array(15).fill(0)), [63]));
    }
    try {
      assert.ok((await resultsPromise).every(result => result.status === 'rejected'));
      assert.equal(changes, 0);
      const count = d.sent.length;
      d.emit(reply(Uint8Array.of(4, ...Array(15).fill(0)), [42]));
      await assert.rejects(s.read());
      assert.equal(d.sent.length, count);
    } finally {
      await s.disconnect();
    }
  }
});

test('complete post-battery handshake and release address checks reject identity drift', async () => {
  for (const field of ['cid', 'mid', 'type', 'dongle-type', 'release-address']) {
    const d = new Mouse();
    d.productId = 0x3414;
    let sampled = false;
    d.transform = (r, q) => {
      if (q[0] === 4) sampled = true;
      else if (sampled && q[0] === 1) {
        const offset = { cid: 9, mid: 10, type: 11, 'dongle-type': 12 }[field];
        if (offset !== undefined) r[offset] = field === 'type' ? 2 : field === 'cid' ? 1 : 2;
      } else if (sampled && q[0] === 3 && q[5] === 0 && field === 'release-address') r[6]++;
      return finish(r);
    };
    const s = sessionFor(d);
    let changes = 0;
    s.addEventListener('statechange', () => changes++);
    try {
      await assert.rejects(s.connect(), /identity|receiver|unknown/i);
      assert.equal(sampled, true);
      assert.equal(changes, 0);
      assert.equal(d.writes().length, 0);
      const count = d.sent.length;
      await assert.rejects(s.read());
      assert.equal(d.sent.length, count);
    } finally {
      await s.disconnect();
    }
  }
});

test('optional battery limitation cannot weaken an existing configuration read-only state', async () => {
  const d = new Mouse();
  d.productId = 0x3414;
  d.battery = 101;
  d.memory.set([0x18, (0x55 - 0x18) & 255], 0);
  const s = sessionFor(d);
  try {
    const state = await s.connect();
    assert.equal(state.writeMode, 'read-only');
    assert.deepEqual(
      state.featureIssues.map(issue => issue.feature),
      ['polling-rate', 'power']
    );
    const count = d.sent.length;
    await assert.rejects(s.setDpi(1200, yes), /read-only/i);
    assert.equal(d.sent.length, count);
  } finally {
    await s.disconnect();
  }
});
