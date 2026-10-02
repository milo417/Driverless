import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: 'custom',
  configFile: false,
  root,
  resolve: { alias: { '@': root } },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const drafts = await vite.ssrLoadModule('/lib/protocols/button-drafts.ts');
const label = zh => ({ zh, en: zh });
const state = {
  adapterId: 'fixture',
  model: 'Scope mouse',
  protocolVersion: 'fixture',
  hardwareVerified: false,
  writeMode: 'experimental-device',
  settingsTarget: 'internal-target-A',
  telemetry: { activeProfile: 0 },
  buttonActions: {
    actions: ['mouse.left', 'mouse.right', 'keyboard.combo', 'macro.binding', 'dpi.lock'].map(id => ({
      id,
      label: label(id)
    })),
    keyboard: {
      actionId: 'keyboard.combo',
      modifierMask: 15,
      usages: [
        { usage: 4, label: label('A') },
        { usage: 6, label: label('C') }
      ]
    },
    macro: { actionId: 'macro.binding', modes: ['repeat'] },
    parameters: [
      {
        actionId: 'dpi.lock',
        fields: [{ key: 'dpi', label: label('DPI'), kind: 'number', min: 100, max: 26000, step: 100 }]
      }
    ],
    buttons: [
      { id: 1, current: 'mouse.left', options: ['mouse.left'] },
      { id: 2, current: 'mouse.right', options: ['mouse.right', 'mouse.left'] },
      { id: 3, current: 'keyboard.combo', options: ['keyboard.combo'], keyboard: { usage: 4, modifiers: 0 } },
      {
        id: 4,
        current: 'macro.binding',
        options: ['macro.binding'],
        macro: { slot: 1, mode: 'repeat', repeat: 1 }
      },
      { id: 5, current: 'dpi.lock', options: ['dpi.lock'], parameters: { dpi: 800 } }
    ]
  },
  macros: {
    slots: [
      {
        id: 1,
        byteLength: 4,
        editable: true,
        events: [
          { type: 'key', usage: 4, pressed: true },
          { type: 'key', usage: 4, pressed: false }
        ]
      }
    ],
    maxBytes: 100,
    maxEvents: 20,
    keyboardUsages: [{ usage: 4, label: label('A') }],
    modifierMasks: [1],
    mouseButtons: [0, 1],
    delay: { min: 0, max: 255 },
    repeat: { min: 1, max: 255 },
    storageCost: { key: 2, modifier: 2, mouse: 2, wheel: 2, delay: [{ max: 255, bytes: 2 }] }
  }
};
const edits = [
  value => ({ ...value, value: 'mouse.left' }),
  value => ({ ...value, binding: { usage: 6, modifiers: 1 } }),
  value => ({ ...value, macroBinding: { slot: 1, mode: 'repeat', repeat: 7 } }),
  value => ({ ...value, parameterDrafts: { 'dpi.lock': { dpi: 1200 } } })
];
function seeded() {
  const cache = new Map();
  state.buttonActions.buttons
    .slice(1)
    .forEach((button, index) =>
      drafts.rememberButtonDraft(
        cache,
        button,
        drafts.buttonDraftScope(state, 'session-1'),
        edits[index](drafts.buttonDraftValues(button))
      )
    );
  return cache;
}
const render = (next, cache, session = 'session-1') =>
  renderToStaticMarkup(
    React.createElement(HardwareControls, {
      ...hardwareControlsProps(),
      state: next,
      connected: true,
      initialTab: 'buttons',
      buttonDraftCache: cache,
      dpiSessionId: session,
      onApply() {
        throw Error('No scalar IO');
      },
      onApplyCommand() {
        throw Error('Rendering must not write');
      }
    })
  );
const applyButtons = html => (html.match(/<button\b[^>]*aria-label="应用[^\"]*"[^>]*>/g) ?? []).slice(1);

