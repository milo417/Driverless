import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { JSDOM } from 'jsdom';
import { createAliasedTestServer } from './helpers/vite.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const { dpiScalarSource, dpiDraftKey } = await vite.ssrLoadModule('/lib/protocols/dpi-drafts.ts');
const { rememberSettingDraft, settingDraftScope, settingGroupDraftBaseline } = await vite.ssrLoadModule(
  '/lib/protocols/setting-drafts.ts'
);

const group = {
  id: 'profile-mode',
  draftScope: 'device',
  label: { zh: '控制模式', en: 'Control mode' },
  section: 'performance',
  fields: [{ key: 'mode', label: { zh: '模式', en: 'Mode' }, kind: 'number', current: 1, options: [1, 2, 3] }]
};
const initial = {
  adapterId: 'fixture',
  model: 'Lifecycle fixture',
  connection: 'wired',
  writeMode: 'experimental-device',
  settingsTarget: 'onboard:1',
  settingGroups: [group],
  telemetry: { activeProfile: 1 }
};
const changed = mode => ({
  ...initial,
  settingsTarget: 'software',
  telemetry: { activeProfile: 2 },
  settingGroups: [{ ...group, fields: [{ ...group.fields[0], current: mode }] }]
});

async function withControls(action) {
  const dom = new JSDOM('<main></main>');
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(
    Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  let root;
  try {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    root = createRoot(document.querySelector('main'));
    const controls = hardwareControlsProps();
    const cache = controls.settingDraftCache;
    let state = initial,
      accept,
      resolve;
    const render = () =>
      root.render(
        React.createElement(HardwareControls, {
          ...controls,
          state,
          connected: true,
          onApplyCommand(command, onAccepted) {
            assert.deepEqual(command, { kind: 'settingGroup', groupId: group.id, values: { mode: 2 } });
            accept = onAccepted;
            return new Promise(yes => {
              resolve = yes;
            });
          }
        })
      );
    const button = text => [...document.querySelectorAll('button')].find(node => node.textContent === text);
    const conflict = () => document.body.textContent.includes('配置已改变，草稿已保留');
    await act(async () => render());
    await act(async () => button('2').click());
    const submitted = cache.get(`group:${group.id}`);
    assert.ok(submitted);
    await act(async () => button('保存').click());
    assert.equal(typeof accept, 'function');
    await action({
      cache,
      submitted,
      button,
      conflict,
      accept: next => accept({ state: next }),
      finish: next => resolve(next ? { state: next } : undefined),
      publish(next) {
        state = next;
        // Force the settingsTarget-key remount before the handler promise resolves.
        flushSync(render);
      },
      render
    });
  } finally {
    if (root) await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    dom.window.close();
  }
}

test('accepted grouped readback consumes the draft before the actual controls body remounts', async () => {
  await withControls(async ({ cache, button, conflict, accept, publish, finish }) => {
    const before = document.querySelector('[role="tabpanel"]').id;
    await act(async () => {
      const next = changed(2);
      accept(next);
      assert.equal(cache.size, 0);
      publish(next);
      finish(next);
    });
    assert.notEqual(
      document.querySelector('[role="tabpanel"]').id,
      before,
      'the keyed body really remounted'
    );
    assert.equal(conflict(), false, 'no additional render is needed after Save');
    assert.equal(button('保存').disabled, true);
    assert.equal(button('取消修改'), undefined);
    await act(async () => button('1').click());
    assert.equal(button('保存').disabled, false, 'the next edit remains writable');
  });
});

test('negative control: post-publication confirmation leaves a stale conflict until another render', async () => {
  await withControls(async ({ cache, conflict, accept, publish, finish, render }) => {
    await act(async () => {
      const next = changed(2);
      publish(next);
      // This is the former child-await ordering: confirm only after publication remounted its owner.
      accept(next);
      finish(next);
    });
    assert.equal(cache.size, 0);
    assert.equal(conflict(), true);
    await act(async () => render());
    assert.equal(conflict(), false);
  });
});

test('a refused completion retains the submitted grouped draft', async () => {
  await withControls(async ({ cache, submitted, conflict, finish, button }) => {
    await act(async () => finish(undefined));
    assert.equal(cache.get(`group:${group.id}`), submitted);
    assert.equal(conflict(), false);
    assert.equal(button('保存').disabled, false);
  });
});

for (const outcome of ['mismatched', 'newer-edit'])
  test(`${outcome} accepted readback cannot consume the grouped draft`, async () => {
    await withControls(async ({ cache, submitted, button, conflict, accept, publish, finish }) => {
      if (outcome === 'newer-edit') await act(async () => button('3').click());
      const retained = cache.get(`group:${group.id}`);
      if (outcome === 'newer-edit') assert.notEqual(retained, submitted);
      await act(async () => {
        const next = changed(outcome === 'mismatched' ? 3 : 2);
        accept(next);
        publish(next);
        finish(next);
      });
      assert.equal(cache.get(`group:${group.id}`), retained);
      assert.equal(conflict(), true);
      assert.equal(button('保存').disabled, true);
    });
  });

// Exercise the actual controls and keyed publication boundary with retained
// submitted stores. The protocol issuer is represented by its public result.
async function withTransitionControls(shape, outcome) {
  const dom = new JSDOM('<main></main>');
  const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(
    Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  let root;
  try {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    root = createRoot(document.querySelector('main'));
    const controls = hardwareControlsProps();
    const xyGroup = {
      id: 'hidpp-2202-dpi',
      label: { zh: 'X / Y DPI', en: 'X / Y DPI' },
      section: 'performance',
      fields: [
        {
          key: 'x',
          label: { zh: 'X', en: 'X' },
          kind: 'number',
          current: 800,
          min: 100,
          max: 3000,
          step: 100
        },
        {
          key: 'y',
          label: { zh: 'Y', en: 'Y' },
          kind: 'number',
          current: 1200,
          min: 100,
          max: 3000,
          step: 100
        }
      ]
    };
    const before = {
      ...initial,
      adapterId: 'hidpp',
      dpi: { current: 800, min: 100, max: 3000, step: 100, axes: 'x' },
      settingGroups: shape === 'group' ? [xyGroup] : []
    };
    const source = dpiScalarSource(before, controls.dpiSessionId);
    const key = shape === 'group' ? `group:${xyGroup.id}` : dpiDraftKey(source);
    const store = shape === 'group' ? controls.settingDraftCache : controls.dpiDraftStore;
    const sibling = { scope: 'unsubmitted', baseline: 'unsubmitted', value: 'unsubmitted' };
    controls.settingDraftCache.set('group:sibling', sibling);
    const edit = (value = 1600) => {
      if (shape === 'group')
        rememberSettingDraft(
          store,
          key,
          settingDraftScope(before, controls.dpiSessionId),
          settingGroupDraftBaseline(xyGroup),
          { fields: { x: value, y: 1500 }, color: '' }
        );
      else store.dispatch({ type: 'edit', source, raw: String(value) });
    };
    edit();
    const retained = () => (shape === 'group' ? store.get(key) : store.getSnapshot().cells[key]);
    const submitted = retained();
    let state = before,
      accept,
      resolve;
    const command = { kind: 'settingGroup', groupId: xyGroup.id, values: { x: 1600, y: 1500 } };
    const render = () =>
      root.render(
        React.createElement(HardwareControls, {
          ...controls,
          state,
          connected: true,
          onApply(kind, value, stage) {
            assert.deepEqual([kind, value, stage], ['dpi', 1600, undefined]);
            return new Promise(yes => {
              resolve = yes;
            });
          },
          onApplyCommand(instruction, onAccepted) {
            assert.deepEqual(instruction, command);
            accept = onAccepted;
            return new Promise(yes => {
              resolve = yes;
            });
          }
        })
      );
    await act(async () => render());
    const save = [...document.querySelectorAll('button')].find(
      node => node.textContent === '保存' && !node.disabled
    );
    assert.ok(save && !save.disabled, 'the submitted draft is writable in the actual controls');
    await act(async () => save.click());
    assert.equal(typeof resolve, 'function');
    if (outcome === 'newer-edit') await act(async () => edit());
    if (outcome === 'edit-away-and-back')
      await act(async () => {
        edit(1800);
        edit(1600);
      });
    const exact = retained();
    if (outcome === 'newer-edit' || outcome === 'edit-away-and-back') assert.notEqual(exact, submitted);
    const after = {
      ...before,
      settingsTarget: 'software',
      telemetry: { activeProfile: 2 },
      dpi: { ...before.dpi, current: 1600 },
      settingGroups:
        shape === 'group'
          ? [
              {
                ...xyGroup,
                fields: xyGroup.fields.map(field => ({
                  ...field,
                  current: command.values[field.key]
                }))
              }
            ]
          : []
    };
    if (outcome === 'changed-rule') {
      if (shape === 'group') after.settingGroups[0].fields[0].step = 50;
      else after.dpi.step = 50;
    }
    const freshBefore =
      outcome === 'external-before'
        ? { ...before, settingsTarget: 'onboard:3', telemetry: { activeProfile: 3 } }
        : before;
    const result = { state: after };
    if (outcome !== 'missing-receipt')
      result.transition = {
        intent: shape === 'group' ? command : { kind: 'scalar', setting: 'dpi', value: 1600 },
        before: freshBefore,
        fromTarget: freshBefore.settingsTarget,
        toTarget: after.settingsTarget
      };
    await act(async () => {
      if (shape === 'group') accept(result);
      state = after;
      flushSync(render);
      resolve(result);
    });
    assert.equal(
      controls.settingDraftCache.get('group:sibling'),
      sibling,
      'a receipt never consumes a sibling'
    );
    if (outcome === 'own-transition') assert.equal(retained(), undefined);
    else
      assert.equal(
        retained(),
        exact,
        'cross-target completion retains the exact draft when proof or input differs'
      );
    assert.equal(after.settingGroups[0]?.draftScope, undefined, 'X/Y never opts into device scope');
  } finally {
    if (root) await act(async () => root.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    dom.window.close();
  }
}

for (const shape of ['scalar', 'group'])
  for (const outcome of [
    'own-transition',
    'missing-receipt',
    'external-before',
    'changed-rule',
    'newer-edit',
    'edit-away-and-back'
  ])
    test(`actual ${shape} controls: ${outcome} completion uses the shared receipt and exact submission`, async () => {
      await withTransitionControls(shape, outcome);
    });

for (const outcome of ['success', 'failed', 'newer-edit', 'reconnect'])
  test(`overall brightness raw number group: ${outcome} uses actual lighting controls and draft ownership`, async () => {
    const dom = new JSDOM('<main></main>');
    const globals = { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true };
    const previous = new Map(
      Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
    );
    let root;
    try {
      for (const [key, value] of Object.entries(globals))
        Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
      root = createRoot(document.querySelector('main'));
      const controls = hardwareControlsProps();
      const brightness = {
        id: 'overallBrightness',
        label: { zh: '整体亮度', en: 'Overall brightness' },
        section: 'lighting',
        fields: [
          {
            key: 'level',
            label: { zh: '亮度（0–255）', en: 'Brightness (0–255)' },
            kind: 'number',
            current: 127,
            min: 0,
            max: 255,
            step: 1
          }
        ]
      };
      let state = {
          adapterId: 'razer-mouse-config',
          model: 'Razer Basilisk V3',
          connection: 'wired',
          writeMode: 'experimental-device',
          hardwareVerified: false,
          settingGroups: [brightness],
          telemetry: {}
        },
        accept,
        finish;
      const cache = controls.settingDraftCache;
      const key = 'group:overallBrightness';
      const render = () =>
        root.render(
          React.createElement(HardwareControls, {
            ...controls,
            state,
            connected: true,
            initialTab: 'lighting',
            onApplyCommand(command, onAccepted) {
              assert.deepEqual(command, {
                kind: 'settingGroup',
                groupId: brightness.id,
                values: { level: 128 }
              });
              accept = onAccepted;
              return new Promise(resolve => {
                finish = resolve;
              });
            }
          })
        );
      const save = () => [...document.querySelectorAll('button')].find(node => node.textContent === '保存');
      const edit = value =>
        rememberSettingDraft(
          cache,
          key,
          settingDraftScope(state, controls.dpiSessionId),
          settingGroupDraftBaseline(brightness),
          { fields: { level: value }, color: '' }
        );
      await act(async () => render());
      const input = document.querySelector('input[type="number"]');
      assert.equal(input.value, '127');
      assert.deepEqual([input.min, input.max, input.step], ['0', '255', '1']);
      assert.equal(save().disabled, true);
      await act(async () => {
        edit(256);
        render();
      });
      assert.equal(save().disabled, true, 'out-of-range raw draft cannot apply');
      await act(async () => {
        edit(128);
        render();
      });
      assert.equal(save().disabled, false);
      await act(async () => save().click());
      assert.equal(typeof accept, 'function');
      if (outcome === 'newer-edit')
        await act(async () => {
          edit(129);
          render();
        });
      const retained = cache.get(key);
      if (outcome === 'reconnect') {
        // A new session on the same device cannot consume the old session's draft.
        controls.dpiSessionId = 'reconnected-same-hid-object';
      }
      const next = {
        ...state,
        settingGroups: [{ ...brightness, fields: [{ ...brightness.fields[0], current: 128 }] }]
      };
      await act(async () => {
        if (outcome !== 'failed' && outcome !== 'reconnect') accept({ state: next });
        if (outcome !== 'failed') state = next;
        flushSync(render);
        finish(outcome === 'failed' || outcome === 'reconnect' ? undefined : { state: next });
      });
      if (outcome === 'success') {
        assert.equal(cache.get(key), undefined);
        assert.equal(document.querySelector('input[type="number"]').value, '128');
        assert.equal(save().disabled, true);
      } else {
        assert.equal(cache.get(key), retained);
        if (outcome === 'failed') assert.equal(save().disabled, false);
        else assert.ok(document.body.textContent.includes('配置已改变，草稿已保留'));
      }
    } finally {
      if (root) await act(async () => root.unmount());
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else delete globalThis[key];
      }
      dom.window.close();
    }
  });
