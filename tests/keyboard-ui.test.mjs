import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { after } from 'node:test';
import React, { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { ReviewKeyboard, keyboardDefinition } from './helpers/keyboard-draft-review-fixture.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const {
  KeyboardCanvas,
  KeyboardDraftRecovery,
  KeyboardWorkbench,
  keyboardDraftReviewStatus,
  keyboardDraftMatchesReadback,
  retainKeyboardDraft,
  removeKeyboardDraft
} = await vite.ssrLoadModule('/components/keyboard-workbench.tsx');
const { parseKeyboardLayout, createDemoKeymap, DEMO_KEYBOARD_DEFINITION, KEYCODE_OPTIONS, keycodeLabel } =
  await vite.ssrLoadModule('/lib/keyboard-layout.ts');
const matrix = { rows: 3, cols: 4 };
const parse = keymap => parseKeyboardLayout({ layouts: { keymap } }, matrix);

test('KLE coordinates identify electrical positions independently of visual order', () => {
  const layout = parse([
    [{ c: '#aaa' }, '2,3', { w: 2 }, '0,1'],
    [{ x: 0.5 }, '1,2']
  ]);
  assert.equal(layout.kind, 'physical');
  assert.equal(layout.width, 3);
  assert.equal(layout.height, 2);
  assert.deepEqual(
    layout.keys.map(({ row, col, x, y, w }) => ({ row, col, x, y, w })),
    [
      { row: 2, col: 3, x: 0, y: 0, w: 1 },
      { row: 0, col: 1, x: 1, y: 0, w: 2 },
      { row: 1, col: 2, x: 0.5, y: 1, w: 1 }
    ]
  );
});

test('safe spacing and variable key sizes render a complete local 60 percent demo', () => {
  const layout = parseKeyboardLayout(DEMO_KEYBOARD_DEFINITION, DEMO_KEYBOARD_DEFINITION.matrix);
  assert.equal(layout.kind, 'physical');
  assert.equal(layout.width, 15);
  assert.equal(layout.height, 5);
  assert.equal(layout.keys.length, 61);
  assert.equal(layout.keys.find(key => key.row === 4 && key.col === 3).w, 6.25);
  const maps = createDemoKeymap();
  assert.equal(maps.length, 4);
  assert.equal(maps[0][0][0], 41);
  assert.equal(maps[1][0][0], 1);
  maps[0][0][0] = 4;
  assert.equal(createDemoKeymap()[0][0][0], 41);
});

test('unsupported KLE shape and layout options explicitly fall back to matrix', () => {
  for (const rows of [
    [[{ x2: 1 }, '0,0']],
    [['0,0\n\n\n0,0']],
    [[{ w2: 1.5 }, '0,0']],
    [[{ d: true }, '0,0']],
    [[{ y: Infinity }, '0,0']],
    [[{ w: 0 }, '0,0']],
    [[{ x: 99 }, '0,0']]
  ]) {
    const result = parse(rows);
    assert.equal(result.kind, 'matrix');
    assert.equal(result.keys.length, 12);
    assert.ok(result.reason);
  }
  assert.equal(
    parseKeyboardLayout({ layouts: { labels: ['Split backspace'], keymap: [['0,0']] } }, matrix).kind,
    'matrix'
  );
  assert.equal(parseKeyboardLayout({ layouts: { labels: [], keymap: [['0,0']] } }, matrix).kind, 'physical');
});

test('duplicate matrix aliases, overlapping keys and out-of-range positions fail closed', () => {
  for (const rows of [
    [['0,0', '0,0']],
    [['0,0', '00,00']],
    [['0,0', { x: -1 }, '0,1']],
    [['3,0']],
    [['0,4']],
    [['-1,0']],
    [[{ h: 3 }, '0,0'], ['1,0']]
  ])
    assert.equal(parse(rows).kind, 'matrix');
  for (const size of [
    { rows: 0, cols: 1 },
    { rows: 2, cols: 1.5 },
    { rows: 32, cols: 32 }
  ])
    assert.throws(() => parseKeyboardLayout({}, size));
});

