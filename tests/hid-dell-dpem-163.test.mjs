import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  DellDpemError,
  DELL_MS5120W_DPI_VALUES,
  decodeDellDpemIdentity,
  decodeDellMs5120wBluetoothDpi,
  decodeDellMs5120wDongleDpi,
  dellDpemLayout,
  dellDpemIdentityQuery,
  dellDpemBluetoothDpiQuery,
  dellDpemDongleDpiQuery,
  dellDpemReceiveSeed,
} from '../lib/protocols/dell-dpem-163-codec.ts';
import { DellDpem163ReadSession } from '../lib/protocols/dell-dpem-163-session.ts';
import {
  SYNTHETIC_WIRED_IDENTITY,
  SYNTHETIC_BLUETOOTH_IDENTITY,
  SYNTHETIC_BLUETOOTH_DPI,
  SYNTHETIC_DONGLE_DPI,
} from './fixtures/dell-dpem-163.mjs';
import { DellDpemSyntheticDevice, deferred } from './helpers/dell-dpem-163-fixture.mjs';

const bytes = value => Uint8Array.from(value);
const code = expected => error => error instanceof DellDpemError && error.code === expected;
const session = (device, timeout = 1000) => new DellDpem163ReadSession(device,
  device.binding.connection === 'wired' ? 'MS3220-wired' : 'MS5120W-bluetooth', timeout);

test('full report queries and receive seeds match the reviewed layouts', () => {
  assert.deepEqual(Array.from(dellDpemIdentityQuery('wired')), [8, 1, ...Array(30).fill(0)]);
  assert.deepEqual(Array.from(dellDpemIdentityQuery('bluetooth')), [0x12, 1, ...Array(14).fill(0)]);
  assert.deepEqual(Array.from(dellDpemBluetoothDpiQuery()), [0x12, 0x12, ...Array(14).fill(0)]);
  assert.deepEqual(Array.from(dellDpemDongleDpiQuery(2)), [8, 0x12, 2, ...Array(29).fill(0)]);
  for (const dialect of ['wired', 'bluetooth', 'dongle']) {
    const layout = dellDpemLayout(dialect);
    assert.ok(Object.isFrozen(layout));
    assert.deepEqual(Array.from(dellDpemReceiveSeed(dialect)),
      [layout.reportId, ...Array(layout.reportBytes - 1).fill(0)]);
  }
});

test('query buffers do not share storage', () => {
  const first = dellDpemBluetoothDpiQuery();
  first.fill(255);
  assert.equal(dellDpemBluetoothDpiQuery()[0], 0x12);
});

for (const dialect of ['dongle', 'usb', null, 8]) {
  test(`direct identity rejects unsupported dialect ${String(dialect)}`, () => {
    assert.throws(() => dellDpemIdentityQuery(dialect), code('argument'));
    assert.throws(() => decodeDellDpemIdentity(dialect, bytes(SYNTHETIC_WIRED_IDENTITY)), code('argument'));
  });
}

for (const slot of [-1, 256, 1.5, NaN, '2', undefined]) {
  test(`receiver codec rejects invalid slot ${String(slot)}`, () => {
    assert.throws(() => dellDpemDongleDpiQuery(slot), code('argument'));
    assert.throws(() => decodeDellMs5120wDongleDpi(bytes(SYNTHETIC_DONGLE_DPI), slot), code('argument'));
  });
}

test('identity decoding preserves all unknown bytes and separates direct dialects', () => {
  const wired = decodeDellDpemIdentity('wired', bytes(SYNTHETIC_WIRED_IDENTITY));
  const bluetooth = decodeDellDpemIdentity('bluetooth', bytes(SYNTHETIC_BLUETOOTH_IDENTITY));
  assert.equal(wired.firmwareWord, 0x1234);
  assert.equal(wired.capabilityByte, 0x83);
  assert.equal(wired.rfPairedId, null);
  assert.equal(bluetooth.firmwareWord, 0x5678);
  assert.equal(bluetooth.rfPairedId, 0x563412);
  assert.deepEqual(Array.from(wired.rawReport), SYNTHETIC_WIRED_IDENTITY);
  assert.deepEqual(Array.from(bluetooth.rawReport), SYNTHETIC_BLUETOOTH_IDENTITY);
});

