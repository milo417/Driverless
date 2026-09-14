import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { ModdoMemory } from './helpers/moddomouse-memory.mjs';
import { ModdoResearchSession } from '../lib/protocols/moddomouse-session.ts';
import {
  MODDOMOUSE_REGISTERED, decodeModdoConfig, decodeModdoIdentity, moddoFeature,
  patchModdoConfig, patchModdoExpansion, patchModdoClick, decodeModdoBattery,
} from '../lib/protocols/moddomouse-codec.ts';

test('moddo: registration stays off; independent literal decode', () => {
  assert.equal(MODDOMOUSE_REGISTERED, false);
  const model = new ModdoMemory(), config = decodeModdoConfig(model.reports.get(2));
  assert.deepEqual(config, { polling: 1000, lift: 1, dpiX: 1600, dpiY: 800, invertX: false, invertY: false, swapXY: false, angle: -2, deepSleepTimeout: 30 });
  const identity = decodeModdoIdentity(model.reports.get(3));
  assert.equal(identity.mouseProductCode, 0xa001); assert.equal(identity.rxProductCode, 0xa002);
  assert.deepEqual(identity.mouseBoard, [3, 4]); assert.equal(identity.pairId, 0x12345678);
});

test('moddo: DataView offsets and report ID are respected', () => {
  const buffer = Uint8Array.from([99, 99, 2, ...new ModdoMemory().reports.get(2), 99]);
  assert.equal(moddoFeature(new DataView(buffer.buffer, 2, 12), 2, 11).length, 11);
  assert.throws(() => moddoFeature(buffer, 2, 11), /invalid report/);
  assert.throws(() => moddoFeature(Uint8Array.of(3, 0), 2), /invalid report/);
});

for (const patch of [{ dpiX: NaN }, { dpiY: 51 }, { dpiX: 26050 }, { dpiX: 0 }, { polling: 8000 }, { lift: 3 }, { angle: -31 }, { angle: 0.5 }, { deepSleepTimeout: 256 }, { invertX: 1 }, { reset: true }]) {
  test(`moddo: rejects invalid patch ${JSON.stringify(patch)}`, () => {
    assert.throws(() => patchModdoConfig(new ModdoMemory().reports.get(2), patch));
  });
}

test('moddo: boundary values and unknown bits survive a patch', () => {
  const raw = new ModdoMemory().reports.get(2), before = raw.slice();
  const next = patchModdoConfig(raw, { dpiX: 26000, dpiY: 50, polling: 125, angle: -30, deepSleepTimeout: 0, invertX: true });
  assert.deepEqual(raw, before); assert.equal(next[7], 249);
  assert.deepEqual(Array.from(next), [125, 0, 1, 144, 101, 50, 0, 249, 226, 255, 0]);
});

test('moddo: full GET is side-effect-free and caller mutation cannot alter saved bytes', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model);
  const snapshot = await session.read(); snapshot.config.dpiY = 50; snapshot.expansion.fill(0);
  assert.equal(model.writes.length, 0);
  const result = await session.writeConfig(snapshot.revision, { dpiX: 3200 });
  assert.equal(result.status, 'readback-confirmed'); assert.equal(result.snapshot.config.dpiY, 800);
  assert.equal(result.snapshot.persistence, 'unproven'); assert.equal(model.reports.get(2)[7], 248);
  assert.deepEqual(model.events.filter(x => x.kind === 'get').map(x => x.id), [3, 2, 13, 10, 3, 3, 2, 13, 10, 3, 3, 2, 13, 10, 3]);
  assert.equal(session.status.busy, false);
});

test('moddo: ACK without an updated device image is failure, refresh permits recovery', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model);
  let snapshot = await session.read(); model.ackOnly = true;
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /readback mismatch/);
  assert.equal(session.status.uncertain, true);
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /fresh snapshot/);
  model.ackOnly = false; snapshot = await session.read();
  assert.equal((await session.writeConfig(snapshot.revision, { dpiX: 3200 })).status, 'readback-confirmed');
});

test('moddo: unknown-byte concurrent change rejects before SET', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model), snapshot = await session.read();
  model.reports.get(2)[7] ^= 128;
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /stale snapshot/);
  assert.equal(model.writes.length, 0);
});

test('moddo: identity and board change rejects before SET', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model), snapshot = await session.read();
  model.reports.get(3)[12]++;
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /stale snapshot/);
  assert.equal(model.writes.length, 0);
});

