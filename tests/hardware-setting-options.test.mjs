import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const { SettingGroupControl } = await vite.ssrLoadModule('/components/mouse-controls/hardware-settings.tsx');
const { NumberField } = await vite.ssrLoadModule('/components/mouse-controls/primitives.tsx');
const { canApplyHardwareCommand } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const { rememberSettingDraft, settingDraftScope } = await vite.ssrLoadModule(
  '/lib/protocols/setting-drafts.ts'
);
const options = [
  ...Array.from({ length: 200 }, (_, i) => (i + 1) * 50),
  ...Array.from({ length: 160 }, (_, i) => 10100 + i * 100)
];
function fixture(overrides = {}) {
  const field = {
    key: 'x',
    label: { zh: 'X 轴 DPI', en: 'X-axis DPI' },
    kind: 'number',
    current: 800,
    min: 50,
    max: 26000,
    step: 50,
    options,
    ...overrides
  };
  const group = { id: 'axes', label: { zh: '轴参数', en: 'Axes' }, section: 'performance', fields: [field] };
  const state = {
    adapterId: 'fixture',
    model: 'Memory fixture',
    protocolVersion: 'fixture',
    writeMode: 'experimental-device',
    hardwareVerified: false,
    settingGroups: [group]
  };
  const html = renderToStaticMarkup(
    React.createElement(SettingGroupControl, {
      state,
      group,
      enabled: true,
      settingDraftCache: new Map(),
      sessionId: 'session',
      onApply: () => {
        throw new Error('Rendering must not write.');
      }
    })
  );
  return { html, state };
}
test('large bounded numeric option sets render one number input without a button per value', () => {
  const { html } = fixture();
  assert.match(html, /type="number"/);
  assert.equal((html.match(/<button\b/g) ?? []).length, 1);
  assert.doesNotMatch(html, /<select|<option/);
  assert.ok(html.length < 3000);
});
test('large numeric option membership still rejects a gap value and advertises invalid input', () => {
  const { html, state } = fixture({ current: 10050 });
  assert.match(html, /aria-invalid="true"/);
  assert.equal(
    canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: 'axes', values: { x: 10050 } }),
    false
  );
  assert.equal(
    canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: 'axes', values: { x: 10100 } }),
    false
  );
  const validState = fixture().state;
  assert.equal(
    canApplyHardwareCommand(validState, { kind: 'settingGroup', groupId: 'axes', values: { x: 10050 } }),
    false
  );
  assert.equal(
    canApplyHardwareCommand(validState, { kind: 'settingGroup', groupId: 'axes', values: { x: 10100 } }),
    true
  );
});
test('short numeric choices retain labeled buttons', () => {
  const { html } = fixture({ current: 2, options: [1, 2, 3] });
  assert.equal((html.match(/aria-pressed=/g) ?? []).length, 3);
  assert.doesNotMatch(html, /type="number"|<select/);
});
test('single boolean groups apply from one compact switch without draft actions', () => {
  const group = {
    id: 'rippleControl',
    label: { zh: 'Ripple Control', en: 'Ripple Control' },
    description: { zh: '点击即应用', en: 'Applies immediately' },
    section: 'performance',
    fields: [
      { key: 'enabled', label: { zh: '启用', en: 'Enabled' }, kind: 'boolean', current: 0, options: [0, 1] }
    ]
  };
  const state = {
    adapterId: 'fixture',
    model: 'Memory fixture',
    protocolVersion: 'fixture',
    writeMode: 'experimental-device',
    hardwareVerified: false,
    settingGroups: [group]
  };
  const html = renderToStaticMarkup(
    React.createElement(SettingGroupControl, {
      state,
      group,
      enabled: true,
      settingDraftCache: new Map(),
      sessionId: 'session',
      onApply: () => {
        throw new Error('Rendering must not write.');
      }
    })
  );
  assert.match(html, /class="mc-section hc-immediate-toggle"/);
  assert.match(html, /role="switch"/);
  assert.doesNotMatch(html, /checked=""/);
  assert.doesNotMatch(html, /<button|保存|Save|取消修改|Discard changes|hc-setting-draft-review/);
});
test('large labeled option sets use a select and preserve every source label', () => {
  const choices = Array.from({ length: 20 }, (_, i) => i + 1),
    labels = Object.fromEntries(choices.map(value => [value, { zh: `模式${value}`, en: `Mode ${value}` }]));
  const { html } = fixture({ current: 1, options: choices, optionLabels: labels });
  assert.match(html, /<select/);
  assert.equal((html.match(/<option\b/g) ?? []).length, 20);
  assert.equal((html.match(/<button\b/g) ?? []).length, 1);
});
test('large choices without numeric bounds remain usable through the shared select', () => {
  const { html } = fixture({ min: undefined, max: undefined });
  assert.match(html, /<select/);
  assert.equal((html.match(/<option\b/g) ?? []).length, options.length);
});
test('NumberField uses explicit membership without weakening ordinary range validation', () => {
  const render = (value, values) =>
    renderToStaticMarkup(
      React.createElement(NumberField, {
        label: 'Value',
        value,
        values,
        min: 50,
        max: 26000,
        step: 50,
        onChange() {}
      })
    );
  assert.match(render(10050, options), /aria-invalid="true"/);
  assert.doesNotMatch(render(10100, options), /aria-invalid/);
  assert.match(render(825, undefined), /aria-invalid="true"/);
  assert.doesNotMatch(render(800, undefined), /aria-invalid/);
});