test('decoded observations isolate both source and returned byte buffers', () => {
  const raw = bytes(SYNTHETIC_BLUETOOTH_IDENTITY);
  const identity = decodeDellDpemIdentity('bluetooth', raw);
  raw.fill(0);
  identity.rawReport.fill(0);
  assert.deepEqual(Array.from(identity.rawReport), SYNTHETIC_BLUETOOTH_IDENTITY);
  assert.ok(Object.isFrozen(identity));
  assert.throws(() => { identity.firmwareWord = 0; }, TypeError);
  const dpi = decodeDellMs5120wBluetoothDpi(bytes(SYNTHETIC_BLUETOOTH_DPI));
  dpi.rawReport.fill(0);
  assert.deepEqual(Array.from(dpi.rawReport), SYNTHETIC_BLUETOOTH_DPI);
});

test('DPI labels retain their verified one-based ordering', () => {
  assert.deepEqual(DELL_MS5120W_DPI_VALUES, [1000, 1600, 2400, 4000]);
  for (let level = 1; level <= 4; level += 1) {
    const raw = bytes(SYNTHETIC_BLUETOOTH_DPI);
    raw[2] = level;
    assert.equal(decodeDellMs5120wBluetoothDpi(raw).knownDpi, [1000, 1600, 2400, 4000][level - 1]);
  }
});

for (const level of [0, 5, 127, 128, 255]) {
  test(`unknown DPI byte ${level} stays unknown instead of cached default`, () => {
    const raw = bytes(SYNTHETIC_BLUETOOTH_DPI);
    raw[2] = level;
    const decoded = decodeDellMs5120wBluetoothDpi(raw);
    assert.equal(decoded.wireLevel, level);
    assert.equal(decoded.knownDpi, null);
    assert.equal(decoded.rawReport[2], level);
  });
}

test('receiver DPI checks the requested slot without claiming receiver identity', () => {
  const raw = bytes(SYNTHETIC_DONGLE_DPI);
  const result = decodeDellMs5120wDongleDpi(raw, 2);
  assert.equal(result.slot, 2);
  assert.equal(result.knownDpi, 4000);
  assert.deepEqual(Array.from(result.rawReport), SYNTHETIC_DONGLE_DPI);
  assert.throws(() => decodeDellMs5120wDongleDpi(raw, 3), code('slot'));
  assert.throws(() => new DellDpem163ReadSession(new DellDpemSyntheticDevice(), 'MS5120W-dongle'), code('argument'));
});

for (const [label, value] of [
  ['array', SYNTHETIC_BLUETOOTH_IDENTITY], ['null', null],
  ['DataView', new DataView(new ArrayBuffer(16))],
  ['shared', new Uint8Array(new SharedArrayBuffer(16))],
]) {
  test(`identity codec rejects ${label} input`, () => {
    assert.throws(() => decodeDellDpemIdentity('bluetooth', value), code('argument'));
  });
}

for (const length of [0, 1, 15, 17, 32]) {
  test(`Bluetooth codec rejects length ${length}`, () => {
    assert.throws(() => decodeDellDpemIdentity('bluetooth', new Uint8Array(length)), code('length'));
    assert.throws(() => decodeDellMs5120wBluetoothDpi(new Uint8Array(length)), code('length'));
  });
}

for (const [index, expected] of [[0, 'report'], [1, 'command'], [5, 'signature'], [10, 'signature']]) {
  test(`identity rejects damaged field at byte ${index}`, () => {
    const raw = bytes(SYNTHETIC_BLUETOOTH_IDENTITY);
    raw[index] ^= 0xff;
    assert.throws(() => decodeDellDpemIdentity('bluetooth', raw), code(expected));
  });
}

test('Wired session only observes identity with two complete GETs', async () => {
  const device = new DellDpemSyntheticDevice('wired');
  const value = await session(device).readState();
  assert.equal(value.candidate, 'MS3220-wired');
  assert.equal(value.dpi, null);
  assert.equal(value.dpiReadCount, 0);
  assert.equal(value.dpiReadState, 'not-exposed-by-plugin');
  assert.deepEqual(device.trace.filter(x => x.operation === 'query').map(x => x.report[1]), [1, 1]);
});

