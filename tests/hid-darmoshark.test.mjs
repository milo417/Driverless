import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/darmoshark-codec.ts');
const candidates = await vite.ssrLoadModule('/lib/protocols/darmoshark-candidates.ts');
const macros = await vite.ssrLoadModule('/lib/protocols/darmoshark-macro-codec.ts');
const macroActions = await vite.ssrLoadModule('/lib/protocols/macro-actions.ts');
const macroOracle = JSON.parse(
  await readFile(new URL('./fixtures/darmoshark-v2-official-macros.json', import.meta.url), 'utf8')
);
const { createDarmosharkSession, matchDarmosharkAdapter } = await vite.ssrLoadModule(
  '/lib/protocols/darmoshark-session.ts'
);
const yes = { confirm: true };
const report = (count = 64) => ({ reportId: 0, items: [{ reportSize: 8, reportCount: count }] });
const channel = () => ({
  usagePage: 0xff0a,
  usage: 1,
  inputReports: [report()],
  outputReports: [report()],
  featureReports: [],
  children: []
});
const view = bytes => {
  const buffer = new Uint8Array(bytes.length + 9);
  buffer.fill(0xd7);
  buffer.set(bytes, 4);
  return new DataView(buffer.buffer, 4, bytes.length);
};
const put16 = (bytes, offset, value) => {
  bytes[offset] = value & 255;
  bytes[offset + 1] = value >>> 8;
};

// Hand-authored device behavior from the cited layouts. This fixture never
// imports a production codec and does not represent a hardware capture.
export class Device extends EventTarget {
  vendorId = 0x1915;
  productId = 0x072d;
  productName = 'Synthetic Darmoshark M3 Pro';
  collections = [channel()];
  opened = false;
  sends = [];
  profile = 2;
  rateCount = 6;
  battery = 72;
  charge = 0;
  sensor = new Uint8Array(64);
  system = new Uint8Array(64);
  staged = null;
  macroBytes = new Uint8Array(2);
  buttons = [
    Uint8Array.of(1, 0, 240, 0),
    Uint8Array.of(1, 0, 241, 0),
    Uint8Array.of(1, 0, 242, 0),
    Uint8Array.of(1, 0, 244, 0),
    Uint8Array.of(1, 0, 243, 0),
    new Uint8Array(4),
    new Uint8Array(4),
    Uint8Array.of(1, 0, 248, 1),
    Uint8Array.of(1, 0, 248, 255)
  ];
  constructor(variant = 'dms') {
    super();
    this.variant = variant;
    const v2 = variant === 'dms_v2',
      s = this.sensor,
      t = this.system;
    s.fill(0x5a);
    s.set([4, 0, v2 ? 0xbc : 0xb5, 1]);
    if (v2) {
      s.set([0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 7], 4);
      t.fill(0x6b);
      t.set([4, 0, 0x90, 3]);
      put16(t, 4, 300);
      put16(t, 6, 600);
      t.set([3, 8, 1, 1, 0, 1, 0, 2, 3, 4, 1, 2], 8);
    } else {
      s[4] = 0x3c;
      s[5] = 3;
      s[6] = 7;
      s[7] = 1;
      s[43] = 1;
      s[44] = 0;
      put16(s, 50, 600);
      put16(s, 52, 300);
      s[54] = 8;
    }
    const start = v2 ? 15 : 8;
    [
      [400, 400],
      [800, 1600],
      [1600, 1600],
      [0, 0],
      [0, 0]
    ].forEach(([x, y], i) => {
      put16(s, start + i * 4, x);
      put16(s, start + i * 4 + 2, y);
    });
  }
  async open() {
    this.opened = true;
  }
  async close() {
    if (this.onClose) return this.onClose();
    this.opened = false;
  }
  emit(bytes, properties = {}) {
    this.dispatchEvent(
      Object.assign(new Event('inputreport'), { device: this, reportId: 0, data: view(bytes), ...properties })
    );
  }
  power() {
    const p = new Uint8Array(64);
    p.set([1, 0, 0x98, 1]);
    if (this.variant === 'dms_v2') {
      p[4] = 1;
      p[5] = this.rateCount;
      put16(p, 6, this.vendorId);
      put16(p, 8, this.productId);
      p[10] = this.charge;
      p[11] = this.battery;
      p[12] = this.profile;
      p[13] = this.sensor[13];
    } else {
      p[5] = this.charge;
      p[6] = this.battery;
      p[7] = this.profile;
      p[8] = this.sensor[7];
      p[9] = this.sensor[5];
      p[10] = this.rateCount;
    }
    p[63] = 0x72;
    return p;
  }
  async sendReport(id, data) {
    assert.equal(id, 0);
    assert.equal(this.opened, true);
    const request = Uint8Array.from(data);
    this.sends.push(request);
    assert.equal(request.length, 64);
    if (request[0] !== 7 && request[0] !== 5) assert.equal(request[1], 0);
    assert.equal(
      request.reduce((sum, value) => (sum + value) & 255, 0),
      0xa1,
      'independent outgoing checksum'
    );
    if (this.onSend && (await this.onSend(request)) === false) return;
    let reply;
    if (request[0] === 1 && request[3] === 1) {
      this.beforePower?.(request);
      reply = this.power();
    } else if (request[0] === 0 && request[3] === 0) {
      reply = new Uint8Array(64);
      reply.set([0, 0, 0x81, 0, 0x11, 7, 0x15, 0x19, 0x06, 2]);
    } else if (request[0] === 4 && request[3] === 1) reply = this.sensor.slice();
    else if (request[0] === 4 && request[3] === 3) {
      assert.equal(this.variant, 'dms_v2');
      assert.equal(request[2], 0x83);
      reply = this.system.slice();
    } else if (request[0] === 5 && request[3] === 1) {
      assert.equal(this.variant, 'dms_v2');
      reply = new Uint8Array(64);
      reply.set([5, request[1], 0xbc, 1]);
    } else if (request[0] === 7 && request[3] === 1) {
      assert.equal(this.variant, 'dms_v2');
      assert.equal(request[2], 0x83);
      assert.ok(request.slice(4, 63).every(value => value === 0));
      this.beforeMacroRead?.(request);
      reply = new Uint8Array(64);
      reply.set([7, request[1], 0xbc, 1]);
      reply.set(this.macroBytes.slice(request[1] * 59, (request[1] + 1) * 59), 4);
    } else if (request[0] === 3 && request[3] === 3) {
      assert.equal(request[2], 0x82);
      assert.ok(request[4] <= 8);
      reply = new Uint8Array(64);
      reply.set([3, 0, 0x85, 3, request[4]]);
      reply.set(this.buttons[request[4]], 5);
    } else if (request[0] === 3 && request[3] === 4) {
      const disabled = request.slice(5, 9).every(value => value === 0);
      assert.equal(request[2], disabled ? 0x81 : request[5] === 9 ? 0x88 : 0x85);
      assert.ok(request[4] <= 8);
      assert.ok(request.slice(9, 63).every(value => value === 0));
      if (!this.ignoreWrite) {
        const next = this.buttons.map(row => row.slice());
        next[request[4]] = request.slice(5, 9);
        this.staged = { key: 'buttons', bytes: next };
      }
      reply = new Uint8Array(64);
      reply.set([3, 0, 0x81, 4]);
      if (request[5] === 9) reply[7] = request[7];
      this.afterWrite?.(request);
    } else if (request[0] === 4 && [2, 4].includes(request[3])) {
      assert.equal(request[2], request[3] === 4 ? 0x90 : this.variant === 'dms_v2' ? 0xbc : 0xb5);
      if (!this.ignoreWrite) {
        const next = (request[3] === 2 ? this.sensor : this.system).slice();
        next.set(request.slice(4, 63), 4);
        this.staged = { key: request[3] === 2 ? 'sensor' : 'system', bytes: next };
      }
      reply = new Uint8Array(64);
      reply.set([4, 0, 0x81, request[3]]);
      this.afterWrite?.(request);
    } else if (request[0] === 10 && request[3] === 1) {
      if (this.staged && !this.ignoreSave) this[this.staged.key] = this.staged.bytes;
      this.staged = null;
      this.afterSave?.(request);
      reply = new Uint8Array(64);
      reply.set([10, 0, 0x81, 1]);
    } else assert.fail(`unexpected command ${request[0]}:${request[3]}`);
    if (this.transform) reply = this.transform(reply, request);
    if (reply) this.emit(reply);
  }
  writes() {
    return this.sends.filter(p => (p[0] === 4 && [2, 4].includes(p[3])) || (p[0] === 3 && p[3] === 4));
  }
  saves() {
    return this.sends.filter(p => p[0] === 10);
  }
}
const session = (device, options = {}) => createDarmosharkSession(device, { timeoutMs: 200, ...options });
async function connected(variant = 'dms', values = {}) {
  const device = new Device(variant);
  Object.assign(device, values);
  const client = session(device);
  const state = await client.connect();
  return { device, client, state };
}
const body = bytes => [...bytes.slice(4, 63)];

