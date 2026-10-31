import test from 'node:test';
import assert from 'node:assert/strict';
import { createFantechExperimentalSession, FANTECH_CONTROLHUB_MODELS } from '../lib/protocols/fantech-controlhub-experimental.ts';
import { ControlhubSession } from '../lib/protocols/teevolution-controlhub-session.ts';
import { MemoryPort } from './helpers/teevolution-controlhub-simulator.mjs';

for (const [key, mid, max] of [['aria2Pro', 8, 26000], ['helios2ProS', 5, 32000]]) {
  test(`Fantech ${key} exact source identity and DPI bounds`, async () => {
    const port = new MemoryPort({ cid: 13, mid });
    const session = createFantechExperimentalSession(port, key);
    const snapshot = await session.readSnapshot();
    const after = await session.applyEdits(snapshot, [{ kind: 'dpi', slot: 0, x: max, y: 800 }]);
    assert.deepEqual(after.decoded.dpis[0], { x: max, y: 800 });
    assert.equal(after.identity.cid, 13);
    assert.equal(after.identity.mid, mid);
    assert.equal(after.identity.declaredBatch, 'not-classified');
    const count = port.writes.length;
    await assert.rejects(session.applyEdits(after, [{ kind: 'dpi', slot: 0, x: max + 100, y: 800 }]));
    assert.equal(port.writes.length, count);
  });
}

test('shared VID/PID cannot admit another Fantech MID', async () => {
  const port = new MemoryPort({ cid: 13, mid: 5 });
  const session = createFantechExperimentalSession(port, 'aria2Pro');
  await assert.rejects(session.readSnapshot(), error => error.code === 'MODEL_IDENTITY');
  assert.equal(port.writes.length, 0);
});

test('legacy XD7, JP and unclassified models are not aliases', () => {
  const port = new MemoryPort({ cid: 13, mid: 8 });
  for (const key of ['ariaXd7', 'ariaJP', 'helios2Pro', '__proto__']) {
    assert.throws(() => createFantechExperimentalSession(port, key), RangeError);
  }
  assert.throws(() => createFantechExperimentalSession(new MemoryPort({ descriptor: { vendorId: 0x25a7, productId: 0xfa7b } }), 'aria2Pro'));
});

test('Fantech wired 1k connection enforces rate limit despite shared protocol', async () => {
  const port = new MemoryPort({ cid: 13, mid: 8, connectionType: 2, descriptor: { productId: 0xf5a5 } });
  const session = new ControlhubSession(port, FANTECH_CONTROLHUB_MODELS.aria2Pro, { experimental: true });
  const snapshot = await session.readSnapshot();
  await assert.rejects(session.applyEdits(snapshot, [{ kind: 'scalar', name: 'reportRate', value: 8000 }]), error => error.code === 'CONNECTION_RATE_LIMIT');
  assert.equal(port.writes.length, 0);
});

for (const [key, mid] of [['aria2Pro', 8], ['helios2ProS', 5]]) {
  test(`Fantech ${key} rejects checksum-corrupt identity before accepting shared protocol state`, async () => {
    const port = new MemoryPort({ cid: 13, mid });
    port.after = (call, report) => { if (call.command === 1) report.data[10] ^= 1; return report; };
    const session = createFantechExperimentalSession(port, key);
    await assert.rejects(session.readSnapshot(), error => error.code === 'RESPONSE_CHECKSUM');
    assert.equal(session.currentSnapshot, null); assert.equal(session.state, 'stale'); assert.equal(port.writes.length, 0);
  });
}
