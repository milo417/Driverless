import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { GloriousProfileDevice } from './helpers/glorious-profile-device.mjs';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { createGloriousSession } = await vite.ssrLoadModule('/lib/protocols/glorious-session.ts');
const drafts = await vite.ssrLoadModule('/lib/protocols/setting-drafts.ts');
const scope = (state, group) =>
  drafts.settingDraftScope(drafts.settingGroupDraftState(state, group), 'test-session');
const value = profile => ({ fields: { profile }, color: '' });

test('Glorious consecutive stored-profile selections consume only the confirmed selector draft', async () => {
  const d = new GloriousProfileDevice(),
    s = createGloriousSession(d, { timeoutMs: 1000 }),
    cache = new Map(),
    key = 'group:gloriousStoredProfile';
  try {
    let state = await s.connect();
    const original = structuredClone(d.profiles);
    for (const profile of [2, 3, 1, 2]) {
      const group = state.settingGroups.find(g => g.id === 'gloriousStoredProfile'),
        baseline = value(group.fields[0].current);
      drafts.rememberSettingDraft(cache, key, scope(state, group), baseline, value(profile));
      const submitted = cache.get(key);
      state = await s.setSettingGroup('gloriousStoredProfile', { profile }, { confirm: true });
      const nextGroup = state.settingGroups.find(g => g.id === 'gloriousStoredProfile');
      assert.equal(
        drafts.confirmSettingDraft(
          cache,
          key,
          submitted,
          drafts.settingGroupDraftState(state, nextGroup),
          'test-session',
          true
        ),
        true
      );
      assert.equal(cache.size, 0);
      assert.equal(d.active, 3);
      assert.deepEqual(d.profiles, original);
    }
    assert.ok(d.sends.every(row => row.id === 5));
    assert.equal(state.telemetry?.activeProfile, undefined);
  } finally {
    await s.disconnect();
  }
});

test('Glorious ordinary setting drafts retain their profile identity', async () => {
  const d = new GloriousProfileDevice(),
    s = createGloriousSession(d, { timeoutMs: 1000 });
  try {
    const first = await s.connect(),
      next = await s.setSettingGroup('gloriousStoredProfile', { profile: 2 }, { confirm: true });
    const ordinary = {
      id: 'ordinary',
      section: 'performance',
      label: { zh: '普通设置', en: 'Ordinary setting' },
      fields: []
    };
    assert.notEqual(scope(first, ordinary), scope(next, ordinary));
    assert.equal(drafts.settingGroupDraftState(first, ordinary), first);
  } finally {
    await s.disconnect();
  }
});

test('Glorious selector remains bounded to three reviewed stored profiles without device writes', async () => {
  const d = new GloriousProfileDevice(),
    s = createGloriousSession(d, { timeoutMs: 1000 });
  try {
    const state = await s.connect();
    assert.deepEqual(state.settingGroups[0].fields[0].options, [1, 2, 3]);
    const count = d.sends.length;
    for (const profile of [-1, 0, 4, NaN, 1.5, '2'])
      await assert.rejects(() => s.setSettingGroup('gloriousStoredProfile', { profile }, { confirm: true }));
    assert.equal(d.sends.length, count);
    assert.equal(d.active, 3);
  } finally {
    await s.disconnect();
  }
});