test('moddo: changed firmware during read is not a coherent snapshot', async () => {
  const model = new ModdoMemory(); let count = 0;
  model.onRead = id => { if (id === 3 && ++count === 2) model.reports.get(3)[7]++; };
  await assert.rejects(new ModdoResearchSession(model).read(), /identity changed/);
});

test('moddo: disconnected mouse, Titan and unknown receiver are excluded', async () => {
  for (const change of [b => b.fill(0, 4, 8), b => { b[15] = 0xc0; }, b => { b[11] = 0xd0; }]) {
    const model = new ModdoMemory(); change(model.reports.get(3));
    await assert.rejects(new ModdoResearchSession(model).read(), /foreign or disconnected/);
    assert.equal(model.writes.length, 0);
  }
});

test('moddo: direct USB candidate is distinct from receiver evidence', async () => {
  const model = new ModdoMemory(); model.reports.get(3).fill(0, 0, 4);
  const snapshot = await new ModdoResearchSession(model).read();
  assert.equal(snapshot.identity.connection, 'direct-usb-candidate');
  assert.equal(snapshot.identity.receiverPresent, false);
});

test('moddo: short optional identity and older firmware remain read-only', async () => {
  for (const change of [model => model.reports.set(3, model.reports.get(3).slice(0, 16)), model => { model.reports.get(3)[4] = 0; model.reports.get(3)[5] = 9; }]) {
    const model = new ModdoMemory(); change(model);
    const session = new ModdoResearchSession(model), snapshot = await session.read();
    await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /read-only/);
    assert.equal(model.writes.length, 0);
  }
});

test('moddo: full expansion image preserves all other 126 bytes and opposite board', async () => {
  const model = new ModdoMemory(), before = model.reports.get(10).slice(), session = new ModdoResearchSession(model);
  const snapshot = await session.read(); await session.writeExpansion(snapshot.revision, 'back', 31, 2, 4);
  const after = model.reports.get(10);
  assert.deepEqual(after.slice(0, 126), before.slice(0, 126)); assert.deepEqual(Array.from(after.slice(126)), [2, 4]);
  assert.equal(model.writes[0].id, 10);
  assert.throws(() => patchModdoExpansion(before, 'front', 32, 0, 4));
  assert.throws(() => patchModdoExpansion(before, 'other', 0, 0, 4));
});

test('moddo: existing key binding edits preserve options and other key bytes', async () => {
  const model = new ModdoMemory(), before = model.reports.get(13).slice(), session = new ModdoResearchSession(model);
  const snapshot = await session.read(); await session.writeClick(snapshot.revision, 3, { kind: 'key', modifiers: 3, usage: 5 });
  const expected = before.slice(); expected[11] = 3; expected[12] = 5;
  assert.deepEqual(model.reports.get(13), expected);
  assert.throws(() => patchModdoClick(before, 0, { kind: 'key', modifiers: 0, usage: 4 }), /primary click/);
  assert.throws(() => patchModdoClick(before, 5, { kind: 'mouse', button: 'primary' }), /range/);
});

test('moddo: no-op uses fresh GET and sends zero writes', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model), snapshot = await session.read();
  assert.equal((await session.writeConfig(snapshot.revision, { dpiX: 1600 })).status, 'unchanged');
  assert.equal(model.writes.length, 0);
});

test('moddo: submitted revision and expiration cannot be bypassed', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model, { maxAgeMs: 1 });
  const snapshot = await session.read(); await delay(4);
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /fresh snapshot/);
  const fresh = await session.read();
  await assert.rejects(session.writeConfig(`stale-${fresh.revision}`, { dpiX: 3200 }), /fresh snapshot/);
  assert.equal(model.writes.length, 0);
});

test('moddo: post-write collateral corruption is not accepted', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model), snapshot = await session.read();
  model.onWrite = () => { model.reports.get(10)[42] ^= 128; };
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /readback mismatch/);
});

test('moddo: transport rejection after applying SET remains uncertain', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model), snapshot = await session.read();
  model.onWrite = () => { throw new Error('Synthetic write rejection'); };
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /write rejection/);
  assert.equal(session.status.uncertain, true); assert.equal(session.status.busy, false);
  assert.equal((await session.read()).config.dpiX, 3200);
  assert.equal(model.writes.length, 1);
});

test('moddo: busy session rejects overlapping operations', async () => {
  const model = new ModdoMemory(); model.onRead = () => delay(2);
  const session = new ModdoResearchSession(model), first = session.read();
  await assert.rejects(session.read(), /already in progress/); await first;
});

