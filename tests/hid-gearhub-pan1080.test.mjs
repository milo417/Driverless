import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gearhubModelEvidence, decodeGearhubIdentity, decodeGearhubRate, decodePanOptions, decodePanDpi,
  panReadRequest, panRateWrite, panDpiWrite, panButtonWrite,
} from '../lib/protocols/gearhub-pan1080-codec.ts';
import { GearhubPan1080Session } from '../lib/protocols/gearhub-pan1080-session.ts';
import { SyntheticPan1080 } from './helpers/gearhub-pan1080-synthetic.mjs';

const setup = async (id = 1893) => {
  const io = new SyntheticPan1080(id);
  const session = new GearhubPan1080Session(io);
  return { io, session, snapshot: await session.refresh() };
};

test('literal read and direct-rate request vectors', () => {
  assert.deepEqual([...panReadRequest('identity').slice(0, 8)], [143, 0, 0, 0, 0, 0, 0, 112]);
  assert.deepEqual([...panReadRequest('options').slice(0, 8)], [211, 0, 0, 0, 0, 0, 0, 44]);
  assert.deepEqual([...panReadRequest('dpi', 7).slice(0, 8)], [212, 7, 0, 0, 0, 0, 0, 36]);
  assert.deepEqual([...panRateWrite(3, 500).slice(0, 8)], [4, 3, 2, 0, 0, 0, 0, 246]);
  assert.throws(() => panReadRequest('reset'));
  assert.throws(() => panReadRequest('dpi', 8));
  assert.throws(() => panReadRequest('identity', 1));
  for (const hz of [0, 126, 2000, 4000, 8000, NaN]) assert.throws(() => panRateWrite(0, hz));
});

test('retail evidence retains 2285 conflict and unknown IDs', () => {
  assert.equal(gearhubModelEvidence(1893).kind, 'r2-desktop');
  assert.equal(gearhubModelEvidence(3009).kind, 'r2-desktop');
  assert.equal(gearhubModelEvidence(3016).kind, 'r2-ch585-desktop');
  assert.equal(gearhubModelEvidence(2285).kind, 'conflicting');
  assert.equal(gearhubModelEvidence(0xffffffff).kind, 'unknown');
  assert.equal(gearhubModelEvidence(42).kind, 'unknown');
  assert.throws(() => gearhubModelEvidence(-1));
});

test('unknown rate codes do not become 125 Hz', () => {
  const io = new SyntheticPan1080();
  io.options[9] = 0x77;
  const result = decodePanOptions(io.options);
  assert.equal(result.rateHz, undefined);
  assert.equal(result.rateCode, 0x77);
  for (const code of [-1, 256, NaN, 'constructor']) assert.equal(decodeGearhubRate(code), undefined);
  assert.equal(decodeGearhubRate(129), 8000);
});

test('strict payload, command, count and profile admission', () => {
  const io = new SyntheticPan1080();
  assert.throws(() => decodeGearhubIdentity(io.identity.slice(0, 8)));
  assert.throws(() => decodePanOptions(new Uint8Array(65)));
  assert.throws(() => decodePanOptions(io.dpis[0]));
  assert.throws(() => decodePanDpi(io.dpis[0], 1));
  for (const count of [0, 9, 255]) {
    const raw = io.dpis[0].slice(); raw[3] = count;
    assert.throws(() => decodePanDpi(raw, 0));
  }
  const raw = io.dpis[0].slice(); raw[2] = 6;
  assert.throws(() => decodePanDpi(raw, 0));
});

test('DPI patch preserves opaque headers, inactive slots, Y and colors', () => {
  const io = new SyntheticPan1080();
  const before = io.dpis[3].slice();
  const { command, expected } = panDpiWrite(before, 3, 1, { x: 1600 });
  for (let i = 0; i < 64; i++) {
    if (![10, 11].includes(i)) assert.equal(expected[i], before[i]);
    if (![0, 7, 10, 11].includes(i)) assert.equal(command[i], before[i]);
  }
  assert.equal(command[0], 0x54);
  assert.deepEqual([...expected.slice(10, 12)], [0x40, 0x06]);
  assert.deepEqual(before, io.dpis[3]);
});

test('DPI writes reject unsupported fields and inactive slots', () => {
  const io = new SyntheticPan1080();
  for (const patch of [{}, { count: 7 }, { x: 49 }, { x: 51 }, { x: 42050 }, { x: NaN }, { y: undefined }, { rgb: -1 }, { rgb: 0x1000000 }])
    assert.throws(() => panDpiWrite(io.dpis[0], 0, 0, patch));
  assert.throws(() => panDpiWrite(io.dpis[0], 0, 6, { x: 1600 }));
});