test('Bluetooth brackets two independent complete DPI reports with identity GETs', async () => {
  const device = new DellDpemSyntheticDevice();
  const value = await session(device).readState();
  assert.equal(value.dpi.knownDpi, 2400);
  assert.equal(value.dpiReadCount, 2);
  assert.equal(value.dpiReadState, 'observed');
  assert.equal(value.sourceSoftwareVersion, '1.6.3');
  assert.equal(value.mode, 'experimental-readonly');
  assert.equal(value.completeDeviceConfiguration, false);
  assert.equal(value.firmwareCompatibility, 'unestablished');
  assert.equal(value.responseCorrelation, 'report-and-command-only');
  assert.deepEqual(device.trace.filter(x => x.operation === 'query').map(x => x.report[1]), [1, 0x12, 0x12, 1]);
});

test('missing DPI capability sends no DPI query', async () => {
  const device = new DellDpemSyntheticDevice();
  device.identity[4] &= ~2;
  const value = await session(device).readState();
  assert.equal(value.dpi, null);
  assert.equal(value.dpiReadState, 'capability-absent');
  assert.equal(device.sendCount, 2);
});

test('unknown live DPI does not become 1600', async () => {
  const device = new DellDpemSyntheticDevice();
  device.dpi[2] = 0;
  const value = await session(device).readState();
  assert.equal(value.dpiReadState, 'unknown-level');
  assert.equal(value.dpi.knownDpi, null);
  assert.equal(value.dpi.wireLevel, 0);
});

test('each successful read uses fresh transport calls and no retained settings cache', async () => {
  const device = new DellDpemSyntheticDevice();
  const reader = session(device);
  const first = await reader.readState();
  device.dpi[2] = 4;
  device.dpi[15] ^= 0x80;
  const second = await reader.readState();
  assert.equal(first.dpi.knownDpi, 2400);
  assert.equal(second.dpi.knownDpi, 4000);
  assert.notEqual(first.dpi.rawReport[15], second.dpi.rawReport[15]);
  assert.equal(device.sendCount, 8);
});

test('immutable public identity cannot bypass candidate guards', async () => {
  const device = new DellDpemSyntheticDevice();
  const reader = session(device);
  assert.ok(Object.isFrozen(reader));
  assert.throws(() => { reader.binding = { ...device.binding, productId: 0xffff }; }, TypeError);
  assert.throws(() => { reader.binding.productId = 0xffff; }, TypeError);
  assert.throws(() => { reader.candidate = 'MS3220-wired'; }, TypeError);
  assert.throws(() => Object.defineProperty(reader, 'binding', { value: device.binding }), TypeError);
  device.binding.productId = 0xffff;
  await assert.rejects(reader.readState(), code('identity'));
  assert.equal(device.sendCount, 0);
});

for (const [key, value] of [
  ['vendorId', 0x046d], ['productId', 0x250e], ['connection', 'dongle'],
  ['connectionId', ''], ['connectionId', '  '], ['connectionId', null],
]) {
  test(`constructor rejects incompatible ${key} ${String(value)}`, () => {
    const device = new DellDpemSyntheticDevice();
    device.binding[key] = value;
    assert.throws(() => new DellDpem163ReadSession(device, 'MS5120W-bluetooth'), code('identity'));
    assert.equal(device.sendCount, 0);
  });
}

for (const timeout of [0, -1, 30001, 1.5, NaN]) {
  test(`constructor rejects timeout ${timeout}`, () => {
    assert.throws(() => session(new DellDpemSyntheticDevice(), timeout), code('argument'));
  });
}

test('constructor rejects missing transport functions and stable endpoint key', () => {
  for (const transport of [null, {}, { endpointKey: 'id' }]) {
    assert.throws(() => new DellDpem163ReadSession(transport, 'MS5120W-bluetooth'), code('argument'));
  }
});

test('invalid signal does not reserve or quarantine the endpoint', async () => {
  const device = new DellDpemSyntheticDevice();
  const reader = session(device);
  await assert.rejects(reader.readState({ aborted: false }), code('argument'));
  assert.equal(reader.isQuarantined, false);
  assert.equal((await reader.readState()).dpi.knownDpi, 2400);
});