const macroSource = () => Uint8Array.from(Buffer.from(macroOracle.stores[0].storeHex, 'hex'));
const macroPage = (data, sequence) => {
  const reply = new Uint8Array(64);
  reply.set([7, sequence, 0x91, 1]);
  reply.set(data.slice(sequence * 59, (sequence + 1) * 59), 4);
  reply[63] = 0xea;
  return reply;
};
async function macroConnected() {
  const device = new Device('dms_v2');
  device.macroBytes = macroSource();
  const client = session(device, { timeoutMs: 200 });
  return { device, client, state: await client.connect() };
}

for (const [index, vector] of macroOracle.stores.entries())
  test(`v2 macro reader matches independent official writer ${index + 1}`, () => {
    const bytes = Uint8Array.from(Buffer.from(vector.storeHex, 'hex')),
      reader = new macros.DarmosharkMacroReader();
    const pages = Math.ceil(bytes.length / 59);
    for (let i = 0; i < pages; i++) {
      assert.equal(reader.nextPage, i);
      assert.equal(reader.complete, false);
      const request = macros.encodeDarmosharkMacroRead(i);
      assert.deepEqual([...request.slice(0, 4)], [7, i, 131, 1]);
      assert.equal(request.reduce((a, b) => a + b, 0) & 255, 161);
      reader.push(macroPage(bytes, i));
    }
    assert.equal(reader.complete, true);
    const table = reader.finish(),
      count = vector.input[0].list.length / 2;
    assert.deepEqual(table.raw, bytes);
    assert.equal(table.records.length, 1);
    assert.equal(table.records[0].data.length, count * 4);
    assert.equal(
      table.records[0].loopType,
      { loopTilCount: 4, loopTilRelease: 2, loopTilPress: 3 }[vector.input[0].loopMode]
    );
    if (count % 2 === 0) {
      assert.deepEqual(macros.encodeDarmosharkMacroEvents(table.records[0].events), bytes.slice(46));
    } else assert.equal(table.records[0].events, undefined);
  });
for (const [index, vector] of macroOracle.bindings.entries())
  test(`v2 macro binding matches official SET and checksum ${index + 1}`, () => {
    const bytes = macroSource();
    bytes[6] = vector.input.index;
    const table = macros.decodeDarmosharkMacroTable(bytes);
    const binding = {
      slot: vector.input.index + 1,
      mode: { 2: 'hold', 3: 'toggle', 4: 'repeat' }[vector.input.mode],
      repeat: vector.input.repeat
    };
    const raw = macros.darmosharkMacroBindingRecord(table, binding),
      packet = macros.encodeDarmosharkMacroBinding(vector.input.button, raw);
    assert.equal(Buffer.from(packet).toString('hex'), vector.hex);
    assert.equal(vector.reportId, 0);
    assert.equal(vector.saves, 1);
    assert.deepEqual(macros.decodeDarmosharkMacroBinding(raw), binding);
  });
