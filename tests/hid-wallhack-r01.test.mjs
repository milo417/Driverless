import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WallhackMemory } from './helpers/wallhack-memory.mjs';
import { WallhackResearchSession } from '../lib/protocols/wallhack-m001-session.ts';
import {
  WALLHACK_REGISTERED, WALLHACK_CANDIDATE, WALLHACK_POLLING,
  wallhackFrame, wallhackResponse, decodeWallhackIdentity, decodeWallhackSettings,
  patchWallhackSettings, patchWallhackButton, encodeWallhackCustomCurve, decodeWallhackCustomCurve,
} from '../lib/protocols/wallhack-m001-codec.ts';

test('wallhack: independent literal framing and real selector exclude demo admission', () => {
  assert.equal(WALLHACK_REGISTERED, false);
  assert.deepEqual(WALLHACK_CANDIDATE, { vendorId: 0x3879, productId: 0x1110, usagePage: 0xff1c, usage: 0x92 });
  assert.equal(wallhackFrame(0xa4, 77, 9).length, 63);
  assert.deepEqual(Array.from(wallhackFrame(0xa4, 77, 9).slice(0, 7)), [0, 0, 164, 9, 77, 0, 0]);
  for (const command of [0xab, 0xad, 0xae, 0xaf, 0xff]) assert.throws(() => wallhackFrame(command), /excluded command/);
});

test('wallhack: independent identity and complete settings decoding', () => {
  const model = new WallhackMemory(), identity = decodeWallhackIdentity(model.basic, model.version);
  assert.equal(identity.sequence, 0x1234); assert.equal(identity.sensor, 0x3950);
  assert.equal(identity.writeLayoutEligible, true);
  assert.deepEqual(decodeWallhackSettings(model.area.slice(77, 86), model.area.slice(104)), {
    dpi: 1600, polling: 1000, sleepSeconds: 300, lod: 1, rippleControl: true, motionSync: false,
    sleepEnabled: true, angle: 0, gameMode: true, dynamicEnabled: false, dynamicMode: 0, speedReporting: true,
  });
});

for (const patch of [{ dpi: 0 }, { dpi: 101 }, { dpi: 30050 }, { dpi: NaN }, { dpi: Infinity }, { polling: 1100 }, { sleepMinutes: 0 }, { sleepMinutes: 1.5 }, { lod: 3 }, { angle: -31 }, { angle: 0.5 }, { motionSync: 1 }, { dynamicMode: 4 }, { reset: true }]) {
  test(`wallhack: rejects invalid patch ${JSON.stringify(patch)}`, () => {
    const model = new WallhackMemory();
    assert.throws(() => patchWallhackSettings(model.area.slice(77, 86), model.area.slice(104), patch));
  });
}

test('wallhack: all 18 polling indices are encoded exactly', () => {
  const model = new WallhackMemory();
  WALLHACK_POLLING.forEach((rate, index) => {
    const patch = patchWallhackSettings(model.area.slice(77, 86), model.area.slice(104), { polling: rate });
    assert.equal(patch.writes[0].address, 104); assert.deepEqual(Array.from(patch.writes[0].bytes), [index]);
  });
});

test('wallhack: read does not force ripple control or speed reporting off', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
  assert.equal(model.writes.length, 0); assert.equal(snapshot.settings.rippleControl, true);
  assert.equal(snapshot.settings.speedReporting, true);
  assert.equal(snapshot.customDpiSelected, true); assert.equal(snapshot.customPollingSelected, true);
  model.area[10] = 2; model.area[12] = 1;
  const other = await session.read(); assert.equal(other.customDpiSelected, false); assert.equal(other.customPollingSelected, false);
});

