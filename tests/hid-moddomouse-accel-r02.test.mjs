import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { ModdoAccelMemory } from './helpers/moddomouse-accel-memory.mjs';
import {
  MODDO_ACCEL_REPORT_ID, MODDO_ACCEL_PAYLOAD_SIZE, decodeModdoAccelPayload,
  decodeModdoAccelFeature, decodeModdoAccelIdentity, inspectModdoAccelFloat32,
  inspectModdoAccelDamping, displayModdoAccelDamping,
} from '../lib/protocols/moddomouse-accel-codec.ts';
import { ModdoAccelResearchSession } from '../lib/protocols/moddomouse-accel-session.ts';
import { moddoAccelUiSpecs, moddoAccelUiDefaults, previewModdoAccelCurve } from '../lib/protocols/moddomouse-accel-curves.ts';

const image = () => new ModdoAccelMemory().reports.get(15);
const near = (a, b, epsilon = 1e-10) => assert.ok(Math.abs(a - b) <= epsilon, `${a} != ${b}`);
const preview = (mode, values, speed) => previewModdoAccelCurve({ ...moddoAccelUiDefaults(mode), ...values }, speed).multiplier;
const word = (bytes, offset, value) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value, true);

test('accel: literal payload, inactive NaN word and unknown identity bits survive', () => {
  assert.equal(MODDO_ACCEL_REPORT_ID, 15); assert.equal(MODDO_ACCEL_PAYLOAD_SIZE, 25);
  const raw = image(), decoded = decodeModdoAccelPayload(raw);
  assert.deepEqual(decoded.values, { p0: 0.25, p1: 5, p2: 4, p3: NaN, sensitivity: 1.5, smoothingAlpha: 0.5 });
  assert.equal(decoded.words.p0, 0x3e800000); assert.equal(decoded.words.p3, 0x7fc01234);
  assert.deepEqual(decoded.nonFiniteFields, ['p3']); assert.deepEqual(decoded.raw, [...raw]);
  const info = decodeModdoAccelIdentity(new ModdoAccelMemory().reports.get(3));
  assert.equal(info.extraInfoRaw, 128); assert.equal(info.accelerationWritable, false);
  assert.equal(Object.hasOwn(info, 'writeLayoutEligible'), false);
  assert.deepEqual(info.mouseBoard, [3, 4]); assert.deepEqual(info.mouseVersion, [1, 0, 0, 0]);
});

for (const length of [0, 1, 24, 26, 42]) {
  test(`accel: rejects unsupported payload length ${length}`, () => {
    assert.throws(() => decodeModdoAccelPayload(new Uint8Array(length)), /payload length/);
  });
}

test('accel: explicit feature framing prevents missing/double/incorrect ID confusion', () => {
  const raw = image();
  assert.deepEqual(decodeModdoAccelFeature(Uint8Array.of(15, ...raw)).raw, [...raw]);
  for (const bytes of [raw, Uint8Array.of(14, ...raw), Uint8Array.of(15, 15, ...raw), Uint8Array.of(15)]) {
    assert.throws(() => decodeModdoAccelFeature(bytes), /invalid report/);
  }
  raw[0] = 15;
  assert.throws(() => decodeModdoAccelFeature(raw), /invalid report/);
  assert.equal(decodeModdoAccelPayload(raw).curveId, 15);
});

test('accel: subarray and DataView offsets ignore unrelated backing bytes', () => {
  const buffer = Uint8Array.of(99, 88, 15, ...image(), 77);
  assert.equal(decodeModdoAccelFeature(new DataView(buffer.buffer, 2, 26)).values.p0, 0.25);
  assert.equal(decodeModdoAccelFeature(buffer.subarray(2, 28)).values.p1, 5);
  assert.equal(decodeModdoAccelPayload(new DataView(buffer.buffer, 3, 25)).words.p3, 0x7fc01234);
  assert.throws(() => decodeModdoAccelFeature(new DataView(buffer.buffer)), /invalid report/);
});

for (const mode of [4, 7, 255]) {
  test(`accel: unknown mode ${mode} never coerces to Off`, () => {
    const raw = image(); raw[0] = mode;
    const result = decodeModdoAccelPayload(raw);
    assert.equal(result.curveId, mode); assert.equal(result.modeName, null);
    assert.equal(result.reservedLut, mode === 4); assert.deepEqual(result.raw, [...raw]);
    assert.throws(() => moddoAccelUiDefaults(mode), /reserved/);
  });
}

