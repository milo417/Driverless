import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc16, encodePacket, parsePacket, parseResponse } from '../lib/protocols/bequiet-r01-packet.ts';
import { assertExperimentalDpi, encodePollingRate, parseDpiConfig, parseMouseSettings, parsePollingRate, patchDpiConfig, patchMouseSettings } from '../lib/protocols/bequiet-r01-mouse-codec.ts';
import { encodeMouseBinding, parseBindingRecord, parseBindingsPrefix } from '../lib/protocols/bequiet-r01-bindings-codec.ts';
import { fromHex, hex, referenceCrc, referenceFrame, repairCrc } from './helpers/bequiet-r01-reference.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/bequiet-r01-vectors.json', import.meta.url), 'utf8'));
const p = fixture.payloads;

for (const vector of fixture.packetCases) {
  test(`independent source-derived packet: ${vector.name}`, () => {
    assert.equal(hex(encodePacket(vector, fromHex(vector.payload))), vector.hex);
    const packet = parsePacket(fromHex(vector.hex));
    assert.equal(hex(packet.payload), vector.payload);
    for (const key of ['sessionId', 'requestId', 'feature', 'command']) assert.equal(packet[key], vector[key]);
    assert.equal(packet.statusName, 'SUCCESS');
  });
}

test('CRC agrees with an independent MSB-first derivation', () => {
  assert.equal(crc16(Buffer.from('123456789')), 0x4b37);
  assert.equal(referenceCrc(Buffer.from('123456789')), 0x4b37);
  for (let length = 0; length <= 62; length++) {
    const data = Uint8Array.from({ length }, (_, i) => (i * 31 + length * 7) & 255);
    assert.equal(crc16(data), referenceCrc(data));
  }
});

test('every single-bit frame corruption is rejected', () => {
  const original = fromHex(fixture.frames.dpiBefore2);
  for (let bit = 0; bit < 512; bit++) {
    const copy = original.slice(); copy[bit >>> 3] ^= 1 << (bit & 7);
    assert.throws(() => parsePacket(copy), { code: 'crc' });
  }
});

test('packet sizes and payload capacity are bounded', () => {
  for (const size of [0, 63, 65, 256]) assert.throws(() => parsePacket(new Uint8Array(size)), { code: 'length' });
  assert.throws(() => parsePacket(Array(64).fill(0)), { code: 'length' });
  const address = { sessionId: 7, requestId: 2, feature: 8, command: 3 };
  assert.equal(parsePacket(encodePacket(address, new Uint8Array(55))).payload.length, 55);
  assert.throws(() => encodePacket(address, new Uint8Array(56)), { code: 'length' });
  for (const requestId of [-1, 256, NaN, 1.5]) assert.throws(() => encodePacket({ ...address, requestId }), { code: 'range' });
});

test('declared lengths and fragmentation fail independently of CRC', () => {
  for (const length of [0, 5, 62, 255]) {
    const raw = fromHex(fixture.frames.getDpi2); raw[0] = length;
    assert.throws(() => parsePacket(repairCrc(raw)), { code: 'length' });
  }
  for (const sequence of [1, 127, 128, 129]) {
    const raw = fromHex(fixture.frames.getDpi2); raw[1] = sequence;
    assert.throws(() => parsePacket(repairCrc(raw)), { code: 'fragment' });
  }
});

test('unknown padding and Buffer views are copied without aliasing', () => {
  const raw = fromHex(fixture.frames.getDpi2); raw[27] = 0xa7;
  const backing = Buffer.alloc(90); backing.set(repairCrc(raw), 9);
  const packet = parsePacket(backing.subarray(9, 73));
  assert.equal(packet.padding[20], 0xa7);
  backing.fill(0);
  assert.equal(packet.raw[27], 0xa7);
  packet.padding.fill(0);
  assert.equal(packet.raw[27], 0xa7);
});

test('response matching requires all four address fields and a nonzero request id', () => {
  const expected = { sessionId: 7, requestId: 2, feature: 8, command: 3 };
  for (const key of Object.keys(expected)) {
    assert.throws(() => parseResponse(referenceFrame({ ...expected, [key]: expected[key] + 1 }), expected), { code: 'correlation' });
  }
  assert.throws(() => parseResponse(referenceFrame({ ...expected, requestId: 0 }), expected), { code: 'correlation' });
});

test('all documented errors and unknown errors retain their status', () => {
  const expected = { sessionId: 7, requestId: 2, feature: 8, command: 3 };
  for (const status of [...Array.from({ length: 13 }, (_, i) => i + 1), 254]) {
    const frame = referenceFrame({ ...expected, status });
    assert.equal(parsePacket(frame).status, status);
    assert.throws(() => parseResponse(frame, expected), error => error.code === 'status' && error.status === status);
  }
});