for (const [label, change, expected] of [
  ['wrong report', raw => { raw[0] = 8; return raw; }, 'report'],
  ['wrong command', raw => { raw[1] = 0x10; return raw; }, 'command'],
  ['bad signature', raw => { raw[5] = 0; return raw; }, 'signature'],
  ['truncated', raw => raw.subarray(0, 15), 'length'],
  ['padded', raw => Uint8Array.from([...raw, 0]), 'length'],
  ['non-byte array', raw => Array.from(raw), 'transport'],
  ['shared buffer', raw => { const out = new Uint8Array(new SharedArrayBuffer(16)); out.set(raw); return out; }, 'transport'],
]) {
  test(`read rejects ${label} and quarantines all sessions on the endpoint`, async () => {
    const device = new DellDpemSyntheticDevice();
    const reader = session(device);
    device.onReceive = (_device, _command, raw) => change(raw);
    await assert.rejects(reader.readState(), code(expected));
    assert.equal(reader.isQuarantined, true);
    const count = device.sendCount;
    await assert.rejects(session(device).readState(), code('quarantined'));
    assert.equal(device.sendCount, count);
  });
}

for (const [label, identityByte, dpiByte] of [
  ['firmware', 2, null], ['capability', 4, null], ['RF identity', 11, null],
  ['unknown identity', 15, null], ['DPI level', null, 2], ['unknown DPI', null, 15],
]) {
  test(`external ${label} change inside a read prevents publication`, async () => {
    const device = new DellDpemSyntheticDevice();
    device.onReceive = (self, _command, raw) => {
      if (identityByte !== null && self.receiveCount === 4) raw[identityByte] ^= 1;
      if (dpiByte !== null && self.receiveCount === 3) raw[dpiByte] ^= 1;
      return raw;
    };
    await assert.rejects(session(device).readState(), code('changed'));
  });
}

test('binding change on the final response is rejected before publication', async () => {
  const device = new DellDpemSyntheticDevice();
  device.onReceive = self => { if (self.receiveCount === 4) self.binding.connectionId = 'synthetic-epoch-2'; };
  await assert.rejects(session(device).readState(), code('identity'));
});

test('transport key replacement before a read is rejected without I/O', async () => {
  const device = new DellDpemSyntheticDevice();
  const reader = session(device);
  device.endpointKey = {};
  await assert.rejects(reader.readState(), code('identity'));
  assert.equal(device.sendCount, 0);
});

test('out-of-order identity response during DPI query is rejected', async () => {
  const device = new DellDpemSyntheticDevice();
  device.onReceive = (self, command) => command === 0x12 ? bytes(self.identity) : undefined;
  await assert.rejects(session(device).readState(), code('command'));
});

test('exact request echo is never an observation', async () => {
  const device = new DellDpemSyntheticDevice();
  device.onReceive = () => dellDpemIdentityQuery('bluetooth');
  await assert.rejects(session(device).readState(), code('echo'));
});

test('ACK-shaped DPI echo does not become an unknown-value success', async () => {
  const device = new DellDpemSyntheticDevice();
  device.onReceive = (_self, command) => command === 0x12 ? dellDpemBluetoothDpiQuery() : undefined;
  await assert.rejects(session(device).readState(), code('echo'));
});

for (const rejection of [null, undefined, false, 0, 'failed', new Error('synthetic failure')]) {
  test(`send rejection ${String(rejection)} cannot be treated as an ACK`, async () => {
    const device = new DellDpemSyntheticDevice();
    device.onSend = () => Promise.reject(rejection);
    const reader = session(device);
    await assert.rejects(reader.readState(), code('transport'));
    assert.equal(device.receiveCount, 0);
    assert.equal(reader.isQuarantined, true);
  });
}

for (const rejection of [null, undefined, new Error('synthetic receive failure')]) {
  test(`receive rejection ${String(rejection)} does not publish a partial snapshot`, async () => {
    const device = new DellDpemSyntheticDevice();
    device.onReceive = () => Promise.reject(rejection);
    await assert.rejects(session(device).readState(), code('transport'));
    assert.equal(device.sendCount, 1);
  });
}

test('same-instance and cross-instance concurrency preserve the active owner', async () => {
  const device = new DellDpemSyntheticDevice();
  const reader = session(device);
  const peer = session(device);
  const entered = deferred();
  const release = deferred();
  device.onSend = async self => {
    if (self.sendCount === 1) { entered.resolve(); await release.promise; }
  };
  const first = reader.readState();
  await entered.promise;
  await assert.rejects(reader.readState(), code('busy'));
  await assert.rejects(peer.readState(), code('busy'));
  assert.equal(device.sendCount, 1);
  release.resolve();
  assert.equal((await first).dpi.knownDpi, 2400);
  assert.equal((await peer.readState()).dpi.knownDpi, 2400);
  assert.equal(device.sendCount, 8);
});

