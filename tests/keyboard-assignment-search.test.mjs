import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { ReviewKeyboard, keyboardDefinition } from './helpers/keyboard-draft-review-fixture.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { findKeyboardAssignments, KEYBOARD_ASSIGNMENT_PAGE_SIZE } = await vite.ssrLoadModule(
  '/lib/keyboard-assignment-search.ts'
);
const { parseKeyboardLayout, resolveKeyboardLayout } = await vite.ssrLoadModule('/lib/keyboard-layout.ts');
const { KeyboardAssignmentSearch } = await vite.ssrLoadModule('/components/keyboard-assignment-search.tsx');
const { KeyboardWorkbench } = await vite.ssrLoadModule('/components/keyboard-workbench.tsx');
const resolved = (input, matrix) =>
  resolveKeyboardLayout(parseKeyboardLayout(input, matrix), { kind: 'physical', choices: [] });
const sparseLayout = resolved({ layouts: { keymap: [['0,0', '0,1']] } }, { rows: 2, cols: 2 });
const map = [
  [
    [41, 0x7c00],
    [1, 0]
  ],
  [
    [41, 0x5221],
    [1, 0]
  ]
];

test('assignment search preserves duplicates, hidden matrix coordinates and raw stored values across layers', () => {
  for (const query of ['esc', ' KC_ESC ', '0X0029', '0x29']) {
    const result = findKeyboardAssignments(map, sparseLayout, query);
    assert.equal(result.total, 2);
    assert.deepEqual(
      result.matches.map(({ layer, row, col }) => ({ layer, row, col })),
      [
        { layer: 0, row: 0, col: 0 },
        { layer: 1, row: 0, col: 0 }
      ]
    );
  }
  const unknown = findKeyboardAssignments(map, sparseLayout, '0x7c00').matches[0];
  assert.equal(unknown.value, 0x7c00);
  assert.equal(unknown.label, '0x7C00');
  assert.equal(unknown.hex, '0x7C00');
  assert.equal(findKeyboardAssignments(map, sparseLayout, 'MO(1)').total, 0, 'Advanced text is hex-only');
  assert.equal(findKeyboardAssignments(map, sparseLayout, '0x5221').total, 1);
  for (const [query, value, col] of [
    ['0x0000', 0, 1],
    ['0x0001', 1, 0]
  ]) {
    const result = findKeyboardAssignments(map, sparseLayout, query);
    assert.equal(result.total, 2);
    assert.ok(result.matches.every(match => match.value === value && match.row === 1 && match.col === col));
    assert.ok(result.matches.every(match => !match.displayed));
  }
  const matrixLayout = resolved({}, { rows: 2, cols: 2 });
  assert.ok(findKeyboardAssignments(map, matrixLayout, '0x0001').matches.every(match => match.displayed));
  const numericName = findKeyboardAssignments([[[30, 1]]], sparseLayout, '1');
  assert.equal(numericName.total, 1);
  assert.equal(numericName.matches[0].value, 30, 'A bare digit is text, not a raw value');
  assert.deepEqual(map, [
    [
      [41, 0x7c00],
      [1, 0]
    ],
    [
      [41, 0x5221],
      [1, 0]
    ]
  ]);
});

test('assignment search recognizes all seven stored media values by ordinary and canonical names', () => {
  const mediaMap = [[[0x00a8, 0x00a9, 0x00aa, 0x00ab, 0x00ac, 0x00ad, 0x00ae, 0x0048, 0x00af]]];
  const layout = resolved({}, { rows: 1, cols: 9 });
  for (const [query, values] of [
    ['mute', [0x00a8]],
    ['volume', [0x00a9, 0x00aa]],
    ['next track', [0x00ab]],
    ['previous track', [0x00ac]],
    ['media stop', [0x00ad]],
    ['play', [0x00ae]],
    ['pause', [0x00ae, 0x0048]],
    ['KC_AUDIO_MUTE', [0x00a8]],
    ['KC_AUDIO_VOL_UP', [0x00a9]],
    ['KC_AUDIO_VOL_DOWN', [0x00aa]],
    ['KC_MEDIA_NEXT_TRACK', [0x00ab]],
    ['KC_MEDIA_PREV_TRACK', [0x00ac]],
    ['KC_MEDIA_STOP', [0x00ad]],
    ['KC_MEDIA_PLAY_PAUSE', [0x00ae]],
    ['0x00ae', [0x00ae]],
    ['0x00af', [0x00af]]
  ]) {
    const result = findKeyboardAssignments(mediaMap, layout, query);
    assert.deepEqual(
      result.matches.map(match => match.value),
      values,
      query
    );
    assert.ok(result.matches.every(match => match.displayed));
  }
  assert.equal(findKeyboardAssignments(mediaMap, layout, '0x00af').matches[0].label, '0x00AF');
  assert.deepEqual(mediaMap, [[[168, 169, 170, 171, 172, 173, 174, 72, 175]]]);
});

