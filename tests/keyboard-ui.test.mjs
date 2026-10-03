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
const {
  parseKeyboardLayout,
  resolveKeyboardLayout,
  createDemoKeymap,
  DEMO_KEYBOARD_DEFINITION,
  KEYCODE_OPTIONS,
  keycodeLabel
} = await vite.ssrLoadModule('/lib/keyboard-layout.ts');
const matrix = { rows: 3, cols: 4 };
const resolved = (input, size) => {
  const model = parseKeyboardLayout(input, size);
  return resolveKeyboardLayout(model, {
    kind: 'physical',
    choices: model.physical?.groups.map(() => 0) ?? []
  });
};
const parse = keymap => resolved({ layouts: { keymap } }, matrix);

// Factual definition from the-via/keyboards 9e3e9f4aa9f50f9439fdebc747560f51aaf109a0,
// v3/olkb/planck/rev6/olkb-planck-rev6.1.json; unchanged fixture bytes, no hardware claim.
const planck = JSON.parse(
  await readFile(new URL('./fixtures/planck-rev6.1-9e3e9f4.json', import.meta.url), 'utf8')
);
const planckModel = parseKeyboardLayout(planck, planck.matrix);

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
  const layout = resolved(DEMO_KEYBOARD_DEFINITION, DEMO_KEYBOARD_DEFINITION.matrix);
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
    resolved({ layouts: { labels: ['Split backspace'], keymap: [['0,0']] } }, matrix).kind,
    'matrix'
  );
  assert.equal(resolved({ layouts: { labels: [], keymap: [['0,0']] } }, matrix).kind, 'physical');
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
  const layout = resolved({}, matrix);
  assert.equal(layout.kind, 'matrix');
  assert.equal(layout.width, 4);
  assert.equal(layout.height, 3);
  assert.deepEqual(layout.keys.at(-1), { id: '2,3', row: 2, col: 3, x: 3, y: 2, w: 1, h: 1 });
});

