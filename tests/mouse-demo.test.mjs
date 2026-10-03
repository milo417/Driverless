import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React, { act } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { createAliasedTestServer } from './helpers/vite.mjs';
import {
  ScyroxVirtualDevice,
  installScyroxVirtualHid
} from '../scripts/research/virtual-hid/scyrox-buttons-device.mjs';
import seed from '../shared/demo/scyrox-seed.json' with { type: 'json' };

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { createScyroxDemo } = await vite.ssrLoadModule('/lib/demo/scyrox.ts');
const { createScyroxSession } = await vite.ssrLoadModule('/lib/protocols/scyrox-session.ts');
const events = [
  { type: 'key', usage: 4, pressed: true },
  { type: 'delay', milliseconds: 30 },
  { type: 'key', usage: 4, pressed: false },
  { type: 'delay', milliseconds: 0 }
];

test('demo uses the same seed, capabilities and record semantics as the independent virtual Scyrox', async () => {
  const demo = createScyroxDemo();
  const device = new ScyroxVirtualDevice(
    { ...seed, configHex: Buffer.from(createScyroxDemo().export().memory.config).toString('hex') },
    { delayMs: 0 }
  );
  const session = createScyroxSession(device, {
    hidApi: installScyroxVirtualHid(device, {}),
    timeoutMs: 300,
    settleMs: 0
  });
  const comparable = state => ({ ...state, telemetry: { ...state.telemetry, firmware: undefined } });
  try {
    assert.deepEqual(comparable(demo.state()), comparable(await session.connect()));
    const changes = [
      ['dpi', 1200],
      ['pollingRate', 500],
      ['liftOffDistance', 2],
      ['debounce', 6],
      ['sleepTimeout', 5],
      ['angleSnapping', 1]
    ];
    for (const [kind, value] of changes) demo.applyValue(kind, value);
    await session.setDpi(1200, { confirm: true });
    await session.setPollingRate(500, { confirm: true });
    await session.setLiftOffDistance(2, { confirm: true });
    await session.setDebounce(6, { confirm: true });
    await session.setSleepTimeout(5, { confirm: true });
    const actual = await session.setAngleSnapping(true, { confirm: true });
    assert.deepEqual(comparable(demo.state()), comparable(actual.state));
    assert.deepEqual(demo.export().memory.config, device.snapshot().config);
  } finally {
    await session.close();
  }
});

test('demo states, returned values, exports and resets stay isolated per page', () => {
  const a = createScyroxDemo(),
    b = createScyroxDemo();
  const initial = b.state();
  const write = a.applyValue('dpiStage', 1200, 1);
  assert.deepEqual(Object.keys(write), ['state']);
  assert.equal(write.state.telemetry.dpiStages[0].x, 1200);
  write.state.model = 'mutated result';
  assert.notEqual(a.state().model, write.state.model);
  assert.deepEqual(b.state(), initial);
  const state = a.state();
  state.dpi.max = 1;
  const exported = a.export();
  exported.memory.config.fill(0);
  exported.state.dpi.max = 2;
  assert.equal(a.state().dpi.max, 30000);
  assert.deepEqual(a.reset(), initial);
  assert.deepEqual(b.state(), initial);
});

test('demo rejects invalid or unsupported values atomically using the shared gates', () => {
  const demo = createScyroxDemo(),
    initial = demo.export();
  for (const args of [
    ['dpi', 125],
    ['dpi', NaN],
    ['dpiStage', 1200, 6],
    ['activeDpiStage', 6],
    ['pollingRate', 16000],
    ['debounce', 31],
    ['sleepTimeout', 2],
    ['buttonMapping', 0, 1]
  ]) {
    assert.throws(() => demo.applyValue(...args), /Unsupported demo/);
    assert.deepEqual(demo.export(), initial);
  }
  assert.throws(() => demo.applyCommand({ kind: 'settingGroup', groupId: 'fake', values: { enabled: 1 } }));
  assert.throws(() =>
    demo.applyCommand({ kind: 'settingGroup', groupId: 'dpiColor:1', values: { r: 256, g: 0, b: 0 } })
  );
  assert.deepEqual(demo.export(), initial);
});

test('group changes preserve stored fields and refresh conditional capabilities', () => {
  const demo = createScyroxDemo();
  const before = demo.export().memory.config;
  const state = demo.applyCommand({
    kind: 'settingGroup',
    groupId: 'dpiColor:1',
    values: { r: 30, g: 80, b: 150 }
  });
  assert.deepEqual(
    state.state.settingGroups.find(row => row.id === 'dpiColor:1').fields.map(row => row.current),
    [30, 80, 150]
  );
  assert.deepEqual(demo.export().memory.config.slice(0, 36), before.slice(0, 36));
  demo.applyCommand({ kind: 'settingGroup', groupId: 'competitiveMode', values: { enabled: 1 } });
  assert.ok(demo.state().settingGroups.some(row => row.id === 'scanning20k'));
  demo.applyCommand({ kind: 'settingGroup', groupId: 'competitiveMode', values: { enabled: 0 } });
  assert.ok(!demo.state().settingGroups.some(row => row.id === 'scanning20k'));
});

