import test from 'node:test';
import assert from 'node:assert/strict';
import { AjazzXcSyntheticSession, xcReadPacket, decodeXcBlocks, planXcChange, validateXcBinding } from '../lib/protocols/ajazz-xcgaming-experimental.ts';
import { yjxConfigurationRead, observeYjxConfiguration, yjxWriteAdmission } from '../lib/protocols/ajazz-yjx-observation.ts';
import { xcBinding, xcBlocks, xcCommands, yjxBytes } from './fixtures/ajazz-xcgaming-r01.mjs';
import { AjazzMemoryPeer } from './helpers/ajazz-synthetic-peer.mjs';
import { transactionCases } from './helpers/ajazz-redragon-state-cases.mjs';

transactionCases({
  name: 'AJAZZ XC3950 synthetic', peer: () => new AjazzMemoryPeer(),
  session: (p, timeout) => new AjazzXcSyntheticSession(p, xcBinding(), timeout), readCount: 9,
  value: s => s.blocks.rate[4], change: (code = 4) => ({ kind: 'rate', code }),
  mutateChange: c => { c.code = 8; }, mutateSnapshot: s => { s.blocks.rate[4] = 99; },
  mutateReserved: p => { p.blocks.sleep[20] ^= 0x55; }, mutateIdentity: p => { p.blocks.identity[8] ^= 1; },
});
test('AJAZZ exact read commands and narrow SET golden bytes', () => {
  for (const [block, command] of Object.entries(xcCommands)) {
    const expected = new Uint8Array(32); expected[0] = command;
    assert.deepEqual(xcReadPacket(block), expected);
  }
  const s = decodeXcBlocks(xcBlocks());
  const rate = new Uint8Array(32); rate.set([2, 0, 1, 1, 8]); rate[31] = 8;
  assert.deepEqual(planXcChange(s, { kind: 'rate', code: 8 }).data, rate);
  const sleep = new Uint8Array(32); sleep.set([7, 0, 1, 4, 10, 1, 0, 4]); sleep[31] = 15;
  assert.deepEqual(planXcChange(s, { kind: 'sleep', patch: { buttonResponseRaw: 4 } }).data, sleep);
});
test('AJAZZ sleep patch preserves all other bytes and freezes nested input', async () => {
  const peer = new AjazzMemoryPeer(); const session = new AjazzXcSyntheticSession(peer, xcBinding());
  const first = await session.read(); const patch = { kind: 'sleep', patch: { buttonResponseRaw: 4 } };
  peer.before = () => { patch.patch.buttonResponseRaw = 99; };
  const result = await session.write(patch, first.revision);
  const expected = structuredClone(first.blocks); expected.sleep[7] = 4;
  assert.deepEqual(result.snapshot.blocks, expected);
});
test('AJAZZ both device IDs and source USB/receiver pairs remain explicit', async () => {
  for (const id of ['P630', 'P179']) for (const connection of ['usb', '2.4ghz']) {
    const peer = new AjazzMemoryPeer(id); const session = new AjazzXcSyntheticSession(peer, xcBinding(id, connection));
    assert.equal((await session.read()).deviceId, id);
  }
  for (const binding of [{ ...xcBinding(), connection: 'bluetooth' }, { ...xcBinding(), vendorId: 1 }, { ...xcBinding(), deviceId: 'AJ159' }]) {
    assert.throws(() => validateXcBinding(binding));
  }
});
test('AJAZZ wrong source device ID does not publish configuration', async () => {
  const session = new AjazzXcSyntheticSession(new AjazzMemoryPeer('P179'), xcBinding());
  await assert.rejects(session.read(), /wrong-model/); assert.equal(session.snapshot, null);
});
test('AJAZZ malformed rate and DPI reads never receive fallback defaults', () => {
  const rate = xcBlocks(); rate.rate[4] = 0;
  assert.throws(() => decodeXcBlocks(rate), /invalid-rate-read/);
  const dpi = xcBlocks(); dpi.dpi[4] = 0xff;
  assert.throws(() => decodeXcBlocks(dpi), /invalid-dpi-read/);
  const short = xcBlocks(); short.keys = new Uint8Array(31);
  assert.throws(() => decodeXcBlocks(short), /incomplete-block/);
});
test('AJAZZ unsupported bulk and invalid raw-byte writes remain unavailable', () => {
  const s = decodeXcBlocks(xcBlocks());
  for (const change of [{ kind: 'dpi' }, { kind: 'sleep', patch: {} }, { kind: 'sleep', patch: { reset: 1 } },
    { kind: 'sleep', patch: { sleepRaw: -1 } }, { kind: 'sleep', patch: { sleepRaw: 256 } },
    { kind: 'sleep', patch: { sleepRaw: NaN } }, { kind: 'sleep', patch: { sleepRaw: 1.2 } }]) assert.throws(() => planXcChange(s, change));
});
test('YJX layouts keep request variant and wake nibble differences', () => {
  assert.deepEqual([...yjxConfigurationRead('l0a91-carbon').data.slice(0, 8)], [85, 14, 165, 11, 48, 1, 1, 1]);
  assert.deepEqual([...yjxConfigurationRead('aj139-v2-mc').data.slice(0, 8)], [85, 14, 165, 11, 47, 1, 1, 0]);
  const raw = yjxBytes(); const carbon = observeYjxConfiguration('l0a91-carbon', raw);
  const mc = observeYjxConfiguration('aj139-v2-mc', raw);
  assert.equal(carbon.wakeRaw, 11); assert.equal(carbon.moveLightRaw, 10);
  assert.equal(mc.wakeRaw, 171); assert.equal(mc.moveLightRaw, null);
  assert.deepEqual(mc.dpi, [400, 800, 1200, 1600, 2000, 2400]);
  raw[20] ^= 1; assert.notEqual(raw[20], mc.raw[20]);
  assert.equal(yjxWriteAdmission().admitted, false);
});
test('YJX rejects fallback patterns, incomplete input and unknown layouts', () => {
  for (const value of [0, 255]) { const raw = yjxBytes(); raw.fill(value, 13, 16);
    assert.throws(() => observeYjxConfiguration('aj139-v2-mc', raw), /uninitialized/); }
  assert.throws(() => observeYjxConfiguration('aj139-v2-mc', new Uint8Array(63)), /incomplete/);
  assert.throws(() => yjxConfigurationRead('unbound'), /unknown/);
});
test('AJAZZ synthetic session rejects a physical-transport label', () => {
  const peer = new AjazzMemoryPeer(); peer.kind = 'physical';
  assert.throws(() => new AjazzXcSyntheticSession(peer, xcBinding()), /synthetic-only/);
  assert.throws(() => new AjazzXcSyntheticSession(new AjazzMemoryPeer(), xcBinding(), 0), /invalid-timeout/);
});
