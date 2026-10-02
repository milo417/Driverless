import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const d = await vite.ssrLoadModule('/lib/protocols/setting-drafts.ts');
const state = {
  adapterId: 'darmoshark-config',
  model: 'Darmoshark M3 Pro',
  connection: 'wired',
  settingsTarget: 'dms:profile:2',
  telemetry: { activeProfile: 3, dpiX: 800 }
};
const group = { id: 'darmoshark-profile', draftScope: 'device' },
  key = 'group:darmoshark-profile';
const scoped = s => d.settingGroupDraftState(s, group);
const next = { ...state, settingsTarget: 'dms:profile:0', telemetry: { activeProfile: 1, dpiX: 1200 } };
test('only opted-in selectors use a device draft identity without mutating telemetry', () => {
  const original = structuredClone(state);
  assert.equal(d.settingGroupDraftState(state, { id: 'normal' }), state);
  assert.equal(d.settingDraftScope(scoped(state), 'same'), d.settingDraftScope(scoped(next), 'same'));
  assert.notEqual(d.settingDraftScope(state, 'same'), d.settingDraftScope(next, 'same'));
  assert.deepEqual(state, original);
});
test('an independently confirmed profile switch consumes its submitted selector draft', () => {
  const cache = new Map();
  d.rememberSettingDraft(cache, key, d.settingDraftScope(scoped(state), 'same'), 3, 1);
  assert.equal(d.confirmSettingDraft(cache, key, cache.get(key), scoped(next), 'same', true), true);
  assert.equal(cache.size, 0);
});
test('an external profile change still conflicts with the original selector baseline', () => {
  const cache = new Map();
  d.rememberSettingDraft(cache, key, d.settingDraftScope(scoped(state), 'same'), 3, 1);
  assert.equal(d.settingDraftHasConflict(cache.get(key), d.settingDraftScope(scoped(next), 'same'), 5), true);
  assert.equal(d.confirmSettingDraft(cache, key, cache.get(key), scoped(next), 'same', false), false);
});
test('a completion cannot clear a newer selector edit or a different device/session draft', () => {
  const cache = new Map();
  d.rememberSettingDraft(cache, key, d.settingDraftScope(scoped(state), 'same'), 3, 1);
  const old = cache.get(key);
  d.rememberSettingDraft(cache, key, old.scope, 3, 5);
  assert.equal(d.confirmSettingDraft(cache, key, old, scoped(next), 'same', true), false);
  const current = cache.get(key);
  assert.equal(d.confirmSettingDraft(cache, key, current, scoped(next), 'new-session', true), false);
  for (const value of [
    { ...next, model: 'Other mouse' },
    { ...next, adapterId: 'other' },
    { ...next, connection: 'receiver' }
  ])
    assert.equal(d.confirmSettingDraft(cache, key, current, scoped(value), 'same', true), false);
});