test('no physical layout produces a visibly distinguishable electrical matrix', () => {
  const layout = parseKeyboardLayout({}, matrix);
  assert.equal(layout.kind, 'matrix');
  assert.equal(layout.width, 4);
  assert.equal(layout.height, 3);
  assert.deepEqual(layout.keys.at(-1), { id: '2,3', row: 2, col: 3, x: 3, y: 2, w: 1, h: 1 });
});

test('an Owlab Vento80 coordinate fragment retains the documented backslash matrix position', () => {
  const layout = parseKeyboardLayout(
    {
      layouts: {
        keymap: [
          [
            { w: 1.5 },
            '2,0',
            '2,1',
            '2,2',
            '2,3',
            '2,4',
            '2,5',
            '2,6',
            '2,7',
            '2,8',
            '2,9',
            '2,10',
            '2,11',
            '2,12',
            { w: 1.5 },
            '3,12',
            { x: 0.25 },
            '2,14',
            '2,15',
            '2,16'
          ]
        ]
      }
    },
    { rows: 6, cols: 17 }
  );
  assert.equal(layout.kind, 'physical');
  assert.equal(layout.keys[13].row, 3);
  assert.equal(layout.keys[13].col, 12);
  assert.equal(layout.keys[13].w, 1.5);
});

test('key palette includes only stable basic keycodes and preserves unknown values for display', () => {
  assert.equal(new Set(KEYCODE_OPTIONS.map(key => key.value)).size, KEYCODE_OPTIONS.length);
  assert.ok(KEYCODE_OPTIONS.every(key => key.value <= 231 && key.value >= 0));
  assert.equal(keycodeLabel(4), 'A');
  assert.equal(keycodeLabel(224), 'Ctrl');
  assert.equal(keycodeLabel(0x7c00), '0x7C00');
  assert.equal(keycodeLabel(undefined), '?');
});

test('canvas uses matrix coordinates for selection and exposes button accessibility state', () => {
  const layout = parse([['2,3', '0,1']]);
  const keymap = [
    [0, 4, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 42]
  ];
  const html = renderToStaticMarkup(
    React.createElement(KeyboardCanvas, {
      layout,
      keymap,
      selected: { row: 2, col: 3 },
      onSelect() {},
      en: true
    })
  );
  assert.match(html, /aria-label="Row 2, column 3, Backspace"/);
  assert.match(html, /aria-pressed="true"/);
  assert.match(html, />A<\/span>/);
});

test('Vial Crkbd renders its physical split layout including the rotated thumb clusters', async () => {
  // vial-kb/vial-qmk dd43959ae5c08d8a28d38a1acf7b04e86b14a344, keyboards/crkbd/keymaps/vial/vial.json.
  const definition = JSON.parse(
    await readFile(new URL('./fixtures/crkbd-vial.json', import.meta.url), 'utf8')
  );
  const layout = parseKeyboardLayout(definition, definition.matrix);
  assert.equal(layout.kind, 'physical', layout.reason);
  assert.equal(layout.keys.length, 42);
  assert.deepEqual(
    layout.keys.filter(key => key.rotation).map(key => key.rotation),
    [15, 30, -30, -15]
  );
  assert.equal(layout.keys.find(key => key.id === '3,5').h, 1.5);
  assert.ok(layout.width > 15 && layout.width < 17);
  assert.ok(layout.height > 4 && layout.height < 6);
  const html = renderToStaticMarkup(
    React.createElement(KeyboardCanvas, { layout, selected: { row: 3, col: 5 }, onSelect() {} })
  );
  assert.match(html, /transform:rotate\(30deg\);transform-origin:0 0/);
});

test('rotation origins reset both coordinates and the full rotated cap stays within bounds', () => {
  const layout = parse([
    [{ r: 90, rx: 3, ry: 2 }, '0,0'],
    [{ rx: 5, x: 1 }, '0,1']
  ]);
  assert.equal(layout.kind, 'physical', layout.reason);
  assert.deepEqual(
    layout.keys.map(key => [key.x, key.y, key.rotation]),
    [
      [1, 0, 90],
      [3, 1, 90]
    ]
  );
  assert.equal(layout.width, 3);
  assert.equal(layout.height, 2);
  assert.equal(parse([[{ r: Infinity }, '0,0']]).kind, 'matrix');
  assert.equal(parse([['0,0', { r: 30 }, '0,1']]).kind, 'matrix');
});

