import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createProtocolTestServer } from './helpers/vite.mjs';
const vite = await createProtocolTestServer(import.meta.url);
const { matchIncottAdapter, createIncottSession } = await vite.ssrLoadModule(
  '/lib/protocols/incott-session.ts'
);
const { matchRuntimeAdapter, createMouseSession } = await vite.ssrLoadModule('/lib/hid.ts');
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/incott-official-setters.json', import.meta.url), 'utf8')
);
const realTimeout = globalThis.setTimeout;
// Only vendor pacing is accelerated; transport deadlines stay real.
globalThis.setTimeout = (fn, ms, ...args) =>
  realTimeout(fn, [10, 30, 80, 200].includes(ms) ? 1 : ms, ...args);
after(async () => {
  globalThis.setTimeout = realTimeout;
  await vite.close();
});
const yes = { confirm: true },
  hex = b => Buffer.from(b).toString('hex');
const channel = () => ({
  usagePage: 0xff05,
  usage: 1,
  children: [],
  inputReports: [],
  outputReports: [],
  featureReports: [{ reportId: 9, items: [{ reportSize: 8, reportCount: 8 }] }]
});
class Device extends EventTarget {
  vendorId = 0x093a;
  productId = 0x622c;
  productName = 'Synthetic Incott';
  collections = [channel()];
  opened = false;
  closes = 0;
  sends = [];
  prefix = false;
  identity = Uint8Array.of(0x8f, 1, 2, 2, 0xf0, 0xf0, 0, 0);
  profile = 0;
  rate = 0;
  count = 6;
  active = 0;
  online = true;
  motion = Uint8Array.of(0x84, 4, 0, 0, 0, 0, 0, 0);
  stageOpaque = [0xa1, 0xa2, 0xa3, 0xa4, 0xa5];
  data = Array.from({ length: 6 }, (_, i) => ({
    x: Uint8Array.of(0x82, i, 7 * (i + 1), 0, 17 + i, 31 + i, 47 + i, 1),
    y: Uint8Array.of(0x82, i, 7 * (i + 1) + 1, 0, 17 + i, 31 + i, 47 + i, 2)
  }));
  latched = new Uint8Array(8);
  awaiting = false;
  receives = 0;
  pollReplies = [];
  events = [];
  async open() {
    this.opened = true;
    await this.onOpen?.();
  }
  async close() {
    this.closes++;
    this.opened = false;
  }
  writes() {
    return this.sends.filter(b => b[0] < 0x80);
  }
  async sendFeatureReport(id, bytes) {
    assert.equal(id, 9);
    assert.equal(bytes.length, 8);
    const b = Uint8Array.from(bytes);
    this.events.push(`send:${b[0].toString(16)}`);
    this.sends.push(b);
    this.pending = b;
    this.awaiting = b[0] >= 0x80;
    if ((await this.onSend?.(b)) === false) return;
    if (b[0] >= 0x80) return;
    if (this.ignoreWrite) return;
    if (b[0] === 2) {
      assert.ok(b[1] < 6);
      assert.ok([0, 1, 2].includes(b[7]));
      for (const axis of b[7] === 0 ? ['x', 'y'] : b[7] === 1 ? ['x'] : ['y']) {
        this.data[b[1]][axis].set(b.slice(2, 7), 2);
      }
    } else if (b[0] === 1) {
      assert.ok(b[1] < 7);
      assert.ok(b.slice(2).every(value => value === 0));
      this.rate = b[1];
    } else if (b[0] === 3) {
      assert.equal(b[1], this.count);
      assert.ok(b[2] < this.count);
      assert.ok(b.slice(3).every(value => value === 0));
      this.active = b[2];
    } else if (b[0] === 4) {
      assert.deepEqual([...b], [4, 4, b[2], 0, 0, 0, 0, 0]);
      assert.ok([0, 1].includes(b[2]));
      this.motion[2] = b[2];
    } else assert.fail(`Unverified write ${hex(b)}`);
    this.afterWrite?.(b);
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 9);
    this.receives++;
    this.events.push(this.awaiting ? 'receive:reply' : 'receive:drain');
    if (!this.awaiting) {
      if (this.pollReplies.length) this.latched = Uint8Array.from(this.pollReplies.shift());
      return this.view(this.latched);
    }
    this.awaiting = false;
    const b = this.pending;
    const overridden = await this.onReceive?.(b);
    if (overridden) return overridden;
    let bytes;
    if (b[0] === 0x8f) bytes = this.identity.slice();
    else if (b[0] === 0x8e) {
      assert.equal(b[1], 1);
      bytes = Uint8Array.of(0x8e, 1, 0, 0, 0, 0, Number(this.online), 0);
    } else if (b[0] === 0x86) {
      assert.equal(b[1], 9);
      bytes = Uint8Array.of(0x86, 9, this.profile, 0, 0, 0, 0, 0);
    } else if (b[0] === 0x81) bytes = Uint8Array.of(0x81, this.rate, 0, 0, 0, 0, 0, 0);
    else if (b[0] === 0x84) {
      assert.equal(b[1], 4);
      bytes = this.motion.slice();
    } else if (b[0] === 0x83) bytes = Uint8Array.of(0x83, this.count, this.active, ...this.stageOpaque);
    else if (b[0] === 0x82) {
      assert.ok([1, 2].includes(b[2]));
      assert.ok(b[1] < 6);
      bytes = this.data[b[1]][b[2] === 1 ? 'x' : 'y'].slice();
    } else assert.fail(`Unverified GET ${hex(b)}`);
    bytes = this.transform?.(bytes, b) ?? bytes;
    this.latched = Uint8Array.from(bytes);
    return this.view(bytes);
  }
  view(bytes) {
    const backing = new Uint8Array(bytes.length + Number(this.prefix) + 6);
    backing.fill(0x73);
    if (this.prefix) backing[3] = 9;
    backing.set(bytes, 3 + Number(this.prefix));
    return new DataView(backing.buffer, 3, bytes.length + Number(this.prefix));
  }
}
const session = (d, options = {}) => createIncottSession(d, { timeoutMs: 1000, ...options });
async function connected(device = new Device()) {
  const s = session(device);
  return { device, s, state: await s.connect() };
}