test('accel: raw float words retain NaN payloads, infinities, signed zero and subnormals', () => {
  const raw = image(), values = [0x7fc01234, 0x7f800000, 0xff800000, 0x80000000, 1, 0xffffffff];
  values.forEach((v, i) => word(raw, 1 + 4 * i, v));
  const result = decodeModdoAccelPayload(raw);
  assert.deepEqual(Object.values(result.words), values);
  assert.ok(Object.is(result.values.p3, -0)); assert.equal(result.values.sensitivity, 2 ** -149);
  assert.deepEqual(result.raw, [...raw]);
});

test('accel: float32 precision has explicit little-endian output and no hidden rounding claim', () => {
  assert.deepEqual(inspectModdoAccelFloat32(0.1).bytes, [205, 204, 204, 61]);
  assert.equal(inspectModdoAccelFloat32(0.1).exact, false);
  assert.equal(inspectModdoAccelFloat32(2 ** -149).exact, true);
  assert.equal(inspectModdoAccelFloat32(2 ** -150).wireValue, 0);
  assert.equal(inspectModdoAccelFloat32(2 ** -150).exact, false);
  assert.deepEqual(inspectModdoAccelFloat32(-0).bytes, [0, 0, 0, 128]);
  for (const bits of [0, 0x80000000, 1, 0x3dcccccd, 0x7f7fffff, 0xff7fffff]) {
    const b = new Uint8Array(4); word(b, 0, bits);
    const value = new DataView(b.buffer).getFloat32(0, true);
    assert.deepEqual(inspectModdoAccelFloat32(value).bytes, [...b]);
    assert.equal(inspectModdoAccelFloat32(value).exact, true);
  }
});

for (const value of [NaN, Infinity, -Infinity, Number.MAX_VALUE]) {
  test(`accel: unsafe float input ${String(value)} is rejected`, () => assert.throws(() => inspectModdoAccelFloat32(value)));
}

test('accel: damping zero sentinel, endpoints and fractional UI input are distinct from GET', () => {
  assert.equal(inspectModdoAccelDamping(0).wireValue, 0);
  assert.equal(inspectModdoAccelDamping(100).wireValue, Math.fround(0.05));
  assert.equal(inspectModdoAccelDamping(50).wireValue, Math.fround(0.525));
  assert.equal(inspectModdoAccelDamping(12.5).wireValue, Math.fround(1 - 0.95 * 0.125));
  assert.deepEqual(displayModdoAccelDamping(0.5), { percent: 53, withinUiRange: true, roundTripExact: false, displayOnly: true });
  assert.equal(displayModdoAccelDamping(1).roundTripExact, false);
  assert.equal(displayModdoAccelDamping(0).roundTripExact, true);
  assert.equal(displayModdoAccelDamping(-0).roundTripExact, false);
  assert.equal(displayModdoAccelDamping(2).withinUiRange, false);
  for (const p of [-1, 101, NaN, Infinity, '50']) assert.throws(() => inspectModdoAccelDamping(p));
  for (const a of [-0.1, NaN, Infinity]) assert.throws(() => displayModdoAccelDamping(a));
});

test('accel: independent GET brackets report 15 with two complete identities and sends no SET', async () => {
  const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port), snapshot = await session.read();
  assert.deepEqual(port.events, [3, 15, 3].map(id => ({ kind: 'get', id })));
  assert.equal(snapshot.acceleration.words.p3, 0x7fc01234); assert.equal(snapshot.writable, false);
  assert.equal(snapshot.acceleration.firmwareCompatibility, 'unverified');
  assert.equal(session.status.registered, false); assert.equal(snapshot.persistence, 'unproven');
});

for (const name of ['missing-mouse', 'receiver-in-mouse-slot', 'foreign-mouse', 'foreign-receiver', 'sleeping']) {
  test(`accel: ${name} rejected before report 15`, async () => {
    const port = new ModdoAccelMemory(), b = port.reports.get(3);
    if (name === 'missing-mouse') b.fill(0, 4, 8);
    if (name === 'receiver-in-mouse-slot') b[14] = 2;
    if (name === 'foreign-mouse') b[15] = 0xc0;
    if (name === 'foreign-receiver') b[10] = 1;
    if (name === 'sleeping') b[22] |= 1;
    await assert.rejects(new ModdoAccelResearchSession(port).read(), /product|sleeping/);
    assert.deepEqual(port.events, [{ kind: 'get', id: 3 }]);
  });
}

