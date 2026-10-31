import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { PrimeMiniDevice } from './helpers/steelseries-prime-mini-device.mjs';
import { PrimeWiredDevice } from './helpers/steelseries-prime-wired-device.mjs';
import { PrimePlusDevice } from './helpers/steelseries-prime-plus-device.mjs';
import { Rival5Device } from './helpers/steelseries-rival5-device.mjs';
import { Rival3Gen2Device } from './helpers/steelseries-rival3-gen2-device.mjs';
const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
// Independent original-source HID oracles and literal per-model native cycles; no production codec import.
const definitions = [
  ['prime-mini', 'PrimeMini', PrimeMiniDevice, 0x2b, 0x11, [0x90, 0xad, 0xac, 0xac, 0xac, 0xac, 0xac, 0xae, 0xab, 0xaa, 0x90]],
  ['prime-wired', 'PrimeWired', PrimeWiredDevice, 0x5d, 0x59, [0x90, 0xe1, 0xd3, 0xd3, 0xd3, 0xd3, 0xd3, 0xe6, 0xdd, 0x90]],
  ['prime-plus', 'PrimePlus', PrimePlusDevice, 0x5d, 0x59, [0x90, 0xe1, 0xd3, 0xd3, 0xd3, 0xd3, 0xd3, 0xe6, 0xdd, 0x90]],
  ['rival5', 'Rival5', Rival5Device, 0x2b, 0x11, [0x90, 0xad, 0xac, 0xac, 0xac, 0xac, 0xac, 0xae, 0xab, 0xaa, 0x90]],
  ['rival3-gen2', 'Rival3Gen2', Rival3Gen2Device, 0x2b, 0x11, [0x90, 0xb4, 0xb3, 0xb3, 0xb3, 0xb3, 0xb3, 0xad, 0xae, 0xab, 0xaa, 0x90]],
];
const families = await Promise.all(definitions.map(async ([slug, name, Device, set, save, cycle]) => {
  const api = await vite.ssrLoadModule(`/lib/protocols/steelseries-${slug}-session.ts`);
  return { slug, Device, set, save, cycle, factory: api[`createSteelSeries${name}Session`] };
}));
const consent = { confirm: true }, cases = [];
const wrongBuild = value => value.slice(0, -1) + (value.endsWith('0') ? '1' : '0');
function add(family, name, run) {
  cases.push([`${family.slug}: ${name}`, async () => {
    const d = new family.Device(), s = family.factory(d, { confirmRead: true, timeoutMs: 300 });
    try { await run(d, s); }
    finally { await s.disconnect(); assert.equal(d.opened, false); assert.equal(d.closeCalls, 1); }
  }]);
}
for (const f of families) {
  // These nine cases correspond to the45 independent pre-repair baseline observations.
  for (const phase of ['initial-wrong-hash', 'before-read', 'before-set-wrong-hash', 'before-set-other-version', 'after-set', 'after-save', 'repeat-connect', 'noop', 'cancel-firmware']) {
    add(f, `fresh identity ${phase}`, async (d, s) => {
      const original = d.firmware, changed = phase === 'before-set-other-version' ? original.replace(/^\d+\.\d+\.\d+/, '9.9.9') : wrongBuild(original);
      let published = 0; s.addEventListener('statechange', () => published++);
      if (phase === 'initial-wrong-hash') {
        d.firmware = changed; await assert.rejects(s.connect(), /firmware/i);
        assert.deepEqual(d.sent.map(row => row[0]), [0x90]); assert.equal(published, 0); return;
      }
      await s.connect(); const count = published;
      if (phase === 'cancel-firmware') d.onSend = request => { if (request[0] === 0x90) { s.cancel(); return false; } };
      else if (phase === 'after-set' || phase === 'after-save') d.onSend = request => { if (request[0] === (phase === 'after-set' ? f.set : f.save)) d.firmware = changed; };
      else d.firmware = changed;
      await assert.rejects(['before-read', 'cancel-firmware'].includes(phase) ? s.read() : phase === 'repeat-connect' ? s.connect() : s.setPollingRate(phase === 'noop' ? 1000 : 500, consent), /firmware|cancelled/i);
      assert.equal(published, count);
      assert.deepEqual(d.writes().map(row => row[0]), phase === 'after-set' ? [f.set] : phase === 'after-save' ? [f.set, f.save] : []);
      const sent = d.sent.length; await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
    });
  }
  add(f, 'version-only fresh reply cannot substitute the complete reviewed build', async (d, s) => {
    await s.connect(); d.firmware = d.firmware.replace(/\s*\+.*$/, '');
    let published = 0; s.addEventListener('statechange', () => published++);
    await assert.rejects(s.setPollingRate(500, consent), /firmware/i);
    assert.equal(d.writes().length, 0); assert.equal(published, 0);
  });
  const setters = {
    scalar: s => s.setDpi(2000, consent), stage: s => s.setDpiStage(1, 2000, consent),
    table: s => s.setDpiTable([{ x: 400, y: 400 }, { x: 800, y: 800 }, { x: 1600, y: 1600 }], consent),
    active: s => s.setActiveDpiStage(1, consent), polling: s => s.setPollingRate(500, consent),
  };
  if (f.slug === 'rival5') setters.buttons = s => s.setButtonAction(2, 'middle', consent);
  if (f.slug === 'prime-mini') setters.buttons = s => s.setButtonAction(2, 'middle', consent);
  if (f.slug === 'rival3-gen2') setters.buttons = s => s.setButtonMapping(2, 3, consent);
  for (const [name, edit] of Object.entries(setters)) add(f, `all ${name} setter preflight rejects full-build drift before SET`, async (d, s) => {
    await s.connect(); d.firmware = wrongBuild(d.firmware); const start = d.sent.length;
    await assert.rejects(edit(s), /firmware/i); assert.equal(d.writes().length, 0);
    assert.deepEqual(d.sent.slice(start).map(row => row[0]), [0x90]);
  });
  add(f, 'drift inside a configuration cycle fails before trailing publication', async (d, s) => {
    const original = d.firmware; d.onSend = request => { if (request[0] === f.cycle[1]) d.firmware = wrongBuild(original); };
    let published = 0; s.addEventListener('statechange', () => published++);
    await assert.rejects(s.connect(), /firmware/i); assert.equal(published, 0); assert.equal(d.writes().length, 0);
    assert.deepEqual(d.sent.map(row => row[0]), f.cycle);
  });
  for (const boundary of [1, 2]) add(f, `cancel firmware GET ${boundary} prevents all later traffic and ignores late reply`, async (d, s) => {
    await s.connect(); let reads = 0, publications = 0; s.addEventListener('statechange', () => publications++);
    d.onSend = request => { if (request[0] === 0x90 && ++reads === boundary) { s.cancel(); return false; } };
    await assert.rejects(s.read(), /cancelled/i); const sent = d.sent.length;
    d.emitReply(new Uint8Array(64)); await assert.rejects(s.read()); assert.equal(d.sent.length, sent);
    assert.equal(d.writes().length, 0); assert.equal(publications, 0); assert.equal(reads, boundary);
  });
  for (const fault of ['padding', 'short', 'ascii', 'timeout']) add(f, `fresh firmware ${fault} never falls back to cached identity`, async (d, s) => {
    await s.connect(); const start = d.sent.length; let published = 0; s.addEventListener('statechange', () => published++);
    d.onReply = (reply, request) => { if (request[0] !== 0x90) return;
      if (fault === 'timeout') return false;
      if (fault === 'short') { d.emitReply(reply.slice(0, 63)); return false; }
      if (fault === 'padding') reply[63] = 1;
      if (fault === 'ascii') reply[f.slug === 'prime-wired' || f.slug === 'prime-plus' ? 0 : 1] = 1;
    };
    await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.writes().length, 0); assert.equal(published, 0);
    assert.deepEqual(d.sent.slice(start).map(row => row[0]), [0x90]);
  });
  add(f, 'valid fresh firmware followed by malformed settings cannot use cached state', async (d, s) => {
    await s.connect(); let published = 0; s.addEventListener('statechange', () => published++);
    d.onReply = (reply, request) => { if (request[0] === f.cycle[1]) { d.emitReply(reply.slice(0, 3)); return false; } };
    await assert.rejects(s.setPollingRate(500, consent)); assert.equal(d.writes().length, 0); assert.equal(published, 0);
  });
  add(f, 'all native cycle boundaries retain full selector framing, raw peers and no-op reads', async (d, s) => {
    await s.connect(); assert.deepEqual(d.sent.map(row => row[0]), [...f.cycle, ...f.cycle]);
    const before = structuredClone(d.snapshot()), mapping = d.mapping?.slice(), buttons = d.buttons?.slice();
    const start = d.sent.length; await s.setPollingRate(500, consent);
    const stable = [...f.cycle, ...f.cycle], expected = [...stable, f.set, ...stable, f.save, ...stable];
    assert.deepEqual(d.sent.slice(start).map(row => row[0]), expected);
    for (const request of d.sent.filter(row => row[0] === 0x90)) assert.deepEqual([...request], [0x90, f.slug === 'prime-mini' ? 1 : 0, ...Array(62).fill(0)]);
    before.poll = 2; assert.deepEqual(d.snapshot(), before); assert.deepEqual(d.mapping, mapping); assert.deepEqual(d.buttons, buttons);
    const n = d.sent.length, writes = d.writes().length; await s.setPollingRate(500, consent);
    assert.deepEqual(d.sent.slice(n).map(row => row[0]), stable); assert.equal(d.writes().length, writes);
  });
}
test('each exact-firmware runtime independently refreshes every observation/write window', { concurrency: 8 }, async t => {
  await Promise.all(cases.map(([name, run]) => t.test(name, run)));
});