test('an Owlab Vento80 coordinate fragment retains the documented backslash matrix position', () => {
  const layout = resolved(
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

test('key palette includes stable keycodes and preserves unknown values for display', () => {
  assert.equal(new Set(KEYCODE_OPTIONS.map(key => key.value)).size, KEYCODE_OPTIONS.length);
  assert.equal(new Set(KEYCODE_OPTIONS.map(key => key.name)).size, KEYCODE_OPTIONS.length);
  assert.ok(KEYCODE_OPTIONS.every(key => key.value <= 231 && key.value >= 0));
  assert.equal(keycodeLabel(4), 'A');
  assert.equal(keycodeLabel(224), 'Ctrl');
  assert.equal(keycodeLabel(0x0101), '0x0101');
  assert.equal(keycodeLabel(0x00a5), '0x00A5');
  assert.equal(keycodeLabel(0x7c00), '0x7C00');
  assert.equal(keycodeLabel(undefined), '?');
});

test('key palette exposes documented keypad, extended function and navigation codes', () => {
  // Independent QMK basic-key facts, verified at 7a1bbf37c5c07da4ea0a162bb139083a46ef40a1.
  const expected = [
    [0x0053, 'KC_NUM_LOCK', 'Num Lock', 'numbers'],
    [0x0054, 'KC_KP_SLASH', 'KP /', 'numbers'],
    [0x0055, 'KC_KP_ASTERISK', 'KP *', 'numbers'],
    [0x0056, 'KC_KP_MINUS', 'KP -', 'numbers'],
    [0x0057, 'KC_KP_PLUS', 'KP +', 'numbers'],
    [0x0058, 'KC_KP_ENTER', 'KP Enter', 'numbers'],
    [0x0059, 'KC_KP_1', 'KP 1', 'numbers'],
    [0x005a, 'KC_KP_2', 'KP 2', 'numbers'],
    [0x005b, 'KC_KP_3', 'KP 3', 'numbers'],
    [0x005c, 'KC_KP_4', 'KP 4', 'numbers'],
    [0x005d, 'KC_KP_5', 'KP 5', 'numbers'],
    [0x005e, 'KC_KP_6', 'KP 6', 'numbers'],
    [0x005f, 'KC_KP_7', 'KP 7', 'numbers'],
    [0x0060, 'KC_KP_8', 'KP 8', 'numbers'],
    [0x0061, 'KC_KP_9', 'KP 9', 'numbers'],
    [0x0062, 'KC_KP_0', 'KP 0', 'numbers'],
    [0x0063, 'KC_KP_DOT', 'KP .', 'numbers'],
    [0x0067, 'KC_KP_EQUAL', 'KP =', 'numbers'],
    [0x0068, 'KC_F13', 'F13', 'functions'],
    [0x0069, 'KC_F14', 'F14', 'functions'],
    [0x006a, 'KC_F15', 'F15', 'functions'],
    [0x006b, 'KC_F16', 'F16', 'functions'],
    [0x006c, 'KC_F17', 'F17', 'functions'],
    [0x006d, 'KC_F18', 'F18', 'functions'],
    [0x006e, 'KC_F19', 'F19', 'functions'],
    [0x006f, 'KC_F20', 'F20', 'functions'],
    [0x0070, 'KC_F21', 'F21', 'functions'],
    [0x0071, 'KC_F22', 'F22', 'functions'],
    [0x0072, 'KC_F23', 'F23', 'functions'],
    [0x0073, 'KC_F24', 'F24', 'functions'],
    [0x0046, 'KC_PRINT_SCREEN', 'Print Screen', 'navigation'],
    [0x0047, 'KC_SCROLL_LOCK', 'Scroll Lock', 'navigation'],
    [0x0048, 'KC_PAUSE', 'Pause', 'navigation']
  ];
  for (const [value, name, label, group] of expected) {
    assert.deepEqual(
      KEYCODE_OPTIONS.find(key => key.value === value),
      { value, name, label, group }
    );
    assert.equal(keycodeLabel(value), label);
  }
  const option = name => KEYCODE_OPTIONS.find(key => key.name === name);
  for (const [main, keypad] of [
    ['KC_ENT', 'KC_KP_ENTER'],
    ['KC_MINS', 'KC_KP_MINUS'],
    ['KC_EQL', 'KC_KP_EQUAL'],
    ['KC_DOT', 'KC_KP_DOT'],
    ['KC_SLSH', 'KC_KP_SLASH'],
    ...Array.from({ length: 10 }, (_, digit) => [`KC_${digit}`, `KC_KP_${digit}`])
  ]) {
    assert.notEqual(option(main).value, option(keypad).value);
    assert.notEqual(option(main).label, option(keypad).label);
  }
});

test('media palette uses the seven documented consumer assignments and keeps keyboard Pause distinct', () => {
  // Independent facts cross-checked across eight pinned QMK/Vial tables in round 18 research.
  const expected = [
    [0x00a8, 'KC_AUDIO_MUTE', 'Mute'],
    [0x00a9, 'KC_AUDIO_VOL_UP', 'Volume +'],
    [0x00aa, 'KC_AUDIO_VOL_DOWN', 'Volume −'],
    [0x00ab, 'KC_MEDIA_NEXT_TRACK', 'Next track'],
    [0x00ac, 'KC_MEDIA_PREV_TRACK', 'Previous track'],
    [0x00ad, 'KC_MEDIA_STOP', 'Media stop'],
    [0x00ae, 'KC_MEDIA_PLAY_PAUSE', 'Play / Pause']
  ];
  assert.equal(KEYCODE_OPTIONS.filter(option => option.group === 'media').length, 7);
  for (const [value, name, label] of expected) {
    assert.deepEqual(
      KEYCODE_OPTIONS.find(option => option.value === value),
      {
        value,
        name,
        label,
        group: 'media'
      }
    );
    assert.equal(keycodeLabel(value), label);
  }
  assert.equal(keycodeLabel(0x0048), 'Pause');
  assert.equal(keycodeLabel(0x00af), '0x00AF');
  const layout = resolved({}, { rows: 1, cols: 8 });
  const html = renderToStaticMarkup(
    React.createElement(KeyboardCanvas, {
      layout,
      keymap: [[...expected.map(([value]) => value), 0x00af]],
      selected: { row: 0, col: 0 },
      onSelect() {},
      en: true
    })
  );
  for (const [col, [, , label]] of expected.entries())
    assert.ok(html.includes(`aria-label="Row 0, column ${col}, ${label}"`));
  assert.match(html, /aria-label="Row 0, column 7, 0x00AF"/);
  const recovery = renderToStaticMarkup(
    React.createElement(KeyboardDraftRecovery, {
      draft: { model: 'Keypad', layer: 0, row: 0, col: 0, target: 0x00ae },
      en: true,
      onDismiss() {}
    })
  );
  assert.match(recovery, /→ <strong>Play \/ Pause<\/strong>/);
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
  const layout = resolved(definition, definition.matrix);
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

const optionsDefinition = (labels, keymap) => ({ layouts: { labels, keymap } });
const binaryRows = () => [['0,0\n\n\n0,0'], ['0,1\n\n\n0,1']];

test('pinned Planck resolves all four physical alternatives with one 12 by 4 board', () => {
  assert.ok(planckModel.physical, planckModel.reason);
  assert.equal(planckModel.physical.fixedKeys.length, 42);
  assert.equal(planckModel.physical.groups[0].label, 'Layout');
  assert.deepEqual(
    planckModel.physical.groups[0].choices.map(choice => choice.label),
    ['MIT (1x2u)', 'Grid (2x1u)', '2x2u', '3x3u']
  );
  for (const [choice, count] of [47, 48, 46, 44].entries()) {
    const layout = resolveKeyboardLayout(planckModel, { kind: 'physical', choices: [choice] });
    assert.equal(layout.kind, 'physical');
    assert.equal(layout.keys.length, count);
    assert.equal(layout.width, 12);
    assert.equal(layout.height, 4);
    assert.equal(new Set(layout.keys.map(key => key.id)).size, count);
    assert.ok(
      layout.keys.every(key => key.x >= 0 && key.y >= 0 && key.x + key.w <= 12 && key.y + key.h <= 4)
    );
    assert.equal(resolveKeyboardLayout(planckModel, { kind: 'matrix', choices: [choice] }).keys.length, 48);
  }
  const mit = resolveKeyboardLayout(planckModel, { kind: 'physical', choices: [0] });
  const grid = resolveKeyboardLayout(planckModel, { kind: 'physical', choices: [1] });
  const point = key => [key.x, key.y, key.w];
  assert.deepEqual(point(mit.keys.find(key => key.id === '7,0')), [5, 3, 2]);
  assert.equal(
    mit.keys.some(key => key.id === '7,5'),
    false
  );
  assert.deepEqual(point(grid.keys.find(key => key.id === '7,5')), [5, 3, 1]);
  assert.deepEqual(point(grid.keys.find(key => key.id === '7,0')), [6, 3, 1]);
  assert.deepEqual(
    planckModel.physical.groups[0].choices[3].keys.map(key => key.w),
    [3, 3]
  );
});

test('binary nonempty choices and independent groups validate every legal selection', () => {
  const definition = optionsDefinition(
    ['Split', ['Right', 'Whole', 'Split']],
    [
      [{ a: 0 }, '0,0\n\n\n0,0', '0,2\n\n\n1,0'],
      ['0,1\n\n\n0,1', '0,3\n\n\n1,1']
    ]
  );
  const model = parseKeyboardLayout(definition, matrix);
  assert.ok(model.physical, model.reason);
  assert.deepEqual(
    model.physical.groups[0].choices.map(choice => choice.label),
    ['Off', 'On']
  );
  for (const choices of [
    [0, 0],
    [0, 1],
    [1, 0],
    [1, 1]
  ]) {
    const layout = resolveKeyboardLayout(model, { kind: 'physical', choices });
    assert.deepEqual(
      layout.keys.map(key => [key.x, key.y]),
      [
        [0, 0],
        [1, 0]
      ]
    );
    assert.deepEqual(
      layout.keys.map(key => key.id),
      [choices[0] ? '0,1' : '0,0', choices[1] ? '0,3' : '0,2']
    );
  }
  // A horizontal alternative is as valid as the vertical alternatives above.
  const horizontal = parseKeyboardLayout(
    optionsDefinition(['Split'], [['0,0\n\n\n0,0', { x: 1 }, '0,1\n\n\n0,1']]),
    matrix
  );
  assert.ok(horizontal.physical, horizontal.reason);
  assert.equal(resolveKeyboardLayout(horizontal, { kind: 'physical', choices: [1] }).keys[0].x, 0);
});

test('normalized identity compares cloned content and includes matrix, labels, geometry and fallback reason', () => {
  assert.equal(parseKeyboardLayout(structuredClone(planck), planck.matrix).identity, planckModel.identity);
  assert.equal(
    parseKeyboardLayout({ ...planck, name: 'Other name', vendorId: '0xffff' }, planck.matrix).identity,
    planckModel.identity
  );
  const renamed = structuredClone(planck);
  renamed.layouts.labels[0][1] = 'Changed label';
  assert.notEqual(parseKeyboardLayout(renamed, planck.matrix).identity, planckModel.identity);
  const shifted = structuredClone(planck);
  shifted.layouts.keymap[0].unshift({ x: 0.25 });
  assert.notEqual(parseKeyboardLayout(shifted, planck.matrix).identity, planckModel.identity);
  assert.notEqual(parseKeyboardLayout(planck, { rows: 9, cols: 6 }).identity, planckModel.identity);
  assert.notEqual(
    parseKeyboardLayout({}, matrix).identity,
    parseKeyboardLayout(optionsDefinition(['Split'], [['0,0']]), matrix).identity
  );
});

test('resolver requires exact integer choices in physical and matrix views', () => {
  for (const kind of ['physical', 'matrix']) {
    for (const choices of [undefined, [], [4], [-1], [0.5], [NaN], ['1'], [0, 1], new Array(1)])
      assert.throws(
        () => resolveKeyboardLayout(planckModel, { kind, choices }),
        /Invalid local display layout choices/
      );
  }
  assert.throws(() => resolveKeyboardLayout(planckModel, { kind: 'unknown', choices: [0] }));
  const fallback = parseKeyboardLayout({}, matrix);
  assert.equal(resolveKeyboardLayout(fallback, { kind: 'physical', choices: [] }).kind, 'matrix');
  assert.throws(() => resolveKeyboardLayout(fallback, { kind: 'matrix', choices: [0] }));
});

test('option metadata, alignment and legends reject malformed or unsupported members as a whole', () => {
  const badDefinitions = [
    ...[
      null,
      'Split',
      [''],
      [['Only', 'One']],
      [['Split', '', 'On']],
      [['Split', 'Off', 1]],
      ['x'.repeat(121)],
      Array(129).fill('Split'),
      [Array(258).fill('Name')],
      [Array(130).fill('Name'), Array(130).fill('Name')]
    ].map(labels => optionsDefinition(labels, binaryRows())),
    optionsDefinition(['Split'], [['0,0\n\n\n2,0'], ['0,1\n\n\n0,1']]),
    optionsDefinition(['Split'], [['0,0\n\n\n0,2'], ['0,1\n\n\n0,1']]),
    optionsDefinition(['Split'], [['0,1\n\n\n0,1']]),
    optionsDefinition(['Split'], [['0,0\n\n\n0,0']]),
    ...[1, 2, 3, 5, 6, 7, -1, 8, 0.5, '0'].map(a =>
      optionsDefinition(['Split'], [[{ a }, ...binaryRows()[0]], binaryRows()[1]])
    ),
    optionsDefinition(['Split'], [[{ a: 3 }, '1,0'], binaryRows()[0], binaryRows()[1]]),
    ...[
      '0,0\nencoder\n\n0,0',
      '0,0\n\n\n0,x',
      '0,0\n\n\n0,0\ne0',
      '0,0\n\n\n0,0' + '\n'.repeat(9),
      '00,00\n\n\n0,0\nLED'
    ].map(legend => optionsDefinition(['Split'], [[legend], binaryRows()[1]])),
    ...[{ r: 15 }, { x2: 1 }, { w2: 2 }, { d: true }, { e: 0 }, { unknown: true }].map(properties =>
      optionsDefinition(['Split'], [[properties, ...binaryRows()[0]], binaryRows()[1]])
    ),
    optionsDefinition(['Split'], [['0,0\n\n\n0,0', '00,00\n\n\n0,0'], ['0,1\n\n\n0,1']])
  ];
  for (const definition of badDefinitions) {
    const model = parseKeyboardLayout(definition, matrix);
    assert.equal(model.physical, null, JSON.stringify(definition));
    const layout = resolveKeyboardLayout(model, { kind: 'physical', choices: [] });
    assert.equal(layout.kind, 'matrix');
    assert.equal(layout.keys.length, 12);
    assert.ok(layout.reason);
  }
  const aligned = parseKeyboardLayout(
    optionsDefinition(['Split'], [[{ a: 4 }, ...binaryRows()[0]], binaryRows()[1]]),
    matrix
  );
  assert.ok(aligned.physical, aligned.reason);
});

test('option coverage, translation and coexisting coordinates reject unsafe combinations', () => {
  const badDefinitions = [
    optionsDefinition(['Split'], [['0,0', '0,0\n\n\n0,0'], ['0,1\n\n\n0,1']]),
    optionsDefinition(['Split'], [['0,0\n\n\n0,0'], [{ x: 1 }, '0,1\n\n\n0,1']]),
    optionsDefinition(['Split'], [[{ w: 2 }, '0,0\n\n\n0,0'], ['0,1\n\n\n0,1']]),
    optionsDefinition(
      ['Split'],
      [
        ['0,0\n\n\n0,0', '0,1\n\n\n0,0', '0,2\n\n\n0,0'],
        ['0,0\n\n\n0,1', { x: 1 }, '0,2\n\n\n0,1']
      ]
    ),
    optionsDefinition(['Split'], [['0,0\n\n\n0,0', { x: -0.5 }, '0,1\n\n\n0,0'], ['0,2\n\n\n0,1']]),
    optionsDefinition(
      ['Left', 'Right'],
      [
        ['0,0\n\n\n0,0', '0,2\n\n\n1,0'],
        ['0,1\n\n\n0,1', '0,1\n\n\n1,1']
      ]
    ),
    optionsDefinition(
      ['Left', 'Right'],
      [
        ['0,0\n\n\n0,0', { x: -1 }, '0,2\n\n\n1,0'],
        ['0,1\n\n\n0,1', { x: -1 }, '0,3\n\n\n1,1']
      ]
    ),
    optionsDefinition(['Split'], [['0,2', { x: -1 }, '0,0\n\n\n0,0'], ['0,1\n\n\n0,1']])
  ];
  for (const definition of badDefinitions) {
    const model = parseKeyboardLayout(definition, matrix);
    assert.equal(model.physical, null, JSON.stringify(definition));
    assert.ok(model.reason);
  }
  // Explicit aliases across mutually exclusive alternatives normalize to the same coordinate.
  const aliases = parseKeyboardLayout(
    optionsDefinition(['Split'], [['00,00\n\n\n0,0'], ['0,0\n\n\n0,1']]),
    matrix
  );
  assert.ok(aliases.physical, aliases.reason);
});

test('option tiling rejects a visible hole even at the largest board and raw-key limits', () => {
  // Root's concrete counterexample: 256 raw keys, 64 × 48 footprint, area 3072 versus 3069.
  const largeDefinition = hole =>
    optionsDefinition(
      [['Area', 'Full', 'Hole']],
      [0, 1].flatMap(choice =>
        Array.from({ length: 16 }, (_, row) => [
          ...(row ? [{ y: 2 }] : choice ? [{ y: -23 }, { y: -23 }] : []),
          ...Array.from({ length: 8 }, (_, col) => [
            {
              w: hole && choice === 1 && row === 0 && col === 0 ? 7 : 8,
              h: 3,
              ...(hole && choice === 1 && row === 0 && col === 1 ? { x: 1 } : {})
            },
            `${row},${col}\n\n\n0,${choice}`
          ]).flat()
        ])
      )
    );
  const full = parseKeyboardLayout(largeDefinition(false), { rows: 16, cols: 8 });
  assert.ok(full.physical, full.reason);
  assert.deepEqual([full.physical.width, full.physical.height], [64, 48]);
  const hole = parseKeyboardLayout(largeDefinition(true), { rows: 16, cols: 8 });
  assert.equal(hole.physical, null);
  assert.equal(hole.reason, 'Layout choices must completely tile a rectangle.');
});

test('option overlaps cannot cancel a hole while ordinary fractional tiling stays valid', () => {
  // Equal areas alone miss the 0.0005 overlap and equally wide hole in choice one.
  const cancellation = parseKeyboardLayout(
    optionsDefinition(
      ['Split'],
      [
        [{ w: 3 }, '0,0\n\n\n0,0'],
        ['0,0\n\n\n0,1', { x: -0.0005 }, '0,1\n\n\n0,1', { x: 0.0005 }, '0,2\n\n\n0,1']
      ]
    ),
    matrix
  );
  assert.equal(cancellation.physical, null);
  assert.match(cancellation.reason, /Overlapping physical keys/);
  const fractional = parseKeyboardLayout(
    optionsDefinition(
      ['Split'],
      [
        [{ w: 0.3 }, '0,0\n\n\n0,0', { w: 0.6 }, '0,1\n\n\n0,0'],
        [{ w: 0.9 }, '0,2\n\n\n0,1']
      ]
    ),
    matrix
  );
  assert.ok(fractional.physical, fractional.reason);
  // This tiny meeting remains admitted by the old no-option overlap tolerance.
  assert.equal(parse([['0,0', { x: -0.0005 }, '0,1']]).kind, 'physical');
});

test('raw key, row and extent budgets apply across all alternatives', () => {
  const definition = width =>
    optionsDefinition(
      ['Split'],
      [
        Array.from({ length: width }, (_, col) => `0,${col}\n\n\n0,0`),
        ...Array.from({ length: 8 }, (_, row) => [
          { y: -1 },
          ...Array.from({ length: 32 }, (_, col) => `${row},${col}\n\n\n0,1`)
        ])
      ]
    );
  const atBudget = parseKeyboardLayout(
    optionsDefinition(
      ['Split'],
      Array.from({ length: 8 }, (_, row) =>
        Array.from({ length: 32 }, (_, col) => `${row % 4},${col}\n\n\n0,${Math.floor(row / 4)}`)
      )
    ),
    { rows: 4, cols: 32 }
  );
  assert.ok(atBudget.physical, atBudget.reason);
  assert.equal(resolveKeyboardLayout(atBudget, { kind: 'physical', choices: [1] }).keys.length, 128);
  const overBudget = parseKeyboardLayout(definition(1), { rows: 8, cols: 32 });
  assert.equal(overBudget.physical, null);
  assert.equal(overBudget.reason, 'Too many physical keys.');
  for (const keymap of [
    Array.from({ length: 65 }, () => ['0,0']),
    [Array(513).fill({ c: '#ccc' })],
    [[{ x: -32 }, '0,0', { x: 32 }, '0,1', { x: 32 }, '0,2']]
  ])
    assert.equal(parseKeyboardLayout({ layouts: { keymap } }, matrix).physical, null);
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

test('media choices and review stage retained keys without HID, preserve another edit and clear only a verified save', async () => {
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
    const beforeChoices = device.sent.length;
    assert.equal(document.querySelector('.kw-layer-action-note'), null);
    await click(button('Media'));
    assert.equal(button('Media').getAttribute('aria-pressed'), 'true');
    assert.equal(document.querySelectorAll('.kw-options button').length, 7);
    assert.match(document.querySelector('.kw-layer-action-note').textContent, /require firmware support/);
    assert.match(
      document.querySelector('.kw-layer-action-note').textContent,
      /stored assignment, not playback or volume/
    );
    for (const name of [
      'KC_AUDIO_MUTE',
      'KC_AUDIO_VOL_UP',
      'KC_AUDIO_VOL_DOWN',
      'KC_MEDIA_NEXT_TRACK',
      'KC_MEDIA_PREV_TRACK',
      'KC_MEDIA_STOP',
      'KC_MEDIA_PLAY_PAUSE'
    ]) {
      await click(code(name));
      assert.equal(code(name).getAttribute('aria-pressed'), 'true');
    }
    const field = document.querySelector('input[aria-label="Search key functions"]');
    const search = async value =>
      act(async () =>
        field[Object.keys(field).find(name => name.startsWith('__reactProps$'))].onChange({
          target: { value }
        })
      );
    await search('volume');
    assert.equal(document.querySelectorAll('.kw-options button').length, 2);
    await search('KC_MEDIA_PLAY_PAUSE');
    assert.equal(document.querySelectorAll('.kw-options button').length, 1);
    await search('no such key');
    assert.match(document.querySelector('.kw-no-results').textContent, /No matching keys/);
    await search('');
    const language = async value =>
      act(async () => {
        localStorage.setItem('driverless-language', value);
        window.dispatchEvent(new dom.window.Event('storage'));
      });
    await language('zh');
    assert.equal(button('媒体').getAttribute('aria-pressed'), 'true');
    assert.match(document.querySelector('.kw-layer-action-note').textContent, /媒体功能需要固件支持/);
    assert.match(document.querySelector('.kw-layer-action-note').textContent, /仅确认已保存的按键分配/);
    await language('en');
    await click(button('All'));
    assert.match(document.querySelector('.kw-layer-action-note').textContent, /require firmware support/);
    assert.equal(device.sent.length, beforeChoices, 'Media filtering, search and choices add no HID reports');
    await click(code('KC_AUDIO_MUTE'));
    await click(key(0, 1));
    await click(code('KC_D'));
    assert.equal(recovery().length, 1);
    const initialReports = device.sent.length;
    await click(review(recovery()[0]));
    assert.equal(device.sent.length, initialReports, 'Review must not send any HID operation');
    assert.match(document.querySelector('.kw-change-preview').textContent, /CurrentAChange toMute/);
    assert.equal(document.activeElement, document.querySelector('.kw-editor'));
    assert.equal(recovery().length, 2, 'The active second key is preserved before staging the first');
    assert.equal(review(recovery()[0]), undefined, 'The active key cannot overwrite itself');
    // A new palette choice must not silently clear the reviewed entry.
    await click(code('KC_MEDIA_PLAY_PAUSE'));
    assert.equal(recovery().length, 2);
    await click(key(1, 0));
    const first = recovery().find(item => item.textContent.includes('column 0 → Play / Pause'));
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
        [5, 0, 0, 0, 0, 0xae],
        [4, 0, 0, 0, 0, 0]
      ],
      'Save uses the unchanged independent baseline GET, single SET and readback GET'
    );
    assert.equal(device.keymap[0][0][0], 0x00ae);
    assert.match(document.querySelector('.kw-layer-action-note').textContent, /stored assignment/);
    const assigned = document.querySelector('input[aria-label="Find assigned key"]');
    await act(async () =>
      assigned[Object.keys(assigned).find(name => name.startsWith('__reactProps$'))].onChange({
        target: { value: 'play' }
      })
    );
    assert.match(document.querySelector('.kw-assignment-results').textContent, /Play \/ Pause · 0x00AE/);
    assert.match(document.querySelector('.kw-assignment-count').textContent, /1 match; showing 1–1/);
    assert.equal(device.sent.length, beforeSave + 3, 'Accepted media readback search adds no HID reports');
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
    await click(code('KC_MEDIA_STOP'));
    device.rejectWrite = true;
    await click(button('Save to keyboard'));
    assert.match(document.querySelector('[role="alert"]').textContent, /could not be verified/);
    assert.equal(recovery().length, 2);
    assert.ok(recovery().some(item => item.textContent.includes('→ Media stop')));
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

const { KeyboardSnapshotComparison } = await vite.ssrLoadModule(
  '/components/keyboard-snapshot-comparison.tsx'
);
const { parseKeyboardSnapshot } = await vite.ssrLoadModule('/lib/keyboard-snapshot.ts');
const snapshotMarkup = (changes = {}) => {
  const snapshot = parseKeyboardSnapshot({
    schemaVersion: 1,
    kind: 'via-keymap-readback',
    definition: { name: '<Saved name>', matrix: { rows: 1, cols: 2 }, layouts: { keymap: [['0,0']] } },
    layerCount: 2,
    keymap: [[[0, 4]], [[1, 65535]]]
  });
  return renderToStaticMarkup(
    React.createElement(KeyboardSnapshotComparison, {
      snapshot,
      filename: '<file>.json',
      model: 'Editor model',
      readback: { ...snapshot, keymap: [[[0, 4]], [[1, 0xabcd]]] },
      layer: 0,
      onLayer() {},
      onRemove() {},
      updating: false,
      en: true,
      ...changes
    })
  );
};

test('snapshot UI labels comparison provenance, full matrix counts and independent empty selected layer', () => {
  const html = snapshotMarkup();
  for (const text of [
    'Saved file',
    'Readback shown in editor',
    'File type: VIA readback',
    'Editor model',
    '1 of 4 matrix positions differ across 2 layers.',
    'No differences on layer 0; 1 on other layers.',
    'Layer 1 · 1 difference',
    'same keyboard or firmware',
    'External changes appear after you use Refresh.',
    'Comparison layer',
    'Remove comparison'
  ])
    assert.ok(html.includes(text), text);
  assert.ok(html.includes('&lt;file&gt;.json'));
  assert.ok(html.includes('&lt;Saved name&gt;'));
  assert.ok(!html.includes('Restore'));
  assert.ok(!html.includes('Apply'));
});

test('snapshot UI shows hex for named and unknown values and prominently marks simulated demo files', () => {
  const saved = parseKeyboardSnapshot({
    schemaVersion: 1,
    kind: 'local-keyboard-demo',
    definition: { name: 'Demo', matrix: { rows: 1, cols: 2 } },
    layerCount: 1,
    keymap: [[[4, 65535]]]
  });
  const html = snapshotMarkup({ snapshot: saved, readback: { ...saved, keymap: [[[5, 0xabcd]]] }, layer: 0 });
  for (const text of [
    'Demo file — simulated values',
    '0x0004',
    '0x0005',
    '0xFFFF',
    '0xABCD',
    '2 of 2 matrix positions differ'
  ])
    assert.ok(html.includes(text), text);
  assert.equal((html.match(/<tr>/g) ?? []).length, 3);
  const vial = snapshotMarkup({ snapshot: { ...saved, kind: 'vial-keymap-readback' } });
  assert.ok(vial.includes('File type: Vial readback'));
});

test('snapshot UI names media assignments while preserving their numeric comparison', () => {
  const saved = parseKeyboardSnapshot({
    schemaVersion: 1,
    kind: 'via-keymap-readback',
    definition: { name: 'Media', matrix: { rows: 1, cols: 2 } },
    layerCount: 1,
    keymap: [[[0x00a8, 0x0048]]]
  });
  const readback = { ...saved, keymap: [[[0x00ae, 0x00af]]] };
  const html = snapshotMarkup({ snapshot: saved, readback, layer: 0 });
  for (const text of ['Mute · 0x00A8', 'Play / Pause · 0x00AE', 'Pause · 0x0048', '0x00AF'])
    assert.ok(html.includes(text), text);
  assert.deepEqual(saved.keymap, [[[168, 72]]]);
  assert.deepEqual(readback.keymap, [[[174, 175]]]);
  assert.doesNotMatch(html, /Save to keyboard|Apply|Restore/);
});

test('snapshot UI never shows stale counts during operations and explains strict shape mismatch', () => {
  const pending = snapshotMarkup({ updating: true });
  assert.ok(pending.includes('Updating editor readback…'));
  assert.ok(!pending.includes('matrix positions differ'));
  assert.ok(!pending.includes('<table'));
  const mismatch = snapshotMarkup({
    readback: { matrix: { rows: 1, cols: 1 }, layerCount: 1, keymap: [[[4]]] }
  });
  assert.ok(mismatch.includes('These matrix sizes cannot be compared.'));
  assert.ok(mismatch.includes('2 × 1 × 2'));
  assert.ok(mismatch.includes('1 × 1 × 1'));
  assert.ok(!mismatch.includes('<table'));
});

test('snapshot UI renders all 256 selected-layer differences and full all-layer summary', () => {
  const keymap = Array.from({ length: 16 }, () => Array.from({ length: 8 }, () => Array(32).fill(4)));
  const snapshot = parseKeyboardSnapshot({
    schemaVersion: 1,
    kind: 'via-keymap-readback',
    definition: { name: 'Maximum', matrix: { rows: 8, cols: 32 } },
    layerCount: 16,
    keymap
  });
  const html = snapshotMarkup({
    snapshot,
    readback: { ...snapshot, keymap: keymap.map(layer => layer.map(row => row.map(() => 5))) },
    layer: 15
  });
  assert.ok(html.includes('4096 of 4096 matrix positions differ across 16 layers.'));
  assert.equal((html.match(/<tr>/g) ?? []).length, 257);
  assert.ok(html.includes('<td>15</td><td>7</td><td>31</td>'));
  const equal = snapshotMarkup({ snapshot, readback: snapshot });
  assert.ok(equal.includes('No numerical differences in these 4096 matrix positions.'));
});