test('wallhack: A1/data/A2 then independent GET; unknown DPI and settings bytes preserved', async () => {
  const model = new WallhackMemory(), before = model.area.slice(), session = new WallhackResearchSession(model);
  const snapshot = await session.read(); snapshot.keys.fill(0); snapshot.settings.rippleControl = false;
  const result = await session.writeSettings(snapshot.revision, { dpi: 3200, motionSync: true });
  assert.equal(result.status, 'readback-confirmed'); assert.equal(result.snapshot.persistence, 'power-cycle-unproven');
  const expected = before.slice(); expected[79] = 128; expected[80] = 12; expected[113] = 1;
  assert.deepEqual(model.area, expected);
  assert.deepEqual(model.writes.map(x => x.command), [0xa1, 0xa5, 0xa5, 0xa2]);
  const dpiWrite = model.writes[1];
  assert.equal(dpiWrite.address, 77); assert.equal(dpiWrite.length, 9);
  assert.deepEqual(dpiWrite.bytes.slice(7, 16), [165, 90, 128, 12, 17, 34, 51, 68, 85]);
  const settle = model.events.findIndex(x => x.kind === 'settle');
  assert.equal(model.events[settle].milliseconds, 500);
  assert.equal(model.events[settle + 1].command, 0xa3);
  assert.equal(model.events.slice(settle + 1).some(x => x.command === 0xa4 && x.address === 77), true);
});

test('wallhack: ACK-only device fails, followed by explicit fresh-read recovery', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model);
  let snapshot = await session.read(); model.ackOnly = true;
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /readback mismatch/);
  assert.equal(session.status.uncertain, true); assert.equal(session.status.closed, false);
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /fresh snapshot/);
  model.ackOnly = false; snapshot = await session.read();
  assert.equal((await session.writeSettings(snapshot.revision, { dpi: 3200 })).status, 'readback-confirmed');
});

test('wallhack: stale unknown bytes, profile and identity all reject before A1', async () => {
  for (const change of [m => { m.area[109] ^= 128; }, m => { m.area[0]++; }, m => { m.basic[2]++; }]) {
    const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
    change(model);
    await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /stale snapshot/);
    assert.equal(model.writes.length, 0);
  }
});

test('wallhack: mixed identity during GET has no publishable snapshot', async () => {
  const model = new WallhackMemory(); let calls = 0;
  model.beforeExchange = request => { if (request[2] === 0xa3 && ++calls === 2) model.basic[2]++; };
  await assert.rejects(new WallhackResearchSession(model).read(), /identity changed/);
});

test('wallhack: keyboard, demo and wrong matrix are rejected', async () => {
  for (const change of [m => { m.basic[23] = 6; m.basic[24] = 8; }, m => { m.basic[23] = 7; m.basic[24] = 8; }, m => { m.basic[5] = 5; }]) {
    const model = new WallhackMemory(); change(model);
    await assert.rejects(new WallhackResearchSession(model).read(), /foreign identity/);
    assert.equal(model.writes.length, 0);
  }
});

test('wallhack: older and unknown firmware tuples are read-only', async () => {
  for (const version of [[0, 52, 0, 36, 0, 48], [0, 113, 0, 113, 0, 1], [0, 58, 0, 40, 0, 53]]) {
    const model = new WallhackMemory(); model.version = Uint8Array.from(version);
    const session = new WallhackResearchSession(model), snapshot = await session.read();
    await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /read-only/);
    assert.equal(model.writes.length, 0);
  }
});

test('wallhack: status error in a staged write closes without committing or retrying', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
  model.mapResponse = (response, request) => { if (request[2] === 0xa5) response.data[6] = 2; return response; };
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /device status 2/);
  assert.equal(session.status.closed, true); assert.equal(session.status.uncertain, true);
  assert.deepEqual(model.writes.map(x => x.command), [0xa1, 0xa5]);
  await assert.rejects(session.read(), /session closed/);
});

test('wallhack: failed commit remains terminal and is never automatically replayed', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
  model.failCommand = 0xa2;
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /transport failure/);
  assert.equal(session.status.closed, true); assert.equal(model.writes.filter(x => x.command === 0xa2).length, 1);
  assert.equal(model.events.some(x => x.kind === 'settle'), false);
});