test('ordinary button remap preserves all other raw mappings', () => {
  const io = new SyntheticPan1080();
  const { expected, command } = panButtonWrite(io.keys[0], 0, 4, 'right');
  assert.deepEqual([...command.slice(8, 12)], [1, 0, 241, 0]);
  assert.deepEqual(expected.slice(20), io.keys[0].slice(20));
  assert.throws(() => panButtonWrite(io.keys[0], 0, 0, 'right'), /last/);
  assert.throws(() => panButtonWrite(io.keys[0], 0, 5, 'right'));
  assert.throws(() => panButtonWrite(io.keys[0], 0, 1, 'macro'));
});

test('refresh reads every ordinary profile twice and retains raw unknown bytes', async () => {
  const { io, snapshot, session } = await setup();
  assert.equal(io.readCount, 44);
  assert.equal(io.writes.length, 0);
  assert.equal(snapshot.profiles.length, 8);
  assert.equal(snapshot.validation, 'synthetic-only');
  assert.equal(snapshot.firmware.version, 0x1234);
  for (let i = 0; i < 8; i++) {
    assert.deepEqual(snapshot.profiles[i].dpi.raw, io.dpis[i]);
    assert.deepEqual(snapshot.profiles[i].keys, io.keys[i]);
  }
  assert.equal(snapshot.profiles[7].dpi.slots.length, 8);
  assert.equal(session.status, 'ready');
});

test('both official R2 desktop identity variants admit synthetic reads', async () => {
  const { snapshot } = await setup(3009);
  assert.equal(snapshot.identity.deviceId, 3009);
});

for (const id of [2285, 3016, 0, 0xffffffff, 1234]) {
  test(`unbound identity ${id} stops before configuration commands`, async () => {
    const io = new SyntheticPan1080(id);
    await assert.rejects(new GearhubPan1080Session(io).refresh(), /identity/);
    assert.equal(io.readCount, 1);
    assert.equal(io.writes.length, 0);
  });
}

test('live transports, receivers and shared-VID guesses are not admitted', () => {
  for (const change of [io => io.source = 'hardware', io => io.connection = 'receiver',
    io => io.descriptor.productId = 0x402d, io => io.descriptor.productId = 0x5043, io => io.descriptor.usagePage = 1,
    io => io.descriptor.vendorId = 1, io => io.epoch = '']) {
    const io = new SyntheticPan1080(); change(io);
    assert.throws(() => new GearhubPan1080Session(io));
    assert.equal(io.commands.length, 0);
  }
});

test('successful rate write uses fresh preflight and independent readback', async () => {
  const { io, snapshot, session } = await setup();
  const after = await session.setReportRate(snapshot, 500);
  assert.equal(io.writes.length, 1);
  assert.equal(io.readCount, 132);
  assert.equal(after.options.rateHz, 500);
  assert.equal(after.options.profile, snapshot.options.profile);
  assert.equal(session.status, 'ready');
});

test('successful DPI write preserves all eight profiles and unrelated fields', async () => {
  const { io, snapshot, session } = await setup();
  const before = structuredClone(snapshot);
  const after = await session.setDpiSlot(snapshot, 5, 2, { x: 2400, y: 3200, rgb: 0x123456 });
  assert.deepEqual(after.profiles[5].dpi.slots[2], { x: 2400, y: 3200, rgb: 0x123456 });
  assert.deepEqual(after.options.raw, before.options.raw);
  for (let i = 0; i < 8; i++) {
    assert.deepEqual(after.profiles[i].keys, before.profiles[i].keys);
    if (i !== 5) assert.deepEqual(after.profiles[i].dpi.raw, before.profiles[i].dpi.raw);
  }
  assert.equal(io.writes.length, 1);
});

test('successful ordinary mouse remap changes only one mapping', async () => {
  const { snapshot, session, io } = await setup();
  const after = await session.remapMouseButton(snapshot, 7, 4, 'right');
  assert.deepEqual([...after.profiles[7].keys.slice(16, 20)], [1, 0, 241, 0]);
  assert.deepEqual(after.profiles[7].keys.slice(20), snapshot.profiles[7].keys.slice(20));
  assert.equal(io.writes[0][0], 0x50);
});

test('unchanged edits perform no write', async () => {
  const { snapshot, session, io } = await setup();
  const next = await session.setReportRate(snapshot, 1000);
  await session.setDpiSlot(next, 0, 0, { x: next.profiles[0].dpi.slots[0].x });
  assert.equal(io.writes.length, 0);
});