test('unavailable retained values identify each field, including when no options remain', () => {
  const state = fixture({ current: 4, options: [1, 2, 3, 4, 5] }).state;
  const group = {
    ...state.settingGroups[0],
    fields: [
      { ...state.settingGroups[0].fields[0], label: { zh: '档位', en: 'Stage' } },
      {
        key: 'mode',
        label: { zh: '模式', en: 'Mode' },
        kind: 'number',
        current: 2,
        options: Array.from({ length: 9 }, (_, i) => i + 1),
        optionLabels: { 2: { zh: '标准', en: 'Standard' } }
      },
      {
        key: 'delay',
        label: { zh: '延迟', en: 'Delay' },
        kind: 'number',
        current: 0,
        options: [],
        unit: 'ms'
      }
    ]
  };
  state.settingGroups = [group];
  const cache = new Map();
  const baseline = { fields: { x: 4, mode: 2, delay: 0 }, color: '' };
  const value = { fields: { x: 6, mode: 12, delay: 10 }, color: '' };
  rememberSettingDraft(cache, 'group:axes', settingDraftScope(state, 'session'), baseline, value);
  const before = structuredClone(cache.get('group:axes'));
  const html = renderToStaticMarkup(
    React.createElement(SettingGroupControl, {
      state,
      group,
      enabled: true,
      settingDraftCache: cache,
      sessionId: 'session',
      onApply() {
        throw Error('Rendering must not write.');
      }
    })
  );
  assert.match(html, /档位：草稿值 6 已保留，但不在当前选项中。请选择当前选项或取消修改。/);
  assert.match(html, /模式：草稿值 12 已保留/);
  assert.match(html, /延迟：草稿值 10 ms 已保留，当前没有可用选项。可取消修改。/);
  assert.equal((html.match(/role="status"/g) ?? []).length, 3);
  assert.match(html, /disabled=""[^>]*>保存<\/button>/);
  assert.deepEqual(cache.get('group:axes'), before);
});

test('refresh reveals a retained option draft and keeps Save blocked until a valid choice or discard', async () => {
  const { I18nProvider } = await vite.ssrLoadModule('/lib/i18n.tsx');
  const state = fixture({
    label: { zh: '当前 DPI 档位', en: 'Current DPI stage' },
    current: 4,
    min: 1,
    max: 6,
    options: [1, 2, 3, 4, 5, 6]
  }).state;
  const cache = new Map();
  const baseline = { fields: { x: 4 }, color: '' };
  rememberSettingDraft(cache, 'group:axes', settingDraftScope(state, 'session'), baseline, {
    fields: { x: 6 },
    color: ''
  });
  const retained = structuredClone(cache.get('group:axes'));
  const dom = new JSDOM('<main></main>', { url: 'https://driverless.test/' });
  dom.window.localStorage.setItem('driverless-language', 'en');
  const globals = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    localStorage: dom.window.localStorage,
    Event: dom.window.Event,
    IS_REACT_ACT_ENVIRONMENT: true
  };
  const previous = new Map(
    Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  let mounted;
  let writes = 0;
  const content = next =>
    React.createElement(
      I18nProvider,
      null,
      React.createElement(SettingGroupControl, {
        state: next,
        group: next.settingGroups[0],
        enabled: true,
        settingDraftCache: cache,
        sessionId: 'session',
        onApply() {
          writes++;
          throw Error('Draft recovery must not write.');
        }
      })
    );
  const button = text => [...document.querySelectorAll('button')].find(item => item.textContent === text);
  try {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    await act(async () => {
      mounted = createRoot(document.querySelector('main'));
      mounted.render(content(state));
    });
    assert.equal(button('6').getAttribute('aria-pressed'), 'true');
    assert.doesNotMatch(document.body.textContent, /draft value/);
    const next = {
      ...state,
      settingsTarget: 'changed-target',
      settingGroups: [
        {
          ...state.settingGroups[0],
          fields: [{ ...state.settingGroups[0].fields[0], options: [1, 2, 3, 4, 5] }]
        }
      ]
    };
    await act(async () => mounted.render(content(next)));
    assert.match(
      document.body.textContent,
      /Current DPI stage: draft value 6 is retained but is not among the current options. Choose an available option or discard changes./
    );
    assert.match(document.body.textContent, /Configuration changed/);
    assert.equal(document.querySelectorAll('[aria-pressed="true"]').length, 0);
    assert.equal(button('Save').disabled, true);
    assert.deepEqual(cache.get('group:axes'), retained);
    await act(async () => button('Reviewed, keep this draft').click());
    assert.doesNotMatch(document.body.textContent, /Configuration changed/);
    assert.match(document.body.textContent, /draft value 6/);
    assert.equal(button('Save').disabled, true);
    await act(async () => button('Save').click());
    assert.equal(writes, 0);
    assert.deepEqual(cache.get('group:axes').value, retained.value);
    await act(async () => button('Discard changes').click());
    assert.equal(button('4').getAttribute('aria-pressed'), 'true');
    assert.doesNotMatch(document.body.textContent, /draft value/);
    assert.equal(cache.size, 0);
    rememberSettingDraft(cache, 'group:axes', settingDraftScope(next, 'session'), baseline, retained.value);
    await act(async () => mounted.render(content(next)));
    assert.match(document.body.textContent, /draft value 6/);
    assert.equal(button('Save').disabled, true);
    await act(async () => button('5').click());
    assert.doesNotMatch(document.body.textContent, /draft value/);
    assert.equal(button('5').getAttribute('aria-pressed'), 'true');
    assert.equal(button('Save').disabled, false);
    assert.equal(writes, 0);
    await act(async () => button('Discard changes').click());
    assert.equal(button('4').getAttribute('aria-pressed'), 'true');
    assert.equal(button('Save').disabled, true);
    assert.equal(cache.size, 0);
    assert.equal(writes, 0);
  } finally {
    if (mounted) await act(async () => mounted.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    dom.window.close();
  }
});
