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
const nativeTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => nativeTimeout(fn, ms === 10 ? 1 : ms, ...args);
after(async () => {
  globalThis.setTimeout = nativeTimeout;
  await vite.close();
});
const codec = await vite.ssrLoadModule('/lib/protocols/pwnage-codec.ts');
const { PWNAGE_MODELS } = await vite.ssrLoadModule('/lib/protocols/pwnage-models.ts');
const { createMouseSession, matchRuntimeAdapter } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/pwnage-native-family.json', import.meta.url), 'utf8')
);
const yes = { confirm: true },
  session = d => createMouseSession(d, { timeoutMs: 1000 });
test('shared family has exact native filters and unchanged common module references', () => {
  assert.equal(PWNAGE_MODELS.length, oracle.models.length);
  for (const [index, row] of PWNAGE_MODELS.entries()) {
    const source = oracle.models[index];
    assert.equal(row.model, 'Pwnage ' + source.title);
    assert.equal(row.wired, source.wired);
    assert.equal(row.receiver, source.receiver);
    assert.ok(source.sameTransport);
  }
  for (const list of Object.values(oracle.modules))
    for (const name of oracle.common) assert.ok(list.includes(name));
});
test('angle and ripple frames equal independently executed native UI handlers', () => {
  for (const row of oracle.vectors) {
    assert.deepEqual([...codec.encodePwnageRead(row.kind, row.profile)], row.get);
    assert.deepEqual([...codec.encodePwnageWrite(row.kind, row.profile, row.enabled)], row.set);
    const reply = Uint8Array.from(row.get);
    reply[0] = 0xa1;
    reply[7] = row.enabled;
    assert.equal(
      codec.decodePwnageValue(
        row.kind,
        codec.decodePwnageReply(new DataView(reply.buffer), Uint8Array.from(row.get))
      ),
      row.enabled
    );
  }
});
const trinity = PWNAGE_MODELS.find(model => model.model === 'Pwnage Trinity');
for (const [model, connection, pid] of [
  [PWNAGE_MODELS[0], 'wired', PWNAGE_MODELS[0].wired],
  [trinity, 'receiver', trinity.receiver]
])
  for (const profile of [0, 1])
    test(`${model.model} ${connection} profile ${profile} uses one shared settings implementation`, async () => {
      const d = new Device();
      d.productId = pid;
      d.profile = profile;
      const s = session(d);
      try {
        const candidate = matchRuntimeAdapter(d);
        assert.equal(candidate.model, model.model);
        assert.equal(candidate.connection, connection);
        const state = await s.connect(),
          untouched = structuredClone(d.profiles[1 - profile]);
        assert.equal(state.model, model.model);
        assert.ok(state.dpiTable);
        assert.ok(state.buttonActions);
        assert.equal(state.hardwareVerified, false);
        if (!model.legacySleep) {
          assert.equal(state.telemetry.sleepTimeoutSeconds, undefined);
          assert.equal(
            d.sends.some(q => q[4] === 0 && q[5] === 0x87),
            false
          );
          assert.ok(state.featureIssues.some(x => x.feature === 'power' && x.kind === 'limitation'));
        }
        assert.equal((await s.setPollingRate(8000, yes)).pollingRate.current, 8000);
        assert.equal((await s.setLiftOffDistance(0.7, yes)).liftOffDistance.current, 0.7);
        assert.equal((await s.setMotionSync(false, yes)).motionSync.current, false);
        assert.equal((await s.setAngleSnapping(true, yes)).angleSnapping.current, true);
        const ripple = await s.setSettingGroup('pwnage-ripple', { enabled: 1 }, yes);
        assert.equal(ripple.settingGroups.find(g => g.id === 'pwnage-ripple').fields[0].current, 1);
        const dpi = await s.setDpiTable(
          [
            { x: 1200, y: 1600 },
            { x: 800, y: 900 }
          ],
          yes
        );
        assert.deepEqual(dpi.telemetry.dpiStages, [
          { x: 1200, y: 1600 },
          { x: 800, y: 900 }
        ]);
        const color = await s.setDpiColor(1, { r: 12, g: 34, b: 56 }, yes);
        assert.deepEqual(color.dpiColors.colors[0], { r: 12, g: 34, b: 56 });
        const buttons = await s.setKeyboardBinding(4, { usage: 4, modifiers: 1 }, yes);
        assert.deepEqual(buttons.buttonActions.buttons.find(b => b.id === 4).keyboard, {
          usage: 4,
          modifiers: 1
        });
        assert.equal(d.writes().length, 10);
        assert.ok(d.writes().every(q => q[6] === profile + 1));
        assert.deepEqual(d.profiles[1 - profile], untouched);
        const original = oracle.vectors.find(
          v => v.kind === 'angle-snapping' && v.profile === profile && v.enabled === 1
        );
        assert.deepEqual([...d.writes().find(q => q[4] === 1 && q[5] === 4)], original.set);
      } finally {
        await s.disconnect();
      }
    });
for (const command of [0x84, 0x8a])
  test(`optional native boolean GET ${command} leaves DPI and rate usable`, async () => {
    const d = new Device();
    d.productId = 0x2005;
    d.unsupported.add(`1:${command}`);
    const s = session(d);
    try {
      const state = await s.connect();
      assert.ok(state.dpi);
      assert.ok(state.pollingRate);
      assert.ok(state.featureIssues.some(x => x.feature === 'sensor'));
      assert.equal((await s.setPollingRate(500, yes)).pollingRate.current, 500);
      d.unsupported.clear();
      const recovered = await s.read();
      assert.ok(recovered.angleSnapping);
      assert.ok(recovered.settingGroups.some(g => g.id === 'pwnage-ripple'));
    } finally {
      await s.disconnect();
    }
  });
