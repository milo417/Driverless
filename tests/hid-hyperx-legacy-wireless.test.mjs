import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildLegacyWirelessQuery,
  buildLegacyWirelessStageColor,
  buildLegacyWirelessSaveDpi,
  buildLegacyWirelessStageRegisterCandidate,
  buildLegacyWirelessStageSelectionCandidate,
  buildLegacyWirelessStageCountCandidate,
  buildLegacyWirelessLodCandidate,
  buildLegacyWirelessPollingCandidate,
  decodeLegacyWirelessProfile,
  decodeLegacyWirelessFirmware,
  patchLegacyWirelessStageColor,
} from '../lib/protocols/hyperx-legacy-wireless-codec.ts';
import {
  HyperxLegacyWirelessExperiment,
  HyperxUnverifiedWriteError,
} from '../lib/protocols/hyperx-legacy-wireless-experiment.ts';
import { bytes, fixture, full, HyperxLabFixturePort } from './helpers/hyperx-legacy-lab-port.mjs';

const setup = () => {
  const port = new HyperxLabFixturePort();
  return { port, client: new HyperxLegacyWirelessExperiment(port) };
};
const unverified = (error) => error instanceof HyperxUnverifiedWriteError && error.writesMayHaveOccurred === true;

test('profile decoder follows all original offsets and keeps unknown units raw', () => {
  const value = decodeLegacyWirelessProfile(bytes(fixture.profile));
  assert.equal(value.wheelEffect, 1);
  assert.equal(value.logoEffect, 2);
  assert.equal(value.dpiCountRaw, 4);
  assert.deepEqual([...value.dpiClutchRaw], [0x34, 0x12]);
  assert.deepEqual(value.dpiWordsRaw, [4, 8, 16, 32, 160]);
  assert.deepEqual(value.stageColors, [[1, 2, 3], [4, 5, 6], [7, 8, 9], [10, 11, 12], [13, 14, 15]]);
  assert.deepEqual([...value.buttonsRaw[5]], [0x30, 0x31, 0x32]);
  assert.equal(value.pollingRateRaw, 0xa5);
  assert.equal('dpiX' in value || 'dpiY' in value || 'pollingRateHz' in value, false);
  assert.deepEqual(value.raw, bytes(fixture.profile));
});

test('decoder owns its bytes, including nonzero-offset views', () => {
  const storage = new Uint8Array(80);
  storage.set(bytes(fixture.profile), 7);
  const view = storage.subarray(7, 72);
  const decoded = decodeLegacyWirelessProfile(view);
  view.fill(0);
  assert.deepEqual(decoded.raw, bytes(fixture.profile));
  decoded.dpiClutchRaw.fill(0);
  decoded.buttonsRaw[0].fill(0);
  assert.deepEqual(decoded.raw, bytes(fixture.profile));
});

test('every truncated buffer and oversized buffer is rejected', () => {
  const valid = bytes(fixture.profile);
  for (let n = 0; n < 65; n++) assert.throws(() => decodeLegacyWirelessProfile(valid.slice(0, n)));
  assert.throws(() => decodeLegacyWirelessProfile(new Uint8Array(66)));
  assert.throws(() => decodeLegacyWirelessProfile(new DataView(valid.buffer)));
});

test('wrong report prefix and ACK opcode are rejected', () => {
  for (const [offset, value] of [[0, 1], [1, 0xde], [1, 0xd3], [1, 0x53]]) {
    const page = bytes(fixture.profile);
    page[offset] = value;
    assert.throws(() => decodeLegacyWirelessProfile(page));
  }
});

test('firmware uses four decimal bytes, with no BCD or default fallback', () => {
  assert.equal(decodeLegacyWirelessFirmware(bytes(fixture.firmware)), 127);
  const bad = bytes(fixture.firmware);
  bad[10] = 0x12;
  assert.throws(() => decodeLegacyWirelessFirmware(bad));
});

test('query builders match original commands and keep all remaining bytes zero', () => {
  for (const [kind, prefix] of [
    ['profile', [0, 0x50, 3]], ['firmware', [0, 0x50, 0]],
    ['product-color', [0, 0x50, 4]], ['dpi-opaque', [0, 0x53, 0, 0]],
  ]) assert.deepEqual(buildLegacyWirelessQuery(kind), full(prefix));
  assert.throws(() => buildLegacyWirelessQuery('reset'));
});

test('original command vectors encode one stage, never a second axis', () => {
  const builders = {
    'stage-register': buildLegacyWirelessStageRegisterCandidate,
    'stage-color': buildLegacyWirelessStageColor,
    'stage-selection': buildLegacyWirelessStageSelectionCandidate,
    'stage-count': buildLegacyWirelessStageCountCandidate,
    lod: buildLegacyWirelessLodCandidate,
    polling: buildLegacyWirelessPollingCandidate,
    'save-dpi': buildLegacyWirelessSaveDpi,
  };
  for (const vector of fixture.writeVectors) assert.deepEqual(builders[vector.kind](...vector.args), full(vector.prefix));
  assert.deepEqual(buildLegacyWirelessStageRegisterCandidate(4, 255), full([0, 0xd3, 2, 4, 2, 255, 0]));
});

