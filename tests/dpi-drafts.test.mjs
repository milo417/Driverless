import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const {
  createDpiDraftStore,
  projectDpiDraft,
  captureDpiSubmission,
  retainedDpiDraftsFor,
  dpiScalarSource,
  dpiTableSource,
  dpiDraftKey,
  activeDpiDraftKeys
} = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
const source = (extra = {}) => ({
  scope: 'device-a/session-1/profile-1/bank-1',
  field: 'stage:1',
  label: 'DPI 1',
  value: 400,
  binding: 'x:50..26000',
  ...extra
});
const edit = (store, src, raw) => store.dispatch({ type: 'edit', source: src, raw });
const observe = (store, ...sources) => store.dispatch({ type: 'observe', sources });
const get = (store, src) => projectDpiDraft(store.getSnapshot(), src);

test('empty and intermediate strings survive remounts, failed reads and unchanged refreshes', () => {
  const device = {},
    store = retainedDpiDraftsFor(device),
    src = source();
  edit(store, src, '');
  observe(store, src);
  assert.equal(get(store, src).raw, '');
  assert.equal(get(store, src).dirty, true);
  assert.equal(retainedDpiDraftsFor(device), store);
  assert.equal(get(retainedDpiDraftsFor({}), src).raw, '400');
  edit(store, src, '065');
  assert.equal(get(store, src).raw, '065');
  assert.equal(get(store, src).raw, '065');
});

test('confirming one stage preserves others and consumed text never becomes dirty again', () => {
  const store = createDpiDraftStore(),
    one = source(),
    three = source({ field: 'stage:3', value: 1600 });
  edit(store, one, '600');
  edit(store, three, '1800');
  const submission = captureDpiSubmission(store, one),
    after = { ...one, value: 600 };
  store.dispatch({ type: 'confirm', submission, source: after });
  observe(store, after, three);
  assert.equal(get(store, after).dirty, false);
  assert.equal(get(store, three).raw, '1800');
  assert.equal(get(store, three).conflict, false);
  const remote = { ...after, value: 1000 };
  observe(store, remote);
  assert.equal(get(store, remote).raw, '1000');
  assert.equal(get(store, remote).dirty, false);
});

test('a successful old submission preserves newer input and rebases it onto its own confirmed write', () => {
  const store = createDpiDraftStore(),
    src = source();
  edit(store, src, '600');
  const submission = captureDpiSubmission(store, src);
  edit(store, src, '900');
  const after = { ...src, value: 600 };
  store.dispatch({ type: 'confirm', submission, source: after });
  observe(store, after);
  assert.deepEqual(get(store, after), { raw: '900', version: 2, dirty: true, conflict: false });
});

test('a completion with a mismatched observed value cannot consume the submitted text', () => {
  const store = createDpiDraftStore(),
    src = source();
  edit(store, src, '600');
  const submission = captureDpiSubmission(store, src);
  store.dispatch({ type: 'confirm', submission, source: { ...src, value: 500 } });
  assert.equal(get(store, src).raw, '600');
  assert.equal(get(store, src).dirty, true);
});

test('a field absent from a refreshed DPI table cannot confirm or hide its retained draft', () => {
  const state = {
    adapterId: 'test',
    model: 'Mouse',
    settingsTarget: 'profile:1',
    dpiTable: { min: 50, max: 26000, step: 50, minStages: 1, maxStages: 6, axes: 'independent' },
    telemetry: {
      activeStage: 1,
      dpiStages: [
        { x: 400, y: 450 },
        { x: 800, y: 850 },
        { x: 1600, y: 1650 }
      ]
    }
  };
  const store = createDpiDraftStore(),
    third = dpiTableSource(state, 'session', { stage: 3, axis: 'x' });
  edit(store, third, '1800');
  const refreshed = {
    ...state,
    telemetry: { ...state.telemetry, dpiStages: state.telemetry.dpiStages.slice(0, 2) }
  };
  const missing = dpiTableSource(refreshed, 'session', { stage: 3, axis: 'x' });
  observe(store, missing);
  const submission = captureDpiSubmission(store, missing);
  store.dispatch({ type: 'confirm', submission, source: missing });
  assert.equal(get(store, missing).raw, '1800', 'an absent readback is not confirmation of this input');
  assert.equal(
    activeDpiDraftKeys(refreshed, 'session', store.getSnapshot()).includes(dpiDraftKey(missing)),
    false,
    'hidden rows belong in the retained-draft archive'
  );
});

test('a scalar edit follows the reported active-stage target even without duplicate telemetry', () => {
  const state = {
    adapterId: 'test',
    model: 'Mouse',
    dpi: { current: 400, axes: 'x', min: 50, max: 26000, step: 50 },
    activeDpiStage: { current: 1, options: [1, 2] },
    telemetry: { dpiX: 400 }
  };
  const first = dpiScalarSource(state, 'session');
  const second = dpiScalarSource(
    { ...state, activeDpiStage: { ...state.activeDpiStage, current: 2 } },
    'session'
  );
  const store = createDpiDraftStore();
  edit(store, first, '600');
  assert.notEqual(dpiDraftKey(first), dpiDraftKey(second));
  assert.equal(
    get(store, second).raw,
    '400',
    'equal observed values must not transfer the edit to another active stage'
  );
});