test('button bindings obey primary-click retention and native keyboard semantics', () => {
  const demo = createScyroxDemo();
  assert.throws(() => demo.applyCommand({ kind: 'buttonAction', button: 1, actionId: 'mouse.right' }));
  demo.applyCommand({ kind: 'buttonAction', button: 2, actionId: 'mouse.left' });
  demo.applyCommand({ kind: 'buttonAction', button: 1, actionId: 'mouse.right' });
  const state = demo.applyCommand({
    kind: 'keyboardBinding',
    button: 4,
    binding: { usage: 4, modifiers: 1 }
  });
  assert.deepEqual(state.state.buttonActions.buttons.find(row => row.id === 4).keyboard, {
    usage: 4,
    modifiers: 1
  });
});

test('macro saves retain timing and references; deletion releases button binding', () => {
  const demo = createScyroxDemo();
  demo.applyCommand({ kind: 'macro', slot: 4, events });
  const binding = { slot: 4, mode: 'repeat', repeat: 3 };
  demo.applyCommand({ kind: 'macroBinding', button: 4, binding });
  assert.deepEqual(demo.state().macros.slots[3].events, events);
  assert.equal(demo.state().macros.slots[3].references, 1);
  const nextEvents = events.map(event => (event.type === 'delay' ? { ...event, milliseconds: 50 } : event));
  demo.applyCommand({ kind: 'macro', slot: 4, events: nextEvents });
  assert.deepEqual(demo.state().buttonActions.buttons[3].macro, binding);
  assert.deepEqual(demo.state().macros.slots[3].events, nextEvents);
  assert.throws(() => demo.applyCommand({ kind: 'macro', slot: 4, events: [{ type: 'wheel', delta: 1 }] }));
  assert.throws(() =>
    demo.applyCommand({ kind: 'macro', slot: 4, events: [{ type: 'delay', milliseconds: 65536 }] })
  );
  const state = demo.applyCommand({ kind: 'deleteMacro', slot: 4 });
  assert.deepEqual(state.state.macros.slots[3].events, []);
  assert.equal(state.state.macros.slots[3].references, 0);
  assert.equal(state.state.buttonActions.buttons[3].current, 'mouse.disabled');
});

test('demo exports make simulation and zero device writes explicit', () => {
  const result = createScyroxDemo().export();
  assert.equal(result.demo, true);
  assert.equal(result.deviceWrite, false);
  assert.equal(result.hardwareVerified, false);
  assert.match(result.basis, /not a hardware dump/);
  assert.equal(result.state.hardwareVerified, false);
});

