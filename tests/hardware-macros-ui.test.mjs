import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { macroFixture } from './helpers/macro-fixture.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { HardwareMacrosControl } = await vite.ssrLoadModule('/components/mouse-controls/hardware-macros.tsx');
const { mount } = await import('./helpers/component-hook-harness.mjs');
const draftsModule = await vite.ssrLoadModule('/lib/protocols/macro-drafts.ts');
const actionsModule = await vite.ssrLoadModule('/lib/protocols/macro-actions.ts');
const render = (state = macroFixture(), props = {}) =>
  renderToStaticMarkup(
    React.createElement(HardwareMacrosControl, {
      state,
      enabled: true,
      cache: new Map(),
      sessionId: 'session',
      onApply() {
        throw Error('Rendering must not write');
      },
      ...props
    })
  );
const list = html => html.split('class="hc-macro-slots"')[1].split('</div>')[0];
const editor = html => html.split('class="hc-macro-content"')[1];

test('read-only and busy states preserve slot browsing but disable all event changes', () => {
  for (const props of [{ enabled: false }, { state: { ...macroFixture(), writeMode: 'read-only' } }]) {
    const { state = macroFixture(), ...options } = props;
    const html = render(state, options);
    assert.doesNotMatch(list(html), /disabled=/);
    assert.ok((editor(html).match(/<button\b[^>]*>/g) ?? []).every(button => button.includes('disabled=""')));
    assert.ok(
      (editor(html).match(/<(?:input|select)\b[^>]*>/g) ?? []).every(input => input.includes('disabled=""'))
    );
  }
});

test('empty and opaque slots are distinct and retained drafts remain downloadable', () => {
  const state = macroFixture();
  state.macros.slots.reverse();
  const cache = new Map([[3, { baseline: [], events: [{ type: 'delay', milliseconds: 100 }] }]]);
  const html = render(state, { cache });
  assert.match(html, /data-macro-slot="3"/);
  assert.match(html, /此宏的内容暂时无法编辑/);
  assert.match(html, /data-retained-macro-drafts="true"/);
  assert.match(html, /下载宏草稿 JSON/);
  assert.doesNotMatch(html, /<input|<select/);
  const empty = macroFixture();
  empty.macros.slots = [empty.macros.slots[1]];
  const emptyHtml = render(empty);
  assert.match(emptyHtml, /aria-label="添加按键"/);
  assert.match(emptyHtml, /aria-label="添加等待"/);
  assert.doesNotMatch(emptyHtml, /删除宏<\/button>/);
});

for (const [name, storageLayout, timing, wheel] of [
  ['eeprom16 without wheel', { kind: 'eeprom16', wheel: 'none', minDelayMs: 0 }, 'after', false],
  ['eeprom16 with wheel', { kind: 'eeprom16', wheel: 'paired', minDelayMs: 1 }, 'after', true],
  ['ninjutso', { kind: 'ninjutso' }, 'before', true],
  ['darmoshark', { kind: 'darmoshark' }, 'after', true]
])
  test(`${name} keeps embedded timing in the matching action row`, () => {
    const state = macroFixture(),
      delay = { type: 'delay', milliseconds: 100 },
      press = { type: 'key', usage: 4, pressed: true },
      release = { type: 'key', usage: 4, pressed: false };
    state.macros.storageLayout = storageLayout;
    state.macros.slots[0].events =
      timing === 'after' ? [press, delay, release, delay] : [delay, press, delay, release];
    const html = render(state);
    assert.equal((html.match(/class="hc-macro-index"/g) ?? []).length, 2);
    assert.match(html, new RegExp(`aria-label="事件 1 ${timing === 'after' ? '后' : '前'}等待"`));
    assert.doesNotMatch(html, /aria-label="添加等待"/);
    if (wheel) assert.match(html, /aria-label="添加滚轮"/);
    else assert.doesNotMatch(html, /aria-label="添加滚轮"/);
  });