test('empty and malformed hexadecimal queries never fall through to name matching; broad searches preserve all results', () => {
  for (const query of ['', '   '])
    assert.equal(findKeyboardAssignments(map, sparseLayout, query).status, 'empty');
  for (const query of ['0x', '0x10000', '0x-1', '0x1g', '0x 01', '0x01.0', '0x00001']) {
    const result = findKeyboardAssignments(map, sparseLayout, query);
    assert.equal(result.status, 'invalid-hex', query);
    assert.equal(result.total, 0);
  }
  const broad = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => Array(16).fill(41)));
  const result = findKeyboardAssignments(broad, sparseLayout, 'esc');
  assert.equal(result.total, 4096);
  assert.equal(result.matches.length, 4096);
  assert.equal(KEYBOARD_ASSIGNMENT_PAGE_SIZE, 100);
  assert.equal(new Set(result.matches.map(match => `${match.layer},${match.row},${match.col}`)).size, 4096);
});

test('assignment search guidance identifies provenance and accessible labels in both languages', () => {
  for (const en of [true, false]) {
    for (const demo of [true, false]) {
      const html = renderToStaticMarkup(
        React.createElement(KeyboardAssignmentSearch, {
          keymap: map,
          layout: sparseLayout,
          demo,
          blocked: false,
          en,
          onShow() {}
        })
      );
      assert.match(html, /role="status" aria-atomic="true"/);
      assert.ok(html.includes(en ? 'Find assigned key' : '查找已分配按键'));
      assert.ok(
        html.includes(
          en ? (demo ? 'simulated values' : 'current keymap readback') : demo ? '模拟值' : '当前已读取键位'
        )
      );
      assert.equal((html.match(/<li/g) ?? []).length, 0, 'An empty query shows guidance');
    }
  }
});

