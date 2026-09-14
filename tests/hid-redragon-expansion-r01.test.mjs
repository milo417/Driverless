import test from 'node:test';
import assert from 'node:assert/strict';
import { RedragonHubxSyntheticSession, hubxReadPacket, decodeHubxSensor, planHubxSensor } from '../lib/protocols/redragon-hubx-sensor-experimental.ts';
import { hubxBlocks, hubxSensorReply } from './fixtures/redragon-hubx-r01.mjs';
import { RedragonMemoryPeer } from './helpers/redragon-synthetic-peer.mjs';
import { transactionCases } from './helpers/ajazz-redragon-state-cases.mjs';

transactionCases({
  name: 'Redragon unbound HUBX synthetic', peer: () => new RedragonMemoryPeer(),
  session: (p, timeout) => new RedragonHubxSyntheticSession(p, timeout), readCount: 3,
  value: s => s.sensor[1], change: (rateCode = 4) => ({ rateCode }),
  mutateChange: c => { c.rateCode = 5; }, mutateSnapshot: s => { s.sensor[1] = 99; },
  mutateReserved: p => { p.sensor[25] ^= 0x55; }, mutateIdentity: p => { p.identity[9] ^= 1; },
});
test('HUBX GET golden headers and 55-byte SET checksum', () => {
  const identity = new Uint8Array(63); identity.set([2, 1, 0, 1]); assert.deepEqual(hubxReadPacket('identity'), identity);
  const read = new Uint8Array(63); read.set([34, 33, 0, 1]); assert.deepEqual(hubxReadPacket('sensor'), read);
  const body = new Uint8Array(55); const plan = planHubxSensor(body, { rateCode: 4 });
  const expected = new Uint8Array(63); expected.set([94, 34, 0, 1, 0, 55, 0, 0, 4]);
  assert.deepEqual(plan.packet, expected);
});
test('HUBX changes only confirmed masks and retains every unknown byte', async () => {
  const peer = new RedragonMemoryPeer(); const session = new RedragonHubxSyntheticSession(peer);
  const first = await session.read();
  const result = await session.write({ motionSync: true, rippleControl: true, angleSnapping: true, highSpeed: true, lod: 2 }, first.revision);
  const expected = first.sensor.slice(); expected[3] = 2; expected[4] = 0xff;
  assert.deepEqual(result.snapshot.sensor, expected);
  assert.equal(result.snapshot.sensor[4] & 0x80, 0x80);
  assert.deepEqual(result.snapshot.sensor.slice(5), first.sensor.slice(5));
});
test('HUBX clear-mask patch preserves other known and unknown flags', () => {
  const { sensor } = hubxBlocks(); sensor[4] = 0xff;
  const plan = planHubxSensor(sensor, { motionSync: false });
  assert.equal(plan.expected[4], 0xdf); assert.equal(sensor[4], 0xff);
});
test('HUBX malformed packets and unsupported firmware/reset fields fail closed', () => {
  const { sensor } = hubxBlocks();
  for (const patch of [{}, { firmware: 1 }, { reset: true }, { rateCode: 6 }, { lod: 0 }, { motionSync: 1 }, { rateCode: undefined }]) {
    assert.throws(() => planHubxSensor(sensor, patch));
  }
  assert.throws(() => planHubxSensor(new Uint8Array(54), { rateCode: 1 }), /incomplete/);
  assert.throws(() => decodeHubxSensor(new Uint8Array(62)), /incomplete/);
  const packet = hubxSensorReply(sensor); const decoded = decodeHubxSensor(packet); packet[7] ^= 1;
  assert.deepEqual(decoded, sensor);
});
test('HUBX synthetic session rejects a physical-transport label', () => {
  const peer = new RedragonMemoryPeer(); peer.kind = 'physical';
  assert.throws(() => new RedragonHubxSyntheticSession(peer), /synthetic-only/);
  assert.throws(() => new RedragonHubxSyntheticSession(new RedragonMemoryPeer(), 0), /invalid-timeout/);
});