test('wallhack: post-commit collateral corruption fails full-image comparison', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
  model.afterCommit = () => { model.area[109] ^= 1; };
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /readback mismatch/);
});

test('wallhack: button write preserves unknown slots and requires a primary click', async () => {
  const model = new WallhackMemory(), before = model.keys.slice(), session = new WallhackResearchSession(model);
  const snapshot = await session.read(); await session.writeButton(snapshot.revision, 3, { kind: 'key', modifiers: 2, usage: 4 });
  const expected = before.slice(); expected.set([32, 2, 4], 9);
  assert.deepEqual(model.keys, expected); assert.deepEqual(model.keys.slice(15), before.slice(15));
  assert.equal(model.writes[1].address, 9); assert.equal(model.writes[1].command, 0xa8);
  assert.throws(() => patchWallhackButton(before, 0, { kind: 'disabled' }), /primary click/);
  assert.throws(() => patchWallhackButton(before, 5, { kind: 'disabled' }), /range/);
});

test('wallhack: short, unrelated, A5 echo, wrong report ID, wrong address and nonzero status fail reads', () => {
  const request = wallhackFrame(0xa4, 104, 16), good = request.slice();
  for (const change of [b => b.slice(0, 8), b => { b[2] = 0xa5; return b; }, b => { b[4]++; return b; }, b => { b[3]--; return b; }, b => { b[6] = 1; return b; }]) {
    assert.throws(() => wallhackResponse(4, change(good.slice()), request));
  }
  assert.throws(() => wallhackResponse(3, good, request), /unrelated/);
});

test('wallhack: no-op and invalid arguments send no write packets', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model); let snapshot = await session.read();
  assert.equal((await session.writeSettings(snapshot.revision, { dpi: 1600 })).status, 'unchanged');
  snapshot = await session.read();
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 1 }), /range/);
  assert.equal(model.writes.length, 0);
});

test('wallhack: expired snapshot and overlapping reads are rejected', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model, { maxAgeMs: 1 });
  const first = session.read(); await assert.rejects(session.read(), /already in progress/);
  const snapshot = await first; await delay(3);
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /fresh snapshot/);
  assert.equal(model.writes.length, 0);
});

test('wallhack: timeout quarantines late packets and prevents subsequent exchanges', async () => {
  const model = new WallhackMemory(); let release;
  model.beforeExchange = () => new Promise(resolve => { release = resolve; });
  const session = new WallhackResearchSession(model, { timeoutMs: 8 });
  await assert.rejects(session.read(), /timeout/); const calls = model.events.length;
  release(); await delay(2); await assert.rejects(session.read(), /session closed/);
  assert.equal(model.events.length, calls); assert.equal(session.status.busy, false);
});

test('wallhack: close during A1 prevents data and commit writes', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
  model.beforeExchange = async request => { if (request[2] === 0xa1) { session.close(); await delay(2); } };
  await assert.rejects(session.writeSettings(snapshot.revision, { dpi: 3200 }), /session closed/);
  await delay(4); assert.deepEqual(model.writes.map(x => x.command), [0xa1]);
});

test('wallhack: custom curve codec is pure; invalid or unordered points are rejected', () => {
  const points = [0, 70, 140, 210, 280].map(speed => ({ speed, gain: 1 }));
  const encoded = encodeWallhackCustomCurve(points);
  assert.deepEqual(Array.from(encoded), [0,0,100,0,70,0,100,0,140,0,100,0,210,0,100,0,24,1,100,0]);
  assert.throws(() => encodeWallhackCustomCurve(points.slice(1)));
  assert.throws(() => encodeWallhackCustomCurve(points.map(p => ({ ...p, speed: 0 }))));
  assert.throws(() => encodeWallhackCustomCurve(points.map(p => ({ ...p, gain: 1.001 }))));
  assert.throws(() => encodeWallhackCustomCurve(points.map(p => ({ ...p, gain: Infinity }))));
});