test('two explicitly independent synthetic endpoints can read concurrently', async () => {
  const a = new DellDpemSyntheticDevice();
  const b = new DellDpemSyntheticDevice('wired');
  const values = await Promise.all([session(a).readState(), session(b).readState()]);
  assert.equal(values[0].dpi.knownDpi, 2400);
  assert.equal(values[1].dpi, null);
});

for (const stage of ['send', 'receive']) {
  test(`${stage} timeout quarantines the endpoint even after a late resolution`, async () => {
    const device = new DellDpemSyntheticDevice();
    const reader = session(device, 25);
    const gate = deferred();
    const entered = deferred();
    device[stage === 'send' ? 'onSend' : 'onReceive'] = async () => {
      entered.resolve();
      await gate.promise;
    };
    const pending = reader.readState();
    const failed = assert.rejects(pending, code('timeout'));
    await entered.promise;
    await failed;
    await assert.rejects(session(device).readState(), code('quarantined'));
    gate.resolve();
    await nextTurn();
    assert.equal(device.sendCount, 1);
    assert.equal(reader.isQuarantined, true);
    await assert.rejects(reader.readState(), code('quarantined'));
  });
}

test('late rejection after timeout is handled without restarting transport', async () => {
  const device = new DellDpemSyntheticDevice();
  const gate = deferred();
  device.onSend = () => gate.promise;
  const reader = session(device, 25);
  await assert.rejects(reader.readState(), code('timeout'));
  gate.reject(new Error('late synthetic rejection'));
  await nextTurn();
  assert.equal(device.receiveCount, 0);
  assert.equal(reader.isQuarantined, true);
});

test('pre-aborted read performs no I/O and leaves a usable endpoint', async () => {
  const device = new DellDpemSyntheticDevice();
  const reader = session(device);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(reader.readState(controller.signal), code('aborted'));
  assert.equal(device.sendCount, 0);
  assert.equal(reader.isQuarantined, false);
  assert.equal((await reader.readState()).dpi.knownDpi, 2400);
});

for (const action of ['abort', 'close']) {
  test(`${action} during pending receive blocks late publication`, async () => {
    const device = new DellDpemSyntheticDevice();
    const reader = session(device);
    const controller = new AbortController();
    const gate = deferred();
    const entered = deferred();
    device.onReceive = async () => { entered.resolve(); await gate.promise; };
    const pending = reader.readState(controller.signal);
    const failed = assert.rejects(pending, code(action === 'abort' ? 'aborted' : 'closed'));
    await entered.promise;
    if (action === 'abort') controller.abort();
    else reader.close();
    await failed;
    gate.resolve();
    await nextTurn();
    assert.equal(reader.isQuarantined, true);
    assert.equal(device.sendCount, 1);
  });
}

test('close on the final GET prevents a completed-looking snapshot', async () => {
  const device = new DellDpemSyntheticDevice();
  const reader = session(device);
  device.onReceive = self => { if (self.receiveCount === 4) reader.close(); };
  await assert.rejects(reader.readState(), code('closed'));
  assert.equal(reader.isQuarantined, true);
});

test('idle close is idempotent and does not poison another idle instance', async () => {
  const device = new DellDpemSyntheticDevice();
  const reader = session(device);
  reader.close();
  reader.close();
  await assert.rejects(reader.readState(), code('closed'));
  assert.equal(reader.isQuarantined, false);
  assert.equal((await session(device).readState()).dpi.knownDpi, 2400);
});

test('same-command cached responses remain explicitly unattested', async () => {
  const device = new DellDpemSyntheticDevice();
  const value = await session(device).readState();
  assert.equal(value.responseCorrelation, 'report-and-command-only');
  assert.equal(value.completeDeviceConfiguration, false);
  assert.equal(value.firmwareCompatibility, 'unestablished');
  assert.equal('saved' in value, false);
  assert.equal('writeDpi' in session(new DellDpemSyntheticDevice()), false);
});