test('v2 macro reader retains the 33rd and 48th events and rejects incomplete input', () => {
  for (const events of [33, 48]) {
    const v = macroOracle.stores.find(x => x.input[0].list.length === events * 2),
      bytes = Uint8Array.from(Buffer.from(v.storeHex, 'hex'));
    const brokenPages = Math.ceil((bytes.length - 2) / 60),
      reader = new macros.DarmosharkMacroReader();
    for (let i = 0; i < brokenPages; i++) reader.push(macroPage(bytes, i));
    assert.equal(reader.complete, false);
    assert.throws(() => reader.finish(), /incomplete/);
    while (!reader.complete) reader.push(macroPage(bytes, reader.nextPage));
    assert.equal(reader.finish().records[0].data.length, events * 4);
  }
});
test('v2 macro reader handles the full page-address boundary without wrapping', () => {
  const count = 3764,
    total = 44 + count * 4,
    bytes = new Uint8Array(total + 2);
  put16(bytes, 0, total);
  put16(bytes, 2, total);
  bytes[4] = 1;
  bytes[7] = 4;
  put16(bytes, 44, count);
  for (let i = 0; i < count; i++) {
    bytes[46 + i * 4] = i % 2 ? 129 : 1;
    bytes[47 + i * 4] = 4;
  }
  const reader = new macros.DarmosharkMacroReader();
  for (let i = 0; i < 256; i++) reader.push(macroPage(bytes, i));
  assert.equal(reader.complete, true);
  assert.equal(reader.nextPage, 256);
  assert.equal(reader.finish().records[0].data.length, count * 4);
  assert.throws(() => macros.encodeDarmosharkMacroRead(256));
  assert.throws(() => reader.push(macroPage(bytes, 255)));
});
test('v2 malformed macro boundaries, duplicate slots and reordered pages are rejected', () => {
  const valid = macroSource();
  for (const mutate of [
    b => put16(b, 0, b.length),
    b => put16(b, 2, 43),
    b => put16(b, 2, 1000),
    b => put16(b, 44, 65535)
  ]) {
    const b = valid.slice();
    mutate(b);
    assert.throws(() => macros.decodeDarmosharkMacroTable(b));
  }
  const doubled = new Uint8Array((valid.length - 2) * 2 + 2);
  put16(doubled, 0, doubled.length - 2);
  doubled.set(valid.slice(2), 2);
  doubled.set(valid.slice(2), valid.length);
  assert.throws(() => macros.decodeDarmosharkMacroTable(doubled), /duplicate/);
  for (const first of [macroPage(valid, 1), macroPage(valid, 0).slice(0, 63)])
    assert.throws(() => new macros.DarmosharkMacroReader().push(first));
  const oversized = macroPage(valid, 0);
  put16(oversized, 4, macros.DARMOSHARK_MACRO_WIRE_BYTES + 1);
  assert.throws(() => new macros.DarmosharkMacroReader().push(oversized), /address/);
  for (const sentinel of [0, 65535]) {
    const b = new Uint8Array(2);
    put16(b, 0, sentinel);
    const reader = new macros.DarmosharkMacroReader();
    reader.push(macroPage(b, 0));
    assert.equal(reader.finish().records.length, 0);
    assert.deepEqual(reader.finish().raw, b);
  }
});
test('v2 unsupported macro events and modes remain opaque and cannot be bound', () => {
  for (const mutate of [
    b => (b[46] = 4),
    b => (b[47] = 255),
    b => (b[7] = 99),
    b => put16(b, 42, 10),
    b => (b[50] = 1)
  ]) {
    const bytes = macroSource();
    mutate(bytes);
    const table = macros.decodeDarmosharkMacroTable(bytes);
    assert.equal(table.records[0].events, undefined);
    assert.deepEqual(table.raw, bytes);
    assert.throws(() => macros.darmosharkMacroBindingRecord(table, { slot: 1, mode: 'repeat', repeat: 1 }));
  }
});
test('v2 stored keyboard macros appear read-only and bind through the existing controls', async () => {
  const { device, client, state } = await macroConnected();
  try {
    assert.equal(state.macros.slots[0].editable, false);
    assert.equal(state.macros.slots[0].deletable, false);
    assert.equal(state.macros.capacity, undefined);
    assert.equal(state.macros.slots[0].byteLength, 8);
    assert.equal(macroActions.macroDraftByteLength(state.macros, state.macros.slots[0].events), 8);
    assert.equal(macroActions.canReplaceMacro(state, 1, state.macros.slots[0].events), false);
    assert.equal(macroActions.canDeleteMacro(state, 1), false);
    assert.equal(typeof client.setMacro, 'undefined');
    assert.equal(typeof client.deleteMacro, 'undefined');
    assert.equal(macroActions.validMacroBinding(state, { slot: 1, mode: 'repeat', repeat: 1 }, true), true);
    assert.deepEqual(state.buttonActions.buttons.find(x => x.id === 4).macroSlots, [1]);
    const original = device.macroBytes.slice();
    let expected = device.buttons.map(row => row.slice());
    for (const [mode, repeat] of [
      ['repeat', 255],
      ['hold', 1],
      ['toggle', 1]
    ]) {
      const writes = device.writes().length,
        saves = device.saves().length;
      const after = await client.setMacroBinding(4, { slot: 1, mode, repeat }, yes);
      expected[3] = Uint8Array.of(9, repeat, 0, { repeat: 4, hold: 2, toggle: 3 }[mode]);
      assert.deepEqual(device.buttons, expected);
      assert.deepEqual(device.macroBytes, original);
      assert.equal(device.writes().length, writes + 1);
      assert.equal(device.saves().length, saves + 1);
      assert.deepEqual(after.buttonActions.buttons.find(x => x.id === 4).macro, { slot: 1, mode, repeat });
      assert.equal(after.macros.slots[0].references, 1);
      assert.equal(
        device.sends.some(q => q[0] === 7 && q[3] === 2),
        false
      );
    }
    const writes = device.writes().length;
    await client.setMacroBinding(4, { slot: 1, mode: 'toggle', repeat: 1 }, yes);
    assert.equal(device.writes().length, writes);
    await client.setButtonAction(4, 'mouse.back', yes);
    assert.equal((await client.read()).macros.slots[0].references, 0);
  } finally {
    await client.disconnect();
  }
});
test('v2 macro binding rejects invalid input, last-left replacement and unproven variants before I/O', async () => {
  const { device, client } = await macroConnected();
  try {
    const before = device.sends.length;
    for (const binding of [
      null,
      {},
      [],
      { slot: 0, mode: 'repeat', repeat: 1 },
      { slot: 2, mode: 'repeat', repeat: 1 },
      { slot: 1, mode: 'repeat', repeat: 256 },
      { slot: 1, mode: 'hold', repeat: 2 },
      { slot: 1, mode: 'unknown', repeat: 1 },
      { slot: 1, mode: 'repeat', repeat: 1, extra: 0 }
    ])
      await assert.rejects(() => client.setMacroBinding(4, binding, yes));
    await assert.rejects(
      () => client.setMacroBinding(4, { slot: 1, mode: 'repeat', repeat: 1 }),
      /confirmation/
    );
    await assert.rejects(
      () => client.setMacroBinding(1, { slot: 1, mode: 'repeat', repeat: 1 }, yes),
      /Left click/
    );
    assert.equal(device.sends.length, before);
  } finally {
    await client.disconnect();
  }
  const legacy = new Device(),
    old = session(legacy);
  await old.connect();
  legacy.sends = [];
  await assert.rejects(() => old.setMacroBinding(4, { slot: 1, mode: 'repeat', repeat: 1 }, yes), {
    code: 'unavailable'
  });
  assert.equal(legacy.sends.length, 0);
  await old.disconnect();
});
for (const fault of ['timeout', 'short', 'wrong-page', 'record-length'])
  test(`v2 macro ${fault} is feature-local and explicitly recoverable`, async () => {
    const device = new Device('dms_v2');
    device.macroBytes = macroSource();
    const client = session(device, { timeoutMs: 200 });
    let disconnects = 0;
    client.addEventListener('disconnect', () => disconnects++);
    device.onSend = q => (q[0] === 7 && fault === 'timeout' ? false : undefined);
    device.transform = (r, q) => {
      if (q[0] !== 7) return r;
      if (fault === 'short') return r.slice(0, 10);
      if (fault === 'wrong-page') r[1]++;
      if (fault === 'record-length') r[6] = 1;
      return r;
    };
    try {
      const state = await client.connect();
      assert.equal(state.macros, undefined);
      assert.equal(state.featureIssues[0].feature, 'macros');
      assert.equal(state.dpi.current, 800);
      assert.equal((await client.setDpi(900, yes)).dpi.current, 900);
      assert.equal((await client.setDebounce(9, yes)).debounce.current, 9);
      assert.equal(disconnects, 0);
      assert.equal(device.sends.filter(q => q[0] === 7).length, 1);
      device.onSend = undefined;
      device.transform = undefined;
      assert.equal((await client.read()).macros.slots[0].events.length, 4);
      assert.equal(
        (
          await client.setMacroBinding(4, { slot: 1, mode: 'repeat', repeat: 1 }, yes)
        ).buttonActions.buttons.find(x => x.id === 4).current,
        'macro'
      );
    } finally {
      await client.disconnect();
    }
  });