test('wallhack: custom curve GET/SET/A2/GET preserves settings and mode', async () => {
  const model = new WallhackMemory(), before = model.area.slice(), session = new WallhackResearchSession(model);
  const snapshot = await session.read({ customCurve: true });
  assert.deepEqual(snapshot.customCurve, [0, 70, 140, 210, 280].map(speed => ({ speed, gain: 1 })));
  const points = [0, 10, 30, 100, 280].map(speed => ({ speed, gain: 1.5 }));
  const result = await session.writeCustomCurve(snapshot.revision, points);
  assert.equal(result.status, 'readback-confirmed'); assert.deepEqual(result.snapshot.customCurve, points);
  assert.deepEqual(model.area, before); assert.equal(model.writes[1].address, 670); assert.equal(model.writes[1].length, 20);
  assert.equal(model.events.filter(x => x.command === 0xa4 && x.address === 670).length, 3);
});

test('wallhack: custom curve requires its own complete fresh snapshot', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
  await assert.rejects(session.writeCustomCurve(snapshot.revision, [0, 10, 20, 30, 40].map(speed => ({ speed, gain: 1 }))), /fresh custom curve/);
  assert.equal(model.writes.length, 0);
});

test('wallhack: optional unsupported curve leaves base settings independently readable', async () => {
  const model = new WallhackMemory(); model.customCurve.fill(255);
  const session = new WallhackResearchSession(model);
  await assert.rejects(session.read({ customCurve: true }));
  assert.equal((await session.read()).settings.dpi, 1600);
  assert.equal(model.writes.length, 0);
});

test('wallhack: stale custom curve rejects before A1', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model);
  const snapshot = await session.read({ customCurve: true }); model.customCurve[2] = 110;
  await assert.rejects(session.writeCustomCurve(snapshot.revision, [0, 10, 20, 30, 40].map(speed => ({ speed, gain: 1 }))), /stale snapshot/);
  assert.equal(model.writes.length, 0);
});

test('wallhack: curve ACK without changed data is not success', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read({ customCurve: true });
  model.ackOnly = true;
  await assert.rejects(session.writeCustomCurve(snapshot.revision, [0, 10, 20, 30, 40].map(speed => ({ speed, gain: 1 }))), /readback mismatch/);
  assert.equal(session.status.uncertain, true);
});

test('wallhack: truncated custom table is rejected and view offsets are respected', () => {
  const model = new WallhackMemory(), bytes = new Uint8Array(24); bytes.set(model.customCurve, 2);
  assert.equal(decodeWallhackCustomCurve(bytes.subarray(2, 22))[4].speed, 280);
  assert.throws(() => decodeWallhackCustomCurve(bytes.slice(2, 21)), /incomplete/);
});

test('wallhack: mutable caller settings are copied before waiting', async () => {
  const model = new WallhackMemory(), session = new WallhackResearchSession(model), snapshot = await session.read();
  const patch = { dpi: 3200 }; const result = session.writeSettings(snapshot.revision, patch); patch.dpi = 6400;
  assert.equal((await result).snapshot.settings.dpi, 3200);
});

test('wallhack: a snapshot from another session must never authorize a write', async () => {
  const first = new WallhackResearchSession(new WallhackMemory()), model = new WallhackMemory();
  const second = new WallhackResearchSession(model), foreign = await first.read(); await second.read();
  await assert.rejects(second.writeSettings(foreign.revision, { dpi: 3200 }), /fresh snapshot/);
  assert.equal(model.writes.length, 0);
});

test('wallhack: opaque device-type byte is preserved without copying a demo classification', async () => {
  const model = new WallhackMemory(); model.basic[8] = 240;
  const session = new WallhackResearchSession(model), snapshot = await session.read();
  const result = await session.writeSettings(snapshot.revision, { dpi: 3200 });
  assert.equal(result.snapshot.identity.deviceType, 240); assert.equal(model.basic[8], 240);
});
