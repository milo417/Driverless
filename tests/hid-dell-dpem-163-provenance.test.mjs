import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { DellDpem163ReadSession } from '../lib/protocols/dell-dpem-163-session.ts';
import { DellDpemSyntheticDevice, deferred } from './helpers/dell-dpem-163-fixture.mjs';
import {
  SYNTHETIC_BLUETOOTH_IDENTITY,
  SYNTHETIC_BLUETOOTH_DPI,
  SYNTHETIC_WIRED_IDENTITY,
} from './fixtures/dell-dpem-163.mjs';

// Literal vectors; no encoder supplies expected bytes.
const ID_QUERY = Object.freeze([0x12, 1, ...Array(14).fill(0)]);
const DPI_QUERY = Object.freeze([0x12, 0x12, ...Array(14).fill(0)]);
const BT_SEED = Object.freeze([0x12, ...Array(15).fill(0)]);
const reader = (device, timeout = 1000) => new DellDpem163ReadSession(device,
  device.binding.connection === 'wired' ? 'MS3220-wired' : 'MS5120W-bluetooth', timeout);
const plain = snapshot => snapshot.exchanges.map(exchange => ({
  ordinal: exchange.ordinal, role: exchange.role,
  request: Array.from(exchange.request), receiveSeed: Array.from(exchange.receiveSeed),
  response: Array.from(exchange.response),
}));
const unattested = value => {
  assert.equal(value.freshness, 'unproven');
  assert.equal(value.cacheExclusion, 'unproven');
  assert.equal(value.writeBaselineEligible, false);
  assert.equal(value.responseCorrelation, 'report-and-command-only');
  assert.equal(value.completeDeviceConfiguration, false);
  assert.equal(value.firmwareCompatibility, 'unestablished');
  assert.equal('saved' in value, false);
};

test('ordered provenance retains both full DPI replies and bracket identities', async () => {
  const value = await reader(new DellDpemSyntheticDevice()).readState();
  const roles = ['identity-before', 'dpi-first', 'dpi-repeat', 'identity-after'];
  const requests = [ID_QUERY, DPI_QUERY, DPI_QUERY, ID_QUERY];
  const replies = [SYNTHETIC_BLUETOOTH_IDENTITY, SYNTHETIC_BLUETOOTH_DPI,
    SYNTHETIC_BLUETOOTH_DPI, SYNTHETIC_BLUETOOTH_IDENTITY];
  assert.deepEqual(plain(value), roles.map((role, i) => ({ ordinal: i + 1, role,
    request: requests[i], receiveSeed: BT_SEED, response: replies[i] })));
  unattested(value);
});

test('provenance objects and arrays cannot be replaced or extended', async () => {
  const value = await reader(new DellDpemSyntheticDevice()).readState();
  assert.ok(Object.isFrozen(value.exchanges));
  assert.throws(() => value.exchanges.push(value.exchanges[0]), TypeError);
  assert.throws(() => { value.exchanges = []; }, TypeError);
  for (const exchange of value.exchanges) {
    assert.ok(Object.isFrozen(exchange));
    assert.throws(() => { exchange.ordinal = 99; }, TypeError);
    assert.throws(() => { exchange.role = 'dpi-first'; }, TypeError);
    for (const key of ['request', 'receiveSeed', 'response']) {
      assert.throws(() => { exchange[key] = new Uint8Array(); }, TypeError);
    }
  }
});

test('provenance buffers are detached from all consumer mutations', async () => {
  const value = await reader(new DellDpemSyntheticDevice()).readState();
  const expected = plain(value);
  for (const exchange of value.exchanges) {
    for (const key of ['request', 'receiveSeed', 'response']) {
      const a = exchange[key];
      const b = exchange[key];
      assert.notEqual(a.buffer, b.buffer);
      a.fill(0xff);
    }
  }
  value.dpi.rawReport.fill(0);
  value.identityBefore.rawReport.fill(0);
  assert.deepEqual(plain(value), expected);
});

test('adapter mutation of query and receive-seed arguments cannot forge the trace', async () => {
  const device = new DellDpemSyntheticDevice();
  device.onSend = (_self, query) => { query.fill(0xee); };
  const receive = device.receiveFeatureReport.bind(device);
  device.receiveFeatureReport = async (seed, signal) => {
    const response = await receive(seed, signal);
    seed.fill(0xdd);
    return response;
  };
  const value = await reader(device).readState();
  assert.deepEqual(value.exchanges.map(x => Array.from(x.request)), [ID_QUERY, DPI_QUERY, DPI_QUERY, ID_QUERY]);
  for (const exchange of value.exchanges) assert.deepEqual(Array.from(exchange.receiveSeed), BT_SEED);
  unattested(value);
});

test('late mutation of adapter reply buffers cannot change published evidence', async () => {
  const device = new DellDpemSyntheticDevice();
  const buffers = [];
  device.onReceive = (_self, _command, raw) => { buffers.push(raw); return raw; };
  const value = await reader(device).readState();
  const expected = plain(value);
  for (const buffer of buffers) buffer.fill(0);
  assert.deepEqual(plain(value), expected);
});

test('successful calls repeat all transport exchanges without certifying freshness', async () => {
  const device = new DellDpemSyntheticDevice();
  const session = reader(device);
  const first = await session.readState();
  const second = await session.readState();
  assert.equal(device.sendCount, 8);
  assert.equal(device.receiveCount, 8);
  assert.deepEqual(plain(first), plain(second));
  assert.notEqual(first.exchanges, second.exchanges);
  unattested(first);
  unattested(second);
});