test('v2 macro send failure or a hanging send is terminal even with a valid reply', async () => {
  for (const fault of ['reject', 'hang']) {
    const device = new Device('dms_v2'),
      client = session(device, { timeoutMs: 200 });
    device.macroBytes = macroSource();
    device.onSend = q => {
      if (q[0] !== 7) return;
      device.emit(macroPage(device.macroBytes, q[1]));
      if (fault === 'reject') throw new Error('macro send failed');
      return new Promise(() => {});
    };
    await assert.rejects(() => client.connect(), /send failed|timed out/);
    const count = device.sends.length;
    await assert.rejects(() => client.read());
    assert.equal(device.sends.length, count);
    await client.disconnect();
  }
});
test('v2 macro preflight catches changed contents and fresh reads cannot authorize queued stale bindings', async () => {
  const { device, client } = await macroConnected();
  try {
    device.macroBytes[48] = 1;
    await assert.rejects(
      () => client.setMacroBinding(4, { slot: 1, mode: 'repeat', repeat: 1 }, yes),
      /unavailable or changed/
    );
    assert.equal(device.writes().length, 0);
    const read = client.read(),
      binding = client.setMacroBinding(4, { slot: 1, mode: 'repeat', repeat: 1 }, yes);
    await read;
    await assert.rejects(() => binding, /since this edit/);
    assert.equal(device.writes().length, 0);
    assert.equal(
      (
        await client.setMacroBinding(4, { slot: 1, mode: 'repeat', repeat: 1 }, yes)
      ).buttonActions.buttons.find(x => x.id === 4).current,
      'macro'
    );
  } finally {
    await client.disconnect();
  }
});
test('v2 macro read drift hides only macros while preserving configuration controls', async () => {
  const device = new Device('dms_v2'),
    client = session(device);
  device.macroBytes = macroSource();
  let count = 0;
  device.beforeMacroRead = q => {
    if (q[1] === 0 && ++count === 2) device.macroBytes[48]++;
  };
  try {
    const state = await client.connect();
    assert.equal(state.macros, undefined);
    assert.match(state.featureIssues[0].message, /changed/);
    assert.equal((await client.setDpi(900, yes)).dpi.current, 900);
    assert.equal(device.opened, true);
  } finally {
    await client.disconnect();
  }
});
for (const fault of ['wrong-ack', 'macro-drift', 'macro-timeout'])
  test(`v2 macro binding ${fault} never publishes false success or repeats a write`, async () => {
    const { device, client } = await macroConnected();
    try {
      let published = 0;
      client.addEventListener('statechange', () => published++);
      device.sends = [];
      if (fault === 'wrong-ack')
        device.transform = (r, q) => {
          if (q[0] === 3 && q[3] === 4) r[7] = 7;
          return r;
        };
      if (fault === 'macro-drift') device.afterSave = () => device.macroBytes[48]++;
      if (fault === 'macro-timeout')
        device.afterSave = () => (device.onSend = q => (q[0] === 7 ? false : undefined));
      await assert.rejects(
        () => client.setMacroBinding(4, { slot: 1, mode: 'repeat', repeat: 1 }, yes),
        /mismatch|timed out|could not be confirmed/
      );
      assert.equal(published, 0);
      assert.equal(device.writes().length, 1);
      assert.equal(device.saves().length, fault === 'wrong-ack' ? 0 : 1);
      assert.equal(
        device.sends.some(q => q[0] === 7 && q[3] === 2),
        false
      );
      if (['macro-drift', 'macro-timeout'].includes(fault)) {
        assert.equal(device.opened, true);
        device.onSend = undefined;
        device.afterSave = undefined;
        const actual = await client.read();
        assert.equal(actual.buttonActions.buttons.find(x => x.id === 4).current, 'macro');
      }
    } finally {
      await client.disconnect();
    }
  });

test('admission requires exact independent model declarations and one 64-byte configuration collection', () => {
  assert.deepEqual(
    candidates.DARMOSHARK_CANDIDATES.map(row => row.productId),
    [
      0x72d, 0x73c, 0x736, 0x73a, 0x740, 0x73e, 0x733, 0x73f, 0x73d, 0x749, 0x737, 0x722, 0x744, 0x745, 0x735,
      0x738
    ]
  );
  for (const pid of [
    0x0711, 0x071d, 0x0715, 0x071a, 0x071f, 0x071e, 0x0713, 0x071b, 0x071c, 0x09f4, 0x0716, 0x0710, 0x09f1,
    0x0a40, 0x0714, 0x0717, 0x0801, 0xff10
  ]) {
    const device = new Device();
    device.productId = pid;
    assert.equal(matchDarmosharkAdapter(device), null);
  }
  for (const mutate of [
    d => (d.vendorId = 0x3434),
    d => (d.collections[0].usagePage = 0xffc1),
    d => (d.collections[0].usage = 2),
    d => (d.collections[0].inputReports = []),
    d => (d.collections[0].outputReports = []),
    d => d.collections.push(channel()),
    d => d.collections[0].inputReports.push(report()),
    d => (d.collections[0].inputReports[0] = report(63)),
    d => (d.collections[0].outputReports[0] = report(65)),
    d => (d.collections[0].outputReports[0].reportId = 0xb5)
  ]) {
    const device = new Device();
    mutate(device);
    assert.equal(matchDarmosharkAdapter(device), null);
  }
  const unknown = new Device();
  unknown.collections[0].inputReports[0].items = [];
  unknown.collections[0].outputReports[0].items = [];
  assert.deepEqual(candidates.getDarmosharkTransport(unknown), { inputBytes: null, outputBytes: null });
});