test('hydrated demo shares controls, supports tabs and local saves without HID access or submissions', async () => {
  const { DevicePanel } = await vite.ssrLoadModule('/components/device-panel.tsx');
  const { I18nProvider } = await vite.ssrLoadModule('/lib/i18n.tsx');
  const content = React.createElement(
    I18nProvider,
    null,
    React.createElement(DevicePanel, {
      active: true,
      initialDemo: true,
      onSubmitted() {
        throw Error('No demo submission.');
      },
      onNavigate() {}
    })
  );
  const dom = new JSDOM(`<main>${renderToString(content)}</main>`, {
    url: 'https://driverless.test/mouse?demo=1'
  });
  dom.window.localStorage.setItem('driverless-language', 'en');
  let hidReads = 0,
    submissions = 0;
  const downloads = [];
  class DownloadURL extends URL {
    static createObjectURL(blob) {
      downloads.push(blob);
      return 'blob:demo';
    }
    static revokeObjectURL() {}
  }
  dom.window.HTMLAnchorElement.prototype.click = function () {};
  Object.defineProperty(dom.window.navigator, 'hid', {
    configurable: true,
    get() {
      hidReads++;
      throw Error('No demo HID access.');
    }
  });
  const globals = {
    URL: DownloadURL,
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    localStorage: dom.window.localStorage,
    Event: dom.window.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch() {
      submissions++;
      throw Error('No demo network.');
    }
  };
  const previous = new Map(
    Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  let mounted;
  try {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    await act(async () => {
      mounted = hydrateRoot(document.querySelector('main'), content);
    });
    assert.ok(document.querySelector('[data-mouse-demo="scyrox"] [data-hardware-controls="true"]'));
    assert.equal(document.querySelectorAll('[role="tab"]').length, 6);
    const polling = document.querySelector('[role="group"][aria-label="Polling rate"]');
    const choose500 = [...polling.querySelectorAll('button')].find(button => button.textContent === '500 Hz');
    await act(async () => choose500.click());
    assert.equal(
      document.querySelector('[aria-label="Polling rate"] button[aria-pressed="true"]').textContent,
      '500 Hz'
    );
    assert.match(document.body.textContent, /Saved to this page’s demo/);
    const stageCountSection = [...document.querySelectorAll('section')].find(
      section => section.querySelector('h3')?.textContent === 'Enabled DPI stages'
    );
    assert.ok(stageCountSection);
    const stageCountChoice = [...stageCountSection.querySelectorAll('[role="group"] button')].find(
      button => button.getAttribute('aria-pressed') === 'false'
    );
    assert.ok(stageCountChoice);
    await act(async () => stageCountChoice.click());
    assert.match(stageCountSection.textContent, /Discard changes/);
    const saveGroup = [...stageCountSection.querySelectorAll('button')].find(
      button => button.textContent === 'Save'
    );
    await act(async () => saveGroup.click());
    assert.doesNotMatch(stageCountSection.textContent, /Discard changes|Configuration changed/);
    assert.equal(saveGroup.disabled, true);
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    tabs[0].focus();
    await act(async () =>
      tabs[0].dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    );
    assert.equal(document.activeElement, tabs[5]);
    assert.equal(tabs[5].getAttribute('aria-selected'), 'true');
    assert.match(
      document.querySelector('[role="tabpanel"]:not([hidden])').textContent,
      /Export demo configuration/
    );
    assert.doesNotMatch(document.body.textContent, /Share device details|Submit device report/);
    const exportButton = [...document.querySelectorAll('button')].find(
      button => button.textContent === 'Export demo configuration'
    );
    await act(async () => exportButton.click());
    const exported = JSON.parse(await downloads[0].text());
    assert.equal(exported.demo, true);
    assert.equal(exported.deviceWrite, false);
    assert.equal(exported.state.pollingRate.current, 500);

    const reset = [...document.querySelectorAll('button')].find(
      button => button.textContent === 'Restore demo defaults'
    );
    await act(async () => reset.click());
    assert.equal(
      document.querySelector('[aria-label="Polling rate"] button[aria-pressed="true"]').textContent,
      '1,000 Hz'
    );
    assert.equal(hidReads, 0);
    assert.equal(submissions, 0);
  } finally {
    if (mounted) await act(async () => mounted.unmount());
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    dom.window.close();
  }
});

test('shared macro draft downloads carry demo provenance only inside the demo', async () => {
  const { DraftExportContext } = await vite.ssrLoadModule(
    '/components/mouse-controls/draft-export-context.ts'
  );
  const { MacroDraftDownloads } = await vite.ssrLoadModule('/components/mouse-controls/hardware-macros.tsx');
  const cache = new Map([[4, { baseline: [], events, scope: 'local-scyrox-demo' }]]);
  const download = React.createElement(MacroDraftDownloads, { cache });
  const demo = React.createElement(
    DraftExportContext,
    { value: { demo: true, deviceWrite: false } },
    download
  );
  const dom = new JSDOM(
    `<main id="demo">${renderToString(demo)}</main><main id="hardware">${renderToString(download)}</main>`
  );
  const captured = [];
  class DownloadURL extends URL {
    static createObjectURL(blob) {
      captured.push(blob);
      return 'blob:drafts';
    }
    static revokeObjectURL() {}
  }
  dom.window.HTMLAnchorElement.prototype.click = function () {};
  const globals = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    URL: DownloadURL,
    IS_REACT_ACT_ENVIRONMENT: true
  };
  const previous = new Map(
    Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  let demoRoot, hardwareRoot;
  try {
    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    await act(async () => {
      demoRoot = hydrateRoot(document.querySelector('#demo'), demo);
      hardwareRoot = hydrateRoot(document.querySelector('#hardware'), download);
    });
    await act(async () => document.querySelector('#demo button').click());
    await act(async () => document.querySelector('#hardware button').click());
    const [demoJson, hardwareJson] = await Promise.all(
      captured.map(async blob => JSON.parse(await blob.text()))
    );
    assert.equal(demoJson.demo, true);
    assert.equal(demoJson.deviceWrite, false);
    assert.equal(hardwareJson.demo, undefined);
    assert.equal(hardwareJson.deviceWrite, undefined);
    assert.deepEqual(demoJson.drafts, hardwareJson.drafts);
  } finally {
    await act(async () => {
      demoRoot?.unmount();
      hardwareRoot?.unmount();
    });
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
    dom.window.close();
  }
});
