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
const timer = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => timer(fn, ms === 10 ? 1 : ms, ...args);
after(async () => {
  globalThis.setTimeout = timer;
  await vite.close();
});
const codec = await vite.ssrLoadModule('/lib/protocols/pwnage-power-codec.ts');
const { createMouseSession } = await vite.ssrLoadModule('/lib/protocols/registry.ts');
const { PWNAGE_MODELS } = await vite.ssrLoadModule('/lib/protocols/pwnage-models.ts');
const fixture = JSON.parse(
  await readFile(new URL('./fixtures/pwnage-native-power.json', import.meta.url), 'utf8')
);
const yes = { confirm: true },
  draft = { lightSeconds: 600, deepEnabled: 1, deepSeconds: 3600 };
function make(pid = 0x2005) {
  const d = new Device();
  d.productId = pid;
  d.lightSleepSupported = true;
  d.profiles.forEach(p => (p.sleep = 1800));
  return d;
}
const session = d => createMouseSession(d, { timeoutMs: 1000 });
const group = state => state.settingGroups?.find(g => g.id === 'pwnage-power');
for (const [i, row] of fixture.vectors.entries())
  test(`native sleep caller ${i + 1}: order, bytes, disabled sentinel and limits`, () => {
    const planned = codec.planPwnagePower(row.profile, {
      lightSeconds: row.light,
      deepEnabled: row.enabled,
      deepSeconds: row.deep
    });
    assert.deepEqual(
      planned.packets.map(p => [...p]),
      row.frames
    );
    assert.deepEqual(
      ['light', 'deep'].map(field => [...codec.encodePwnagePowerRead(field, row.profile)]),
      row.reads
    );
    for (const [index, field] of ['light', 'deep'].entries()) {
      const response = Uint8Array.from(row.frames[index]);
      response[0] = 0xa1;
      response[5] |= 0x80;
      assert.equal(
        codec.decodePwnagePowerValue(field, response),
        field === 'light' ? row.light : row.enabled ? row.deep : 65535
      );
    }
  });
for (const model of PWNAGE_MODELS)
  for (const pid of [model.wired, model.receiver])
    test(`${model.model} ${pid}: coupled sleep uses existing session and profile`, async () => {
      const d = make(pid);
      d.profile = 1;
      const untouched = structuredClone(d.profiles[0]),
        s = session(d);
      try {
        const initial = await s.connect();
        assert.ok(group(initial));
        assert.equal(
          initial.settingGroups.some(g => g.id === 'pwnage-sleep'),
          false
        );
        const changed = await s.setSettingGroup('pwnage-power', draft, yes);
        assert.equal(changed.telemetry.sleepTimeoutSeconds, 3600);
        assert.equal(d.writes().length, 2);
        const native = fixture.vectors.find(
          row => row.profile === 1 && row.light === 600 && row.deep === 3600 && row.enabled === 1
        );
        assert.deepEqual(
          d.writes().map(p => [...p]),
          native.frames
        );
        assert.deepEqual(d.profiles[0], untouched);
        assert.equal(d.profiles[1].light, 600);
        assert.equal(d.profiles[1].sleep, 3600);
        const off = await s.setSettingGroup(
          'pwnage-power',
          { lightSeconds: 30, deepEnabled: 0, deepSeconds: 1800 },
          yes
        );
        assert.equal(off.telemetry.sleepTimeoutSeconds, null);
        assert.equal(d.profiles[1].sleep, 65535);
        assert.equal(d.writes().length, 4);
        assert.equal(group(off).fields.find(f => f.key === 'deepEnabled').current, 0);
        assert.equal(group(off).fields.find(f => f.key === 'deepSeconds').current, 1800);
        const draftOnly = await s.setSettingGroup(
          'pwnage-power',
          { lightSeconds: 30, deepEnabled: 0, deepSeconds: 3600 },
          yes
        );
        assert.equal(d.writes().length, 4);
        assert.equal(group(draftOnly).fields.find(f => f.key === 'deepSeconds').current, 3600);
        assert.equal(draftOnly.telemetry.sleepTimeoutSeconds, null);
      } finally {
        await s.disconnect();
      }
    });