for (const length of [0, 16, 22, 24]) {
  test(`accel: identity length ${length} cannot use the ordinary permissive parser`, async () => {
    const port = new ModdoAccelMemory(); port.reports.set(3, new Uint8Array(length));
    await assert.rejects(new ModdoAccelResearchSession(port).read(), /invalid report/);
    assert.equal(port.events.length, 1);
  });
}

test('accel: wrong identity report ID is rejected', async () => {
  const port = new ModdoAccelMemory(); port.mapResponse = (id, bytes) => { if (id === 3) bytes[0] = 15; return bytes; };
  await assert.rejects(new ModdoAccelResearchSession(port).read(), /invalid report/);
});

for (const version of [[0, 9, 0, 0], [1, 0, 0, 0], [2, 0, 0, 0], [255, 255, 255, 255]]) {
  test(`accel: firmware ${version.join('.')} is recorded without write permission`, async () => {
    const port = new ModdoAccelMemory(); port.reports.get(3).set(version, 4);
    const session = new ModdoAccelResearchSession(port), snapshot = await session.read();
    assert.deepEqual(snapshot.identity.mouseVersion, version);
    await assert.rejects(session.write(snapshot.revision, { p0: 0.2 }), /report 15 is read-only/);
    assert.equal(port.events.length, 3);
  });
}

test('accel: future receiver version is independently unverified', async () => {
  const port = new ModdoAccelMemory(); port.reports.get(3)[0] = 2;
  const session = new ModdoAccelResearchSession(port), snapshot = await session.read();
  assert.equal(snapshot.identity.rxVersion[0], 2);
  await assert.rejects(session.write(snapshot.revision, { curveId: 1 }), /read-only/);
});

test('accel: absent receiver is only a direct-USB candidate', async () => {
  const port = new ModdoAccelMemory(); port.reports.get(3).fill(0, 0, 4); port.connection.usage = 2;
  const snapshot = await new ModdoAccelResearchSession(port).read();
  assert.equal(snapshot.identity.connection, 'direct-usb-candidate'); assert.equal(snapshot.writable, false);
});

for (const change of [{ generation: '' }, { vendorId: 1 }, { usagePage: 0xff00 }, { usage: 3 }]) {
  test(`accel: endpoint filter ${JSON.stringify(change)} is rejected without I/O`, () => {
    const port = new ModdoAccelMemory(); Object.assign(port.connection, change);
    assert.throws(() => new ModdoAccelResearchSession(port), /endpoint/); assert.equal(port.events.length, 0);
  });
}

for (const value of [0, -1, NaN, Infinity, 2147483648]) {
  test(`accel: invalid deadline ${String(value)}`, () => {
    assert.throws(() => new ModdoAccelResearchSession(new ModdoAccelMemory(), { timeoutMs: value }), /deadline/);
    assert.throws(() => new ModdoAccelResearchSession(new ModdoAccelMemory(), { maxAgeMs: value }), /deadline/);
  });
}

test('accel: snapshot mutations cannot alter the saved raw image or connection binding', async () => {
  const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port), snapshot = await session.read();
  snapshot.acceleration.raw.fill(0); snapshot.acceleration.values.p0 = 4; snapshot.acceleration.words.p3 = 0;
  snapshot.identityRaw.fill(0); snapshot.identity.mouseVersion.fill(0); snapshot.connection.generation = 'mutated';
  const next = (await session.verifyUnchanged(snapshot.revision)).snapshot;
  assert.equal(next.acceleration.values.p0, 0.25); assert.equal(next.acceleration.words.p3, 0x7fc01234);
  assert.equal(next.connection.generation, 'fixture-connection-1');
  assert.notEqual(next.revision, snapshot.revision); assert.equal(port.events.length, 6);
});

test('accel: each of the 25 bytes participates in fresh image comparison', async () => {
  for (let offset = 0; offset < 25; offset++) {
    const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port), snapshot = await session.read();
    port.reports.get(15)[offset] ^= 1;
    await assert.rejects(session.verifyUnchanged(snapshot.revision), /stale acceleration/);
    assert.equal(port.events.length, 6); assert.ok(port.events.every(e => e.kind === 'get'));
  }
});

test('accel: board, build, pair ID and unknown identity bits participate in fresh comparison', async () => {
  for (const offset of [7, 12, 13, 18, 22]) {
    const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port), snapshot = await session.read();
    port.reports.get(3)[offset] ^= 2;
    await assert.rejects(session.verifyUnchanged(snapshot.revision), /stale acceleration/);
    assert.equal(port.events.length, 6);
  }
});

