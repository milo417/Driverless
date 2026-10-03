import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { visibleMarkup } from './helpers/visible-markup.mjs';
const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const drafts = await vite.ssrLoadModule('/lib/protocols/setting-drafts.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const label = zh => ({ zh, en: zh });
const state = {
  adapterId: 'fixture',
  model: 'Settings mouse',
  protocolVersion: 'fixture',
  hardwareVerified: false,
  writeMode: 'experimental-device',
  settingsTarget: 'internal-target',
  telemetry: { activeProfile: 0 },
  angleTuning: { current: 0, min: -30, max: 30, step: 1 },
  sleepTimeout: { current: 5, min: 1, max: 60, step: 1 },
  settingGroups: [
    {
      id: 'click',
      label: label('防误触发'),
      section: 'performance',
      fields: [{ key: 'level', label: label('等级'), kind: 'number', current: 2, options: [1, 2, 3] }]
    }
  ],
  dpiColors: { colors: [{ r: 255, g: 0, b: 0 }] },
  buttonMappings: {
    buttons: [
      { id: 1, current: 1, options: [1] },
      { id: 4, current: 4, options: [1, 2, 3, 4, 5] }
    ]
  }
};
const entries = [
  ['sensor:angleTuning', '0', '017'],
  ['sensor:sleepTimeout', '5', '6'],
  ['group:click', { fields: { level: 2 }, color: '' }, { fields: { level: 1 }, color: '' }],
  ['color:1', '#ff0000', '#ABCDEF'],
  ['mapping:4', '4', '5']
];
const seeded = () => {
  const cache = new Map();
  for (const [key, before, value] of entries)
    drafts.rememberSettingDraft(cache, key, drafts.settingDraftScope(state, 'one'), before, value);
  return cache;
};
const render = (next, cache, tab = 'performance', session = 'one') =>
  visibleMarkup(
    renderToStaticMarkup(
      React.createElement(HardwareControls, {
        ...hardwareControlsProps(),
        state: next,
        connected: true,
        initialTab: tab,
        settingDraftCache: cache,
        dpiSessionId: session,
        onApply() {
          throw Error('Render cannot write');
        },
        onApplyCommand() {
          throw Error('Render cannot write');
        }
      })
    )
  );
const button = (html, text) =>
  (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find(item => item.includes(text));

test('numeric, group, color and legacy mapping drafts retain values and freeze after target changes', () => {
  for (const [next, session] of [
    [{ ...state, telemetry: { activeProfile: 1 } }, 'one'],
    [state, 'two'],
    [{ ...state, settingsTarget: 'another-internal-target' }, 'one']
  ]) {
    const cache = seeded();
    const performance = render(next, cache, 'performance', session),
      power = render(next, cache, 'power', session),
      lighting = render(next, cache, 'lighting', session),
      buttons = render(next, cache, 'buttons', session);
    assert.match(performance, /value="017"/);
    assert.match(power, /value="6"/);
    assert.match(lighting, /value="#ABCDEF"/);
    assert.match(buttons, /value="5" selected=""/);
    for (const [html, text] of [
      [performance, 'aria-label="应用角度"'],
      [power, 'aria-label="应用休眠时间"'],
      [lighting, '>应用<'],
      [buttons, '应用侧后键']
    ])
      assert.match(button(html, text), /disabled=""/);
    assert.match(performance, /当前目标：Settings mouse · 配置 [01]/);
    assert.doesNotMatch(performance, /internal-target/);
    assert.equal(cache.size, 5);
    for (const [key, baseline] of entries)
      drafts.reviewSettingDraft(cache, key, drafts.settingDraftScope(next, session), baseline);
    assert.doesNotMatch(
      button(render(next, cache, 'performance', session), 'aria-label="应用角度"'),
      /disabled=""/
    );
    assert.doesNotMatch(button(render(next, cache, 'lighting', session), '>应用<'), /disabled=""/);
  }
});

test('fresh external value changes retain the original raw input and require explicit review', () => {
  const cache = seeded(),
    before = cache.get('sensor:angleTuning');
  const next = { ...state, angleTuning: { ...state.angleTuning, current: 8 } };
  assert.match(render(next, cache), /配置已改变，草稿已保留/);
  drafts.rememberSettingDraft(cache, 'sensor:angleTuning', drafts.settingDraftScope(next, 'one'), '8', '0e');
  assert.equal(cache.get('sensor:angleTuning').baseline, before.baseline);
  assert.equal(cache.get('sensor:angleTuning').value, '0e');
  drafts.reviewSettingDraft(cache, 'sensor:angleTuning', drafts.settingDraftScope(next, 'one'), '8');
  assert.equal(cache.get('sensor:angleTuning').value, '0e');
  assert.equal(cache.get('sensor:angleTuning').baseline, '"8"');
});

test('an old completion cannot clear a newer edit, a new target or another field', () => {
  const cache = seeded(),
    key = 'sensor:angleTuning',
    old = cache.get(key);
  drafts.rememberSettingDraft(cache, key, old.scope, '0', '18');
  assert.equal(drafts.confirmSettingDraft(cache, key, old, state, 'one', true), false);
  const recent = cache.get(key);
  assert.equal(drafts.confirmSettingDraft(cache, key, recent, state, 'two', true), false);
  assert.equal(drafts.confirmSettingDraft(cache, key, recent, state, 'one', false), false);
  assert.equal(drafts.confirmSettingDraft(cache, key, recent, state, 'one', true), true);
  assert.equal(cache.size, 4);
  assert.equal(cache.get('color:1').value, '#ABCDEF');
});

test('temporarily missing controls and component remounts do not consume cached input', () => {
  const cache = seeded();
  render(
    { ...state, angleTuning: undefined, settingGroups: [], dpiColors: undefined, buttonMappings: undefined },
    cache
  );
  assert.equal(cache.size, 5);
  assert.match(render({ ...state, telemetry: { activeProfile: 1 } }, cache), /value="017"/);
  assert.equal(cache.size, 5);
});

test('same HID object retains its setting drafts across actual session component remounts', () => {
  const device = { vendorId: 1, productId: 2 },
    other = { ...device };
  const cache = drafts.retainedSettingDraftsFor(device);
  drafts.rememberSettingDraft(
    cache,
    'sensor:angleTuning',
    drafts.settingDraftScope(state, 'one'),
    '0',
    '017'
  );
  assert.equal(drafts.retainedSettingDraftsFor(device), cache);
  assert.equal(drafts.retainedSettingDraftsFor(other).size, 0);
  const restored = render(state, drafts.retainedSettingDraftsFor(device), 'performance', 'reconnected');
  assert.match(restored, /value="017"/);
  assert.match(button(restored, 'aria-label="应用角度"'), /disabled=""/);
});

test('group transition proof requires exact object, intent, first baseline and captured field rules', () => {
  const group = {
    id: 'xy',
    label: label('axes'),
    section: 'performance',
    fields: [
      { key: 'x', kind: 'number', label: label('X'), current: 800, min: 100, max: 3200, step: 50 },
      { key: 'y', kind: 'number', label: label('Y'), current: 1200, min: 300, max: 3000, step: 150 }
    ]
  };
  const before = {
    ...state,
    connection: 'receiver',
    settingsTarget: 'onboard:3',
    telemetry: { activeProfile: 3 },
    settingGroups: [group]
  };
  const values = { x: 1600, y: 1500 };
  const after = {
    ...before,
    settingsTarget: 'software',
    telemetry: { battery: 50 },
    settingGroups: [
      { ...group, fields: group.fields.map(field => ({ ...field, current: values[field.key] })) }
    ]
  };
  const result = {
    state: after,
    transition: {
      before,
      fromTarget: before.settingsTarget,
      toTarget: after.settingsTarget,
      intent: { kind: 'settingGroup', groupId: group.id, values }
    }
  };
  for (const scenario of [
    'own',
    'newer',
    'away-back',
    'different-group',
    'different-values',
    'different-submission',
    'scalar-intent',
    'changed-source',
    'changed-before-value',
    'changed-before-rule',
    'changed-after-rule',
    'changed-captured-rule',
    'missing-group',
    'different-session',
    'different-link',
    'missing-proof'
  ]) {
    const cache = new Map();
    const key = `group:${group.id}`;
    const baseline = drafts.settingGroupDraftBaseline(group);
    const scope = drafts.settingDraftScope(before, 'same');
    drafts.rememberSettingDraft(cache, key, scope, baseline, { fields: values, color: '' });
    if (scenario === 'different-submission')
      drafts.rememberSettingDraft(cache, key, scope, baseline, { fields: { x: 2000, y: 1500 }, color: '' });
    const submitted = cache.get(key);
    drafts.rememberSettingDraft(cache, 'group:sibling', scope, 1, 2);
    if (scenario === 'newer' || scenario === 'away-back')
      drafts.rememberSettingDraft(cache, key, scope, baseline, { fields: { x: 2000, y: 1500 }, color: '' });
    if (scenario === 'away-back')
      drafts.rememberSettingDraft(cache, key, scope, baseline, { fields: values, color: '' });
    const accepted = structuredClone(result);
    const captured = structuredClone(group);
    if (scenario === 'different-group') accepted.transition.intent.groupId = 'sibling';
    if (scenario === 'different-values') accepted.transition.intent.values.x = 2000;
    if (scenario === 'scalar-intent')
      accepted.transition.intent = { kind: 'scalar', setting: 'dpi', value: 1600 };
    if (scenario === 'changed-source') {
      accepted.transition.before.telemetry.activeProfile = 4;
      accepted.transition.before.settingsTarget = 'onboard:4';
      accepted.transition.fromTarget = 'onboard:4';
    }
    if (scenario === 'changed-before-value')
      accepted.transition.before.settingGroups[0].fields[0].current = 1200;
    if (scenario === 'changed-before-rule') accepted.transition.before.settingGroups[0].fields[0].step = 100;
    if (scenario === 'changed-after-rule') accepted.state.settingGroups[0].fields[0].step = 100;
    if (scenario === 'changed-captured-rule') captured.fields[0].step = 100;
    if (scenario === 'missing-group') accepted.state.settingGroups = [];
    if (scenario === 'different-link') accepted.state.connection = 'wired';
    if (scenario === 'missing-proof') delete accepted.transition;
    const confirmed = drafts.confirmSettingDraft(
      cache,
      key,
      submitted,
      accepted.state,
      scenario === 'different-session' ? 'other' : 'same',
      true,
      { result: accepted, group: captured, values }
    );
    assert.equal(confirmed, scenario === 'own', scenario);
    assert.equal(cache.has(key), scenario !== 'own', scenario);
    assert.ok(cache.has('group:sibling'), `${scenario}: sibling`);
  }
});
