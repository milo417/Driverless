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
      accept: next => accept(next),
      finish: next => resolve(next),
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