for (const row of candidates.DARMOSHARK_CANDIDATES.slice(0, 1))
  for (const variant of ['dms', 'dms_v2'])
    test(`${row.model} ${variant} reads the exact model and full configuration without writes`, async () => {
      const { device, client, state } = await connected(variant, { productId: row.productId });
      try {
        assert.equal(state.model, row.model);
        assert.equal(state.protocolVersion, variant);
        assert.equal(state.dpi.current, 800);
        assert.equal(state.dpi.max, row.dpiMax);
        assert.equal(state.dpi.axes, 'x');
        assert.deepEqual(state.dpi.stageAxes, { 1: 'xy', 2: 'x', 3: 'xy' });
        assert.deepEqual(state.dpi.editableStages, [1, 2, 3]);
        assert.equal(Object.hasOwn(state, 'dpiStageControls'), false);
        assert.deepEqual(state.activeDpiStage, { current: 2, options: [1, 2, 3] });
        assert.equal(state.telemetry.dpiY, 1600);
        assert.equal(state.telemetry.activeProfile, 3);
        assert.deepEqual(state.pollingRate, { current: 1000, options: [125, 500, 1000, 2000, 4000, 8000] });
        assert.equal(state.telemetry.batteryPercent, 72);
        assert.equal(state.telemetry.firmware, '2.0.6');
        assert.equal(state.hardwareVerified, false);
        assert.equal(state.writeMode, 'experimental-device');
        assert.equal(state.dpiTable.axes, 'independent');
        assert.equal(state.liftOffDistance.levels[1], 'medium');
        assert.equal(state.sleepTimeout.current, 5);
        assert.equal(state.debounce.current, 8);
        assert.equal(!!state.dpiColors, variant === 'dms_v2');
        assert.equal(device.writes().length, 0);
        assert.equal(device.saves().length, 0);
        state.telemetry.dpiStages[1].y = 999;
        assert.equal((await client.read()).telemetry.dpiStages[1].y, 1600);
      } finally {
        await client.disconnect();
      }
    });

test('read vectors and replies use 64 payload bytes and no invented input checksum or status', () => {
  assert.deepEqual([...codec.encodeDarmosharkRead('power').slice(0, 4)], [1, 0, 129, 1]);
  assert.deepEqual([...codec.encodeDarmosharkRead('system').slice(0, 4)], [4, 0, 131, 3]);
  assert.equal(codec.encodeDarmosharkRead('power')[63], 30);
  assert.equal(codec.encodeDarmosharkSave()[63], 21);
  const bytes = new Uint8Array(64);
  bytes.set([4, 0x37, 0xfe, 1]);
  bytes[63] = 0xa8;
  assert.deepEqual(codec.decodeDarmosharkReply(view(bytes), 4, 1), bytes);
  assert.throws(() => codec.decodeDarmosharkReply(view(bytes.slice(1)), 4, 1));
  assert.throws(() => codec.decodeDarmosharkReply(view(bytes), 4, 3));
  assert.deepEqual(codec.DARMOSHARK_POLLING_CODES, [0, 2, 3, 4, 5, 6]);
});

