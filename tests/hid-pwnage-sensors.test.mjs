import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { PwnageMemoryDevice as Device } from './helpers/pwnage-memory-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
const codec = await vite.ssrLoadModule('/lib/protocols/pwnage-codec.ts');
const { createMouseSession } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const { encodeAulaSetting } = await vite.ssrLoadModule('/lib/protocols/aula-codec.ts');
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/pwnage-native-sensors.json', import.meta.url), 'utf8')
);
const timeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => timeout(fn, ms === 10 ? 1 : ms, ...args);
after(async () => {
  globalThis.setTimeout = timeout;
  await vite.close();
});
const hex = b => Buffer.from(b).toString('hex'),
  yes = { confirm: true },
  kind = name => (name.includes('polling') ? 'polling-rate' : 'lod');
async function connect(d = new Device()) {
  const s = createMouseSession(d, { timeoutMs: 1000 });
  const state = await s.connect();
  return { d, s, state };
}
for (const [i, v] of oracle.vectors.entries())
  test(`Pwnage native sensor command ${i + 1}`, () => {
    const packet = v.name.startsWith('set_')
      ? codec.encodePwnageWrite(kind(v.name), ...v.args)
      : codec.encodePwnageRead(kind(v.name), ...v.args);
    assert.equal(hex(packet), v.hex);
  });
for (const [i, v] of oracle.responses.entries())
  test(`Pwnage native sensor parser ${i + 1}`, () => {
    const k = kind(v.kind),
      bytes = Uint8Array.from(Buffer.from(v.hex, 'hex')),
      backing = new Uint8Array(75);
    backing.set(bytes, 4);
    const value = codec.decodePwnageValue(
      k,
      codec.decodePwnageReply(new DataView(backing.buffer, 4, 64), codec.encodePwnageRead(k, v.profile))
    );
    assert.equal(value, v.value);
    assert.ok(Math.abs(value - v.parsed) < 0.000001);
  });
test('native family differences stay explicit: 8000Hz and fractional LOD have distinct codes', () => {
  assert.equal(codec.encodePwnageWrite('polling-rate', 0, 8000)[7], 128);
  assert.equal(encodeAulaSetting('polling-rate', 8000)[5], 64);
  assert.equal(codec.encodePwnageWrite('lod', 0, 0.7)[7], 135);
  for (const value of [0, 0.699, 0.8, 3, NaN]) assert.throws(() => codec.encodePwnageWrite('lod', 0, value));
  for (const value of [0, 333, 16000, NaN])
    assert.throws(() => codec.encodePwnageWrite('polling-rate', 0, value));
});
for (const pid of [0x2001, 0x2002])
  for (const profile of [0, 1, 4])
    test(`Pwnage ${pid} profile ${profile} LOD and rate preserve all other settings`, async () => {
      const d = new Device();
      d.productId = pid;
      d.profile = profile;
      const { s, state } = await connect(d);
      const before = structuredClone(d.profiles);
      try {
        assert.deepEqual(state.liftOffDistance.options, [0.7, 1, 2]);
        assert.deepEqual(state.pollingRate.options, [125, 250, 500, 1000, 2000, 4000, 8000]);
        let after = await s.setLiftOffDistance(0.7, yes);
        assert.equal(after.liftOffDistance.current, 0.7);
        assert.equal(after.pollingRate.current, 1000);
        assert.equal(d.writes().length, 1);
        assert.equal(
          hex(d.writes()[0]),
          oracle.vectors.find(v => v.name === 'set_lod_setting' && v.args[0] === profile && v.args[1] === 0.7)
            .hex
        );
        after = await s.setPollingRate(8000, yes);
        assert.equal(after.pollingRate.current, 8000);
        assert.equal(after.liftOffDistance.current, 0.7);
        assert.equal(after.telemetry.sleepTimeoutSeconds, 30);
        assert.equal(d.writes().length, 2);
        assert.equal(
          hex(d.writes()[1]),
          oracle.vectors.find(
            v => v.name === 'set_device_polling_info' && v.args[0] === profile && v.args[1] === 8000
          ).hex
        );
        for (let i = 0; i < d.profiles.length; i++)
          assert.deepEqual(d.profiles[i], i === profile ? { ...before[i], lod: 135, rate: 128 } : before[i]);
        assert.ok(d.sends.filter(b => b[5] === 0x88).length >= 6);
        assert.ok(d.sends.filter(b => b[5] === 0x80).length >= 6);
      } finally {
        await s.disconnect();
      }
    });
for (const command of [0x80, 0x88])
  test(`Pwnage optional sensor ${command} failure leaves independent settings live`, async () => {
    const d = new Device();
    d.unsupported.add(`1:${command}`);
    const { s, state } = await connect(d);
    try {
      assert.equal(state[command === 0x80 ? 'pollingRate' : 'liftOffDistance'], undefined);
      assert.equal(state.featureIssues.length, 1);
      if (command === 0x80) await s.setLiftOffDistance(2, yes);
      else await s.setPollingRate(2000, yes);
      await s.setMotionSync(false, yes);
      assert.equal(d.writes().length, 2);
      assert.equal(d.opened, true);
      d.unsupported.clear();
      const recovered = await s.read();
      assert.ok(recovered.pollingRate);
      assert.ok(recovered.liftOffDistance);
      assert.equal(recovered.featureIssues, undefined);
    } finally {
      await s.disconnect();
    }
  });
for (const fault of ['ignored', 'profile', 'neighbor', 'lost-lod'])
  test(`Pwnage sensor ${fault} never accepts an ACK as independent confirmation`, async () => {
    const { d, s } = await connect();
    try {
      if (fault === 'ignored') d.ignoreWrites = true;
      if (fault === 'profile') d.onWrite = () => (d.profile = 1);
      if (fault === 'neighbor') d.onWrite = () => (d.profiles[0].rate = 64);
      if (fault === 'lost-lod') d.onWrite = () => d.unsupported.add(0x88);
      await assert.rejects(s.setLiftOffDistance(0.7, yes), /readback|profile/);
      assert.equal(d.writes().length, 1);
      await assert.rejects(s.setPollingRate(500, yes), /Read/);
      assert.equal(d.writes().length, 1);
    } finally {
      await s.disconnect();
    }
  });
test('Pwnage stale queued sensor edits, invalid drafts and same values do not send hidden writes', async () => {
  const { d, s } = await connect();
  try {
    const count = d.sends.length;
    for (const call of [
      () => s.setPollingRate(333, yes),
      () => s.setLiftOffDistance(3, yes),
      () => s.setPollingRate(8000),
      () => s.setLiftOffDistance(0.7)
    ])
      await assert.rejects(call);
    assert.equal(d.sends.length, count);
    await s.setLiftOffDistance(1, yes);
    await s.setPollingRate(1000, yes);
    assert.equal(d.writes().length, 0);
    const first = s.setPollingRate(4000, yes),
      second = s.setLiftOffDistance(2, yes);
    const results = await Promise.allSettled([first, second]);
    assert.equal(results[0].status, 'fulfilled');
    assert.equal(results[1].status, 'rejected');
    assert.equal(d.writes().length, 1);
  } finally {
    await s.disconnect();
  }
});
