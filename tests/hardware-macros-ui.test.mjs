import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { macroFixture } from './helpers/macro-fixture.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { HardwareMacrosControl } = await vite.ssrLoadModule('/components/mouse-controls/hardware-macros.tsx');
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