test('all four button drafts retain their inputs and block same-record profile, session and target changes', () => {
  for (const [next, session] of [
    [{ ...state, telemetry: { activeProfile: 1 } }, 'session-1'],
    [state, 'session-2'],
    [{ ...state, settingsTarget: 'internal-target-B' }, 'session-1']
  ]) {
    const cache = seeded(),
      html = render(next, cache, session);
    assert.equal(applyButtons(html).length, 4);
    assert.ok(applyButtons(html).every(button => button.includes('disabled=""')));
    assert.equal((html.match(/按键草稿已保留/g) ?? []).length, 4);
    assert.match(html, /当前目标：Scope mouse · 配置 [01]/);
    assert.doesNotMatch(html, /internal-target/);
    assert.match(html, /value="6" selected=""/);
    assert.match(html, /aria-label="侧后键重复次数"[^>]*value="7"/);
    assert.match(html, /aria-label="侧前键 DPI"[^>]*value="1200"/);
    assert.equal(cache.get(2).values.value, 'mouse.left');
    assert.equal(cache.get(3).values.binding.modifiers, 1);
    for (const button of next.buttonActions.buttons.slice(1))
      drafts.reviewButtonDraft(cache, button, drafts.buttonDraftScope(next, session));
    assert.ok(applyButtons(render(next, cache, session)).every(button => !button.includes('disabled=""')));
  }
});

test('edits after a source change retain the original baseline until explicit review', () => {
  const cache = seeded(),
    button = state.buttonActions.buttons[4],
    first = cache.get(5);
  const next = { ...button, parameters: { dpi: 900 } },
    scope = drafts.buttonDraftScope({ ...state, telemetry: { activeProfile: 1 } }, 'session-1');
  drafts.rememberButtonDraft(cache, next, scope, {
    ...first.values,
    parameterDrafts: { 'dpi.lock': { dpi: NaN } }
  });
  assert.equal(cache.get(5).scope, first.scope);
  assert.equal(cache.get(5).baseline, first.baseline);
  assert.ok(Number.isNaN(cache.get(5).values.parameterDrafts['dpi.lock'].dpi));
  assert.equal(drafts.buttonDraftHasConflict(cache.get(5), next, scope), true);
  drafts.reviewButtonDraft(cache, next, scope);
  assert.equal(drafts.buttonDraftHasConflict(cache.get(5), next, scope), false);
});

test('verified completion clears only its submitted button revision and never another draft or target', () => {
  const cache = seeded(),
    submitted = cache.get(2),
    command = { kind: 'buttonAction', button: 2, actionId: 'mouse.left' };
  const next = structuredClone(state);
  next.buttonActions.buttons[1].current = 'mouse.left';
  const others = [...cache].slice(1);
  assert.equal(
    drafts.confirmButtonDraftWrite(cache, 2, submitted, { ...command, button: 1 }, next, 'session-1'),
    false
  );
  assert.equal(drafts.confirmButtonDraftWrite(cache, 2, submitted, command, next, 'session-2'), false);
  assert.equal(drafts.confirmButtonDraftWrite(cache, 2, submitted, command, state, 'session-1'), false);
  drafts.rememberButtonDraft(cache, state.buttonActions.buttons[1], submitted.scope, submitted.values);
  assert.equal(drafts.confirmButtonDraftWrite(cache, 2, submitted, command, next, 'session-1'), false);
  assert.equal(drafts.confirmButtonDraftWrite(cache, 2, cache.get(2), command, next, 'session-1'), true);
  assert.deepEqual([...cache], others);
});

test('temporarily absent button controls do not consume their retained drafts', () => {
  const cache = seeded(),
    previous = [...cache];
  render({ ...state, buttonActions: undefined }, cache);
  assert.deepEqual([...cache], previous);
  const changed = { ...state, telemetry: { activeProfile: 1 } };
  assert.equal((render(changed, cache).match(/按键草稿已保留/g) ?? []).length, 4);
});

test('a remounted panel restores only the same HID object and requires review in the new session', () => {
  const device = { vendorId: 1, productId: 2 },
    cache = drafts.retainedButtonDraftsFor(device);
  for (const [id, value] of seeded()) cache.set(id, value);
  assert.equal(drafts.retainedButtonDraftsFor(device), cache);
  assert.equal(drafts.retainedButtonDraftsFor({ ...device }).size, 0);
  const html = render(state, drafts.retainedButtonDraftsFor(device), 'reconnected-session');
  assert.equal((html.match(/按键草稿已保留/g) ?? []).length, 4);
  assert.ok(applyButtons(html).every(button => button.includes('disabled=""')));
});