test('Incott requires two exact shared PIDs, unique FF05:1 and eight-byte feature 9', () => {
  for (const pid of [0x622c, 0x522c]) {
    const d = new Device();
    d.productId = pid;
    assert.equal(matchIncottAdapter(d).discovery, 'protocol-handshake');
    assert.equal(matchRuntimeAdapter(d).adapterId, 'incott-gseries-config');
  }
  for (const mutate of [
    d => (d.vendorId = 0x1234),
    d => (d.productId = 0x622d),
    d => (d.collections[0].usage = 4),
    d => (d.collections[0].usagePage = 0xff04),
    d => (d.collections[0].featureReports[0].reportId = 8),
    d => (d.collections[0].featureReports[0].items[0].reportCount = 9),
    d => d.collections.push(channel()),
    d => d.collections[0].featureReports.push(d.collections[0].featureReports[0]),
    d => (d.collections[0].featureReports[0].items[0].reportSize = NaN)
  ]) {
    const d = new Device();
    mutate(d);
    assert.equal(matchIncottAdapter(d), null);
  }
});
test('ownership and validation send nothing on rejection', async () => {
  const d = new Device();
  const { s } = await connected(d);
  const competing = session(d);
  await assert.rejects(competing.connect(), /already open/);
  assert.equal(d.opened, true);
  const count = d.sends.length;
  for (const call of [
    () => s.setDpi(1000),
    () => s.setDpiStage(0, 800, yes),
    () => s.setDpiStage(7, 800, yes),
    () => s.setDpiStage(1, 801, yes),
    () => s.setDpi(NaN, yes),
    () => s.setDpi(32050, yes),
    () => s.setPollingRate(333, yes),
    () => s.setActiveDpiStage(0, yes),
    () => s.setDpiTable([], yes),
    () => s.setDpiTable(Array(6).fill({ x: 800, y: 800, extra: 0 }), yes)
  ])
    await assert.rejects(call);
  assert.equal(d.sends.length, count);
  await s.disconnect();
  assert.equal(d.closes, 1);
});
for (const pid of [0x622c, 0x522c])
  for (const tag of [0xf0, 0xf1])
    test(`native six-stage X then Y reads, prefix and model identity ${pid}/${tag}`, async () => {
      const d = new Device();
      d.productId = pid;
      d.prefix = true;
      d.identity[pid === 0x522c ? 5 : 4] = tag;
      const { s, state } = await connected(d);
      try {
        assert.equal(state.model, 'Incott G23');
        assert.equal(state.hardwareVerified, false);
        assert.equal(state.writeMode, 'experimental-device');
        assert.equal(state.settingsTarget, 'incott:0');
        assert.equal(state.dpiTable.axes, 'independent');
        assert.equal(state.dpiTable.minStages, 6);
        assert.equal(state.dpiTable.maxStages, 6);
        assert.equal(state.dpiTable.max, tag === 0xf0 ? 32000 : 45000);
        assert.equal(state.telemetry.dpiStages.length, 6);
        assert.equal(state.telemetry.dpiX, 400);
        assert.equal(state.telemetry.dpiY, 450);
        const queries = d.sends.filter(b => b[0] === 0x82);
        assert.equal(queries.length, 24);
        const sweep = [
          ...Array.from({ length: 6 }, (_, i) => [i, 1]),
          ...Array.from({ length: 6 }, (_, i) => [i, 2])
        ];
        assert.deepEqual(
          queries.map(b => [b[1], b[2]]),
          [...sweep, ...sweep]
        );
        assert.equal(d.writes().length, 0);
        assert.equal(d.sends.filter(b => b[0] === 0x8e).length, pid === 0x522c ? 4 : 0);
      } finally {
        await s.disconnect();
      }
    });
