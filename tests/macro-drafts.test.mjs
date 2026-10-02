import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { macroFixture } from './helpers/macro-fixture.mjs';
import { visibleMarkup } from './helpers/visible-markup.mjs';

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
const {
  retainedMacroDraftsFor,
  macroDraftScope,
  macroDraftHasConflict,
  rememberMacroDraft,
  reviewMacroDraft,
  confirmMacroDraftWrite,
  exportMacroDrafts
} = await vite.ssrLoadModule('/lib/protocols/macro-drafts.ts');
const { HardwareControls } = await vite.ssrLoadModule('/components/mouse-controls/hardware-controls.tsx');
const { hardwareControlsProps } = await vite.ssrLoadModule('/tests/helpers/hardware-controls-props.ts');
const { ninjutsoMacroStore, encodeNinjutsoMacroEvents } = await vite.ssrLoadModule(
  '/lib/protocols/ninjutso-macros.ts'
);
const delay = milliseconds => [{ type: 'delay', milliseconds }];
const neverWrite = () => {
  throw new Error('Draft restoration and rendering cannot write hardware');
};
const render = (state, cache, extra = {}) =>
  visibleMarkup(
    renderToStaticMarkup(
      React.createElement(HardwareControls, {
        ...hardwareControlsProps(),
        state,
        macroDraftCache: cache,
        connected: true,
        initialTab: 'macros',
        onApply: neverWrite,
        onApplyCommand: neverWrite,
        ...extra
      })
    )
  );