test('accel: identity changes during capture cannot publish a snapshot', async () => {
  const port = new ModdoAccelMemory(); let count = 0;
  port.onRead = id => { if (id === 3 && ++count === 2) port.reports.get(3)[7]++; };
  const session = new ModdoAccelResearchSession(port);
  await assert.rejects(session.read(), /identity changed/); assert.equal(session.status.published, 0);
});

test('accel: cross-instance revisions fail before an additional GET or SET', async () => {
  const first = new ModdoAccelResearchSession(new ModdoAccelMemory()), port = new ModdoAccelMemory();
  const second = new ModdoAccelResearchSession(port), a = await first.read(), b = await second.read();
  assert.notEqual(a.revision, b.revision);
  await assert.rejects(second.verifyUnchanged(a.revision), /instance-bound/);
  await second.read(); await assert.rejects(second.write(a.revision, {}), /instance-bound/);
  assert.equal(port.events.length, 6);
});

test('accel: revision refresh and expiration invalidate older authority', async () => {
  const session = new ModdoAccelResearchSession(new ModdoAccelMemory(), { maxAgeMs: 5 });
  const a = await session.read(); await session.read();
  await assert.rejects(session.verifyUnchanged(a.revision), /instance-bound/);
  const b = await session.read(); await delay(12);
  await assert.rejects(session.verifyUnchanged(b.revision), /instance-bound/);
});

test('accel: failed GET, ACK and request echoes never create defaults or success', async () => {
  for (const replacement of [Uint8Array.of(15), Uint8Array.of(0), image(), Uint8Array.of(15, ...image(), 0)]) {
    const port = new ModdoAccelMemory(); port.mapResponse = (id, b) => id === 15 ? replacement : b;
    const session = new ModdoAccelResearchSession(port);
    await assert.rejects(session.read(), /invalid report/); assert.equal(session.status.published, 0);
    assert.equal(port.events.length, 2);
  }
  const port = new ModdoAccelMemory(); port.onRead = id => { if (id === 15) throw new Error('GET unavailable'); };
  await assert.rejects(new ModdoAccelResearchSession(port).read(), /GET unavailable/);
});

test('accel: all mutation requests remain denied after valid identity and full GET', async () => {
  const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port);
  for (const patch of [{ sensitivity: 2 }, { curveId: 0 }, { smoothingAlpha: 0 }, { p0: NaN }, { reset: true }, {}]) {
    const snapshot = await session.read(), before = port.events.length;
    await assert.rejects(session.write(snapshot.revision, patch), /report 15 is read-only/);
    assert.equal(port.events.length, before);
  }
  assert.ok(port.events.every(e => e.kind === 'get'));
});

test('accel: concurrent read, revalidation and write are mutually exclusive', async () => {
  const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port), snapshot = await session.read();
  port.onRead = () => delay(2); const pending = session.verifyUnchanged(snapshot.revision);
  await assert.rejects(session.read(), /already in progress/);
  await assert.rejects(session.verifyUnchanged(snapshot.revision), /already in progress/);
  await assert.rejects(session.write(snapshot.revision, {}), /already in progress/);
  await pending; assert.equal(session.status.busy, false);
});

for (const stalledCall of [1, 2, 3]) {
  test(`accel: timeout at GET ${stalledCall} closes and isolates its late result`, async () => {
    const port = new ModdoAccelMemory(); let release;
    port.onRead = () => port.events.length === stalledCall ? new Promise(resolve => { release = resolve; }) : undefined;
    const session = new ModdoAccelResearchSession(port, { timeoutMs: 15 });
    await assert.rejects(session.read(), /timeout/); const count = port.events.length;
    release(); await delay(3);
    await assert.rejects(session.read(), /session closed/);
    assert.equal(session.status.published, 0); assert.equal(session.status.busy, false);
    assert.equal(port.events.length, count);
  });
}

test('accel: synchronous close prevents even the queued first transport call', async () => {
  const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port), pending = session.read();
  session.close(); await assert.rejects(pending, /session closed/);
  await delay(1); assert.equal(port.events.length, 0);
});