test('blank legends are harmless but encoder and variant labels are never exposed as ordinary keys', () => {
  assert.equal(parse([['0,0\n\n']]).kind, 'physical');
  assert.equal(parse([['0,0\n\n\n\ne']]).kind, 'matrix');
  assert.equal(parse([['0,0\n\n\n\n\n\n\n\n1,0']]).kind, 'matrix');
});

test('an unfinished edit offers review only when the live review gate permits it', () => {
  const draft = { model: 'Vial keypad', layer: 2, row: 3, col: 4, target: 58 };
  const html = renderToStaticMarkup(
    React.createElement(KeyboardDraftRecovery, {
      draft,
      en: false,
      onDismiss() {
        throw Error('Rendering cannot mutate the device');
      }
    })
  );
  assert.match(html, /未完成的修改：Vial keypad · 层 2 · 行 3 · 列 4 → <strong>F1<\/strong>/);
  assert.equal((html.match(/<button/g) ?? []).length, 1);
  assert.match(html, />清除<\/button>/);
  assert.doesNotMatch(html, /重试|保存|应用|<input|<dialog/);
  const sameDevice = renderToStaticMarkup(
    React.createElement(KeyboardDraftRecovery, {
      draft,
      currentModel: 'Vial keypad',
      en: true,
      onDismiss() {}
    })
  );
  assert.match(sameDevice, /Unfinished edit: Layer 2 · row 3 · column 4/);
  assert.doesNotMatch(sameDevice, /Vial keypad/);
  const review = renderToStaticMarkup(
    React.createElement(KeyboardDraftRecovery, {
      draft,
      en: true,
      reviewStatus: 'ready',
      onReview() {},
      onDismiss() {}
    })
  );
  assert.match(review, />Review key<\/button>/);
  assert.match(review, />Dismiss<\/button>/);
  for (const status of [
    'earlier-connection',
    'mapping-changed',
    'already-matches',
    'unavailable',
    'editing'
  ]) {
    const reference = renderToStaticMarkup(
      React.createElement(KeyboardDraftRecovery, {
        draft,
        en: true,
        currentSessionId: 3,
        reviewStatus: status,
        onReview() {},
        onDismiss() {}
      })
    );
    assert.doesNotMatch(reference, />Review key<\/button>/);
    if (status === 'mapping-changed') assert.match(reference, /Current mapping changed/);
    if (status === 'already-matches') assert.match(reference, /Current mapping already matches/);
  }
});

test('review requires the same live connection, unchanged baseline and a selectable matrix position', () => {
  const draft = { model: 'Keypad', sessionId: 1, layer: 0, row: 0, col: 0, before: 4, target: 6 };
  const context = {
    state: { model: 'Keypad', matrix: { rows: 2, cols: 2 }, layerCount: 2, keymap: [[[4, 5]], [[1, 1]]] },
    layout: {
      keys: [
        { row: 0, col: 0 },
        { row: 0, col: 1 }
      ]
    },
    sessionId: 1,
    live: true,
    blocked: false,
    activePosition: null
  };
  assert.equal(keyboardDraftReviewStatus(draft, context), 'ready');
  assert.equal(keyboardDraftReviewStatus(draft, { ...context, sessionId: 2 }), 'earlier-connection');
  for (const changed of [
    { live: false },
    { blocked: true },
    { state: null },
    { layout: null },
    { state: { ...context.state, model: 'Other keypad' } }
  ])
    assert.equal(keyboardDraftReviewStatus(draft, { ...context, ...changed }), 'unavailable');
  for (const coordinates of [
    { layer: -1 },
    { layer: 2 },
    { layer: 0.5 },
    { row: -1 },
    { row: 2 },
    { row: 0.5 },
    { col: -1 },
    { col: 2 },
    { col: 0.5 },
    { row: 1 }
  ])
    assert.equal(keyboardDraftReviewStatus({ ...draft, ...coordinates }, context), 'unavailable');
  for (const [code, status] of [
    [7, 'mapping-changed'],
    [6, 'already-matches']
  ]) {
    assert.equal(
      keyboardDraftReviewStatus(draft, {
        ...context,
        state: { ...context.state, keymap: [[[code, 5]], [[1, 1]]] }
      }),
      status
    );
  }
  assert.equal(
    keyboardDraftReviewStatus(draft, { ...context, activePosition: { ...draft, target: 8 } }),
    'editing'
  );
  assert.equal(
    keyboardDraftReviewStatus(draft, { ...context, activePosition: { ...draft, col: 1 } }),
    'ready'
  );
});