test('external edits and linked Y drift require review while unrelated fields follow readback', () => {
  const store = createDpiDraftStore(),
    src = source({ value: 800, linkedY: 800 });
  edit(store, src, '1200');
  const remote = { ...src, linkedY: 850 };
  observe(store, remote);
  assert.equal(get(store, remote).raw, '1200');
  assert.equal(get(store, remote).conflict, true);
  assert.equal(get(store, source({ field: 'stage:2', value: 2400 })).raw, '2400');
  store.dispatch({ type: 'review', source: remote });
  assert.equal(get(store, remote).conflict, false);
  assert.equal(get(store, remote).dirty, true);
  const converged = { ...remote, value: 1200, linkedY: 1200 };
  observe(store, converged);
  assert.equal(get(store, converged).dirty, false);
});

test('a different connection, profile, bank or rule never silently inherits or confirms an old draft', () => {
  const store = createDpiDraftStore(),
    src = source();
  edit(store, src, '600');
  const submission = captureDpiSubmission(store, src);
  for (const scope of [
    'device-b/session-1/profile-1/bank-1',
    'device-a/session-2/profile-1/bank-1',
    'device-a/session-1/profile-2/bank-1',
    'device-a/session-1/profile-1/bank-2'
  ]) {
    const other = { ...src, scope };
    assert.equal(get(store, other).raw, '400');
    store.dispatch({ type: 'confirm', submission, source: { ...other, value: 600 } });
    assert.equal(get(store, src).raw, '600');
  }
  const changedRules = { ...src, binding: 'linked:50..12000' };
  observe(store, changedRules);
  assert.equal(get(store, changedRules).conflict, true);
  store.dispatch({ type: 'review', source: changedRules });
  assert.equal(get(store, changedRules).raw, '600');
  assert.equal(get(store, changedRules).conflict, false);
});

test('scalar active-stage targets and table axis strings retain distinct baselines', () => {
  const state = {
    adapterId: 'test',
    model: 'Mouse',
    settingsTarget: 'profile:1',
    dpi: { current: 400, axes: 'x', min: 50, max: 26000, step: 50 },
    dpiTable: { min: 50, max: 26000, step: 50, minStages: 1, maxStages: 6, axes: 'independent' },
    telemetry: {
      activeStage: 1,
      dpiStages: [
        { x: 400, y: 450 },
        { x: 800, y: 850 }
      ]
    }
  };
  const store = createDpiDraftStore(),
    current = dpiScalarSource(state, 'one');
  edit(store, current, '600');
  const otherStage = dpiScalarSource(
    { ...state, telemetry: { ...state.telemetry, activeStage: 2 }, dpi: { ...state.dpi, current: 800 } },
    'one'
  );
  assert.equal(get(store, otherStage).raw, '800');
  const x = dpiTableSource(state, 'one', { stage: 1, axis: 'x' });
  edit(store, x, '');
  assert.equal(get(store, x).raw, '');
  assert.equal(get(store, dpiTableSource(state, 'one', { stage: 1, axis: 'y' })).raw, '450');
  assert.notEqual(dpiTableSource(state, 'two', 'count').scope, x.scope);
});

test('cross-target scalar proof preserves newer edits, stages, source/rule changes and siblings', () => {
  const before = {
    adapterId: 'fixture',
    model: 'mouse',
    connection: 'receiver',
    settingsTarget: 'onboard:3',
    dpi: { current: 800, min: 100, max: 3200, step: 50, axes: 'x' },
    telemetry: { activeProfile: 3, dpiX: 800 }
  };
  const after = {
    ...before,
    settingsTarget: 'software',
    dpi: { ...before.dpi, current: 1600 },
    telemetry: { dpiX: 1600, battery: 45 }
  };
  const result = {
    state: after,
    transition: {
      before,
      fromTarget: before.settingsTarget,
      toTarget: after.settingsTarget,
      intent: { kind: 'scalar', setting: 'dpi', value: 1600 }
    }
  };
  for (const scenario of [
    'own',
    'newer',
    'away-back',
    'stage',
    'changed-before-value',
    'changed-before-rule',
    'changed-after-rule',
    'changed-session',
    'changed-link',
    'changed-intent',
    'wrong-destination',
    'missing-proof'
  ]) {
    const store = createDpiDraftStore();
    const original =
      scenario === 'stage'
        ? { ...dpiScalarSource(before, 'same'), field: 'stage:1' }
        : dpiScalarSource(before, 'same');
    edit(store, original, '1600');
    const submission = captureDpiSubmission(store, original);
    const sibling = { ...original, field: 'table:1:x' };
    edit(store, sibling, '2000');
    if (scenario === 'newer' || scenario === 'away-back') edit(store, original, '2000');
    if (scenario === 'away-back') edit(store, original, '1600');
    const accepted = structuredClone(result);
    if (scenario === 'changed-before-value') accepted.transition.before.dpi.current = 1200;
    if (scenario === 'changed-before-rule') accepted.transition.before.dpi.step = 100;
    if (scenario === 'changed-after-rule') accepted.state.dpi.step = 100;
    if (scenario === 'changed-link') accepted.state.connection = 'wired';
    if (scenario === 'changed-intent')
      accepted.transition.intent = { kind: 'settingGroup', groupId: 'xy', values: { x: 1600 } };
    if (scenario === 'wrong-destination') accepted.transition.toTarget = 'different';
    if (scenario === 'missing-proof') delete accepted.transition;
    const sessionId = scenario === 'changed-session' ? 'different' : 'same';
    store.dispatch({
      type: 'confirm',
      submission,
      source: dpiScalarSource(accepted.state, sessionId),
      result: accepted,
      sessionId
    });
    assert.equal(!!store.getSnapshot().cells[dpiDraftKey(original)], scenario !== 'own', scenario);
    assert.ok(store.getSnapshot().cells[dpiDraftKey(sibling)], `${scenario}: table sibling`);
  }
});