test('accel: close aborts an in-flight read without republishing the late result', async () => {
  const port = new ModdoAccelMemory(); let release;
  port.onRead = () => new Promise(resolve => { release = resolve; });
  const session = new ModdoAccelResearchSession(port), pending = session.read();
  await delay(1); session.close(); await assert.rejects(pending, /session closed/);
  release(); await delay(2); assert.equal(port.events.length, 1); assert.equal(session.status.published, 0);
});

test('accel: connection generation invalidates existing revisions and cannot be reopened', async () => {
  const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port), snapshot = await session.read();
  port.connection.generation = 'fixture-connection-2';
  await assert.rejects(session.verifyUnchanged(snapshot.revision), /generation/);
  port.connection.generation = 'fixture-connection-1';
  await assert.rejects(session.read(), /closed/); assert.equal(port.events.length, 3);
});

test('accel: generation change during pending GET prevents publication and follow-up I/O', async () => {
  const port = new ModdoAccelMemory(); let release;
  port.onRead = () => new Promise(resolve => { release = resolve; });
  const session = new ModdoAccelResearchSession(port), pending = session.read();
  await delay(1); port.connection.generation = 'new'; release();
  await assert.rejects(pending, /closed|generation/);
  assert.equal(session.status.closed, true); assert.equal(session.status.published, 0); assert.equal(port.events.length, 1);
});

test('accel: endpoint change and reasonless rejection cannot masquerade as data', async () => {
  const port = new ModdoAccelMemory(), session = new ModdoAccelResearchSession(port);
  port.connection.usage = 2;
  await assert.rejects(session.read(), /endpoint changed/); assert.equal(port.events.length, 0);
  const other = new ModdoAccelMemory(); other.onRead = () => Promise.reject();
  await assert.rejects(new ModdoAccelResearchSession(other).read(), /rejected without reason/);
});

test('accel: a transport cannot be shared by two acceleration instances or reused after close', async () => {
  const port = new ModdoAccelMemory(), first = new ModdoAccelResearchSession(port);
  assert.throws(() => new ModdoAccelResearchSession(port), /already-bound/);
  const snapshot = await first.read(); first.close();
  assert.throws(() => new ModdoAccelResearchSession(port), /already-bound/);
  const replacement = new ModdoAccelResearchSession(new ModdoAccelMemory()); await replacement.read();
  await assert.rejects(replacement.verifyUnchanged(snapshot.revision), /instance-bound/);
});

test('accel: a timed-out transport stays quarantined after its late result', async () => {
  const port = new ModdoAccelMemory(); let release;
  port.onRead = () => new Promise(resolve => { release = resolve; });
  const first = new ModdoAccelResearchSession(port, { timeoutMs: 15 });
  await assert.rejects(first.read(), /timeout/);
  assert.throws(() => new ModdoAccelResearchSession(port), /already-bound/);
  release(); await delay(2);
  assert.throws(() => new ModdoAccelResearchSession(port), /already-bound/);
  assert.equal(port.events.length, 1);
});

test('accel: rejected constructor options do not claim a valid transport', async () => {
  const port = new ModdoAccelMemory();
  assert.throws(() => new ModdoAccelResearchSession(port, { timeoutMs: 0 }), /deadline/);
  assert.equal((await new ModdoAccelResearchSession(port).read()).writable, false);
});

test('accel curves: UI specs are isolated, and slider steps do not invent wire quantization', () => {
  const specs = moddoAccelUiSpecs(1); specs[0].min = 100;
  assert.equal(moddoAccelUiSpecs(1)[0].min, 0);
  near(preview(1, { p0: 0.3333, p1: 0 }, 3), 1.9999);
  assert.equal(decodeModdoAccelPayload(Uint8Array.of(3, ...image().slice(1))).modeName, 'Inverse (wire CLASSIC)');
});

test('accel curves: Off ignores inactive values and retains independent sensitivity', () => {
  const result = previewModdoAccelCurve({ curveId: 0, p0: NaN, p1: Infinity, p2: -Infinity, p3: NaN, sensitivity: 2 }, 10);
  assert.equal(result.multiplier, 1); assert.equal(result.effectiveMultiplier, 2);
  assert.equal(result.hardwareBehaviorVerified, false); assert.equal(result.dampingApplied, false);
});

