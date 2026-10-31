import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Rival5Device } from './helpers/steelseries-rival5-device.mjs';
import { PrimeWiredDevice } from './helpers/steelseries-prime-wired-device.mjs';
import { PrimePlusDevice } from './helpers/steelseries-prime-plus-device.mjs';

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const rival = await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-codec.ts');
const prime = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-wired-codec.ts');
const rivalRuntime = await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-session.ts');
const primeRuntime = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-wired-session.ts');
const plus = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-plus-codec.ts');
const plusRuntime = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-plus-session.ts');
const consent = { confirm: true };
const rows = values => values.map(x => ({ x, y: x }));
const packet = prefix => Uint8Array.of(...prefix, ...Array(64 - prefix.length).fill(0));
const families = [
  { name: 'Rival 5', Device: Rival5Device, factory: rivalRuntime.createSteelSeriesRival5Session, encode: rival.rival5EditDpiTable,
    reply: [0xad, 3, 1, 4, 9, 18, 255, 1], expected: [0x2d, 2, 1, 0, 0xd6, 18, 255, 1], min: 100, step: 100, key: 'codes', invalid: 1, set: 0x2d, save: 0x11, get: 0xad },
  { name: 'Prime wired', Device: PrimeWiredDevice, factory: primeRuntime.createSteelSeriesPrimeWiredSession, encode: prime.primeWiredEditDpiTable,
    reply: [3, 1, 8, 0, 16, 0, 32, 0, 0xef, 0xbe, 0, 0], expected: [0x61, 2, 1, 1, 0, 0x68, 1, 32, 0, 0xef, 0xbe, 0, 0], min: 50, step: 50, key: 'units', invalid: 0xffff, set: 0x61, save: 0x59, get: 0xe1 },
  { name: 'Prime+', Device: PrimePlusDevice, factory: plusRuntime.createSteelSeriesPrimePlusSession, encode: plus.primePlusEditDpiTable,
    reply: [3, 1, 8, 0, 16, 0, 32, 0, 0xef, 0xbe, 0, 0], expected: [0x61, 2, 1, 1, 0, 0x68, 1, 32, 0, 0xef, 0xbe, 0, 0], min: 50, step: 50, key: 'units', invalid: 0xffff, set: 0x61, save: 0x59, get: 0xe1 },
];
for (const f of families) {
  const client = d => f.factory(d, { confirmRead: true, timeoutMs: 100 });
  test(`${f.name} full table uses its original encoding and preserves all disabled bytes`, () => {
    const input = packet(f.reply), before = input.slice();
    assert.deepEqual(f.encode(input, rows([f.min, 18000])), packet(f.expected)); assert.deepEqual(input, before);
  });
  test(`${f.name} samples accessor-backed table axes once before validation and encoding`, () => {
    let reads = 0;
    const changing = { get x() { return ++reads <= 3 ? 400 : 50000; }, y: 400 };
    const encoded = f.encode(packet(f.reply), [changing, { x: 800, y: 800 }]);
    assert.deepEqual(encoded, f.encode(packet(f.reply), rows([400, 800])));
    assert.equal(reads, 1);
  });
  test(`${f.name} table rejects sparse rows, split axes, active removal and unsupported values`, () => {
    for (const value of [null, {}, [], rows([800]), Array(3), [{ x: 400, y: 400 }, , { x: 800, y: 800 }],
      [null, { x: 800, y: 800 }], [{ x: 400, y: 800 }, { x: 800, y: 800 }], rows([f.min + 1, 800]), rows([18001, 800]), rows([NaN, 800]), rows([800, 800, 800, 800, 800, 800])]) {
      assert.throws(() => f.encode(packet(f.reply), value));
    }
  });
  test(`${f.name} table shrinks and expands with native reads before SAVE and preserved active slot`, async () => {
    const d = new f.Device(), s = client(d);
    try {
      const initial = await s.connect(); assert.deepEqual(initial.dpiTable, { min: f.min, max: 18000, step: f.step, minStages: 1, maxStages: 5, axes: 'linked' });
      const tail = d[f.key].slice(2), reduced = rows([f.min, 18000]);
      const state = await s.setDpiTable(reduced, consent); assert.deepEqual(state.telemetry.dpiStages, reduced);
      assert.equal(d.active, 1); assert.equal(d.poll, 1); assert.equal(d.count, 2); assert.deepEqual(d[f.key].slice(2), tail); assert.deepEqual(d.persisted, d.snapshot());
      assert.deepEqual(d.writes()[0], packet(f.expected)); assert.equal(d.saveCalls, 1);
      const expanded = rows([f.min, 18000, 400, 800, 1600]); await s.setDpiTable(expanded, consent);
      assert.equal(d.count, 5); assert.equal(d.active, 1); assert.deepEqual(d.persisted, d.snapshot()); assert.equal(d.saveCalls, 2);
      assert.deepEqual(d.writes().map(frame => frame[0]), [f.set, f.save, f.set, f.save]);
    } finally { await s.disconnect(); }
  });
  test(`${f.name} unknown enabled slots withhold table editing without inventing values`, async () => {
    const d = new f.Device(); d[f.key][0] = f.invalid; const s = client(d);
    try {
      const state = await s.connect(); assert.equal(state.dpiTable, undefined); assert.equal(state.telemetry.dpiStages, undefined);
      const n = d.sent.length; await assert.rejects(s.setDpiTable(rows([400, 800, 1600]), consent)); assert.equal(d.sent.length, n);
    } finally { await s.disconnect(); }
  });
  test(`${f.name} complete no-op avoids SET and invalid edits require no I/O`, async () => {
    const d = new f.Device(), s = client(d);
    try {
      await s.connect(); await s.setDpiTable(rows([400, 800, 1600]), consent); assert.equal(d.writes().length, 0);
      const n = d.sent.length; await assert.rejects(s.setDpiTable(rows([400, 800, 1600])));
      for (const value of [Array(3), rows([400]), rows([f.min + 1, 800]), [{ x: 400, y: 800 }, { x: 800, y: 800 }]]) await assert.rejects(s.setDpiTable(value, consent));
      assert.equal(d.sent.length, n); assert.equal(d.saveCalls, 0);
    } finally { await s.disconnect(); }
  });
  test(`${f.name} captures table input at invocation and rejects a stale queued edit`, async () => {
    const d = new f.Device(), s = client(d);
    try {
      await s.connect(); const desired = rows([f.min, 800, 1600]), first = s.setDpiTable(desired, consent); desired[0].x = 18000; desired.pop();
      const second = s.setDpiTable(rows([400, 800, 1600]), consent); void second.catch(() => undefined);
      const state = await first; await assert.rejects(second, /changed since display/); assert.deepEqual(state.telemetry.dpiStages, rows([f.min, 800, 1600])); assert.equal(d.saveCalls, 1);
    } finally { await s.disconnect(); }
  });
  test(`${f.name} ignored table SET cannot cause SAVE or optimistic publication`, async () => {
    const d = new f.Device(), s = client(d);
    try {
      await s.connect(); d.ignoreSettings.add(f.set); let publications = 0; s.addEventListener('statechange', () => publications++);
      await assert.rejects(s.setDpiTable(rows([f.min, 800, 1600]), consent), /readback mismatch/); assert.equal(d.saveCalls, 0); assert.equal(publications, 0);
    } finally { await s.disconnect(); }
  });
  test(`${f.name} disabled-slot collateral mutation is checked independently before SAVE`, async () => {
    const d = new f.Device(), s = client(d);
    try {
      await s.connect(); let changed = false;
      d.onSend = request => { if (request[0] === f.get && d.writes().some(frame => frame[0] === f.set) && !changed) { changed = true; d[f.key][4] ^= 1; } };
      await assert.rejects(s.setDpiTable(rows([f.min, 800, 1600]), consent), /readback mismatch/); assert.equal(d.saveCalls, 0);
    } finally { await s.disconnect(); }
  });
  test(`${f.name} post-SAVE drift invalidates table display without retry or rollback`, async () => {
    const d = new f.Device(), s = client(d);
    try {
      await s.connect(); let publications = 0; s.addEventListener('statechange', () => publications++);
      d.onReply = (_reply, request) => { if (request[0] === f.save) d.poll = 2; };
      await assert.rejects(s.setDpiTable(rows([f.min, 800, 1600]), consent), /post-save readback mismatch/); assert.equal(publications, 0);
      assert.deepEqual(d.writes().map(frame => frame[0]), [f.set, f.save]); const n = d.sent.length; await assert.rejects(s.setDpiTable(rows([400, 800, 1600]), consent)); assert.equal(d.sent.length, n);
    } finally { await s.disconnect(); }
  });
}
test('Prime raw table encoding rejects missing words instead of silently replacing them with zero', () => {
  assert.throws(() => prime.primeWiredEncodeDpi({ count: 2, active: 1, units: Array(5) }));
  assert.throws(() => prime.primeWiredEncodeDpi({ count: 2, active: 1, units: [8, 16, , 0, 0] }));
});

test('Prime Mini samples accessor-backed table axes once before validation and encoding', async () => {
  const mini = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-mini-codec.ts');
  const raw = packet([0xad, 3, 1, 8, 0, 16, 0, 32, 0, 0xef, 0xbe, 0, 0]);
  let reads = 0;
  const changing = { get x() { return ++reads <= 3 ? 400 : 50000; }, y: 400 };
  assert.deepEqual(mini.primeMiniEditDpiTable(raw, [changing, { x: 800, y: 800 }]), packet([0x2d, 2, 1, 8, 0, 16, 0, 32, 0, 0xef, 0xbe, 0, 0]));
  assert.equal(reads, 1);
});