test('moddo: timeout closes the session, late completion cannot restore it', async () => {
  const model = new ModdoMemory(); let release;
  model.onRead = () => new Promise(resolve => { release = resolve; });
  const session = new ModdoResearchSession(model, { timeoutMs: 8 });
  await assert.rejects(session.read(), /timeout/); const count = model.events.length;
  release(); await delay(2);
  await assert.rejects(session.read(), /session closed/);
  assert.equal(model.events.length, count); assert.equal(session.status.busy, false);
});

test('moddo: close cancels an in-flight read without another transport call', async () => {
  const model = new ModdoMemory(); model.onRead = () => delay(15);
  const session = new ModdoResearchSession(model), pending = session.read();
  await delay(1); session.close(); await assert.rejects(pending, /session closed/);
  await delay(20); assert.equal(model.events.length, 1); assert.equal(model.writes.length, 0);
});

test('moddo: bad report length and ID fail closed; battery retains raw unknowns', async () => {
  for (const map of [bytes => bytes.slice(0, -1), bytes => { bytes[0] = 4; return bytes; }]) {
    const model = new ModdoMemory(); model.mapResponse = (id, bytes) => id === 2 ? map(bytes) : bytes;
    await assert.rejects(new ModdoResearchSession(model).read(), /invalid report/);
  }
  assert.deepEqual(decodeModdoBattery(Uint8Array.of(255, 9, 255, 255)), { capacityRaw: 255, capacityModeRaw: 9, statusRaw: 255, chargerRaw: 255 });
});

test('moddo: template option order supports all five native actions', () => {
  const raw = new ModdoMemory().reports.get(13);
  ['primary', 'secondary', 'middle', 'backward', 'forward'].forEach((button, index) => {
    const result = patchModdoClick(raw, 3, { kind: 'mouse', button });
    const expected = raw.slice(); expected[3] = index; expected[11] = 0; expected[12] = 0;
    assert.deepEqual(result, expected);
  });
});

test('moddo: assign new keyboard binding and native button through independent readback', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model); let snapshot = await session.read();
  snapshot = (await session.writeClick(snapshot.revision, 2, { kind: 'key', modifiers: 1, usage: 6 })).snapshot;
  assert.deepEqual([snapshot.clicks[2], snapshot.clicks[9], snapshot.clicks[10]], [5, 1, 6]);
  snapshot = (await session.writeClick(snapshot.revision, 2, { kind: 'mouse', button: 'forward' })).snapshot;
  assert.deepEqual([snapshot.clicks[2], snapshot.clicks[9], snapshot.clicks[10]], [4, 0, 0]);
  assert.equal(model.writes.length, 2);
});

test('moddo: future major versions require fresh protocol evidence', async () => {
  const model = new ModdoMemory(); model.reports.get(3)[4] = 2;
  const session = new ModdoResearchSession(model), snapshot = await session.read();
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /read-only/);
  assert.equal(model.writes.length, 0);
});

test('moddo: timeout after SET has no automatic GET, retry or success', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model, { timeoutMs: 8 });
  const snapshot = await session.read(); let release;
  model.onWrite = () => new Promise(resolve => { release = resolve; });
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /timeout/);
  const calls = model.events.length; release(); await delay(2);
  await assert.rejects(session.read(), /session closed/);
  assert.equal(model.events.length, calls); assert.equal(model.writes.length, 1); assert.equal(session.status.uncertain, true);
});

test('moddo: rejected SET with no error value is still a failure', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model), snapshot = await session.read();
  model.onWrite = () => Promise.reject();
  await assert.rejects(session.writeConfig(snapshot.revision, { dpiX: 3200 }), /rejected without reason/);
  assert.equal(session.status.uncertain, true);
});

test('moddo: patch values are captured before asynchronous rereads', async () => {
  const model = new ModdoMemory(), session = new ModdoResearchSession(model), snapshot = await session.read();
  const patch = { dpiX: 3200 }; const result = session.writeConfig(snapshot.revision, patch); patch.dpiX = 6400;
  assert.equal((await result).snapshot.config.dpiX, 3200);
});

test('moddo: a snapshot from another session must never authorize a write', async () => {
  const first = new ModdoResearchSession(new ModdoMemory()), model = new ModdoMemory();
  const second = new ModdoResearchSession(model), foreign = await first.read(); await second.read();
  await assert.rejects(second.writeConfig(foreign.revision, { dpiX: 3200 }), /fresh snapshot/);
  assert.equal(model.writes.length, 0);
});