test('real keyboard UI search is local, atomic navigation retains drafts, and operation or obsolete owners cannot navigate', async () => {
  const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', {
    url: 'https://driverless.test/keyboard'
  });
  const scrolls = [];
  dom.window.HTMLElement.prototype.scrollIntoView = function (options) {
    scrolls.push({ element: this, options });
  };
  const device = new ReviewKeyboard();
  device.keymap[1][0][1] = 41;
  const hid = Object.assign(new EventTarget(), { requestDevice: async () => [device] });
  Object.defineProperty(dom.window.navigator, 'hid', { value: hid });
  Object.defineProperty(dom.window, 'isSecureContext', { value: true });
  dom.window.localStorage.setItem('driverless-language', 'en');
  const globals = {
    window: dom.window,
    document: dom.window.document,
    navigator: dom.window.navigator,
    localStorage: dom.window.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true
  };
  const previous = new Map(
    Object.keys(globals).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  );
  let mounted;
  const click = async node => {
    assert.ok(node, 'Expected a control');
    await act(async () => node.click());
  };
  const button = label => [...document.querySelectorAll('button')].find(node => node.textContent === label);
  const palette = name => document.querySelector(`.kw-options button[title="${name}"]`);
  const input = () => document.querySelector('input[aria-label="Find assigned key"]');
  const type = async value => {
    const field = input();
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, value);
      field.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
  };
  const show = (layer, row, col) =>
    document.querySelector(`[aria-label="Show position: layer ${layer}, row ${row}, column ${col}"]`);
  const position = () => document.querySelector('.kw-selected .kw-coordinates').textContent;
  // Retain an actual rendered React event callback to exercise obsolete-owner guards after rerender.
  const renderedClick = node =>
    node[Object.keys(node).find(name => name.startsWith('__reactProps$'))].onClick;
  try {
    for (const [name, value] of Object.entries(globals))
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    const { createRoot } = await import('react-dom/client');
    await act(async () => {
      mounted = createRoot(document.querySelector('main'));
      mounted.render(React.createElement(KeyboardWorkbench));
    });
    const file = document.querySelector('input[type="file"]');
    const sparseDefinition = { ...keyboardDefinition, layouts: { keymap: [['0,0', '0,1'], ['1,1']] } };
    Object.defineProperty(file, 'files', {
      configurable: true,
      value: [{ size: 200, text: async () => JSON.stringify(sparseDefinition) }]
    });
    await act(async () => file.dispatchEvent(new dom.window.Event('change', { bubbles: true })));
    await click(button('Connect and read'));
    const initialReports = device.sent.length;
    await click(palette('KC_C'));
    const originalPosition = position();
    for (const query of ['esc', 'KC_C', '0x7c00', '0x0000', '0x0001', '0x10000', '0x0004']) await type(query);
    assert.equal(position(), originalPosition);
    assert.match(document.querySelector('.kw-change-preview').textContent, /CurrentAChange toC/);
    assert.match(document.querySelector('.kw-assignment-count').textContent, /1 match; showing 1–1/);
    await click(show(0, 0, 0));
    assert.equal(document.activeElement, document.querySelector('.kw-editor'));
    assert.deepEqual(
      scrolls.at(-1),
      {
        element: document.querySelector('.kw-editor'),
        options: { block: 'nearest' }
      },
      'Same-target navigation reveals the editor'
    );
    assert.match(
      document.querySelector('.kw-change-preview').textContent,
      /CurrentAChange toC/,
      'Same-target navigation preserves the active draft'
    );
    assert.equal(document.querySelectorAll('.kw-recovery').length, 0);
    await type('KC_C');
    assert.match(
      document.querySelector('.kw-assignment-count').textContent,
      /No matching stored value/,
      'An active draft is not readback'
    );
    await type('esc');
    assert.equal(document.querySelectorAll('.kw-assignment-results li').length, 2);
    await click(show(1, 0, 1));
    assert.equal(document.activeElement, document.querySelector('.kw-editor'));
    assert.deepEqual(
      scrolls.at(-1),
      {
        element: document.querySelector('.kw-editor'),
        options: { block: 'nearest' }
      },
      'Changed-target navigation reveals the editor'
    );
    assert.match(position(), /Layer 1Row 0Column 1/);
    assert.match(document.querySelector('.kw-change-preview').textContent, /CurrentEscChange toChoose a key/);
    assert.equal(document.querySelectorAll('.kw-recovery').length, 1);
    assert.match(document.querySelector('.kw-recovery').textContent, /Layer 0 · row 0 · column 0 → C/);
    await type('KC_C');
    assert.match(
      document.querySelector('.kw-assignment-count').textContent,
      /No matching stored value/,
      'Retained drafts are not readback'
    );
    await click(button('Review key'));
    assert.match(position(), /Layer 0Row 0Column 0/);
    assert.match(document.querySelector('.kw-change-preview').textContent, /CurrentAChange toC/);
    await type('0x0000');
    assert.match(document.querySelector('.kw-assignment-results').textContent, /Not shown in layout/);
    assert.equal(
      document.querySelectorAll('.kw-assignment-results button').length,
      1,
      'Hidden matrix positions have no navigation control'
    );
    assert.equal(
      device.sent.length,
      initialReports,
      'Typing, navigation and draft review add zero HID reports'
    );

    await type('esc');
    const oldReadbackClick = renderedClick(show(1, 0, 1));
    device.holdNext = true;
    await click(button('Refresh'));
    assert.ok([...document.querySelectorAll('.kw-assignment-results button')].every(node => node.disabled));
    const pendingReadReports = device.sent.length;
    const pendingReadScrolls = scrolls.length;
    await act(async () => oldReadbackClick());
    assert.equal(device.sent.length, pendingReadReports, 'Busy navigation adds no reports');
    assert.equal(scrolls.length, pendingReadScrolls, 'Busy navigation cannot scroll the editor');
    assert.match(position(), /Layer 0Row 0Column 0/);
    await act(async () => device.reply());
    const afterRead = device.sent.length;
    await act(async () => oldReadbackClick());
    assert.equal(scrolls.length, pendingReadScrolls, 'An obsolete accepted map cannot scroll the editor');
    assert.match(
      position(),
      /Layer 0Row 0Column 0/,
      'An obsolete accepted map cannot navigate after refresh'
    );
    assert.equal(device.sent.length, afterRead);

    device.holdNext = true;
    const beforeWriteClick = renderedClick(show(1, 0, 1));
    await click(button('Save to keyboard'));
    assert.ok([...document.querySelectorAll('.kw-assignment-results button')].every(node => node.disabled));
    const pendingWriteReports = device.sent.length;
    await act(async () => beforeWriteClick());
    assert.equal(device.sent.length, pendingWriteReports);
    assert.match(position(), /Layer 0Row 0Column 0/);
    assert.match(document.querySelector('.kw-change-preview').textContent, /CurrentAChange toC/);
    await act(async () => device.reply());
    await type('KC_C');
    assert.match(
      document.querySelector('.kw-assignment-count').textContent,
      /1 match; showing 1–1/,
      'Search derives the verified write readback'
    );
    await type('esc');
    const oldOwnerClick = renderedClick(show(1, 0, 1));
    const beforeClose = device.sent.length;
    device.closeFailure = true;
    await act(async () => {
      document.querySelector('[aria-label="Disconnect keyboard"]').click();
      oldOwnerClick();
    });
    assert.equal(input(), null, 'Results disappear with accepted readback');
    assert.equal(device.sent.length, beforeClose);
    await act(async () => oldOwnerClick());
    assert.equal(document.querySelector('.kw-editor'), null, 'Pending close cannot navigate');
    device.closeFailure = false;
    await click(document.querySelector('[aria-label="Retry disconnect"]'));
    const replacementFile = document.querySelector('input[type="file"]');
    Object.defineProperty(replacementFile, 'files', {
      value: [{ size: 200, text: async () => JSON.stringify(sparseDefinition) }]
    });
    await act(async () => replacementFile.dispatchEvent(new dom.window.Event('change', { bubbles: true })));
    await click(button('Connect and read'));
    const beforeStale = device.sent.length;
    await act(async () => oldOwnerClick());
    assert.match(
      position(),
      /Layer 0Row 0Column 0/,
      'A previous connection cannot navigate a replacement readback'
    );
    assert.equal(device.sent.length, beforeStale);
    assert.match(document.querySelector('.kw-change-preview').textContent, /Change toChoose a key/);

    const broad = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => Array(16).fill(41)));
    const renderSearch = async keymap =>
      act(async () =>
        mounted.render(
          React.createElement(KeyboardAssignmentSearch, {
            keymap,
            layout: sparseLayout,
            demo: true,
            blocked: false,
            en: true,
            onShow() {}
          })
        )
      );
    await renderSearch(broad);
    await type('esc');
    assert.equal(document.querySelectorAll('.kw-assignment-results li').length, 100);
    assert.match(document.querySelector('.kw-assignment-count').textContent, /4096 matches; showing 1–100/);
    assert.equal(button('Previous page').disabled, true);
    await click(button('Next page'));
    assert.match(document.querySelector('.kw-assignment-count').textContent, /4096 matches; showing 101–200/);
    assert.match(
      document.querySelector('.kw-assignment-results li').textContent,
      /Layer 0 · row 6 · column 4/
    );
    await type('0x0029');
    assert.match(
      document.querySelector('.kw-assignment-count').textContent,
      /4096 matches; showing 1–100/,
      'A new query resets to the first page'
    );
    await click(button('Next page'));
    await renderSearch(structuredClone(broad));
    assert.match(
      document.querySelector('.kw-assignment-count').textContent,
      /4096 matches; showing 1–100/,
      'A new accepted map resets to the first page'
    );
    for (let page = 1; page < 41; page++) await click(button('Next page'));
    assert.match(
      document.querySelector('.kw-assignment-count').textContent,
      /4096 matches; showing 4001–4096/
    );
    assert.equal(document.querySelectorAll('.kw-assignment-results li').length, 96);
    assert.equal(button('Next page').disabled, true);
    await click(button('Previous page'));
    assert.match(
      document.querySelector('.kw-assignment-count').textContent,
      /4096 matches; showing 3901–4000/
    );
    await renderSearch(map);
    await type('0x7c00');
    assert.equal(
      (document.querySelector('.kw-assignment-results').textContent.match(/0x7C00/g) ?? []).length,
      1,
      'Raw unknown value is displayed once'
    );
    await type('esc');
    assert.match(
      document.querySelector('.kw-assignment-results li').textContent,
      /Esc · 0x0029/,
      'Named values retain raw hexadecimal'
    );
  } finally {
    device.closeFailure = false;
    if (mounted) await act(async () => mounted.unmount());
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
    dom.window.close();
  }
});