const saveButton = html =>
  (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find(button =>
    /替换设备上的宏|保存宏/.test(button)
  );
const deleteButton = html =>
  (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find(button => /删除宏/.test(button));
const rememberForState = (cache, state, slot, events, sessionId = 'session') => {
  const current = state.macros.slots.find(row => row.id === slot).events;
  rememberMacroDraft(cache, slot, current, events, current, macroDraftScope(state, sessionId));
};

test('exact device objects retain isolated in-memory macro drafts across remounts', () => {
  const device = { vendorId: 0x33e4, productId: 0x5608 },
    another = { ...device };
  const cache = retainedMacroDraftsFor(device);
  assert.equal(cache.size, 0);
  rememberMacroDraft(cache, 1, delay(100), delay(200));
  assert.equal(retainedMacroDraftsFor(device), cache);
  assert.notEqual(retainedMacroDraftsFor(another), cache);
  assert.equal(retainedMacroDraftsFor(another).size, 0);
});

test('edits copy inputs, retain the original source and only clear the changed target when reverted', () => {
  const cache = new Map(),
    baseline = delay(100),
    events = delay(200);
  rememberMacroDraft(cache, 1, baseline, events);
  baseline[0].milliseconds = 900;
  events[0].milliseconds = 900;
  assert.deepEqual(cache.get(1), { baseline: delay(100), events: delay(200) });
  rememberMacroDraft(cache, 2, [], delay(500));
  rememberMacroDraft(cache, 1, delay(300), delay(400), delay(300));
  assert.deepEqual(cache.get(1), { baseline: delay(100), events: delay(400) });
  rememberMacroDraft(cache, 1, delay(300), delay(300), delay(300));
  assert.equal(cache.has(1), false);
  assert.equal(cache.has(2), true);
});

test('reviewing a changed source preserves the draft and a matching confirmed value needs no remaining draft', () => {
  const cache = new Map();
  rememberMacroDraft(cache, 1, delay(100), delay(200));
  reviewMacroDraft(cache, 1, delay(300));
  assert.deepEqual(cache.get(1), { baseline: delay(300), events: delay(200) });
  reviewMacroDraft(cache, 1, delay(200));
  assert.equal(cache.size, 0);
});

test('only matching accepted save or confirmed delete clears a target; unrelated and newer drafts survive', () => {
  const cache = new Map(),
    state = macroFixture();
  rememberMacroDraft(cache, 1, state.macros.slots[0].events, delay(200));
  rememberMacroDraft(cache, 2, [], delay(500));
  const command = { kind: 'macro', slot: 1, events: delay(200) };
  confirmMacroDraftWrite(cache, command, state);
  assert.equal(cache.size, 2);
  confirmMacroDraftWrite(cache, { kind: 'settingGroup', groupId: 'other', values: {} }, state);
  assert.equal(cache.size, 2);
  const saved = structuredClone(state);
  saved.macros.slots[0] = { id: 1, events: delay(200), byteLength: 2, editable: true };
  rememberMacroDraft(cache, 1, state.macros.slots[0].events, delay(300));
  confirmMacroDraftWrite(cache, command, saved);
  assert.deepEqual(cache.get(1).events, delay(300));
  rememberMacroDraft(cache, 1, state.macros.slots[0].events, delay(200));
  confirmMacroDraftWrite(cache, command, saved);
  assert.equal(cache.has(1), false);
  assert.equal(cache.has(2), true);
  const deletion = { kind: 'deleteMacro', slot: 2 };
  const opaque = structuredClone(state);
  opaque.macros.slots[1] = { id: 2, editable: false, byteLength: 2 };
  confirmMacroDraftWrite(cache, deletion, opaque);
  assert.equal(cache.has(2), true);
  confirmMacroDraftWrite(cache, deletion, state);
  assert.equal(cache.has(2), false);
});

test('draft JSON contains detached user events and baselines without firmware or device identity', () => {
  const cache = new Map();
  rememberMacroDraft(cache, 1, delay(100), delay(200));
  rememberMacroDraft(cache, 2, [], delay(500));
  rememberMacroDraft(
    cache,
    3,
    delay(100),
    delay(300),
    delay(100),
    macroDraftScope(macroFixture(), 'private-session-id')
  );
  const snapshot = exportMacroDrafts(cache, [1, 3]);
  assert.deepEqual(snapshot, {
    schemaVersion: 1,
    kind: 'driverless-macro-drafts',
    drafts: [
      { slot: 1, baseline: delay(100), events: delay(200) },
      { slot: 3, baseline: delay(100), events: delay(300) }
    ]
  });
  snapshot.drafts[0].events[0].milliseconds = 999;
  assert.equal(cache.get(1).events[0].milliseconds, 200);
  assert.equal(exportMacroDrafts(cache).drafts.length, 3);
});

test('offline controls keep actual values hidden and expose only an independent draft download', () => {
  const state = macroFixture(),
    cache = new Map();
  rememberMacroDraft(cache, 1, state.macros.slots[0].events, delay(234567));
  for (const [actual, props] of [
    [null, {}],
    [state, { connected: false }]
  ]) {
    const html = render(actual, cache, props);
    assert.match(html, /data-retained-macro-drafts="true"/);
    assert.match(html, /下载宏草稿 JSON/);
    assert.match(html, /不代表设备当前内容/);
    assert.doesNotMatch(
      html,
      /<(?:input|select)\b|data-macro-slot|234567|Synthetic macro mouse|替换设备上的宏/
    );
  }
  for (const macros of [undefined, { ...state.macros, slots: [] }]) {
    const withoutMacros = { ...state, macros, buttonActions: undefined };
    const html = render(withoutMacros, cache);
    assert.match(html, /下载宏草稿 JSON/);
    assert.doesNotMatch(html, /tab-macros|data-macro-slot|替换设备上的宏|保存宏/);
    assert.doesNotMatch(html, /<(?:input|select)\b/);
  }
  assert.equal(cache.size, 1);
});

test('a remounted editor restores drafts, requires review when its source changed and preserves other slots', () => {
  const state = macroFixture(),
    cache = new Map();
  rememberForState(cache, state, 1, delay(234567));
  rememberForState(cache, state, 2, delay(500));
  let html = render(state, cache);
  assert.match(html, /value="234567"/);
  assert.doesNotMatch(saveButton(html), /disabled=""/);
  const changed = structuredClone(state);
  changed.macros.slots[0].events = delay(400);
  html = render(changed, cache);
  assert.match(html, /value="234567"/);
  assert.match(html, /设备上的宏已改变/);
  assert.match(saveButton(html), /disabled=""/);
  assert.match(html, /已核对，继续使用草稿/);
  assert.deepEqual(cache.get(1).events, delay(234567));
  assert.deepEqual(cache.get(2).events, delay(500));
  reviewMacroDraft(cache, 1, changed.macros.slots[0].events, macroDraftScope(changed, 'session'));
  html = render(changed, cache);
  assert.doesNotMatch(html, /设备上的宏已改变/);
  assert.doesNotMatch(saveButton(html), /disabled=""/);
});

test('scope records every target dimension, including profile when a target label exists', () => {
  const state = macroFixture();
  state.settingsTarget = 'same bank label';
  state.connection = 'receiver';
  state.telemetry = { activeProfile: 0 };
  const scope = macroDraftScope(state, 'session-1');
  for (const changed of [
    { ...state, adapterId: 'other-adapter' },
    { ...state, model: 'other-model' },
    { ...state, connection: 'wired' },
    { ...state, settingsTarget: 'other bank' },
    { ...state, telemetry: { activeProfile: 1 } },
    { ...state, telemetry: {} }
  ])
    assert.notEqual(macroDraftScope(changed, 'session-1'), scope);
  assert.notEqual(macroDraftScope(state, 'session-2'), scope);
  assert.equal(
    macroDraftScope(
      { ...state, telemetry: { ...state.telemetry, batteryPercent: 90, dpiX: 1600 } },
      'session-1'
    ),
    scope
  );
});

test('Ninjutso profile changes with identical stored events preserve the draft and require target review', () => {
  const events = [
    { type: 'delay', milliseconds: 10 },
    { type: 'key', usage: 4, pressed: true },
    { type: 'delay', milliseconds: 20 },
    { type: 'key', usage: 4, pressed: false }
  ];
  const slots = Array.from({ length: 6 }, (_, index) => ({
    id: index + 1,
    count: 2,
    data: [...encodeNinjutsoMacroEvents(events)]
  }));
  const state = {
    ...macroFixture(),
    adapterId: 'ninjutso-sora-v2',
    model: 'Ninjutso Sora V2',
    settingsTarget: 'same physical mouse',
    telemetry: { activeProfile: 0 },
    macros: ninjutsoMacroStore(slots, new Uint8Array(74), 0xae11)
  };
  const cache = retainedMacroDraftsFor({}),
    draft = structuredClone(events);
  draft[0].milliseconds = 1234;
  rememberForState(cache, state, 1, draft, 'session-1');
  let html = render(state, cache, { dpiSessionId: 'session-1' });
  assert.doesNotMatch(saveButton(html), /disabled=""/);
  for (const [changed, sessionId] of [
    [{ ...state, telemetry: { activeProfile: 1 } }, 'session-1'],
    [state, 'session-2']
  ]) {
    html = render(changed, cache, { dpiSessionId: sessionId });
    assert.match(html, /value="1234"/);
    assert.match(html, /设备或配置目标已改变/);
    assert.ok(html.includes(`当前目标：Ninjutso Sora V2 · 配置编号 ${changed.telemetry.activeProfile}`));
    assert.match(html, /已核对，继续使用草稿/);
    assert.match(html, /下载宏草稿 JSON/);
    assert.match(saveButton(html), /disabled=""/);
    assert.match(deleteButton(html), /disabled=""/);
    assert.equal(cache.get(1).scope, macroDraftScope(state, 'session-1'));
  }
  const changed = { ...state, telemetry: { activeProfile: 1 } };
  reviewMacroDraft(cache, 1, events, macroDraftScope(changed, 'session-1'));
  html = render(changed, cache, { dpiSessionId: 'session-1' });
  assert.doesNotMatch(html, /已核对，继续使用草稿/);
  assert.doesNotMatch(saveButton(html), /disabled=""/);
  assert.deepEqual(cache.get(1).events, draft);
  const offline = render(null, cache, { connected: false, dpiSessionId: 'session-2' });
  assert.match(offline, /下载宏草稿 JSON/);
  assert.doesNotMatch(offline, /data-macro-slot|value="1234"/);
});

test('editing a retained draft cannot silently move its origin or erase it by matching another target', () => {
  const state = macroFixture(),
    changed = { ...state, telemetry: { activeProfile: 1 } },
    cache = new Map();
  const firstScope = macroDraftScope(state, 'session-1'),
    nextScope = macroDraftScope(changed, 'session-1');
  rememberMacroDraft(cache, 1, delay(100), delay(200), delay(100), firstScope);
  rememberMacroDraft(cache, 1, delay(300), delay(300), delay(300), nextScope);
  assert.deepEqual(cache.get(1), { baseline: delay(100), events: delay(300), scope: firstScope });
  assert.equal(macroDraftHasConflict(cache.get(1), delay(100), nextScope), true);
  assert.equal(macroDraftHasConflict(cache.get(1), delay(100), firstScope), false);
  reviewMacroDraft(cache, 1, delay(300), nextScope);
  assert.equal(cache.size, 0);
  rememberMacroDraft(cache, 1, delay(100), delay(200));
  assert.equal(macroDraftHasConflict(cache.get(1), delay(100), firstScope), true);
});

test('old profile or session completions cannot clear a newly reviewed draft', () => {
  const first = macroFixture(),
    second = { ...first, telemetry: { activeProfile: 1 } },
    cache = new Map();
  rememberForState(cache, first, 1, delay(200), 'session-1');
  reviewMacroDraft(cache, 1, first.macros.slots[0].events, macroDraftScope(second, 'session-2'));
  const savedFirst = structuredClone(first);
  savedFirst.macros.slots[0] = { id: 1, byteLength: 2, editable: true, events: delay(200) };
  const command = { kind: 'macro', slot: 1, events: delay(200) };
  confirmMacroDraftWrite(cache, command, savedFirst, 'session-1');
  assert.equal(cache.has(1), true);
  const deletedFirst = structuredClone(first);
  deletedFirst.macros.slots[0] = { id: 1, byteLength: 0, editable: true, events: [] };
  confirmMacroDraftWrite(cache, { kind: 'deleteMacro', slot: 1 }, deletedFirst, 'session-1');
  assert.equal(cache.has(1), true);
  const savedSecond = { ...savedFirst, telemetry: { activeProfile: 1 } };
  confirmMacroDraftWrite(cache, command, savedSecond, 'session-1');
  assert.equal(cache.has(1), true);
  confirmMacroDraftWrite(cache, command, savedSecond, 'session-2');
  assert.equal(cache.has(1), false);
});

test('an opaque or locked source cannot apply a restored draft', () => {
  const state = macroFixture(),
    cache = new Map();
  rememberMacroDraft(cache, 1, state.macros.slots[0].events, delay(234567));
  const opaque = structuredClone(state);
  opaque.macros.slots[0] = { id: 1, byteLength: 20, editable: true };
  // A contradictory capability must still never allow deletion of an opaque slot.
  const html = render(opaque, cache);
  assert.match(html, /下载宏草稿 JSON/);
  assert.doesNotMatch(html, /value="234567"|已核对，继续使用草稿/);
  assert.match(saveButton(html), /disabled=""/);
  const deleteButton = (html.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []).find(button =>
    /删除宏/.test(button)
  );
  assert.match(deleteButton, /disabled=""/);
  for (const props of [{ busy: true }, {}]) {
    const locked = render(props.busy ? state : { ...state, writeMode: 'read-only' }, cache, props);
    assert.match(saveButton(locked), /disabled=""/);
  }
  assert.equal(cache.size, 1);
});
