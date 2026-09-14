import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as immediate } from 'node:timers/promises';
import { AjazzXcSyntheticSession, observeXcInputReport, xcPhysicalAdmission,
  decodeXcBlocks } from '../lib/protocols/ajazz-xcgaming-experimental.ts';
import { observeYjxInputReport, observeYjxConfiguration, yjxConfigurationRead,
  observeYjxVersion, yjxVersionRead, yjxWriteAdmission, AjazzYjxSyntheticReadSession } from '../lib/protocols/ajazz-yjx-observation.ts';
import { xcBinding, xcBlocks, yjxBytes } from './fixtures/ajazz-xcgaming-r01.mjs';
import { AjazzMemoryPeer } from './helpers/ajazz-synthetic-peer.mjs';
import { AjazzYjxMemoryPeer } from './helpers/ajazz-yjx-r02-peer.mjs';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const layouts = ['l0a91-carbon', 'aj139-v2-mc'];
const setupYjx = (layout = layouts[0], timeout) => {
  const peer = new AjazzYjxMemoryPeer();
  return { peer, session: new AjazzYjxSyntheticReadSession(peer, layout, timeout) };
};

test('R02 XC DataView window excludes adjacent bytes and retains an unqualified report ID', () => {
  const outer = new Uint8Array(40).fill(0xee); outer.set(xcBlocks().rate, 5);
  const result = observeXcInputReport(7, new DataView(outer.buffer, 5, 32));
  assert.deepEqual(result.raw, xcBlocks().rate);
  assert.equal(result.reportId, 7); assert.equal(result.correlated, false);
  outer[9] = 99; assert.equal(result.raw[4], 2);
});
test('R02 XC rejects implicit prefix stripping, padding and invalid IDs', () => {
  for (const size of [0, 31, 33, 64]) assert.throws(() => observeXcInputReport(0, new DataView(new ArrayBuffer(size))), /incomplete-block/);
  for (const id of [-1, 256, 0.5, NaN]) assert.throws(() => observeXcInputReport(id, new DataView(new ArrayBuffer(32))), /invalid-byte/);
  assert.throws(() => observeXcInputReport(0, new Uint8Array(32)), /invalid-input-view/);
});
for (const opcode of [0xc0, 0xc1, 0xc2]) {
  test(`R02 XC asynchronous status ${opcode.toString(16)} cannot satisfy a configuration GET`, async () => {
    const blocks = xcBlocks(); blocks.keys[0] = opcode;
    assert.throws(() => decodeXcBlocks(blocks), /status-is-not-configuration/);
    const peer = new AjazzMemoryPeer(); peer.blocks.keys[0] = opcode;
    const session = new AjazzXcSyntheticSession(peer, xcBinding());
    await assert.rejects(session.read(), /status-is-not-configuration/);
    assert.equal(session.snapshot, null); assert.equal(peer.writes, 0);
  });
}
test('R02 XC opaque response header and trailer never constitute physical admission', () => {
  const raw = xcBlocks().rate; raw.set([0x77, 0xe1, 0xf2, 0xf3]); raw[31] = 0xad;
  const result = observeXcInputReport(0, new DataView(raw.buffer));
  assert.deepEqual(result.raw, raw); assert.equal(result.correlated, false);
  for (const id of ['P630', 'P179']) for (const connection of ['usb', '2.4ghz']) {
    for (const firmwareRaw of ['1.0.0.1', '1.0.1', '0321', 'ffff']) {
      const gate = xcPhysicalAdmission({ ...xcBinding(id, connection), firmwareRaw });
      assert.equal(gate.admitted, false); assert.equal(gate.firmwareRange, null);
      assert.equal(gate.model, id === 'P630' ? 'AJ159P-3950' : 'AJ179P-3950');
    }
  }
  for (const b of [{ ...xcBinding(), deviceId: 'AJ159' }, { ...xcBinding(), productId: 0x5c2f },
    { ...xcBinding(), connection: 'bluetooth' }, { ...xcBinding(), usage: 1 }]) assert.throws(() => xcPhysicalAdmission(b));
});
test('R02 XC same-context instances reject swapped host tokens', async () => {
  const a = new AjazzMemoryPeer(); const b = new AjazzMemoryPeer();
  const sa = new AjazzXcSyntheticSession(a, xcBinding()); const sb = new AjazzXcSyntheticSession(b, xcBinding());
  await sa.read();
  b.reply = r => ({ ...r, sessionToken: a.history[0].sessionToken });
  await assert.rejects(sb.read(), /uncorrelated-response/);
  assert.equal(a.history[0].context, b.history[0].context);
  assert.equal(a.history[0].requestId, b.history[0].requestId);
  assert.notEqual(a.history[0].sessionToken, b.history[0].sessionToken);
  assert.equal(sb.snapshot, null); assert.equal(sa.state, 'ready');
});
test('R02 XC independent peers can read concurrently without sharing state', async () => {
  const a = new AjazzMemoryPeer(); const b = new AjazzMemoryPeer('P179');
  const sa = new AjazzXcSyntheticSession(a, xcBinding()); const sb = new AjazzXcSyntheticSession(b, xcBinding('P179'));
  const [ra, rb] = await Promise.all([sa.read(), sb.read()]);
  assert.equal(ra.deviceId, 'P630'); assert.equal(rb.deviceId, 'P179');
  a.blocks.sleep[4] = 99; assert.equal(sb.snapshot.blocks.sleep[4], 10);
});
test('R02 XC a claimed peer cannot be shared or rebound after close', () => {
  const peer = new AjazzMemoryPeer(); const session = new AjazzXcSyntheticSession(peer, xcBinding());
  assert.throws(() => new AjazzXcSyntheticSession(peer, xcBinding()), /peer-already-claimed/);
  session.close(); assert.throws(() => new AjazzXcSyntheticSession(peer, xcBinding()), /peer-already-claimed/);
  assert.equal(peer.history.length, 0);
});
test('R02 XC foreign ACK token cannot confirm a write', async () => {
  const peer = new AjazzMemoryPeer(); const session = new AjazzXcSyntheticSession(peer, xcBinding());
  const first = await session.read();
  peer.reply = (r, q) => q.kind === 'write' ? { ...r, sessionToken: Symbol('foreign') } : r;
  await assert.rejects(session.write({ kind: 'rate', code: 4 }, first.revision), /uncorrelated-response/);
  assert.equal(session.snapshot, null); assert.equal(peer.writes, 1);
});
for (const action of ['close', 'context-change']) {
  test(`R02 XC ${action} after final payload delivery prevents snapshot publication`, async () => {
    const peer = new AjazzMemoryPeer(); const session = new AjazzXcSyntheticSession(peer, xcBinding());
    let identities = 0;
    peer.reply = (r, q) => {
      if (q.block === 'identity' && ++identities === 2) {
        const data = r.data;
        Object.defineProperty(r, 'data', { get() {
          queueMicrotask(() => action === 'close' ? session.close() : peer.generation += '/changed');
          return data;
        } });
      }
      return r;
    };
    await assert.rejects(session.read(), action === 'close' ? /closed/ : /context-changed/);
    assert.equal(session.snapshot, null); assert.equal(session.state, action === 'close' ? 'closed' : 'quarantined');
  });
}
test('R02 XC zero-valued sleep fields survive independent GET without default filling', async () => {
  const peer = new AjazzMemoryPeer(); const session = new AjazzXcSyntheticSession(peer, xcBinding());
  const base = await session.read();
  const result = await session.write({ kind: 'sleep', patch: { sleepRaw: 0, moveWakeRaw: 0, buttonResponseRaw: 0 } }, base.revision);
  assert.deepEqual([...result.snapshot.blocks.sleep.slice(4, 8)], [0, 0, 0, 0]);
  for (const [name, bytes] of Object.entries(base.blocks)) {
    const expected = bytes.slice(); if (name === 'sleep') expected.fill(0, 4, 8);
    assert.deepEqual(result.snapshot.blocks[name], expected);
  }
  const writeIndex = peer.history.findIndex(r => r.kind === 'write');
  assert.equal(peer.history.slice(writeIndex + 1).length, 9);
});
test('R02 XC timeout retains exclusive peer ownership through late write completion', async () => {
  const peer = new AjazzMemoryPeer(); const session = new AjazzXcSyntheticSession(peer, xcBinding(), 20);
  const base = await session.read(); const gate = deferred();
  peer.before = q => q.kind === 'write' ? gate.promise : undefined;
  await assert.rejects(session.write({ kind: 'rate', code: 4 }, base.revision), /timeout/);
  assert.throws(() => new AjazzXcSyntheticSession(peer, xcBinding()), /peer-already-claimed/);
  gate.resolve(); await immediate();
  assert.equal(peer.writes, 1); assert.equal(peer.active, 0); assert.equal(session.snapshot, null);
});