test('stage indices are validated instead of masked or rounded', () => {
  for (const value of [-1, 5, 32, 1.5, NaN, Infinity]) {
    assert.throws(() => buildLegacyWirelessStageRegisterCandidate(value, 16));
    assert.throws(() => buildLegacyWirelessStageSelectionCandidate(value));
    assert.throws(() => buildLegacyWirelessStageColor(value, [1, 2, 3]));
    assert.throws(() => patchLegacyWirelessStageColor(bytes(fixture.profile), value, [1, 2, 3]));
  }
});

test('malformed RGB and out-of-width register values are rejected', () => {
  for (const color of [[1, 2], [1, 2, 3, 4], [1, -1, 2], [256, 0, 0], [1.5, 2, 3], [NaN, 2, 3], new Array(3), null]) {
    assert.throws(() => buildLegacyWirelessStageColor(0, color));
  }
  for (const value of [-1, 256, 1.5, NaN]) assert.throws(() => buildLegacyWirelessStageRegisterCandidate(0, value));
});

test('candidate count, selection, LOD and polling domains are explicit', () => {
  for (let count = 1; count <= 5; count++) assert.equal(buildLegacyWirelessStageCountCandidate(count)[5], (1 << count) - 1);
  for (const count of [0, 6, 1.5]) assert.throws(() => buildLegacyWirelessStageCountCandidate(count));
  for (const lod of [0, 3, 1.5]) assert.throws(() => buildLegacyWirelessLodCandidate(lod));
  for (const rate of [-1, 4, 1000]) assert.throws(() => buildLegacyWirelessPollingCandidate(rate));
});

test('color patch changes only the intended three bytes and preserves the original', () => {
  const original = bytes(fixture.profile);
  const changed = patchLegacyWirelessStageColor(original, 2, [81, 82, 83]);
  assert.deepEqual(changed, bytes(fixture.stage2ColorAfter));
  assert.deepEqual(original, bytes(fixture.profile));
  for (let i = 0; i < 65; i++) if (i < 26 || i > 28) assert.equal(changed[i], original[i]);
});

test('client exposes no unverified DPI, polling, LOD or generic execution entry', () => {
  const { client } = setup();
  for (const key of ['setDpi', 'setDpiY', 'setPollingRate', 'setLod', 'setStageCount', 'sendCommand', 'isSupported']) {
    assert.equal(key in client, false);
  }
});

test('read uses three independent complete original queries', async () => {
  const { port, client } = setup();
  const snapshot = await client.read();
  assert.equal(snapshot.firmwareDecimalCode, 127);
  assert.equal(snapshot.productColorRaw, 17);
  assert.deepEqual(snapshot.profile.raw, bytes(fixture.profile));
  assert.deepEqual(port.calls.map((c) => [...c.request.slice(0, 3)]), [[0, 0x50, 3], [0, 0x50, 0], [0, 0x50, 4]]);
  assert.equal(port.sendCount, 0);
});

test('successful color transaction has fresh preflight and independent golden post-read', async () => {
  const { port, client } = setup();
  const baseline = await client.read();
  port.queryHook = (request, n) => n === 7 ? bytes(fixture.stage2ColorAfter) : undefined;
  const result = await client.setStageColor(baseline, 2, [81, 82, 83]);
  assert.equal(result.status, 'verified-readback');
  assert.equal(result.configurationWrites, 2);
  assert.deepEqual(result.snapshot.profile.raw, bytes(fixture.stage2ColorAfter));
  assert.equal(port.queryCount, 9);
  assert.deepEqual(port.calls.slice(6).map((c) => c.type), ['send', 'send', 'settle', 'query', 'query', 'query']);
  assert.deepEqual(port.calls[6].request, full([0, 0xd3, 3, 2, 3, 81, 82, 83]));
  assert.deepEqual(port.calls[7].request, full([0, 0xde, 3]));
  assert.equal(port.calls[8].milliseconds, 1000);
});

test('unchanged color still preflights and makes zero writes', async () => {
  const { port, client } = setup();
  const baseline = await client.read();
  const result = await client.setStageColor(baseline, 2, [7, 8, 9]);
  assert.equal(result.status, 'unchanged');
  assert.equal(result.configurationWrites, 0);
  assert.equal(port.queryCount, 6);
  assert.equal(port.sendCount, 0);
  assert.equal(port.calls.some((c) => c.type === 'settle'), false);
});

test('preflight detects target, reserved-byte, firmware and identity changes before writes', async () => {
  for (const [page, offset] of [['profile', 26], ['profile', 64], ['firmware', 20], ['productColor', 5]]) {
    const { port, client } = setup();
    const baseline = await client.read();
    port[page][offset] ^= 1;
    await assert.rejects(client.setStageColor(baseline, 2, [81, 82, 83]), /changed before write/);
    assert.equal(port.sendCount, 0);
    await client.read();
  }
});