for (const variant of ['dms', 'dms_v2']) {
  test(`${variant} independent X edits preserve Y, disabled stages, neighboring fields and reserved bytes`, async () => {
    const { device, client } = await connected(variant);
    try {
      const expected = device.sensor.slice(),
        offset = variant === 'dms' ? 12 : 19;
      put16(expected, offset, 900);
      const state = await client.setDpi(900, yes);
      assert.equal(state.dpi.current, 900);
      assert.equal(state.telemetry.dpiY, 1600);
      assert.deepEqual(body(device.sensor), body(expected));
      assert.deepEqual(body(device.writes()[0]), body(expected));
      assert.equal(device.saves().length, 1);
      const setIndex = device.sends.findIndex(p => p[0] === 4 && p[3] === 2);
      assert.equal(device.sends[setIndex + 1][0], 10);
      assert.equal(device.sends[setIndex + 2][0], 1);
    } finally {
      await client.disconnect();
    }
  });
  test(`${variant} linked stage edits keep X/Y linked and table resizing retains unused records`, async () => {
    const { device, client } = await connected(variant);
    try {
      const state = await client.setDpiStage(1, 600, yes);
      assert.deepEqual(state.telemetry.dpiStages[0], { x: 600, y: 600 });
      const preserved = device.sensor.slice(),
        start = variant === 'dms' ? 8 : 15;
      const resized = await client.setDpiTable([{ x: 1000, y: 2000 }], yes);
      assert.deepEqual(resized.telemetry.dpiStages, [{ x: 1000, y: 2000 }]);
      assert.equal(resized.activeDpiStage.current, 1);
      assert.deepEqual(
        [...device.sensor.slice(start + 4, start + 20)],
        [...preserved.slice(start + 4, start + 20)]
      );
      assert.equal(device.sensor[variant === 'dms' ? 6 : 14], 1);
      assert.equal(device.sensor[variant === 'dms' ? 7 : 13], 0);
    } finally {
      await client.disconnect();
    }
  });
  test(`${variant} active stage is zero based on the wire`, async () => {
    const { device, client } = await connected(variant);
    try {
      const state = await client.setActiveDpiStage(3, yes);
      assert.equal(state.dpi.current, 1600);
      assert.equal(device.sensor[variant === 'dms' ? 7 : 13], 2);
    } finally {
      await client.disconnect();
    }
  });
  for (const rate of [125, 500, 2000, 4000, 8000])
    test(`${variant} polling ${rate} uses the source code and preserves all other settings`, async () => {
      const { device, client } = await connected(variant);
      try {
        const sensor = device.sensor.slice(),
          system = device.system.slice();
        const code = { 125: 0, 500: 2, 2000: 4, 4000: 5, 8000: 6 }[rate];
        if (variant === 'dms') {
          sensor[5] = code;
          if (rate >= 4000) sensor[4] |= 64;
        } else {
          system[8] = code;
          if (rate >= 4000) sensor[7] = 1;
        }
        const state = await client.setPollingRate(rate, yes);
        assert.equal(state.pollingRate.current, rate);
        assert.deepEqual(body(device.sensor), body(sensor));
        assert.deepEqual(body(device.system), body(system));
        assert.equal(device.writes().length, variant === 'dms_v2' && rate >= 4000 ? 2 : 1);
        if (variant === 'dms_v2' && rate >= 4000) {
          const writes = device.writes();
          assert.equal(writes[0][3], 2);
          assert.equal(writes[1][3], 4);
        }
      } finally {
        await client.disconnect();
      }
    });
  test(`${variant} sensor scalars patch just the selected field`, async () => {
    const { device, client } = await connected(variant);
    try {
      const expected = device.sensor.slice(),
        v2 = variant === 'dms_v2';
      expected[v2 ? 11 : 43] = 2;
      await client.setLiftOffDistance(2, yes);
      assert.deepEqual(body(device.sensor), body(expected));
      expected[v2 ? 12 : 44] = 249;
      await client.setAngleTuning(-7, yes);
      assert.deepEqual(body(device.sensor), body(expected));
      if (v2) expected[6] = 0;
      else expected[4] &= ~32;
      await client.setMotionSync(false, yes);
      assert.deepEqual(body(device.sensor), body(expected));
      if (v2) expected[4] = 1;
      else expected[4] |= 1;
      await client.setAngleSnapping(true, yes);
      assert.deepEqual(body(device.sensor), body(expected));
    } finally {
      await client.disconnect();
    }
  });
  test(`${variant} debounce preserves distinct sleep values and sleep updates only its two fields`, async () => {
    const { device, client } = await connected(variant);
    try {
      const v2 = variant === 'dms_v2',
        expected = (v2 ? device.system : device.sensor).slice();
      expected[v2 ? 9 : 54] = 16;
      await client.setDebounce(16, yes);
      assert.deepEqual(body(v2 ? device.system : device.sensor), body(expected));
      put16(expected, v2 ? 4 : 52, 1200);
      put16(expected, v2 ? 6 : 50, 1200);
      const state = await client.setSleepTimeout(20, yes);
      assert.equal(state.sleepTimeout.current, 20);
      assert.deepEqual(body(v2 ? device.system : device.sensor), body(expected));
    } finally {
      await client.disconnect();
    }
  });
  test(`${variant} setting group validates the whole draft and preserves unknown fields`, async () => {
    const { device, client, state } = await connected(variant);
    try {
      const values = Object.fromEntries(
        state.settingGroups[0].fields.map(field => [field.key, field.current])
      );
      const expected = device.sensor.slice(),
        system = device.system.slice();
      values.ripple = 0;
      values.performanceMode = 2;
      values.scrollReverse = 1;
      if (variant === 'dms') {
        expected[4] = (expected[4] & ~16 & ~64) | 2 | 128;
      } else {
        expected[5] = 0;
        expected[7] = 0;
        expected[8] = 1;
        system[14] = 1;
        values.quickResponse = 0;
        system[10] = 0;
      }
      await client.setSettingGroup('darmoshark-sensor', values, yes);
      assert.deepEqual(body(device.sensor), body(expected));
      assert.deepEqual(body(device.system), body(system));
      const count = device.sends.length;
      await assert.rejects(() => client.setSettingGroup('darmoshark-sensor', { ripple: 1 }, yes));
      assert.equal(device.sends.length, count);
    } finally {
      await client.disconnect();
    }
  });
  test(`${variant} invalid edits and missing confirmation cause no I/O`, async () => {
    const { device, client } = await connected(variant);
    try {
      const count = device.sends.length;
      for (const action of [
        () => client.setDpi(0, yes),
        () => client.setDpi(851, yes),
        () => client.setDpi(30050, yes),
        () => client.setDpi(800),
        () => client.setPollingRate(250, yes),
        () => client.setActiveDpiStage(4, yes),
        () => client.setDpiStage(0, 800, yes),
        () => client.setDpiTable([], yes),
        () => client.setDpiTable([{ x: 800, y: 851 }], yes),
        () => client.setAngleTuning(31, yes),
        () => client.setLiftOffDistance(3, yes),
        () => client.setMotionSync(1, yes),
        () => client.setDebounce(256, yes),
        () => client.setSleepTimeout(2, yes)
      ])
        await assert.rejects(action);
      assert.equal(device.sends.length, count);
      await client.setDpi(800, yes);
      assert.equal(device.writes().length, 0);
    } finally {
      await client.disconnect();
    }
  });
  for (const drift of ['rate count', 'reserved'])
    test(`${variant} stale ${drift} is rejected before SET`, async () => {
      const { device, client } = await connected(variant);
      try {
        if (drift === 'rate count') device.rateCount = 3;
        else device.sensor[38] ^= 1;
        await assert.rejects(() => client.setDpi(900, yes), /changed/);
        assert.equal(device.writes().length, 0);
        assert.equal((await client.read()).model, 'Darmoshark M3 Pro');
      } finally {
        await client.disconnect();
      }
    });
  test(`${variant} ignored write cannot publish write success`, async () => {
    const { device, client } = await connected(variant);
    try {
      let published = 0;
      client.addEventListener('statechange', () => published++);
      device.ignoreWrite = true;
      await assert.rejects(() => client.setPollingRate(8000, yes), /mismatch/);
      assert.equal(published, 0);
      assert.equal(device.writes().length, 1);
      const count = device.sends.length;
      await assert.rejects(() => client.read());
      assert.equal(device.sends.length, count);
    } finally {
      await client.disconnect();
    }
  });
}

test('v2 DPI colors change only one RGB triple', async () => {
  const { device, client } = await connected('dms_v2');
  try {
    const expected = device.sensor.slice();
    expected.set([1, 22, 233], 46);
    const state = await client.setDpiColor(2, { r: 1, g: 22, b: 233 }, yes);
    assert.deepEqual(state.dpiColors.colors[1], { r: 1, g: 22, b: 233 });
    assert.deepEqual(body(device.sensor), body(expected));
  } finally {
    await client.disconnect();
  }
});
test('reported polling capability restricts options and edits', async () => {
  const { device, client, state } = await connected('dms', { rateCount: 3 });
  try {
    assert.deepEqual(state.pollingRate.options, [125, 500, 1000]);
    const count = device.sends.length;
    await assert.rejects(() => client.setPollingRate(2000, yes));
    assert.equal(device.sends.length, count);
  } finally {
    await client.disconnect();
  }
});
test('normal sensor mode cannot be selected at 4/8 kHz', async () => {
  const { device, client } = await connected('dms_v2');
  try {
    const state = await client.setPollingRate(8000, yes);
    const values = Object.fromEntries(state.settingGroups[0].fields.map(f => [f.key, f.current]));
    values.performanceMode = 0;
    const count = device.sends.length;
    await assert.rejects(() => client.setSettingGroup('darmoshark-sensor', values, yes));
    assert.equal(device.sends.length, count);
  } finally {
    await client.disconnect();
  }
});

for (const [name, mutate] of [
  ['non-contiguous stage mask', d => (d.sensor[6] = 5)],
  ['no stages', d => (d.sensor[6] = 0)],
  ['active stage outside mask', d => (d.sensor[7] = 3)],
  ['unknown polling code', d => (d.sensor[5] = 1)],
  ['invalid enabled DPI', d => put16(d.sensor, 8, 0)],
  ['invalid LOD', d => (d.sensor[43] = 3)],
  ['invalid angle', d => (d.sensor[44] = 100)],
  ['profile outside range', d => (d.profile = 5)],
  ['invalid rate count', d => (d.rateCount = 0)],
  ['invalid battery', d => (d.battery = 101)]
])
  test(`${name} blocks publication`, async () => {
    const device = new Device();
    mutate(device);
    const client = session(device);
    let published = 0;
    client.addEventListener('statechange', () => published++);
    await assert.rejects(() => client.connect());
    assert.equal(published, 0);
    assert.equal(device.writes().length, 0);
    await client.disconnect();
  });