test('accel curves: linear offset and cap, natural decay, inverse exponent', () => {
  for (const [v, m] of [[0, 1], [5, 1], [9, 2], [17, 4], [200, 4]]) near(preview(1, { p0: 0.25, p1: 5, p2: 4 }, v), m);
  near(preview(2, { p0: 0.05, p1: 5, p2: 3 }, 25), 3 - 2 / Math.E);
  near(preview(2, { p0: 0.05, p1: 5, p2: 3 }, 5), 1);
  near(preview(3, { p0: 0.05, p1: 2, p2: 5, p3: 4 }, 25), 2);
  near(preview(3, { p0: 0.05, p1: 2, p2: 5, p3: 4 }, 45), 4);
});

test('accel curves: Boost hard step is integrated gain, with finite zero-speed behavior', () => {
  for (const [v, m] of [[0, 1], [5, 1], [10, 1.25], [100, 1.475]]) near(preview(5, { p0: 0, p1: 5, p2: 1.5 }, v), m);
  near(preview(5, { p0: 1, p1: 0, p2: 1 }, 200), 1);
});

test('accel curves: Exponential handles floor, ceiling, uncapped and sub-unit results', () => {
  near(preview(6, { p0: 0.5, p1: 0, p2: 0 }, 0), 0.001);
  near(preview(6, { p0: 0.5, p1: 0, p2: 0 }, 0.25), 0.5);
  near(preview(6, { p0: 0.5, p1: 2, p2: 1 }, 0), 1);
  near(preview(6, { p0: 0.5, p1: 2, p2: 1 }, 0.25), 1);
  near(preview(6, { p0: 0.5, p1: 2, p2: 1 }, 1), 31 / 27);
  near(preview(6, { p0: 0.5, p1: 2, p2: 1 }, 4), 47 / 27);
  near(preview(6, { p0: 0.5, p1: 0, p2: 1 }, 4), 2 + 1 / 27);
  near(preview(6, { p0: 0.5, p1: 2, p2: 0 }, 0), 1);
  near(preview(6, { p0: 0.5, p1: 2, p2: 4 }, 1), 4);
});

test('accel curves: sigmoid Boost and clamped Exponential agree with independent numerical integrals', () => {
  const meanGain = (fn, speed) => {
    let sum = 0; const count = 24000;
    for (let i = 0; i < count; i++) sum += fn(speed * (i + 0.5) / count);
    return sum / count;
  };
  for (const speed of [0.1, 1, 5, 10, 50]) {
    const band = 0.7 * 0.3 * 6;
    const boost = meanGain(u => 1 + 2 / (1 + Math.exp(-(u - 5) / band)), speed);
    near(preview(5, { p0: 0.7, p1: 5, p2: 3 }, speed), boost, 2e-7);
    const exponential = meanGain(u => Math.min(2, Math.max(1, 1.5 * Math.sqrt(u))), speed);
    near(preview(6, { p0: 0.5, p1: 2, p2: 1 }, speed), exponential, 2e-7);
  }
});

for (const mode of [0, 1, 2, 3, 5, 6]) {
  test(`accel curves: mode ${mode} UI boundary vectors stay finite`, () => {
    for (const bound of ['min', 'max']) {
      const state = moddoAccelUiDefaults(mode);
      for (const p of moddoAccelUiSpecs(mode)) state[p.key] = p[bound];
      state.sensitivity = bound === 'min' ? 0.1 : 5;
      for (const speed of [0, 1e-6, 0.001, 0.1, 1, 50, 200]) {
        const result = previewModdoAccelCurve(state, speed);
        assert.ok(Number.isFinite(result.effectiveMultiplier));
        if (mode !== 6) assert.ok(result.multiplier >= 1);
      }
    }
    for (const p of moddoAccelUiSpecs(mode)) {
      for (const value of [NaN, Infinity, -Infinity, p.min - 0.001, p.max + 0.001]) {
        const state = moddoAccelUiDefaults(mode); state[p.key] = value;
        assert.throws(() => previewModdoAccelCurve(state, 1), /preview range/);
      }
    }
  });
}

test('accel curves: unknown modes, invalid speed and invalid sensitivity are explicit errors', () => {
  for (const curveId of [4, 255, NaN]) assert.throws(() => previewModdoAccelCurve({ ...moddoAccelUiDefaults(0), curveId }, 1), /reserved/);
  for (const speed of [-1, 201, NaN, Infinity]) assert.throws(() => previewModdoAccelCurve(moddoAccelUiDefaults(0), speed), /preview range/);
  for (const sensitivity of [0, 5.1, NaN, Infinity]) assert.throws(() => previewModdoAccelCurve({ ...moddoAccelUiDefaults(0), sensitivity }, 1), /preview range/);
});