test('same-command cached replay can hide an external DPI change and stays unproven', async () => {
  const device = new DellDpemSyntheticDevice();
  const session = reader(device);
  const first = await session.readState();
  const cachedDpi = first.exchanges[1].response;
  device.dpi[2] = 4;
  device.dpi[15] ^= 0x80;
  device.onReceive = (_self, command) => command === 0x12 ? Uint8Array.from(cachedDpi) : undefined;
  const replayed = await session.readState();
  assert.equal(device.dpi[2], 4);
  assert.equal(replayed.dpi.wireLevel, 3);
  assert.deepEqual(Array.from(replayed.exchanges[2].response), SYNTHETIC_BLUETOOTH_DPI);
  unattested(replayed);
});

test('adapter freshness and saved metadata do not promote returned bytes', async () => {
  const device = new DellDpemSyntheticDevice();
  device.freshness = 'verified';
  device.saved = true;
  device.transactionId = 1234;
  const value = await reader(device).readState();
  unattested(value);
  for (const exchange of value.exchanges) assert.equal('transactionId' in exchange, false);
});

test('wired trace has two identities and no invented DPI exchange', async () => {
  const value = await reader(new DellDpemSyntheticDevice('wired')).readState();
  assert.deepEqual(value.exchanges.map(x => x.role), ['identity-before', 'identity-after']);
  for (const exchange of value.exchanges) {
    assert.deepEqual(Array.from(exchange.request), [8, 1, ...Array(30).fill(0)]);
    assert.deepEqual(Array.from(exchange.receiveSeed), [8, ...Array(31).fill(0)]);
    assert.deepEqual(Array.from(exchange.response), SYNTHETIC_WIRED_IDENTITY);
  }
  unattested(value);
});

test('capability-absent trace contains only the two actual identity exchanges', async () => {
  const device = new DellDpemSyntheticDevice();
  device.identity[4] &= ~2;
  const value = await reader(device).readState();
  assert.equal(value.exchanges.length, 2);
  assert.equal(value.dpiReadCount, 0);
  assert.equal(value.dpiReadState, 'capability-absent');
  assert.deepEqual(value.exchanges.map(x => x.ordinal), [1, 2]);
  unattested(value);
});

for (const level of [0, 5, 255]) {
  test(`raw unknown level ${level} never becomes the vendor cached fallback`, async () => {
    const device = new DellDpemSyntheticDevice();
    device.dpi[2] = level;
    const value = await reader(device).readState();
    assert.equal(value.dpi.knownDpi, null);
    assert.equal(value.dpiReadState, 'unknown-level');
    assert.equal(value.exchanges[1].response[2], level);
    assert.equal(value.exchanges[2].response[2], level);
    unattested(value);
  });
}

for (const [label, response, expected] of [
  ['exact query echo', DPI_QUERY, 'echo'],
  ['receive seed', BT_SEED, 'command'],
  ['out-of-order identity', SYNTHETIC_BLUETOOTH_IDENTITY, 'command'],
]) {
  test(`${label} cannot publish a completed provenance snapshot`, async () => {
    const device = new DellDpemSyntheticDevice();
    device.onReceive = (_self, command) => command === 0x12 ? Uint8Array.from(response) : undefined;
    const session = reader(device);
    let published;
    await assert.rejects(session.readState().then(value => { published = value; }), { code: expected });
    assert.equal(published, undefined);
    assert.equal(session.isQuarantined, true);
  });
}

test('a cached scalar cannot substitute for a full response', async () => {
  const device = new DellDpemSyntheticDevice();
  device.onReceive = (_self, command) => command === 0x12 ? 2 : undefined;
  await assert.rejects(reader(device).readState(), { code: 'transport' });
});

test('failure in a later read preserves prior evidence and publishes no partial trace', async () => {
  const device = new DellDpemSyntheticDevice();
  const session = reader(device);
  const first = await session.readState();
  const expected = plain(first);
  device.onReceive = (self, _command, raw) => {
    if (self.receiveCount === 7) raw[15] ^= 1;
    return raw;
  };
  let published;
  await assert.rejects(session.readState().then(value => { published = value; }), { code: 'changed' });
  assert.equal(published, undefined);
  assert.deepEqual(plain(first), expected);
  unattested(first);
});

test('peer sessions retain separate local ordinals without a wire-correlation claim', async () => {
  const device = new DellDpemSyntheticDevice();
  const first = await reader(device).readState();
  const peer = await reader(device).readState();
  assert.notEqual(first.exchanges, peer.exchanges);
  assert.deepEqual(peer.exchanges.map(x => x.ordinal), [1, 2, 3, 4]);
  peer.exchanges[1].response.fill(0);
  assert.deepEqual(Array.from(first.exchanges[1].response), SYNTHETIC_BLUETOOTH_DPI);
  unattested(peer);
});

test('a final-query timeout and late response never publish provenance', async () => {
  const device = new DellDpemSyntheticDevice();
  const gate = deferred();
  device.onReceive = async self => { if (self.receiveCount === 4) await gate.promise; };
  const session = reader(device, 40);
  let published;
  await assert.rejects(session.readState().then(value => { published = value; }), { code: 'timeout' });
  gate.resolve();
  await nextTurn();
  assert.equal(published, undefined);
  assert.equal(session.isQuarantined, true);
  assert.equal(device.sendCount, 4);
  await assert.rejects(reader(device).readState(), { code: 'quarantined' });
});

test('final-query close preserves the no-publication boundary', async () => {
  const device = new DellDpemSyntheticDevice();
  const session = reader(device);
  device.onReceive = self => { if (self.receiveCount === 4) session.close(); };
  let published;
  await assert.rejects(session.readState().then(value => { published = value; }), { code: 'closed' });
  assert.equal(published, undefined);
  assert.equal(session.isQuarantined, true);
});