const sourceFile = (events = [{ type: 'delay', milliseconds: 200 }], extra = {}) => ({
  size: 200,
  text: async () =>
    JSON.stringify({
      schemaVersion: 1,
      kind: 'driverless-macro-drafts',
      drafts: [{ slot: 55, baseline: [{ type: 'delay', milliseconds: 999 }], events }],
      ...extra
    })
});
async function importHarness(extra = {}) {
  const cache = new Map(),
    staged = [];
  const props = {
    store: macroFixture().macros,
    slot: 2,
    scope: 'session-1',
    enabled: true,
    events: [],
    hasDraft: false,
    onStage(draft) {
      staged.push(draft);
      draftsModule.stageImportedMacroDraft(cache, props.slot, draft);
    },
    ...extra
  };
  const h = await mount('components/mouse-controls/macro-draft-import.tsx', 'MacroDraftImport', props, {
    '@/lib/protocols/macro-drafts': draftsModule,
    '@/lib/protocols/macro-actions': actionsModule,
    './primitives': { useControlText: () => (_zh, en) => en }
  });
  return Object.assign(h, {
    props,
    cache,
    staged,
    async file(file) {
      h.find(node => node.props?.type === 'file').props.onChange({
        target: { files: [file], value: 'file' }
      });
      await h.settle();
    },
    acknowledge() {
      h.find(
        node => node.props?.['aria-label'] === 'Reviewed target event and timing interpretation'
      ).props.onChange({ target: { checked: true } });
      h.flush();
    },
    stage() {
      return h.find(
        node => node.type === 'button' && String(node.props?.children).startsWith('Import into macro')
      );
    }
  });
}

test('file preview/cancel/staging never applies, selected target wins and historical data remain unreviewed', async () => {
  const h = await importHarness();
  await h.file(sourceFile(undefined, { demo: true, deviceWrite: false }));
  assert.equal(h.cache.size, 0);
  assert.equal(h.stage().props.disabled, true, 'timing acknowledgement required');
  h.acknowledge();
  assert.equal(h.stage().props.disabled, false);
  h.find(node => node.type === 'button' && node.props?.children === 'Cancel import').props.onClick();
  h.flush();
  assert.equal(h.cache.size, 0);
  await h.file(sourceFile(undefined, { demo: true, deviceWrite: false }));
  h.acknowledge();
  h.stage().props.onClick();
  h.flush();
  assert.deepEqual(h.cache.get(2), {
    baseline: [{ type: 'delay', milliseconds: 999 }],
    events: [{ type: 'delay', milliseconds: 200 }]
  });
  assert.equal(h.cache.has(55), false);
  assert.equal(draftsModule.macroDraftHasConflict(h.cache.get(2), [], 'session-1'), true);
  const exported = draftsModule.exportMacroDrafts(h.cache);
  assert.equal(exported.demo, undefined, 'later exports use the current UI export context');
  assert.equal(exported.deviceWrite, undefined);
  h.unmount();
});

test('unsaved draft replacement needs explicit acknowledgement and new edits invalidate it', async () => {
  const h = await importHarness({ hasDraft: true, events: [{ type: 'delay', milliseconds: 123 }] });
  await h.file(sourceFile());
  h.acknowledge();
  assert.equal(h.stage().props.disabled, true);
  const overwrite = () => h.find(node => node.props?.type === 'checkbox' && !node.props['aria-label']);
  overwrite().props.onChange({ target: { checked: true } });
  h.flush();
  assert.equal(h.stage().props.disabled, false);
  h.props.events = [{ type: 'delay', milliseconds: 456 }];
  h.rerender(h.props);
  assert.equal(h.stage().props.disabled, true);
  h.stage().props.onClick();
  assert.equal(h.staged.length, 0);
  h.unmount();
});

test('current event/byte/timing constraints reject incompatible import without changing the cache', async () => {
  const cases = [
    [{ type: 'key', usage: 5, pressed: true }],
    [{ type: 'delay', milliseconds: 4294967295 }],
    [{ type: 'delay', milliseconds: 200 }]
  ];
  for (let index = 0; index < cases.length; index++) {
    const store = macroFixture().macros;
    if (index === 1) store.maxBytes = 2;
    if (index === 2) store.storageLayout = { kind: 'ninjutso' };
    const h = await importHarness({ store });
    await h.file(sourceFile(cases[index]));
    h.acknowledge();
    assert.equal(h.stage().props.disabled, true);
    h.stage().props.onClick();
    assert.equal(h.cache.size, 0);
    h.unmount();
  }
});

test('paired wheel preview exposes duplicated delay encoding and target changes invalidate timing review', async () => {
  const store = macroFixture().macros;
  store.storageLayout = { kind: 'eeprom16', wheel: 'paired', minDelayMs: 1 };
  const h = await importHarness({ store });
  await h.file(
    sourceFile([
      { type: 'wheel', delta: 1 },
      { type: 'delay', milliseconds: 100 }
    ])
  );
  assert.ok(
    h
      .nodes()
      .some(node =>
        node.props?.children?.includes?.(' Wheel encoding creates two records, each with the shown delay.')
      )
  );
  h.acknowledge();
  assert.equal(h.stage().props.disabled, false);
  h.props.scope = 'session-2';
  h.rerender(h.props);
  assert.equal(h.stage().props.disabled, true);
  h.unmount();
});

