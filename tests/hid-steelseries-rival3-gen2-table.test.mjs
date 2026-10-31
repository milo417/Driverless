import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Rival3Gen2Device } from './helpers/steelseries-rival3-gen2-device.mjs';

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const { createSteelSeriesRival3Gen2Session } = await vite.ssrLoadModule('/lib/protocols/steelseries-rival3-gen2-session.ts');
const { rival3Gen2EditDpiTable } = await vite.ssrLoadModule('/lib/protocols/steelseries-rival3-gen2-codec.ts');
const consent = { confirm: true };
const client = device => createSteelSeriesRival3Gen2Session(device, { confirmRead: true, timeoutMs: 100 });
const rows = [{ x: 400, y: 800 }, { x: 800, y: 1600 }, { x: 1600, y: 3200 }];
const raw = () => Uint8Array.of(0xb4, 3, 1, 8, 18, 18, 36, 36, 73, 255, 0, 0, 254, ...Array(51).fill(0));

test('Gen 2 full table uses native independent XY bytes and preserves disabled pairs', () => {
  const before = raw(), result = rival3Gen2EditDpiTable(before, [{ x: 2300, y: 2600 }, { x: 3200, y: 8500 }]);
  assert.deepEqual([...result.slice(0, 13)], [0x34, 2, 1, 0x34, 0x3b, 0x49, 0xc5, 36, 73, 255, 0, 0, 254]);
  assert.ok(result.slice(13).every(value => value === 0)); assert.deepEqual(before, raw());
  const all = rival3Gen2EditDpiTable(before, [...rows, { x: 200, y: 300 }, { x: 8400, y: 8500 }]);
  assert.deepEqual([...all.slice(0, 13)], [0x34, 5, 1, 8, 18, 18, 36, 36, 73, 4, 6, 0xc3, 0xc5]);
});

test('Gen 2 invalid, sparse and active-removing tables never encode', () => {
  for (const value of [null, {}, [], [rows[0]], Array(3), [rows[0], , rows[2]], [rows[0], null], [rows[0], {}],
    [rows[0], { x: 201, y: 800 }], [rows[0], { x: 800, y: 8600 }], [rows[0], { x: '800', y: 800 }],
    [rows[0], { x: NaN, y: 800 }], Array(6).fill(rows[0])]) assert.throws(() => rival3Gen2EditDpiTable(raw(), value));
});

test('Gen 2 table control publishes independent axes and never fills unknown enabled values', async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    const state = await s.connect(); assert.deepEqual(state.dpiTable, { min: 200, max: 8500, step: 100, minStages: 1, maxStages: 5, axes: 'independent' });
    d.units[1] = 255; const unknown = await s.read(); assert.equal(unknown.dpiTable, undefined); assert.equal(unknown.telemetry.dpiStages, undefined);
    const n = d.sent.length; await assert.rejects(s.setDpiTable(rows, consent)); assert.equal(d.sent.length, n);
  } finally { await s.disconnect(); }
});

test('Gen 2 table edits shrink, expand and preserve identity, active index, polling and opaque slots', async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); const reduced = [{ x: 2300, y: 2600 }, { x: 3200, y: 8500 }];
    const state = await s.setDpiTable(reduced, consent); assert.deepEqual(state.telemetry.dpiStages, reduced);
    assert.deepEqual(d.snapshot(), { count: 2, active: 1, units: [0x34, 0x3b, 0x49, 0xc5, 36, 73, 255, 0, 0, 254], poll: 1 });
    assert.deepEqual(d.persisted, d.snapshot()); assert.equal(d.saveCalls, 1);
    const expanded = [...reduced, { x: 200, y: 300 }, { x: 400, y: 800 }, { x: 8400, y: 8500 }];
    const next = await s.setDpiTable(expanded, consent); assert.deepEqual(next.telemetry.dpiStages, expanded); assert.equal(next.activeDpiStage.current, 2);
    assert.equal(d.saveCalls, 2); assert.deepEqual(d.writes().map(frame => frame[0]), [0x34, 0x11, 0x34, 0x11]);
  } finally { await s.disconnect(); }
});

test('Gen 2 table input is captured before queueing; stale second edit cannot overwrite first', async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); const desired = [{ x: 200, y: 300 }, { x: 400, y: 800 }, { x: 1600, y: 3200 }];
    const first = s.setDpiTable(desired, consent); desired[0].x = 8500; desired.pop();
    const second = s.setDpiTable(rows, consent); void second.catch(() => undefined);
    const state = await first; await assert.rejects(second, /changed since display/);
    assert.deepEqual(state.telemetry.dpiStages, [{ x: 200, y: 300 }, { x: 400, y: 800 }, { x: 1600, y: 3200 }]); assert.equal(d.saveCalls, 1);
  } finally { await s.disconnect(); }
});

test('Gen 2 table no-op avoids SET; invalid stage counts, values and consent cause zero I/O', async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); await s.setDpiTable(rows, consent); assert.equal(d.writes().length, 0);
    const n = d.sent.length;
    await assert.rejects(s.setDpiTable(rows));
    for (const value of [[], [rows[0]], Array(3), [rows[0], { x: 8501, y: 800 }]]) await assert.rejects(s.setDpiTable(value, consent));
    assert.equal(d.sent.length, n); assert.equal(d.writes().length, 0);
  } finally { await s.disconnect(); }
});

for (const fault of ['ignored-set', 'disabled-collateral', 'count-collateral', 'active-collateral', 'polling-collateral']) test(`Gen 2 table ${fault} never produces SAVE or optimistic state`, async () => {
  const d = new Rival3Gen2Device(), s = client(d);
  try {
    await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
    if (fault === 'ignored-set') d.ignoreSettings.add(0x34);
    d.onReply = (_reply, request) => { if (request[0] === 0x34) {
      if (fault === 'disabled-collateral') d.units[9] ^= 1;
      if (fault === 'count-collateral') d.count = 2;
      if (fault === 'active-collateral') d.active = 0;
      if (fault === 'polling-collateral') d.poll = 2;
    } };
    await assert.rejects(s.setDpiTable([{ x: 200, y: 300 }, rows[1], rows[2]], consent), /readback mismatch/);
    assert.equal(d.saveCalls, 0); assert.equal(published, 0); assert.deepEqual(d.writes().map(frame => frame[0]), [0x34]);
  } finally { await s.disconnect(); }
});