test('DPI default literal resolves values, flags and active stage', () => {
  const config = parseDpiConfig(fromHex(p.dpiDefault));
  assert.deepEqual(config.stages.map(s => s.value), [400, 800, 1200, 2000, 30000]);
  assert.deepEqual(config.activeIndices, [1]);
  assert.ok(config.stages.every(s => s.enabled));
  assert.equal(hex(patchDpiConfig(config.raw, { stage: { index: 1, value: 1600 } })), p.dpi1600);
});

test('DPI notification has a separate opaque prefix', () => {
  const notification = fromHex(`a6${p.dpiDefault}dead`);
  const config = parseDpiConfig(notification, true);
  assert.equal(config.notificationPrefix, 0xa6);
  assert.equal(config.stages[1].value, 800);
  assert.equal(hex(config.tail), 'dead');
});

test('DPI truncation and zero-stage writes fail without fabricated active defaults', () => {
  for (let size = 0; size < 16; size++) assert.throws(() => parseDpiConfig(fromHex(p.dpiDefault).slice(0, size)), { code: 'length' });
  const empty = parseDpiConfig(fromHex('00'));
  assert.deepEqual(empty.activeIndices, []);
  assert.throws(() => patchDpiConfig(empty.raw, {}), { code: 'state' });
  const raw = fromHex(p.dpiDefault); raw[6] &= ~2;
  assert.deepEqual(parseDpiConfig(raw).activeIndices, []);
  assert.throws(() => patchDpiConfig(raw, {}), { code: 'state' });
  raw[3] |= 2; raw[6] |= 2;
  assert.deepEqual(parseDpiConfig(raw).activeIndices, [0, 1]);
  assert.throws(() => assertExperimentalDpi(raw));
});

test('DPI edits preserve reserved flags, trailing bytes and the input', () => {
  const source = Buffer.from(`${p.dpiDefault}cafe`, 'hex'); source[6] |= 0xc0;
  const copy = Buffer.from(source);
  const changed = patchDpiConfig(source, { stage: { index: 1, value: 1600 }, activeIndex: 0 });
  assert.deepEqual(source, copy);
  assert.equal(changed[6], 0xc1);
  assert.equal(changed[3], 3);
  assert.equal(hex(changed.slice(-2)), 'cafe');
  assert.throws(() => assertExperimentalDpi(changed), { code: 'unsupported-layout' });
});

test('DPI edits reject invalid bounds, step, index and enum values', () => {
  const raw = fromHex(p.dpiDefault);
  for (const value of [0, 99, 125, 30050, 32000, NaN, Infinity, 100.5, '800']) {
    assert.throws(() => patchDpiConfig(raw, { stage: { index: 1, value } }));
  }
  for (const value of [100, 30000]) assert.equal(parseDpiConfig(patchDpiConfig(raw, { stage: { index: 1, value } })).stages[1].value, value);
  for (const index of [-1, 5, 1.5]) assert.throws(() => patchDpiConfig(raw, { stage: { index, value: 800 } }));
  assert.throws(() => patchDpiConfig(raw, { stage: { index: 1, enabled: 1 } }), { code: 'enum' });
  assert.throws(() => patchDpiConfig(raw, { stage: { index: 1, enabled: false } }), { code: 'state' });
  assert.throws(() => patchDpiConfig(raw, { unsafe: true }), { code: 'patch' });
  assert.throws(() => patchDpiConfig(raw, { stage: { index: 1, flags: 0 } }), { code: 'patch' });
});

test('mouse settings use the independently specified nine-byte layout', () => {
  const state = parseMouseSettings(fromHex(p.settings));
  assert.equal(state.sensitivity, 10); assert.equal(state.flags, 0xa5);
  assert.equal(state.liftOffDistance, 1); assert.equal(state.clickSpeed, 9); assert.equal(state.responseTime, 2);
  assert.equal(state.softSleepSeconds, 60); assert.equal(state.deepSleepSeconds, 300);
  assert.equal(state.unknownFlags, 0xa0); assert.equal(state.motionSync, true); assert.equal(state.rippleControl, false);
  assert.equal(hex(patchMouseSettings(state.raw, { rippleControl: true })), p.settingsRipple);
});

test('mouse patches preserve unknown fields and raw Buffer inputs', () => {
  const raw = Buffer.from(`${p.settings}cafe`, 'hex'); const copy = Buffer.from(raw);
  const updated = patchMouseSettings(raw, { responseTime: 12, softSleepSeconds: 300, deepSleepSeconds: 600 });
  assert.deepEqual(raw, copy); assert.equal(updated[3], 9); assert.equal(updated[1], 0xa5);
  assert.equal(hex(updated.slice(-2)), 'cafe');
  assert.equal(parseMouseSettings(updated).softSleepSeconds, 300);
  assert.equal(parseMouseSettings(updated).deepSleepSeconds, 600);
});

