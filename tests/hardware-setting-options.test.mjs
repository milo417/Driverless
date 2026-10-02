import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