test('every Incott query drains the latched feature frame before its only send', async () => {
  const d = new Device();
  d.latched = Uint8Array.of(0x8f, 1, 3, 0, 0xf0, 0, 0, 0);
  const { s, state } = await connected(d);
  try {
    assert.equal(state.model, 'Incott G23');
    assert.deepEqual(d.events.slice(0, 3), ['receive:drain', 'send:8f', 'receive:reply']);
    assert.equal(d.events.filter(event => event === 'receive:drain').length, d.sends.length);
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['stage', 'axis'])
  test(`GET82 ignores a stale ${fault} reply and polls without retransmitting`, async () => {
    const d = new Device();
    let injected = false;
    d.onReceive = b => {
      if (injected || b[0] !== 0x82) return;
      injected = true;
      const correct = d.data[b[1]][b[2] === 1 ? 'x' : 'y'].slice(),
        stale = correct.slice();
      if (fault === 'stage') stale[1] = (b[1] + 1) % 6;
      else stale[7] = b[2] === 1 ? 2 : 1;
      d.pollReplies.push(correct);
      return d.view(stale);
    };
    const { s, state } = await connected(d);
    try {
      assert.equal(state.telemetry.dpiX, 400);
      assert.equal(state.telemetry.dpiY, 450);
      assert.equal(
        d.sends.filter(b => b[0] === 0x82 && b[1] === 0 && b[2] === 1).length,
        2,
        'stable read sends once per snapshot, never once per poll'
      );
    } finally {
      await s.disconnect();
    }
  });
for (const fault of ['stage', 'axis'])
  test(`GET82 rejects bounded repeated ${fault} mismatches without retrying the write side`, async () => {
    const d = new Device();
    d.transform = (reply, b) => {
      if (b[0] === 0x82) {
        if (fault === 'stage') reply[1] = (b[1] + 1) % 6;
        else reply[7] = b[2] === 1 ? 2 : 1;
      }
      return reply;
    };
    const { s, state } = await connected(d);
    try {
      assert.equal(state.dpi, undefined);
      assert.ok(state.featureIssues.some(issue => issue.feature === 'dpi'));
      assert.equal(d.sends.filter(b => b[0] === 0x82).length, 1);
      const sent = d.events.indexOf('send:82'),
        next = d.events.findIndex((event, index) => index > sent && event.startsWith('send:'));
      assert.equal(
        d.events.slice(sent + 1, next).filter(event => event.startsWith('receive')).length,
        4,
        'three bounded reply reads, then the next query drain, follow the single send'
      );
    } finally {
      await s.disconnect();
    }
  });
test('GET8F resolves every shared endpoint model', async () => {
  for (const [model, name] of [
    [1, 'Ghero'],
    [2, 'G23'],
    [3, 'G24'],
    [6, 'G29'],
    [8, 'G23V2'],
    [14, 'G23V2'],
    [9, 'FM23']
  ]) {
    const d = new Device();
    d.identity[2] = model;
    const { s, state } = await connected(d);
    assert.equal(state.model, `Incott ${name}`);
    await s.disconnect();
  }
});
test('unknown sensor hides DPI only; unknown model retains a read-only endpoint', async () => {
  const d = new Device();
  d.identity[4] = 0xf2;
  const { s, state } = await connected(d);
  try {
    assert.equal(state.dpi, undefined);
    assert.equal(state.pollingRate.current, 1000);
    assert.equal(
      d.sends.some(b => b[0] === 0x82),
      false
    );
    assert.equal((await s.setPollingRate(500, yes)).state.pollingRate.current, 500);
    await assert.rejects(() => s.setDpi(800, yes), { code: 'unavailable' });
  } finally {
    await s.disconnect();
  }
  const unknown = new Device();
  unknown.identity[2] = 42;
  const x = await connected(unknown);
  assert.equal(x.state.writeMode, 'read-only');
  const count = unknown.sends.length;
  await assert.rejects(() => x.s.setPollingRate(500, yes), { code: 'read-only' });
  assert.equal(unknown.sends.length, count);
  await x.s.disconnect();
});
for (const [index, vector] of oracle.vectors.filter(row => row.method !== 'setResolution').entries())
  test(`Incott active/rate SET matches original vendor oracle ${index + 1}`, async () => {
    const d = new Device();
    if (vector.method === 'setDif') d.count = vector.args[1];
    if (vector.method === 'setRte' && vector.args[0] > 1000) d.productId = 0x522c;
    const { s } = await connected(d);
    try {
      const current = vector.method === 'setRte' ? 1000 : 0,
        target = vector.args[0];
      if (vector.method === 'setRte') await s.setPollingRate(target, yes);
      else await s.setActiveDpiStage(target + 1, yes);
      const writes = d.writes();
      assert.equal(writes.length, current === target ? 0 : 1);
      if (writes.length) assert.equal(hex(writes[0]), vector.hex[0]);
    } finally {
      await s.disconnect();
    }
  });
for (const [index, vector] of oracle.vectors.filter(row => row.method === 'setResolution').entries())
  test(`Incott DPI routing matches original vendor oracle ${index + 1}`, async () => {
    const d = new Device();
    d.identity[4] = 0xf1;
    for (const stage of d.data) for (const axis of ['x', 'y']) stage[axis].fill(0, 4, 7);
    const { s, state } = await connected(d);
    try {
      const values = structuredClone(state.telemetry.dpiStages),
        [stage, x, y] = vector.args;
      values[stage] = { x: (x + 1) * 50, y: (y + 1) * 50 };
      await s.setDpiTable(values, yes);
      assert.deepEqual(d.writes().map(hex), vector.hex);
    } finally {
      await s.disconnect();
    }
  });
test('native X-only then Y-only writes preserve RGB, opaque bytes and the other five stages', async () => {
  const { device: d, s, state } = await connected();
  try {
    const before = structuredClone(d.data),
      values = structuredClone(state.telemetry.dpiStages);
    values[3].x = 1200;
    await s.setDpiTable(values, yes);
    assert.deepEqual([...d.writes()[0]], [2, 3, 23, 0, 20, 34, 50, 1]);
    assert.deepEqual(d.data[3].y, before[3].y);
    assert.equal(d.data[3].x[1], 3);
    assert.equal(d.data[3].x[7], 1);
    for (let i = 0; i < 6; i++) if (i !== 3) assert.deepEqual(d.data[i], before[i]);
    values[3].y = 1600;
    await s.setDpiTable(values, yes);
    assert.deepEqual([...d.writes()[1]], [2, 3, 31, 0, 20, 34, 50, 2]);
    assert.equal(
      d.sends.some(b => b[0] === 6 || b[0] === 7),
      false
    );
    const writes = d.writes().length;
    await s.setDpiTable(values, yes);
    assert.equal(d.writes().length, writes);
  } finally {
    await s.disconnect();
  }
});
for (const [feature, command, fault] of [
  ['dpi', 0x82, 'short'],
  ['dpi', 0x82, 'wrong-command'],
  ['dpi', 0x82, 'not-supported'],
  ['polling-rate', 0x81, 'wrong-command'],
  ['profile', 0x86, 'not-supported']
])
  test(`Incott optional ${feature} ${fault} is isolated and refreshable`, async () => {
    const d = new Device(),
      s = session(d);
    let disconnects = 0;
    s.addEventListener('disconnect', () => disconnects++);
    d.onReceive = b => {
      if (b[0] === command && fault === 'not-supported')
        throw new DOMException('Optional GET unsupported', 'NotSupportedError');
    };
    d.transform = (reply, b) =>
      b[0] !== command
        ? reply
        : fault === 'short'
          ? reply.slice(0, 3)
          : fault === 'wrong-command'
            ? Uint8Array.of(0xff, ...reply.slice(1))
            : reply;
    try {
      const state = await s.connect();
      assert.ok(state.featureIssues.some(issue => issue.feature === feature));
      assert.equal(disconnects, 0);
      assert.equal(d.opened, true);
      if (feature === 'dpi') assert.equal((await s.setPollingRate(500, yes)).state.pollingRate.current, 500);
      if (feature === 'polling-rate') assert.equal((await s.setDpi(800, yes)).state.dpi.current, 800);
      if (feature === 'profile') {
        assert.equal(state.writeMode, 'read-only');
        await assert.rejects(() => s.setPollingRate(500, yes));
        assert.equal(d.writes().length, 0);
      }
      assert.equal(d.sends.filter(b => b[0] === command).length, 1);
      d.onReceive = undefined;
      d.transform = undefined;
      const recovered = await s.read();
      assert.equal(recovered.featureIssues.length, 0);
      assert.equal(recovered.writeMode, 'experimental-device');
      assert.equal(disconnects, 0);
    } finally {
      await s.disconnect();
    }
  });
test('bad sensor values, split RGB disagreement and changing snapshots cannot authorize DPI', async () => {
  for (const fault of ['range', 'color', 'drift']) {
    const d = new Device();
    let sweeps = 0;
    d.transform = (reply, b) => {
      if (b[0] === 0x82) {
        if (fault === 'range') {
          reply[2] = 255;
          reply[3] = 255;
        }
        if (fault === 'color' && b[2] === 2) reply[4]++;
        if (fault === 'drift' && b[1] === 0 && b[2] === 1 && ++sweeps === 2) reply[2]++;
      }
      return reply;
    };
    const { s, state } = await connected(d);
    assert.equal(state.dpi, undefined);
    await assert.rejects(() => s.setDpi(800, yes), { code: 'unavailable' });
    assert.equal((await s.setPollingRate(500, yes)).state.pollingRate.current, 500);
    await s.disconnect();
  }
});
test('displayed stage/profile and queued target changes reject before any SET', async () => {
  for (const field of ['profile', 'active']) {
    const { device: d, s } = await connected();
    d[field] = 1;
    await assert.rejects(() => s.setDpi(800, yes), /changed since display/);
    assert.equal(d.writes().length, 0);
    await s.disconnect();
  }
  const { device: d, s } = await connected();
  const pending = s.setDpi(800, yes),
    stale = s.setDpi(1200, yes);
  await pending;
  await assert.rejects(() => stale, /since this edit/);
  assert.equal(d.writes().length, 1);
  await s.disconnect();
});
test('a failed SET is surfaced once and no readback or retransmission follows', async () => {
  const { device: d, s } = await connected();
  let attemptedAt = 0;
  d.onSend = b => {
    if (b[0] < 0x80) {
      attemptedAt = d.sends.length;
      throw new Error('SET transport failed');
    }
  };
  await assert.rejects(() => s.setDpi(800, yes), /SET transport failed/);
  assert.equal(d.sends.length, attemptedAt);
  assert.equal(d.writes().length, 1);
  assert.equal(d.opened, false);
  await s.disconnect();
  assert.equal(d.closes, 1);
});
for (const fault of ['ignored', 'neighbor', 'profile', 'missing-target', 'second-write'])
  test(`Incott ${fault} after SET is uncertain and never retried`, async () => {
    const { device: d, s, state } = await connected();
    let publications = 0;
    s.addEventListener('statechange', () => publications++);
    if (fault === 'ignored') d.ignoreWrite = true;
    if (fault === 'neighbor') d.afterWrite = () => d.data[5].x[2]++;
    if (fault === 'profile') d.afterWrite = () => (d.profile = 1);
    if (fault === 'missing-target')
      d.afterWrite = () => (d.transform = (reply, b) => (b[0] === 0x82 ? reply.slice(0, 2) : reply));
    if (fault === 'second-write')
      d.afterWrite = () => {
        if (d.writes().length === 1) d.ignoreWrite = true;
      };
    const values = structuredClone(state.telemetry.dpiStages);
    values[0] = { x: 1000, y: 1500 };
    values[1] = { x: 2000, y: 2500 };
    await assert.rejects(
      () => (fault === 'second-write' ? s.setDpiTable(values, yes) : s.setDpi(800, yes)),
      /was sent.*independent readback|profile changed/
    );
    assert.equal(d.writes().length, fault === 'second-write' ? 2 : 1);
    assert.equal(publications, 0);
    assert.equal(d.opened, true);
    await assert.rejects(() => s.setDpi(1200, yes), /Refresh/);
    d.afterWrite = undefined;
    d.transform = undefined;
    d.ignoreWrite = false;
    await s.read();
    await s.disconnect();
  });
test('receiver online loss and identity changes are checked around every sweep', async () => {
  const d = new Device();
  d.productId = 0x522c;
  let reads = 0;
  d.transform = (reply, b) => {
    if (b[0] === 0x8e && ++reads === 2) reply[6] = 0;
    return reply;
  };
  const s = session(d);
  await assert.rejects(() => s.connect(), /lost its online mouse/);
  assert.equal(d.writes().length, 0);
  await s.disconnect();
  const changed = new Device();
  let identities = 0;
  changed.transform = (reply, b) => {
    if (b[0] === 0x8f && ++identities === 2) reply[2] = 3;
    return reply;
  };
  const x = session(changed);
  await assert.rejects(() => x.connect(), /identity or active profile changed/);
  assert.equal(changed.writes().length, 0);
  await x.disconnect();
});
test('wired and non-8K receiver paths reject rates above their admitted 1K ceiling', async () => {
  for (const link of ['wired', 'receiver']) {
    const d = new Device();
    if (link === 'receiver') {
      d.productId = 0x522c;
      d.identity[3] = 1;
    }
    const s = createMouseSession(d, { timeoutMs: 1000 }),
      state = await s.connect();
    assert.equal(state.adapterId, 'incott-gseries-config');
    assert.deepEqual(state.pollingRate.options, [1000, 500, 250, 125]);
    const before = d.sends.length;
    await assert.rejects(() => s.setPollingRate(8000, yes), /unsupported on this connection/);
    assert.equal(d.sends.length, before);
    await s.disconnect();
  }
});

// Complete fake frames below are software regression fixtures, not padded hardware captures.
const motionDevice = (value = 0) => {
  const d = new Device();
  d.productId = 0x522c;
  d.identity = Uint8Array.of(0x8f, 1, 0x0e, 2, 0xf0, 0xf1, 0, 0xff);
  d.motion[2] = value;
  return d;
};
const motionQueries = d => d.sends.filter(b => b[0] === 0x84);
const missingMotion = (reply, b) => (b[0] === 0x84 ? Uint8Array.of(0x84, 0, 0, 0, 0, 0, 0, 0) : reply);
const edits = {
  motion: s => s.setMotionSync(true, yes),
  rate: s => s.setPollingRate(500, yes),
  dpi: s => s.setDpi(800, yes),
  active: s => s.setActiveDpiStage(2, yes),
  table: (s, state) => {
    const values = structuredClone(state.telemetry.dpiStages);
    values[0] = { x: 1000, y: 1500 };
    values[1] = { x: 2000, y: 2500 };
    return s.setDpiTable(values, yes);
  }
};
for (const value of [0, 1, 2, 255])
  test(`Motion Sync stable raw ${value} is independently sampled and isolated`, async () => {
    const d = motionDevice(value);
    d.prefix = value % 2 === 1;
    d.motion.set([0xa1, 0xb2, 0xc3, 0xd4, 0xe5], 3);
    const { s, state } = await connected(d);
    try {
      assert.equal(state.motionSync?.current, value <= 1 ? value === 1 : undefined);
      assert.equal(state.hardwareVerified, false);
      assert.equal(state.dpi.max, 45000);
      assert.equal(state.pollingRate.current, 1000);
      assert.equal(motionQueries(d).length, 2);
      assert.equal(d.events.filter(event => event === 'receive:drain').length, d.sends.length);
      assert.equal(
        state.featureIssues.some(issue => issue.feature === 'sensor'),
        value > 1
      );
      const before = d.motion.slice();
      assert.equal((await s.setPollingRate(500, yes)).state.pollingRate.current, 500);
      assert.deepEqual(d.motion, before);
      assert.equal(motionQueries(d).length, 6, 'both preflight and post-write remain fully sampled');
      if (value > 1) {
        const sends = d.sends.length;
        await assert.rejects(() => s.setMotionSync(false, yes), { code: 'unavailable' });
        assert.equal(d.sends.length, sends);
      }
    } finally {
      await s.disconnect();
    }
  });
for (const [name, mutate] of [
  ['wired', d => (d.productId = 0x622c)],
  ['model', d => (d.identity[2] = 8)],
  ['flag', d => (d.identity[3] = 1)],
  ['slot4', d => (d.identity[4] = 0xf1)],
  ['slot5', d => (d.identity[5] = 0xf0)]
])
  test(`Motion Sync ${name} outside captured coverage sends no added GET`, async () => {
    const d = motionDevice();
    mutate(d);
    const { s, state } = await connected(d);
    try {
      assert.equal(state.motionSync, undefined);
      assert.equal(motionQueries(d).length, 0);
      const before = d.sends.length;
      await assert.rejects(() => s.setMotionSync(true, yes), { code: 'unavailable' });
      assert.equal(d.sends.length, before);
    } finally {
      await s.disconnect();
    }
  });
test('Motion Sync missing reads do not latch sampling and recovery does not need explicit refresh', async () => {
  const d = motionDevice();
  d.transform = missingMotion;
  const { s, state } = await connected(d);
  try {
    assert.equal(state.motionSync, undefined);
    assert.ok(state.featureIssues.some(issue => issue.feature === 'sensor'));
    assert.ok(state.dpi && state.pollingRate);
    assert.equal(motionQueries(d).length, 2);
    await s.setPollingRate(500, yes);
    assert.equal(motionQueries(d).length, 6);
    d.transform = undefined;
    await assert.rejects(() => s.setPollingRate(250, yes), { code: 'stale' });
    assert.equal(d.writes().length, 1, 'appearing raw state requires refresh before writing');
    const recovered = await s.read();
    assert.equal(recovered.motionSync.current, false);
    assert.equal(recovered.featureIssues.length, 0);
  } finally {
    await s.disconnect();
  }
});
for (const fault of ['value', 'tail', 'presence'])
  test(`Motion Sync ${fault} instability hides only the toggle and refuses unrelated writes`, async () => {
    const d = motionDevice();
    let reads = 0;
    d.transform = (reply, b) => {
      if (b[0] === 0x84 && ++reads % 2 === 1) {
        if (fault === 'value') reply[2] = 1;
        if (fault === 'tail') reply[7]++;
        if (fault === 'presence') return missingMotion(reply, b);
      }
      return reply;
    };
    const { s, state } = await connected(d);
    try {
      assert.equal(state.motionSync, undefined);
      assert.ok(state.dpi && state.pollingRate);
      assert.ok(state.featureIssues.some(issue => issue.feature === 'sensor'));
      await assert.rejects(() => s.setPollingRate(500, yes), { code: 'stale' });
      assert.equal(d.writes().length, 0, 'coincident last bytes never make unstable state equal');
    } finally {
      await s.disconnect();
    }
  });
test('Motion Sync selector mismatch and SET echo poll for a valid GET without retransmission', async () => {
  for (const command of [0x84, 4]) {
    const d = motionDevice();
    let injected = false;
    d.onReceive = b => {
      if (b[0] !== 0x84 || injected) return;
      injected = true;
      d.pollReplies.push(d.motion.slice());
      return d.view(Uint8Array.of(command, command === 4 ? 4 : 0, 1, 0, 0, 0, 0, 0));
    };
    const { s, state } = await connected(d);
    assert.equal(state.motionSync.current, false);
    assert.equal(motionQueries(d).length, 2);
    const sent = d.events.indexOf('send:84');
    assert.deepEqual(d.events.slice(sent + 1, sent + 3), ['receive:reply', 'receive:drain']);
    await s.disconnect();
  }
});
test('Motion Sync off/on/off and semantic no-op use exact SETs and complete fresh readback', async () => {
  const d = motionDevice();
  d.motion.set([1, 2, 3, 4, 5], 3);
  const { s } = await connected(d);
  try {
    const before = structuredClone({ data: d.data, identity: d.identity, tail: d.motion.slice(3) });
    const queries = motionQueries(d).length;
    assert.equal((await s.setMotionSync(false, yes)).state.motionSync.current, false);
    assert.equal(motionQueries(d).length, queries + 2, 'no-op still preflights both samples');
    assert.equal(d.writes().length, 0);
    assert.equal((await s.setMotionSync(true, yes)).state.motionSync.current, true);
    assert.equal((await s.setMotionSync(false, yes)).state.motionSync.current, false);
    assert.deepEqual(
      d.writes().map(b => [...b]),
      [
        [4, 4, 1, 0, 0, 0, 0, 0],
        [4, 4, 0, 0, 0, 0, 0, 0]
      ]
    );
    assert.deepEqual(d.motion.slice(3), before.tail);
    assert.deepEqual(d.data, before.data);
    assert.deepEqual(d.identity, before.identity);
    assert.equal(d.rate, 0);
  } finally {
    await s.disconnect();
  }
});
test('Motion Sync consent and Boolean validation precede I/O; queued requests retain captured display', async () => {
  const d = motionDevice();
  const { s } = await connected(d);
  try {
    const count = d.sends.length;
    for (const [value, consent] of [
      [true, undefined],
      [true, { confirm: false }],
      [true, { confirm: 1 }],
      [0, yes],
      [1, yes],
      ['true', yes],
      [null, yes]
    ])
      await assert.rejects(() => s.setMotionSync(value, consent));
    assert.equal(d.sends.length, count);
    const consent = { confirm: true };
    const first = s.setMotionSync(true, consent),
      stale = s.setMotionSync(true, yes);
    consent.confirm = false;
    await first;
    await assert.rejects(() => stale, { code: 'stale' });
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
for (const [owner, edit] of Object.entries(edits))
  for (const fault of ['missing', 'value', 'tail', 'unstable'])
    test(`Motion Sync ${fault} preflight blocks ${owner} before SET`, async () => {
      const d = motionDevice();
      const { s, state } = await connected(d);
      try {
        let reads = 0;
        d.transform = (reply, b) => {
          if (b[0] === 0x84) {
            if (fault === 'missing') return missingMotion(reply, b);
            if (fault === 'value') reply[2] = 255;
            if (fault === 'tail') reply[7]++;
            if (fault === 'unstable' && ++reads % 2 === 1) reply[2] = 1;
          }
          return reply;
        };
        await assert.rejects(() => edit(s, state), { code: 'stale' });
        assert.equal(d.writes().length, 0);
        assert.equal(motionQueries(d).length, 4);
      } finally {
        await s.disconnect();
      }
    });
for (const fault of [
  'ignored',
  'wrong-target',
  'missing',
  'tail',
  'unstable',
  'rate',
  'dpi',
  'stage',
  'identity',
  'profile',
  'rate-missing',
  'dpi-missing',
  'stages-missing'
])
  test(`Motion Sync ${fault} after SET is uncertain without publication or retry`, async () => {
    const d = motionDevice();
    const { s } = await connected(d);
    try {
      let publications = 0;
      s.addEventListener('statechange', () => publications++);
      if (fault === 'ignored') d.ignoreWrite = true;
      if (fault === 'wrong-target')
        d.onSend = b => {
          if (b[0] === 4) {
            d.rate = 1;
            return false;
          }
        };
      d.afterWrite = () => {
        if (fault === 'missing') d.transform = missingMotion;
        if (fault === 'tail') d.motion[7]++;
        if (fault === 'unstable') {
          let reads = 0;
          d.transform = (reply, b) => {
            if (b[0] === 0x84 && ++reads === 1) reply[2] = 0;
            return reply;
          };
        }
        if (fault === 'rate') d.rate = 1;
        if (fault === 'dpi') d.data[5].x[2]++;
        if (fault === 'stage') d.stageOpaque[0]++;
        if (fault === 'identity') d.identity[7]++;
        if (fault === 'profile') d.profile = 1;
        const missingCommands = { 'rate-missing': 0x81, 'dpi-missing': 0x82, 'stages-missing': 0x83 };
        if (missingCommands[fault])
          d.transform = (reply, b) => (b[0] === missingCommands[fault] ? reply.slice(0, 2) : reply);
      };
      await assert.rejects(() => s.setMotionSync(true, yes), /readback|target|profile changed/);
      assert.equal(d.writes().length, 1);
      assert.equal(publications, 0);
      await assert.rejects(() => s.setMotionSync(false, yes), /Refresh/);
      assert.equal(d.writes().length, 1);
    } finally {
      await s.disconnect();
    }
  });
for (const [owner, edit] of Object.entries(edits).filter(([owner]) => owner !== 'motion'))
  test(`Motion Sync unknown bytes survive every ${owner} write boundary`, async () => {
    const d = motionDevice(255);
    d.motion.set([9, 8, 7, 6, 5], 3);
    const { s, state } = await connected(d);
    try {
      const before = d.motion.slice();
      await edit(s, state);
      assert.deepEqual(d.motion, before);
      assert.equal(motionQueries(d).length, 4 + 2 * d.writes().length);
    } finally {
      await s.disconnect();
    }
  });
for (const fault of ['send', 'receive', 'drain-timeout', 'reply-timeout', 'cancel'])
  test(`Motion Sync ${fault} remains a terminal transport/lifecycle failure`, async () => {
    const d = motionDevice();
    const s = session(d, { timeoutMs: 45 });
    let disconnects = 0;
    s.addEventListener('disconnect', () => disconnects++);
    d.onSend = b => {
      if (b[0] === 0x84 && fault === 'send') throw new Error('Motion GET send failed');
    };
    d.onReceive = b => {
      if (b[0] !== 0x84) return;
      if (fault === 'receive') throw new Error('Motion GET receive failed');
      if (fault === 'reply-timeout') return new Promise(() => {});
      if (fault === 'cancel') {
        void s.disconnect();
        return new Promise(() => {});
      }
    };
    if (fault === 'drain-timeout') {
      const receive = d.receiveFeatureReport.bind(d);
      d.receiveFeatureReport = id => {
        // Motion is immediately after the starting receiver online query.
        if (!d.awaiting && d.pending?.[0] === 0x8e) return new Promise(() => {});
        return receive(id);
      };
    }
    await assert.rejects(() => s.connect(), /failed|timed out|cancel|closed|disconnect/i);
    await s.disconnect();
    assert.equal(d.opened, false);
    assert.equal(d.closes, 1);
    assert.ok(disconnects <= 1);
    assert.equal(d.writes().length, 0);
    assert.equal(motionQueries(d).length, fault === 'drain-timeout' ? 0 : 1);
  });

test('Motion Sync remains independently writable when DPI readback is unavailable', async () => {
  const d = motionDevice();
  d.transform = (reply, b) => (b[0] === 0x82 ? reply.slice(0, 2) : reply);
  const { s, state } = await connected(d);
  try {
    assert.equal(state.dpi, undefined);
    assert.equal(state.motionSync.current, false);
    const result = await s.setMotionSync(true, yes);
    assert.equal(result.state.motionSync.current, true);
    assert.equal(result.state.dpi, undefined);
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
for (const boundary of ['preflight', 'post-write'])
  test(`Motion Sync stable unknown-to-unknown drift fails ${boundary}`, async () => {
    const d = motionDevice(2);
    const { s } = await connected(d);
    try {
      if (boundary === 'preflight') d.motion[2] = 255;
      else d.afterWrite = () => (d.motion[2] = 255);
      await assert.rejects(() => s.setPollingRate(500, yes), {
        code: boundary === 'preflight' ? 'stale' : 'readback-mismatch'
      });
      assert.equal(d.writes().length, boundary === 'preflight' ? 0 : 1);
    } finally {
      await s.disconnect();
    }
  });

for (const [owner, edit] of Object.entries(edits).filter(([owner]) => owner !== 'motion'))
  for (const fault of ['missing', 'tail', 'unstable'])
    test(`Motion Sync ${fault} post-readback rejects ${owner} without subsequent SET`, async () => {
      const d = motionDevice();
      const { s, state } = await connected(d);
      try {
        let publications = 0;
        s.addEventListener('statechange', () => publications++);
        d.afterWrite = () => {
          if (fault === 'missing') d.transform = missingMotion;
          if (fault === 'tail') d.motion[7]++;
          if (fault === 'unstable') {
            let reads = 0;
            d.transform = (reply, b) => {
              if (b[0] === 0x84 && ++reads === 1) reply[2] = 1;
              return reply;
            };
          }
        };
        await assert.rejects(() => edit(s, state), { code: 'readback-mismatch' });
        assert.equal(d.writes().length, 1);
        assert.equal(publications, 0);
        assert.equal(motionQueries(d).length, 6);
      } finally {
        await s.disconnect();
      }
    });

test('Motion Sync rejected SET is terminal, single-send and followed by no GET', async () => {
  const d = motionDevice();
  const { s } = await connected(d);
  let attemptedAt;
  d.onSend = b => {
    if (b[0] === 4) {
      attemptedAt = d.sends.length;
      throw new Error('Motion SET failed');
    }
  };
  await assert.rejects(() => s.setMotionSync(true, yes), /Motion SET failed/);
  assert.equal(d.sends.length, attemptedAt);
  assert.equal(d.writes().length, 1);
  assert.equal(d.opened, false);
  await s.disconnect();
  assert.equal(d.closes, 1);
});