test('async file reads cannot stage or update after slot/session/unmount, disabled controls, cancel or a newer file', async () => {
  for (const change of ['slot', 'scope', 'disabled', 'unmount', 'cancel', 'newer']) {
    const h = await importHarness();
    let resolve;
    const pending = new Promise(yes => {
      resolve = yes;
    });
    await h.file({ size: 200, text: () => pending });
    if (change === 'slot') {
      h.props.slot = 1;
      h.rerender(h.props);
    }
    if (change === 'scope') {
      h.props.scope = 'session-2';
      h.rerender(h.props);
    }
    if (change === 'disabled') {
      h.props.enabled = false;
      h.rerender(h.props);
      h.props.enabled = true;
      h.rerender(h.props);
    }
    if (change === 'unmount') h.unmount();
    // Choosing a fresh file also resets any earlier read/preview token.
    if (change === 'cancel' || change === 'newer') {
      await h.file(sourceFile([{ type: 'delay', milliseconds: 300 }]));
      if (change === 'cancel') {
        h.find(node => node.type === 'button' && node.props?.children === 'Cancel import').props.onClick();
        h.flush();
      }
    }
    resolve(await sourceFile().text());
    await h.settle();
    assert.equal(h.cache.size, 0);
    assert.deepEqual(h.updatesAfterUnmount(), []);
    if (change === 'newer') {
      h.acknowledge();
      h.stage().props.onClick();
      assert.equal(h.cache.get(2).events[0].milliseconds, 300);
    } else assert.ok(!h.nodes().some(node => node.props?.['aria-label'] === 'Review imported draft'));
    h.unmount();
  }
});

test('oversized/invalid files are rejected before preview and disabled import does not read', async () => {
  const h = await importHarness();
  let reads = 0;
  await h.file({
    size: draftsModule.MAX_MACRO_DRAFT_FILE_BYTES + 1,
    text() {
      reads++;
    }
  });
  assert.equal(reads, 0);
  assert.ok(h.nodes().some(node => node.props?.role === 'alert'));
  await h.file({ size: 1, text: async () => '{}' });
  assert.ok(h.nodes().some(node => node.props?.role === 'alert'));
  assert.equal(h.cache.size, 0);
  h.props.enabled = false;
  h.rerender(h.props);
  await h.file({
    size: 1,
    text() {
      reads++;
    }
  });
  assert.equal(reads, 0);
  h.unmount();
});

test('a busy transition clears pending file reading without letting an old completion clear a new read', async () => {
  const h = await importHarness();
  const deferred = () => {
    let resolve;
    const promise = new Promise(yes => {
      resolve = yes;
    });
    return { promise, resolve };
  };
  const old = deferred();
  await h.file({ size: 200, text: () => old.promise });
  const isReading = () => h.nodes().some(node => node.props?.children === 'Reading draft file…');
  assert.equal(isReading(), true);
  h.props.enabled = false;
  h.rerender(h.props);
  assert.equal(isReading(), false);
  h.props.enabled = true;
  h.rerender(h.props);
  assert.equal(isReading(), false, 'reenabling does not revive an invalidated reading state');
  old.resolve(await sourceFile().text());
  await h.settle();
  assert.equal(isReading(), false);
  assert.ok(!h.nodes().some(node => node.props?.['aria-label'] === 'Review imported draft'));

  const secondOld = deferred(),
    fresh = deferred();
  await h.file({ size: 200, text: () => secondOld.promise });
  h.props.enabled = false;
  h.rerender(h.props);
  h.props.enabled = true;
  h.rerender(h.props);
  await h.file({ size: 200, text: () => fresh.promise });
  assert.equal(isReading(), true);
  secondOld.resolve(await sourceFile().text());
  await h.settle();
  assert.equal(isReading(), true, 'old finally must not clear a newer active read');
  fresh.resolve(await sourceFile().text());
  await h.settle();
  assert.equal(isReading(), false);
  assert.ok(h.nodes().some(node => node.props?.['aria-label'] === 'Review imported draft'));
  h.unmount();
});

test('one real import button opens the hidden file picker and respects the edit gate', async () => {
  const h = await importHarness();
  let clicks = 0;
  const input = h.find(node => node.props?.type === 'file');
  assert.equal(input.props.className, 'sr-only');
  assert.equal(input.props.tabIndex, -1);
  input.props.ref.current = {
    click() {
      clicks++;
    }
  };
  const button = () =>
    h.find(node => node.type === 'button' && node.props?.children?.includes?.('Import macro drafts JSON'));
  assert.equal(button().props.disabled, false);
  button().props.onClick();
  assert.equal(clicks, 1);
  assert.ok(!h.nodes().some(node => node.type === 'label' && node.props?.htmlFor === input.props.id));
  h.props.enabled = false;
  h.rerender(h.props);
  assert.equal(button().props.disabled, true);
  button().props.onClick();
  assert.equal(clicks, 1);
  h.unmount();
});