test('mouse settings reject short data, enum mistakes and invalid sleep order', () => {
  const raw = fromHex(p.settings);
  for (let size = 0; size < 9; size++) assert.throws(() => parseMouseSettings(raw.slice(0, size)), { code: 'length' });
  for (const patch of [{ liftOffDistance: 3 }, { responseTime: 13 }, { motionSync: 'true' }, { softSleepSeconds: 0 },
    { deepSleepSeconds: 100 }, { sensitivity: 256 }, { clickSpeed: -1 }, { softSleepSeconds: 300 }, { flags: 0 }]) {
    assert.throws(() => patchMouseSettings(raw, patch));
  }
  assert.throws(() => patchMouseSettings(raw, null));
  assert.throws(() => patchMouseSettings(raw, []));
});

test('polling encodes actual Hz with a little-endian u16', () => {
  const examples = [[125, '7d00'], [250, 'fa00'], [500, 'f401'], [1000, 'e803'], [2000, 'd007'], [4000, 'a00f'], [8000, '401f']];
  for (const [hz, expected] of examples) {
    assert.equal(hex(encodePollingRate(hz)), expected);
    assert.equal(parsePollingRate(fromHex(expected)).hz, hz);
  }
  assert.equal(parsePollingRate(fromHex('3412dead')).known, false);
  assert.equal(hex(parsePollingRate(fromHex('3412dead')).tail), 'dead');
  for (const hz of [0, 1, 126, 16000, 1000.5, '1000', NaN]) assert.throws(() => encodePollingRate(hz), { code: 'enum' });
  assert.throws(() => parsePollingRate(fromHex('e8')), { code: 'length' });
});

test('seven default mouse bindings have independently derived action bytes', () => {
  const result = parseBindingsPrefix(fromHex(p.defaultBindings));
  assert.equal(result.total, 7); assert.equal(result.stopReason, 'complete');
  assert.equal(result.records.length, 7); assert.equal(result.opaqueRemainder.length, 0);
  assert.deepEqual(result.records.slice(0, 5).map(r => r.button), [1, 2, 3, 5, 4]);
  assert.deepEqual(result.records.slice(5).map(r => r.direction), [1, 2]);
  assert.equal(hex(encodeMouseBinding({ kind: 'button', key: 3, layer: 0, button: 5, mode: 'held' })), '030003014400');
  assert.equal(hex(encodeMouseBinding({ kind: 'scroll', key: 6, layer: 0, direction: 1 })), '0600030200');
  assert.equal(hex(encodeMouseBinding({ kind: 'button', key: 1, layer: 128, button: 2, mode: 'double' })), '018003018100');
});

test('binding parser preserves opaque types, flags and conflicting modes', () => {
  const raw = fromHex('00000301e205');
  const parsed = parseBindingRecord(raw);
  assert.equal(parsed.unknownFlags, 0x20); assert.ok(parsed.issues.includes('conflicting-mode-bits'));
  assert.equal(hex(parsed.raw), hex(raw));
  const opaque = parseBindingsPrefix(fromHex('02000000030140000400ef99aabb'));
  assert.equal(opaque.records.length, 1); assert.equal(opaque.stopReason, 'unknown-record');
  assert.equal(hex(opaque.opaqueRemainder), '0400ef99aabb');
});

test('binding count ambiguity is retained without guessing endian semantics', () => {
  const parsed = parseBindingsPrefix(fromHex('0001000003014000'));
  assert.equal(parsed.total, null); assert.equal(parsed.stopReason, 'ambiguous-count');
  assert.equal(hex(parsed.countBytes), '0001'); assert.equal(parsed.records.length, 0);
  assert.equal(hex(parsed.opaqueRemainder), '000003014000');
  assert.equal(parseBindingsPrefix(fromHex('0200000003014000')).stopReason, 'page-end');
});

test('binding truncations and write enums fail closed', () => {
  for (const data of ['00', '010000', '0100000003', '01000000030140']) assert.throws(() => parseBindingsPrefix(fromHex(data)), { code: 'length' });
  const binding = { kind: 'button', key: 0, layer: 0, button: 1, mode: 'held' };
  for (const patch of [{ key: 8 }, { layer: 1 }, { button: 0 }, { mode: 'invalid' }, { autoFire: 1 }, { mode: 'auto', autoFire: 0 }]) {
    assert.throws(() => encodeMouseBinding({ ...binding, ...patch }));
  }
  assert.equal(hex(encodeMouseBinding({ ...binding, mode: 'auto', autoFire: 20 })), '000003010014');
});