test('refresh retains a pending key only while its model, layer, matrix target and original value survive', () => {
  const draft = { model: 'Vial keypad', layer: 1, row: 0, col: 1, before: 1, target: 6 };
  const next = { model: 'Vial keypad', layerCount: 2, keymap: [[[4, 5]], [[1, 1]]] };
  const layout = {
    keys: [
      { row: 0, col: 0 },
      { row: 0, col: 1 }
    ]
  };
  assert.equal(keyboardDraftMatchesReadback(draft, next, layout), true);
  assert.equal(
    keyboardDraftMatchesReadback(draft, { ...next, keymap: [[[8, 9]], [[7, 1]]] }, layout),
    true,
    'unrelated keys can refresh'
  );
  for (const changed of [
    { ...next, model: 'Other keypad' },
    { ...next, layerCount: 1 },
    { ...next, keymap: [[[4, 5]], [[1, 8]]] },
    { ...next, keymap: [[[4, 5]], [[1]]] }
  ])
    assert.equal(keyboardDraftMatchesReadback(draft, changed, layout), false);
  assert.equal(keyboardDraftMatchesReadback(draft, next, { keys: [{ row: 0, col: 0 }] }), false);
  assert.equal(keyboardDraftMatchesReadback(draft, next, null), false);
  assert.equal(draft.target, 6);
  assert.equal(draft.before, 1);
});

test('sequential pending keys retain every target and other saves cannot erase them', () => {
  const first = { model: 'Vial keypad', sessionId: 1, layer: 0, row: 0, col: 0, before: 4, target: 6 };
  const second = { ...first, col: 1, before: 5, target: 7 };
  const third = { ...first, row: 1, before: 40, target: 8 };
  const pending = retainKeyboardDraft(retainKeyboardDraft([], first), second);
  assert.deepEqual(pending, [first, second]);
  assert.deepEqual(removeKeyboardDraft(pending, third), [first, second]);
  assert.deepEqual(removeKeyboardDraft(pending, { ...first, layer: 1 }), [first, second]);
  assert.deepEqual(removeKeyboardDraft(pending, { ...first, sessionId: 2 }), [first, second]);
  assert.deepEqual(removeKeyboardDraft(pending, first), [second]);
  const replacement = { ...first, target: 9 };
  assert.deepEqual(retainKeyboardDraft(pending, replacement), [second, replacement]);
  assert.deepEqual(pending, [first, second], 'previous retained entries remain immutable');
});