test('ACK and requested-value echo cannot certify a dropped write', async () => {
  const { snapshot, session, io } = await setup(); io.ackOnly = true;
  await assert.rejects(session.setReportRate(snapshot, 500), /readback/);
  assert.equal(session.status, 'uncertain');
  assert.equal(io.options[9], 1);
  await assert.rejects(session.setReportRate(snapshot, 250), /fresh snapshot/);
  assert.equal(io.writes.length, 1);
});

for (const mutate of ['unknown', 'profile', 'firmware', 'inactiveDpi', 'mapping']) {
  test(`stale ${mutate} data blocks configuration write`, async () => {
    const { snapshot, session, io } = await setup();
    if (mutate === 'unknown') io.options[61] ^= 1;
    if (mutate === 'profile') io.options[8] = 3;
    if (mutate === 'firmware') io.version[1] ^= 1;
    if (mutate === 'inactiveDpi') io.dpis[7][63] ^= 1;
    if (mutate === 'mapping') io.keys[6][63] ^= 1;
    await assert.rejects(session.setReportRate(snapshot, 500), /Stale/);
    assert.equal(io.writes.length, 0);
  });
}

test('mid-read profile change cannot publish a partial snapshot', async () => {
  const io = new SyntheticPan1080();
  io.beforeRead = (_, device) => { if (device.readCount === 10) device.options[8] = 3; };
  const session = new GearhubPan1080Session(io);
  await assert.rejects(session.refresh(), /changed during collection/);
  assert.equal(session.status, 'uncertain');
});

test('second full scan detects changing opaque mapping state', async () => {
  const io = new SyntheticPan1080();
  io.beforeRead = (_, device) => { if (device.readCount === 23) device.keys[7][63] ^= 1; };
  await assert.rejects(new GearhubPan1080Session(io).refresh(), /full state reads disagree/);
});

for (const response of ['short', 'overlong', 'echo', 'wrong-command', 'wrong-profile']) {
  test(`rejects ${response} DPI response without default values`, async () => {
    const io = new SyntheticPan1080();
    io.transformReply = (reply, request) => {
      if (request[0] !== 0xd4) return reply;
      if (response === 'short') return reply.slice(0, 16);
      if (response === 'overlong') return new Uint8Array(65);
      if (response === 'echo') return request.slice();
      if (response === 'wrong-command') reply[0] = 0x90;
      if (response === 'wrong-profile') reply[1] ^= 1;
      return reply;
    };
    await assert.rejects(new GearhubPan1080Session(io).refresh());
    assert.equal(io.writes.length, 0);
  });
}

test('postwrite unrelated corruption is uncertain, not auto-rolled-back', async () => {
  const { io, snapshot, session } = await setup();
  io.afterWrite = (_, device) => { device.keys[7][63] ^= 1; };
  await assert.rejects(session.setReportRate(snapshot, 500), /readback/);
  assert.equal(io.writes.length, 1);
  assert.equal(session.status, 'uncertain');
});

test('applied write followed by transport failure is recovered by reads only', async () => {
  const { io, snapshot, session } = await setup();
  io.afterWrite = () => { throw new Error('Synthetic transport lost after apply'); };
  await assert.rejects(session.setReportRate(snapshot, 500), /lost after apply/);
  assert.equal(io.options[9], 2);
  assert.equal(session.status, 'uncertain');
  io.afterWrite = undefined;
  const recovered = await session.refresh();
  assert.equal(recovered.options.rateHz, 500);
  assert.equal(io.writes.length, 1);
});

test('postwrite read timeout never returns a requested-value snapshot', async () => {
  const { io, snapshot, session } = await setup();
  io.afterWrite = (_, device) => { device.beforeRead = () => { throw new Error('Synthetic read timeout'); }; };
  await assert.rejects(session.setReportRate(snapshot, 500), /timeout/);
  assert.equal(session.status, 'uncertain');
  assert.equal(io.writes.length, 1);
  io.beforeRead = undefined;
  const recovered = await session.refresh();
  assert.equal(recovered.options.rateHz, 500);
});

test('epoch changes invalidate snapshots and require re-identification', async () => {
  const { io, snapshot, session } = await setup();
  io.epoch = 'synthetic-connection-2';
  await assert.rejects(session.setReportRate(snapshot, 500), /epoch/);
  assert.equal(io.writes.length, 0);
  const fresh = await session.refresh();
  assert.equal(fresh.epoch, io.epoch);
});

test('abort during a queued read prevents subsequent writes', async () => {
  const { io, snapshot, session } = await setup();
  const abort = new AbortController();
  io.beforeRead = () => abort.abort(new Error('Synthetic cancellation'));
  await assert.rejects(session.setReportRate(snapshot, 500, abort.signal), /cancellation/);
  assert.equal(io.writes.length, 0);
});