test('v2 reported identity must match the selected USB model', async () => {
  const device = new Device('dms_v2');
  device.transform = (r, q) => {
    if (q[0] === 1) r[8] ^= 1;
    return r;
  };
  const client = session(device);
  await assert.rejects(() => client.connect(), /different model/);
  assert.equal(device.writes().length, 0);
  await client.disconnect();
});
test('profile changes during read and full-record changes between reads are rejected', async () => {
  for (const mode of ['profile', 'settings']) {
    const device = new Device();
    let count = 0;
    device.beforePower = () => {
      if (++count === 2) {
        if (mode === 'profile') device.profile++;
        else device.sensor[38] ^= 1;
      }
    };
    const client = session(device);
    await assert.rejects(() => client.connect(), /changed/);
    assert.equal(device.writes().length, 0);
    await client.disconnect();
  }
});
test('volatile battery changes do not make a displayed configuration stale', async () => {
  const { device, client } = await connected();
  try {
    device.battery = 71;
    assert.equal((await client.setDpi(900, yes)).telemetry.batteryPercent, 71);
  } finally {
    await client.disconnect();
  }
});
test('unknown sleep values are read as telemetry without inventing an editable preset', async () => {
  const device = new Device();
  put16(device.sensor, 52, 15);
  const client = session(device);
  const state = await client.connect();
  assert.equal(state.telemetry.sleepTimeoutSeconds, 15);
  assert.equal(state.sleepTimeout, undefined);
  await client.disconnect();
});
test('queued edits stay bound to the snapshot visible when requested', async () => {
  const { device, client } = await connected();
  try {
    const a = client.setDpi(900, yes),
      b = client.setPollingRate(500, yes);
    await a;
    await assert.rejects(() => b, /changed/);
    assert.equal(device.writes().length, 1);
  } finally {
    await client.disconnect();
  }
});
test('queued refresh cannot authorize a stale edit', async () => {
  const { device, client } = await connected();
  try {
    device.sensor[38] ^= 1;
    const read = client.read(),
      edit = client.setDpi(900, yes);
    await read;
    await assert.rejects(() => edit, /changed/);
    assert.equal(device.writes().length, 0);
  } finally {
    await client.disconnect();
  }
});
test('unrelated reports, devices and receiver routes do not resolve a command', async () => {
  const device = new Device();
  device.onSend = request => {
    const right = device.power(),
      wrong = right.slice();
    wrong[3] = 3;
    device.emit(right, { reportId: 1 });
    device.emit(right, { device: {} });
    device.emit(wrong);
    wrong[3] = 1;
    wrong[0] = 65;
    device.emit(wrong);
    assert.equal(request[0], 1);
    return false;
  };
  const client = session(device, { timeoutMs: 200 });
  await assert.rejects(() => client.connect(), /timed out/);
  assert.equal(device.sends.length, 1);
  await client.disconnect();
});
test('matching truncated replies terminate instead of publishing', async () => {
  const device = new Device();
  device.transform = r => r.slice(0, 63);
  const client = session(device);
  await assert.rejects(() => client.connect(), /length/);
  assert.equal(device.sends.length, 1);
  await client.disconnect();
});
test('input byte one is opaque on the source GET and ACK paths', async () => {
  const device = new Device('dms_v2');
  device.transform = r => {
    r[1] = 0x37;
    return r;
  };
  const client = session(device);
  const state = await client.connect();
  assert.equal(state.dpi.current, 800);
  assert.equal((await client.setDpi(900, yes)).dpi.current, 900);
  await client.disconnect();
});
test('missing SET acknowledgement prevents SAVE and any retry', async () => {
  const { device, client } = await connected();
  try {
    device.onSend = p => (p[0] === 4 && p[3] === 2 ? false : undefined);
    await assert.rejects(() => client.setDpi(900, yes), /timed out/);
    assert.equal(device.writes().length, 1);
    assert.equal(device.saves().length, 0);
  } finally {
    await client.disconnect();
  }
});