test('review stages one retained key without HID, preserves another edit and clears only a verified save', async () => {
  const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', {
    url: 'https://driverless.test/keyboard'
  });
  const device = new ReviewKeyboard();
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
    Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  let mounted;
  const click = async element => {
    assert.ok(element, 'Expected an available control');
    await act(async () => element.click());
  };
  const button = label => [...document.querySelectorAll('button')].find(item => item.textContent === label);
  const key = (row, col) => document.querySelector(`.kw-key[aria-label^="Row ${row}, column ${col},"]`);
  const code = name => document.querySelector(`.kw-options button[title="${name}"]`);
  const recovery = () => [...document.querySelectorAll('.kw-recovery')];
  const review = item =>
    [...item.querySelectorAll('button')].find(element => element.textContent === 'Review key');
  try {
    for (const [name, value] of Object.entries(globals))
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    await act(async () => {
      mounted = createRoot(document.querySelector('main'));
      mounted.render(React.createElement(KeyboardWorkbench));
    });
    const file = document.querySelector('input[type="file"]');
    Object.defineProperty(file, 'files', {
      value: [{ size: 200, text: async () => JSON.stringify(keyboardDefinition) }]
    });
    await act(async () => file.dispatchEvent(new dom.window.Event('change', { bubbles: true })));
    await click(button('Connect and read'));
    await click(code('KC_C'));
    await click(key(0, 1));
    await click(code('KC_D'));
    assert.equal(recovery().length, 1);
    const initialReports = device.sent.length;
    await click(review(recovery()[0]));
    assert.equal(device.sent.length, initialReports, 'Review must not send any HID operation');
    assert.match(document.querySelector('.kw-change-preview').textContent, /CurrentAChange toC/);
    assert.equal(document.activeElement, document.querySelector('.kw-editor'));
    assert.equal(recovery().length, 2, 'The active second key is preserved before staging the first');
    assert.equal(review(recovery()[0]), undefined, 'The active key cannot overwrite itself');
    // A new palette choice must not silently clear the reviewed entry.
    await click(code('KC_E'));
    assert.equal(recovery().length, 2);
    await click(key(1, 0));
    const first = recovery().find(item => item.textContent.includes('column 0 → E'));
    assert.ok(first, 'Navigating replaces the same-coordinate entry with the newer draft');
    await click(review(first));
    device.holdNext = true;
    const beforeSave = device.sent.length;
    await click(button('Save to keyboard'));
    assert.equal(recovery().length, 2, 'An unfinished verification cannot clear the retained edit');
    assert.equal(
      document.querySelectorAll('.kw-recovery button').length,
      2,
      'Review is unavailable during a write'
    );
    await act(async () => device.reply());
    assert.deepEqual(
      device.sent.slice(beforeSave).map(report => report.slice(0, 6)),
      [
        [4, 0, 0, 0, 0, 0],
        [5, 0, 0, 0, 0, 8],
        [4, 0, 0, 0, 0, 0]
      ],
      'Save uses the unchanged independent baseline GET, single SET and readback GET'
    );
    assert.equal(device.keymap[0][0][0], 8);
    assert.equal(recovery().length, 1);
    assert.match(recovery()[0].textContent, /column 1 → D/);
    assert.ok(review(recovery()[0]));

    // A refresh removes the affordance while its read is in progress.
    device.holdNext = true;
    await click(button('Refresh'));
    assert.equal(review(recovery()[0]), undefined);
    await act(async () => device.reply());
    assert.ok(review(recovery()[0]));

    // The old click handler still checks refs after disconnect starts, before React renders.
    const oldReview = review(recovery()[0]);
    const beforeClose = device.sent.length;
    device.closeFailure = true;
    await act(async () => {
      document.querySelector('[aria-label="Disconnect keyboard"]').click();
      oldReview.click();
    });
    assert.equal(device.sent.length, beforeClose);
    assert.equal(review(recovery()[0]), undefined, 'Pending close cannot stage a review');
    device.closeFailure = false;
    await click(document.querySelector('[aria-label="Retry disconnect"]'));
    await act(async () => file.dispatchEvent(new dom.window.Event('change', { bubbles: true })));
    await click(button('Connect and read'));
    assert.match(recovery()[0].textContent, /Earlier connection/);
    assert.equal(review(recovery()[0]), undefined, 'The same model on a new connection remains a reference');
    await click(code('KC_F'));
    device.rejectWrite = true;
    await click(button('Save to keyboard'));
    assert.match(document.querySelector('[role="alert"]').textContent, /could not be verified/);
    assert.equal(recovery().length, 2);
    device.rejectWrite = false;
    await click(button('Connect and read'));
    assert.ok(recovery().every(item => item.textContent.includes('Earlier connection')));
    assert.ok(
      recovery().every(item => !review(item)),
      'Failed writes never become replayable after reconnect'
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