test('abort after SET leaves uncertain state until refresh', async () => {
  const { io, snapshot, session } = await setup();
  const abort = new AbortController();
  io.afterWrite = () => abort.abort(new Error('Cancelled after SET'));
  await assert.rejects(session.setReportRate(snapshot, 500, abort.signal), /Cancelled after SET/);
  assert.equal(io.writes.length, 1);
  assert.equal(session.status, 'uncertain');
});

test('mutating returned raw arrays cannot alter the private write baseline', async () => {
  const { io, snapshot, session } = await setup();
  snapshot.options.raw[61] ^= 1;
  snapshot.profiles[0].dpi.raw.fill(0);
  const after = await session.setReportRate(snapshot, 500);
  assert.equal(after.options.raw[61], io.options[61]);
  assert.notEqual(after.profiles[0].dpi.raw[0], 0);
  await assert.rejects(session.setReportRate(structuredClone(after), 250), /fresh snapshot/);
});

test('two sessions on one transport serialize complete transactions', async () => {
  const io = new SyntheticPan1080();
  const a = new GearhubPan1080Session(io);
  const b = new GearhubPan1080Session(io);
  const [sa, sb] = await Promise.all([a.refresh(), b.refresh()]);
  const results = await Promise.allSettled([a.setReportRate(sa, 500), b.setReportRate(sb, 250)]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].status, 'rejected');
  assert.equal(io.maxActive, 1);
  assert.equal(io.writes.length, 1);
});

test('concurrent changes from one snapshot cannot double-write', async () => {
  const { io, snapshot, session } = await setup();
  const results = await Promise.allSettled([session.setReportRate(snapshot, 500), session.setReportRate(snapshot, 250)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(io.writes.length, 1);
});

test('queued DPI changes cannot be altered through the caller patch object', async () => {
  const { io, snapshot, session } = await setup();
  const patch = { x: 1600 };
  const pending = session.setDpiSlot(snapshot, 0, 0, patch);
  patch.x = 42000;
  const after = await pending;
  assert.equal(after.profiles[0].dpi.slots[0].x, 1600);
  assert.equal(io.writes.length, 1);
});

test('postwrite identity replacement cannot be mistaken for verification', async () => {
  const { io, snapshot, session } = await setup();
  io.afterWrite = (_, device) => new DataView(device.identity.buffer).setUint32(1, 3009, true);
  await assert.rejects(session.setReportRate(snapshot, 500), /readback/);
  assert.equal(session.status, 'uncertain');
  assert.equal(io.writes.length, 1);
});

test('postwrite profile switch fails full-state verification', async () => {
  const { io, snapshot, session } = await setup();
  io.afterWrite = (_, device) => { device.options[8] = 3; };
  await assert.rejects(session.setReportRate(snapshot, 500), /readback/);
  assert.equal(io.writes.length, 1);
});

test('invalid session edit leaves physical synthetic state unchanged', async () => {
  const { io, snapshot, session } = await setup();
  const original = io.keys[2].slice();
  await assert.rejects(session.remapMouseButton(snapshot, 2, 0, 'right'), /last/);
  assert.deepEqual(io.keys[2], original);
  assert.equal(io.writes.length, 0);
});

test('Buffer-backed identity views use the correct offset and independent bytes', () => {
  const io = new SyntheticPan1080();
  const backing = Buffer.alloc(192, 0xff);
  backing.set(io.identity, 64);
  const view = backing.subarray(64, 128);
  const decoded = decodeGearhubIdentity(view);
  assert.equal(decoded.deviceId, 1893);
  assert.equal(Buffer.isBuffer(decoded.raw), false);
  view[1] = 0;
  assert.equal(decoded.raw[1], io.identity[1]);
});

test('DPI planning does not mutate a Buffer-backed input or its neighboring bytes', () => {
  const io = new SyntheticPan1080();
  const backing = Buffer.alloc(128, 0xaa);
  backing.set(io.dpis[0], 32);
  const before = Buffer.from(backing);
  const result = panDpiWrite(backing.subarray(32, 96), 0, 0, { x: 1600 });
  assert.deepEqual(backing, before);
  assert.equal(Buffer.isBuffer(result.expected), false);
  assert.equal(Buffer.isBuffer(result.command), false);
  assert.deepEqual([...result.expected.slice(8, 10)], [0x40, 0x06]);
});

test('non-number report rates are rejected without coercion', () => {
  for (const hz of ['500', null, {}, []]) assert.throws(() => panRateWrite(0, hz));
});