test('preflight read failure never starts a write', async () => {
  const { port, client } = setup();
  const baseline = await client.read();
  port.queryHook = () => { throw new Error('timeout'); };
  await assert.rejects(client.setStageColor(baseline, 2, [81, 82, 83]), /timeout/);
  assert.equal(port.sendCount, 0);
});

test('ACK-only successful sends cannot confirm an unchanged device', async () => {
  const { port, client } = setup();
  const baseline = await client.read();
  port.persist = false;
  await assert.rejects(client.setStageColor(baseline, 2, [81, 82, 83]), unverified);
  assert.deepEqual(port.profile, bytes(fixture.profile));
});

test('post-write missing, truncated, ACK and echoed responses all remain unverified', async () => {
  for (const mode of ['missing', 'truncated', 'ack', 'echo']) {
    const { port, client } = setup();
    const baseline = await client.read();
    port.queryHook = (request, n) => {
      if (n !== 7) return undefined;
      if (mode === 'missing') throw new Error('no reply');
      if (mode === 'truncated') return port.profile.slice(0, 38);
      if (mode === 'ack') return full([0, 0xde, 3]);
      return request.slice();
    };
    await assert.rejects(client.setStageColor(baseline, 2, [81, 82, 83]), unverified);
    const count = port.queryCount;
    await assert.rejects(client.read(), /faulted/);
    assert.equal(port.queryCount, count);
  }
});

test('independent readback checks every preserved profile byte', async () => {
  for (let offset = 2; offset < 65; offset++) {
    if (offset >= 26 && offset <= 28) continue;
    const { port, client } = setup();
    const baseline = await client.read();
    port.settleHook = () => { port.profile[offset] ^= 1; };
    await assert.rejects(client.setStageColor(baseline, 2, [81, 82, 83]), unverified);
  }
});

test('correct target color with changed firmware or product identity is rejected', async () => {
  for (const page of ['firmware', 'productColor']) {
    const { port, client } = setup();
    const baseline = await client.read();
    port.settleHook = () => { port[page][20] ^= 1; };
    await assert.rejects(client.setStageColor(baseline, 2, [81, 82, 83]), unverified);
  }
});

test('first write, save and settle errors report possible effects without rollback', async () => {
  for (const failure of ['first', 'save', 'settle']) {
    const { port, client } = setup();
    const baseline = await client.read();
    port.sendHook = (_, n) => {
      if ((failure === 'first' && n === 1) || (failure === 'save' && n === 2)) throw new Error(failure);
    };
    port.settleHook = () => { if (failure === 'settle') throw new Error(failure); };
    await assert.rejects(client.setStageColor(baseline, 2, [81, 82, 83]), unverified);
    assert.equal(port.sendCount, failure === 'first' ? 1 : 2);
    await assert.rejects(client.setStageColor(baseline, 2, [81, 82, 83]), /faulted/);
  }
});

test('forged and other-client baselines are rejected without I/O', async () => {
  const a = setup();
  const b = setup();
  const baseline = await a.client.read();
  await assert.rejects(b.client.setStageColor(baseline, 2, [81, 82, 83]), /Baseline/);
  await assert.rejects(a.client.setStageColor({ ...baseline }, 2, [81, 82, 83]), /Baseline/);
  assert.equal(b.port.calls.length, 0);
  assert.equal(a.port.calls.length, 3);
});

test('mutating public snapshot buffers cannot alter the stored preimage', async () => {
  const { port, client } = setup();
  const baseline = await client.read();
  baseline.profile.raw.fill(0);
  baseline.firmwareReply.fill(0);
  baseline.productColorReply.fill(0);
  const result = await client.setStageColor(baseline, 2, [81, 82, 83]);
  assert.deepEqual(result.snapshot.profile.raw, bytes(fixture.stage2ColorAfter));
});

test('invalid color input does not initiate queries or writes', async () => {
  const { port, client } = setup();
  const baseline = await client.read();
  await assert.rejects(client.setStageColor(baseline, 2, [1, 2, 999]));
  assert.equal(port.queryCount, 3);
  assert.equal(port.sendCount, 0);
});

test('concurrent operations fail instead of interleaving same-opcode queries', async () => {
  const { port, client } = setup();
  let release;
  port.queryHook = (_, n) => n === 1 ? new Promise((resolve) => { release = resolve; }) : undefined;
  const reading = client.read();
  await assert.rejects(client.read(), /in progress/);
  release(bytes(fixture.profile));
  await reading;
  assert.equal(port.queryCount, 3);
});

test('input color changes while preflight waits cannot alter the requested transaction', async () => {
  const { port, client } = setup();
  const baseline = await client.read();
  let release;
  port.queryHook = (_, n) => n === 4 ? new Promise((resolve) => { release = resolve; }) : undefined;
  const color = [81, 82, 83];
  const updating = client.setStageColor(baseline, 2, color);
  color.fill(0);
  release(port.profile.slice());
  const result = await updating;
  assert.deepEqual(result.snapshot.profile.raw, bytes(fixture.stage2ColorAfter));
});