const fixedButtonVectors = {
  'mouse.left': [1, 0, 240, 0],
  'mouse.right': [1, 0, 241, 0],
  'mouse.middle': [1, 0, 242, 0],
  'mouse.back': [1, 0, 244, 0],
  'mouse.forward': [1, 0, 243, 0],
  'mouse.double-click': [1, 0, 249, 0],
  'mouse.scroll-up': [1, 0, 248, 1],
  'mouse.scroll-down': [1, 0, 248, 255],
  'mouse.scroll-left': [1, 0, 245, 1],
  'mouse.scroll-right': [1, 0, 246, 255],
  'mouse.disabled': [0, 0, 0, 0],
  'dpi.cycle': [7, 0, 3, 0],
  'dpi.up': [7, 0, 1, 0],
  'dpi.down': [7, 0, 2, 0],
  'media.volume-up': [3, 0, 233, 0],
  'media.volume-down': [3, 0, 234, 0],
  'media.mute': [3, 0, 226, 0],
  'media.play-pause': [3, 0, 205, 0],
  'media.previous': [3, 0, 182, 0],
  'media.next': [3, 0, 181, 0],
  'media.player': [3, 0, 131, 1],
  'media.stop': [3, 0, 183, 0]
};
for (const variant of ['dms', 'dms_v2']) {
  test(`${variant} every fixed action uses SET 03/04, SAVE and complete readback while preserving unrelated records`, async () => {
    const { device, client } = await connected(variant);
    try {
      for (const [actionId, raw] of Object.entries(fixedButtonVectors)) {
        const before = device.buttons.map(row => [...row]),
          sensor = body(device.sensor),
          system = body(device.system),
          oldCount = device.writes().length;
        const state = await client.setButtonAction(4, actionId, yes);
        before[3] = raw;
        assert.equal(state.buttonActions.buttons.find(row => row.id === 4).current, actionId);
        assert.deepEqual(
          device.buttons.map(row => [...row]),
          before
        );
        assert.deepEqual(body(device.sensor), sensor);
        assert.deepEqual(body(device.system), system);
        assert.equal(device.writes().length, oldCount + 1);
        const last = device.writes().at(-1);
        assert.deepEqual(
          [...last.slice(0, 9)],
          [3, 0, actionId === 'mouse.disabled' ? 129 : 133, 4, 3, ...raw]
        );
      }
    } finally {
      await client.disconnect();
    }
  });
  test(`${variant} all model click and wheel targets follow the independent JSON declarations`, async () => {
    for (const candidate of candidates.DARMOSHARK_CANDIDATES) {
      const { device, client, state } = await connected(variant, { productId: candidate.productId });
      try {
        const wheel =
          candidate.productId === 0x749
            ? [6, 7]
            : [0x73c, 0x736].includes(candidate.productId)
              ? [8, 7]
              : [7, 8];
        assert.deepEqual(
          state.buttonActions.buttons.map(row => row.id),
          [1, 2, 3, 4, 5, 7, 8]
        );
        assert.equal(state.buttonActions.buttons.at(-2).label.en, 'Wheel up');
        // Add a second left click before testing the physical left target.
        await client.setButtonAction(2, 'mouse.left', yes);
        for (const [id, index] of [
          [1, 0],
          [3, 2],
          [4, 3],
          [5, 4],
          [7, wheel[0]],
          [8, wheel[1]]
        ]) {
          const before = device.buttons.map(row => [...row]);
          before[index] = [3, 0, 233, 0];
          await client.setButtonAction(id, 'media.volume-up', yes);
          assert.equal(device.writes().at(-1)[4], index);
          assert.deepEqual(
            device.buttons.map(row => [...row]),
            before
          );
        }
      } finally {
        await client.disconnect();
      }
    }
  });
  test(`${variant} keyboard combinations, opaque macros and user input survive serialized edits`, async () => {
    const device = new Device(variant);
    device.buttons[4] = Uint8Array.of(9, 2, 13, 0);
    device.buttons[6] = Uint8Array.of(21, 1, 7, 10);
    const client = session(device);
    try {
      const state = await client.connect();
      assert.equal(state.buttonActions.buttons.find(row => row.id === 5).current, 'custom-09020d00');
      assert.ok(state.buttonActions.buttons.find(row => row.id === 5).options.includes('keyboard.combo'));
      for (let modifiers = 0; modifiers <= 15; modifiers++) {
        const binding = { usage: 6, modifiers },
          pending = client.setKeyboardBinding(4, binding, yes);
        binding.usage = 4;
        binding.modifiers = 99;
        const after = await pending;
        assert.deepEqual(after.buttonActions.buttons.find(row => row.id === 4).keyboard, {
          usage: 6,
          modifiers
        });
        assert.deepEqual([...device.buttons[3]], [0, modifiers, 6, 0]);
        assert.deepEqual([...device.buttons[4]], [9, 2, 13, 0]);
        assert.deepEqual([...device.buttons[6]], [21, 1, 7, 10]);
      }
      const saved = device.buttons.map(row => [...row]);
      await client.setDpi(900, yes);
      assert.deepEqual(
        device.buttons.map(row => [...row]),
        saved
      );
      await client.setButtonAction(5, 'media.mute', yes);
      assert.deepEqual([...device.buttons[4]], [3, 0, 226, 0]);
    } finally {
      await client.disconnect();
    }
  });
  test(`${variant} last left click, invalid target/action/keyboard and missing confirmation cause no I/O`, async () => {
    const { device, client, state } = await connected(variant);
    try {
      assert.deepEqual(state.buttonActions.buttons[0].options, ['mouse.left']);
      const count = device.sends.length;
      for (const action of [
        () => client.setButtonAction(1, 'mouse.disabled', yes),
        () => client.setKeyboardBinding(1, { usage: 6, modifiers: 1 }, yes),
        () => client.setButtonAction(6, 'mouse.left', yes),
        () => client.setButtonAction(9, 'mouse.left', yes),
        () => client.setButtonAction(2, 'unknown', yes),
        () => client.setButtonAction(2, 'mouse.left'),
        () => client.setKeyboardBinding(2, { usage: 1, modifiers: 0 }, yes),
        () => client.setKeyboardBinding(2, { usage: 6, modifiers: 16 }, yes),
        () => client.setKeyboardBinding(2, { usage: 6, modifiers: NaN }, yes)
      ])
        await assert.rejects(action);
      assert.equal(device.sends.length, count);
      await client.setButtonAction(1, 'mouse.left', yes);
      assert.equal(device.writes().length, 0);
      await client.setButtonAction(7, 'mouse.left', yes);
      const nextCount = device.sends.length;
      await assert.rejects(() => client.setButtonAction(1, 'mouse.disabled', yes), /Left click/);
      assert.equal(device.sends.length, nextCount);
    } finally {
      await client.disconnect();
    }
  });
  test(`${variant} drift in button, profile or queued state prevents a stale write`, async () => {
    for (const change of ['button', 'profile', 'queued']) {
      const { device, client } = await connected(variant);
      try {
        if (change === 'button') device.buttons[4][3] ^= 1;
        if (change === 'profile') device.profile = 3;
        if (change === 'queued') {
          const first = client.setButtonAction(4, 'media.mute', yes),
            second = client.setDpi(900, yes);
          await first;
          await assert.rejects(() => second, /changed/);
          assert.equal(device.writes().length, 1);
        } else {
          await assert.rejects(() => client.setButtonAction(4, 'media.mute', yes), /changed/);
          assert.equal(device.writes().length, 0);
          await client.read();
        }
      } finally {
        await client.disconnect();
      }
    }
  });
  test(`${variant} button ACK without applied data or corrupt neighbor never publishes success`, async () => {
    for (const failure of ['ignored write', 'ignored save', 'neighbor', 'profile', 'absent ACK']) {
      const { device, client } = await connected(variant);
      try {
        let published = 0;
        client.addEventListener('statechange', () => published++);
        if (failure === 'ignored write') device.ignoreWrite = true;
        if (failure === 'ignored save') device.ignoreSave = true;
        if (failure === 'neighbor') device.afterSave = () => (device.buttons[4][3] ^= 1);
        if (failure === 'profile') device.afterSave = () => (device.profile = 3);
        if (failure === 'absent ACK') device.onSend = p => (p[0] === 3 && p[3] === 4 ? false : undefined);
        await assert.rejects(() => client.setButtonAction(4, 'media.mute', yes), /mismatch|timed out/);
        assert.equal(published, 0);
        assert.equal(device.writes().length, 1);
        assert.equal(device.saves().length, failure === 'absent ACK' ? 0 : 1);
        const count = device.sends.length;
        await assert.rejects(() => client.read());
        assert.equal(device.sends.length, count);
      } finally {
        await client.disconnect();
      }
    }
  });
}
test('wrong button index replies cannot satisfy a pending GET, including truncated data', async () => {
  for (const mode of ['wrong-index', 'truncated']) {
    const device = new Device();
    device.transform = (reply, request) => {
      if (request[0] === 3) {
        if (mode === 'truncated') return reply.slice(0, 8);
        reply[4] = (request[4] + 1) % 9;
      }
      return reply;
    };
    const client = session(device, { timeoutMs: 200 });
    await assert.rejects(() => client.connect(), /length|timed out/);
    assert.equal(device.writes().length, 0);
    await client.disconnect();
  }
});