for (const layout of layouts) {
  test(`R02 YJX ${layout} full GET golden and detached observation`, async () => {
    const expected = new Uint8Array(64);
    expected.set(layout === layouts[0] ? [85, 14, 165, 11, 48, 1, 1, 1] : [85, 14, 165, 11, 47, 1, 1, 0]);
    assert.deepEqual(yjxConfigurationRead(layout), { reportId: 0, data: expected });
    const { peer, session } = setupYjx(layout); const first = await session.read();
    assert.equal(first.layout, layout); assert.equal(peer.history.length, 1);
    first.raw[54] = 0; first.dpi[0] = 0; first.unparsed[0].data.fill(0);
    assert.deepEqual(session.snapshot.raw, peer.raw); assert.equal(session.snapshot.dpi[0], 400);
    const second = await session.read(); assert.ok(second.revision > first.revision);
    assert.equal(peer.maxActive, 1); assert.equal(session.write, undefined);
  });
}
test('R02 YJX carbon wake and move retain all source nibble values at byte 55', () => {
  for (let value = 0; value < 256; value++) {
    const raw = yjxBytes(); raw[54] = value ^ 255; raw[55] = value;
    const observed = observeYjxConfiguration(layouts[0], raw);
    assert.equal(observed.wakeRaw, value & 15); assert.equal(observed.moveLightRaw, value >>> 4);
    assert.equal(observed.unparsed.find(r => r.offset === 54).data[0], value ^ 255);
  }
});
test('R02 YJX MC wake remains a whole byte with no invented move-light readback', () => {
  for (const value of [0, 1, 15, 16, 0xab, 255]) {
    const raw = yjxBytes(); raw[54] = 0x51; raw[55] = value;
    const result = observeYjxConfiguration(layouts[1], raw);
    assert.equal(result.wakeRaw, value); assert.equal(result.moveLightRaw, null);
  }
});
test('R02 YJX every unparsed region is retained and detached', () => {
  const raw = yjxBytes(); const result = observeYjxConfiguration(layouts[0], raw);
  assert.deepEqual(result.unparsed.map(r => [r.offset, r.data.length]), [[0, 9], [25, 23], [54, 1], [56, 8]]);
  for (const range of result.unparsed) {
    assert.deepEqual(range.data, raw.slice(range.offset, range.offset + range.data.length));
    range.data.fill(0);
  }
  assert.deepEqual(result.raw, raw);
});
test('R02 YJX input observation respects DataView boundaries without assuming report ID zero', () => {
  const outer = new Uint8Array(80).fill(0xee); const raw = yjxBytes(); outer.set(raw, 7);
  const result = observeYjxInputReport(9, new DataView(outer.buffer, 7, 64));
  assert.deepEqual(result.raw, raw); assert.equal(result.reportId, 9); assert.equal(result.correlated, false);
  outer.fill(0); assert.deepEqual(result.raw, raw);
  for (const length of [0, 32, 63, 65]) assert.throws(() => observeYjxInputReport(0, new DataView(new ArrayBuffer(length))), /incomplete/);
  for (const id of [-1, 256, 0.5, NaN]) assert.throws(() => observeYjxInputReport(id, new DataView(new ArrayBuffer(64))), /report-id/);
});
test('R02 YJX version GET preserves bytes and accepts only three observed ASCII digits', () => {
  for (const layout of layouts) {
    const expected = new Uint8Array(64); expected.set([85, 3]);
    assert.deepEqual(yjxVersionRead(layout), { reportId: 0, data: expected });
    const raw = yjxBytes(); raw.set([55, 51, 49], 23);
    const result = observeYjxVersion(layout, raw);
    assert.equal(result.version, '7.3.1'); assert.deepEqual(result.raw, raw);
    raw[23] = 0; assert.equal(result.raw[23], 55);
    for (const index of [23, 24, 25]) for (const value of [0, 47, 58, 255]) {
      const bad = result.raw.slice(); bad[index] = value;
      assert.throws(() => observeYjxVersion(layout, bad), /invalid-yjx-version-digits/);
    }
  }
  assert.throws(() => observeYjxVersion(layouts[0], new Uint8Array(63)), /incomplete/);
  assert.throws(() => yjxVersionRead('other-yjx-platform'), /unknown/);
});
test('R02 YJX bulk writes stay disabled even with complete valid raw bytes', async () => {
  const { peer, session } = setupYjx(); await session.read();
  const gate = yjxWriteAdmission(); assert.equal(gate.admitted, false);
  assert.ok(gate.reasons.some(r => r.includes('payload 55') && r.includes('payload 54')));
  assert.ok(gate.reasons.some(r => r.includes('reverses')));
  assert.equal(typeof session.write, 'undefined'); assert.equal(peer.history[0].data[1], 14);
});
test('R02 YJX malformed observations reject without fallbacks or automatic retries', async () => {
  const invalids = [r => r.slice(0, 63), r => { r.fill(0, 13, 16); return r; },
    r => { r.fill(255, 13, 16); return r; }, r => { r[11] = 0; return r; },
    r => { r[11] = 7; return r; }, r => { r[12] = 7; return r; }, r => { r[12] = 0; return r; }];
  for (const mutate of invalids) {
    const { peer, session } = setupYjx(); peer.raw = mutate(peer.raw);
    await assert.rejects(session.read()); assert.equal(session.snapshot, null); assert.equal(session.state, 'needs-read');
    assert.equal(peer.history.length, 1);
    peer.raw = yjxBytes(); assert.equal((await session.read()).dpiCount, 6);
  }
});
for (const field of ['sessionToken', 'requestId', 'context', 'layout', 'kind']) {
  test(`R02 YJX wrong ${field} cannot satisfy the pending GET`, async () => {
    const { peer, session } = setupYjx();
    const wrong = { sessionToken: Symbol('foreign'), requestId: 0, context: 'old', layout: layouts[1], kind: 'ack' };
    peer.reply = r => ({ ...r, [field]: wrong[field] });
    await assert.rejects(session.read(), /uncorrelated-yjx-response/); assert.equal(session.snapshot, null);
  });
}
test('R02 YJX echoing the request does not provide an observed configuration', async () => {
  const { peer, session } = setupYjx(); peer.reply = (r, q) => ({ ...r, data: q.data.slice() });
  await assert.rejects(session.read(), /uninitialized/); assert.equal(session.snapshot, null);
});
test('R02 YJX previous request reply cannot satisfy a fresh revision', async () => {
  const { peer, session } = setupYjx(); let old;
  peer.reply = r => { old = r; return r; }; await session.read();
  peer.reply = () => old;
  await assert.rejects(session.read(), /uncorrelated/); assert.equal(session.snapshot, null);
});
test('R02 YJX two same-context instances are isolated by distinct host tokens', async () => {
  const a = setupYjx(); const b = setupYjx();
  await a.session.read(); b.peer.reply = r => ({ ...r, sessionToken: a.peer.history[0].sessionToken });
  await assert.rejects(b.session.read(), /uncorrelated/);
  assert.equal(a.peer.history[0].context, b.peer.history[0].context);
  assert.equal(a.peer.history[0].requestId, b.peer.history[0].requestId);
  assert.equal(a.session.state, 'ready'); assert.equal(b.session.snapshot, null);
});
test('R02 YJX busy rejection never overlaps peer requests', async () => {
  const { peer, session } = setupYjx(); const gate = deferred(); const started = deferred();
  peer.before = () => { started.resolve(); return gate.promise; };
  const reading = session.read(); await started.promise;
  await assert.rejects(session.read(), /busy/); assert.equal(peer.history.length, 1);
  gate.resolve(); await reading; assert.equal(peer.maxActive, 1);
});
test('R02 YJX timeout quarantines and ignores late completion without retry', async () => {
  const { peer, session } = setupYjx(layouts[0], 20); const gate = deferred(); peer.before = () => gate.promise;
  await assert.rejects(session.read(), /timeout/); assert.equal(session.state, 'quarantined');
  await assert.rejects(session.read(), /quarantined/); assert.equal(peer.history.length, 1);
  assert.throws(() => new AjazzYjxSyntheticReadSession(peer, layouts[0]), /peer-already-claimed/);
  gate.resolve(); await immediate(); assert.equal(session.snapshot, null); assert.equal(peer.active, 0);
});
test('R02 YJX close aborts pending work and late rejection stays handled', async () => {
  const { peer, session } = setupYjx(); const gate = deferred(); const started = deferred();
  peer.before = async () => { started.resolve(); await gate.promise; throw Error('late-peer-failure'); };
  const reading = session.read(); await started.promise; session.close(); await assert.rejects(reading, /closed/);
  gate.resolve(); await immediate(); assert.equal(session.snapshot, null); assert.equal(session.state, 'closed');
  assert.equal(peer.active, 0);
});
test('R02 YJX context changes discard prior state before additional I/O', async () => {
  const { peer, session } = setupYjx(); await session.read(); peer.generation += '/changed';
  await assert.rejects(session.read(), /context-changed/); assert.equal(session.state, 'quarantined');
  assert.equal(session.snapshot, null); assert.equal(peer.history.length, 1);
});
test('R02 YJX close during payload delivery prevents publication', async () => {
  const { peer, session } = setupYjx();
  peer.reply = r => { const raw = r.data; Object.defineProperty(r, 'data', { get() { session.close(); return raw; } }); return r; };
  await assert.rejects(session.read(), /closed/); assert.equal(session.snapshot, null); assert.equal(session.state, 'closed');
});
test('R02 YJX shared peers and non-synthetic transports are rejected before I/O', () => {
  const { peer, session } = setupYjx();
  assert.throws(() => new AjazzYjxSyntheticReadSession(peer, layouts[1]), /peer-already-claimed/);
  session.close(); assert.throws(() => new AjazzYjxSyntheticReadSession(peer, layouts[0]), /peer-already-claimed/);
  const physical = new AjazzYjxMemoryPeer(); physical.kind = 'physical';
  assert.throws(() => new AjazzYjxSyntheticReadSession(physical, layouts[0]), /synthetic-only/);
  for (const timeout of [0, -1, Infinity, NaN, 30001]) assert.throws(() => new AjazzYjxSyntheticReadSession(new AjazzYjxMemoryPeer(), layouts[0], timeout), /invalid-timeout/);
  assert.throws(() => new AjazzYjxSyntheticReadSession(new AjazzYjxMemoryPeer(), 'other'), /unknown/);
  const empty = new AjazzYjxMemoryPeer(); empty.generation = '';
  assert.throws(() => new AjazzYjxSyntheticReadSession(empty, layouts[0]), /missing-context/);
  assert.equal(peer.history.length, 0);
});