test('invalid coupled drafts never perform I/O', async () => {
  const d = make(),
    s = session(d);
  await s.connect();
  const calls = d.sends.length;
  for (const values of [
    { ...draft, lightSeconds: 0 },
    { ...draft, lightSeconds: 64801 },
    { ...draft, deepSeconds: 64802 },
    { ...draft, deepSeconds: 600 },
    { ...draft, deepEnabled: 2 },
    { ...draft, extra: 1 },
    { ...draft, lightSeconds: 1.5 }
  ])
    await assert.rejects(s.setSettingGroup('pwnage-power', values, yes));
  await assert.rejects(s.setSettingGroup('pwnage-power', draft));
  assert.equal(d.sends.length, calls);
  await s.disconnect();
});
test('confirmed disabled sleep retains the submitted client draft without a false UI conflict', async () => {
  const d = make(),
    s = session(d);
  await s.connect();
  await s.setSettingGroup('pwnage-power', draft, yes);
  const disabled = { ...draft, deepEnabled: 0 },
    state = await s.setSettingGroup('pwnage-power', disabled, yes);
  assert.deepEqual(Object.fromEntries(group(state).fields.map(f => [f.key, f.current])), disabled);
  assert.equal(state.telemetry.sleepTimeoutSeconds, null);
  assert.equal(d.profiles[0].sleep, 65535);
  assert.equal(d.writes().length, 4);
  await s.disconnect();
});
test('future deep timeout is session-local and isolated by profile', async () => {
  const d = make();
  d.profiles.forEach(p => (p.sleep = 65535));
  const s = session(d);
  await s.connect();
  await s.setSettingGroup('pwnage-power', { lightSeconds: 30, deepEnabled: 0, deepSeconds: 7200 }, yes);
  d.profile = 1;
  const other = await s.read();
  assert.equal(group(other).fields.find(f => f.key === 'deepSeconds').current, 1800);
  await s.setSettingGroup('pwnage-power', { lightSeconds: 30, deepEnabled: 0, deepSeconds: 5400 }, yes);
  d.profile = 0;
  const original = await s.read();
  assert.equal(group(original).fields.find(f => f.key === 'deepSeconds').current, 7200);
  assert.equal(d.writes().length, 0);
  await s.disconnect();
  const fresh = session(d),
    state = await fresh.connect();
  assert.equal(group(state).fields.find(f => f.key === 'deepSeconds').current, 1800);
  assert.equal(state.telemetry.sleepTimeoutSeconds, null);
  await fresh.disconnect();
});
for (const fail of ['light', 'deep'])
  test(`ignored ${fail} SET stops at the exact sleep step without replay`, async () => {
    const d = make(),
      s = session(d);
    await s.connect();
    d.onSend = q => (q[4] === 0 && q[5] === (fail === 'light' ? 22 : 7) ? false : undefined);
    await assert.rejects(
      s.setSettingGroup('pwnage-power', draft, yes),
      new RegExp('step ' + (fail === 'light' ? 1 : 2) + '/2')
    );
    assert.equal(d.writes().length, fail === 'light' ? 1 : 2);
    assert.equal(d.profiles[0].light, fail === 'light' ? 30 : 600);
    assert.equal(d.profiles[0].sleep, 1800);
    await assert.rejects(s.setMotionSync(false, yes));
    await s.disconnect();
  });
for (const pid of [0x2001, 0x2005])
  test(`coupled power GET failure on ${pid} never falls back to unsafe legacy writes`, async () => {
    const d = make(pid),
      s = session(d);
    await s.connect();
    d.unsupported.add('0:150');
    const state = await s.read();
    assert.equal(group(state), undefined);
    assert.equal(
      state.settingGroups.some(g => g.id === 'pwnage-sleep'),
      false
    );
    assert.ok(state.featureIssues.some(x => x.feature === 'power'));
    assert.equal((await s.setMotionSync(false, yes)).motionSync.current, false);
    await assert.rejects(s.setSettingGroup('pwnage-power', draft, yes));
    d.unsupported.clear();
    assert.ok(group(await s.read()));
    await s.disconnect();
  });
test('deep GET failure preserves independent sensor controls and raw power uncertainty', async () => {
  const d = make(),
    s = session(d);
  d.unsupported.add('0:135');
  const state = await s.connect();
  assert.equal(group(state), undefined);
  assert.equal(state.telemetry.sleepTimeoutSeconds, undefined);
  assert.equal((await s.setPollingRate(500, yes)).pollingRate.current, 500);
  await s.disconnect();
});
test('profile change after first sleep SET prevents the second SET', async () => {
  const d = make(),
    s = session(d);
  await s.connect();
  d.onWrite = q => {
    if (q[5] === 22) d.profile = 1;
  };
  await assert.rejects(s.setSettingGroup('pwnage-power', draft, yes), /profile changed/);
  assert.equal(d.writes().length, 1);
  assert.equal(d.profiles[0].light, 600);
  assert.equal(d.profiles[1].sleep, 1800);
  await s.disconnect();
});
test('unknown coupled sleep values affect power only', async () => {
  const d = make(0x2001),
    s = session(d);
  d.profiles[0].sleep = 65534;
  const state = await s.connect();
  assert.equal(group(state), undefined);
  assert.equal(
    state.settingGroups.some(g => g.id === 'pwnage-sleep'),
    false
  );
  assert.equal((await s.setPollingRate(2000, yes)).pollingRate.current, 2000);
  await s.disconnect();
});
