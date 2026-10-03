import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createAliasedTestServer } from './helpers/vite.mjs';
const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const {
  parseKeyboardSnapshot: parse,
  compareKeyboardSnapshot: compare,
  KEYBOARD_SNAPSHOT_MAX_BYTES
} = await vite.ssrLoadModule('/lib/keyboard-snapshot.ts');
const envelope = (changes = {}) => ({
  schemaVersion: 1,
  kind: 'via-keymap-readback',
  definition: { name: ' Saved ', matrix: { rows: 1, cols: 2 } },
  layerCount: 2,
  keymap: [[[0, 65535]], [[1, 4]]],
  ...changes
});

test('projects all three existing v1 kinds without requiring IDs or retaining unused fields', () => {
  for (const kind of ['via-keymap-readback', 'vial-keymap-readback', 'local-keyboard-demo']) {
    const raw = envelope({ kind, hardwareVerified: true });
    raw.definition.layouts = { keymap: [['0,0']] };
    const saved = parse(raw);
    assert.deepEqual(Object.keys(saved), ['name', 'kind', 'matrix', 'layerCount', 'keymap']);
    assert.equal(saved.name, 'Saved');
    assert.deepEqual(saved.keymap, raw.keymap);
    raw.keymap[0][0][0] = 99;
    raw.definition.matrix.cols = 99;
    assert.equal(saved.keymap[0][0][0], 0);
    assert.equal(saved.matrix.cols, 2);
  }
});

test('rejects unsupported envelopes, names, bounds and exact-shape failures without coercion', () => {
  const invalid = [
    null,
    [],
    {},
    envelope({ schemaVersion: '1' }),
    envelope({ schemaVersion: 2 }),
    envelope({ kind: 'other' }),
    envelope({ definition: null }),
    ...['', '  ', 'a'.repeat(121), 12].map(name =>
      envelope({ definition: { name, matrix: { rows: 1, cols: 2 } } })
    ),
    ...[
      { rows: 0, cols: 2 },
      { rows: 33, cols: 1 },
      { rows: 1, cols: 33 },
      { rows: 17, cols: 16 },
      { rows: 1.5, cols: 2 },
      { rows: '1', cols: 2 },
      { rows: 1, cols: 0 }
    ].map(matrix => envelope({ definition: { name: 'Saved', matrix } })),
    ...[0, 17, 1.5, '2'].map(layerCount => envelope({ layerCount })),
    ...[
      [],
      [null, [[1, 4]]],
      [[[0]], [[1, 4]]],
      [[[0, 1, 2]], [[1, 4]]],
      [[[0, 65535]], []],
      [[[0, 65535]], [[1, 4]], [[1, 4]]],
      [
        [
          [0, 65535],
          [4, 5]
        ],
        [[1, 4]]
      ]
    ].map(keymap => envelope({ keymap })),
    ...[null, '4', -1, 65536, 0.5, NaN, undefined].map(code => envelope({ keymap: [[[0, code]], [[1, 4]]] }))
  ];
  for (const raw of invalid) assert.throws(() => parse(raw), Error);
  assert.throws(() => parse(envelope({ keymap: [[new Array(2)], [[1, 4]]] })), Error);
  assert.equal(
    parse(envelope({ definition: { name: 'a'.repeat(120), matrix: { rows: 1, cols: 2 } } })).name.length,
    120
  );
});

test('ordinary JSON.parse uses its normal last duplicate-member value', () => {
  const text = JSON.stringify(envelope()).replace('"schemaVersion":1', '"schemaVersion":2,"schemaVersion":1');
  assert.equal(parse(JSON.parse(text)).name, 'Saved');
});

test('diff is strict same-shape, numerical, lexicographic and independent of drawable keys', () => {
  const saved = parse(envelope());
  assert.equal(compare(saved, { ...saved, layerCount: 1 }), null);
  assert.equal(compare(saved, { ...saved, matrix: { rows: 2, cols: 1 } }), null);
  assert.deepEqual(compare(saved, saved), { differences: [[], []], count: 0, total: 4 });
  const result = compare(saved, { ...saved, keymap: [[[1, 0]], [[1, 0xabcd]]] });
  assert.deepEqual(result, {
    differences: [
      [
        { layer: 0, row: 0, col: 0, saved: 0, readback: 1 },
        { layer: 0, row: 0, col: 1, saved: 65535, readback: 0 }
      ],
      [{ layer: 1, row: 0, col: 1, saved: 4, readback: 0xabcd }]
    ],
    count: 3,
    total: 4
  });
});

test('maximum 16 layers and 256 positions return full bounded per-layer differences', () => {
  for (const matrix of [
    { rows: 32, cols: 8 },
    { rows: 8, cols: 32 }
  ]) {
    const keymap = Array.from({ length: 16 }, () =>
      Array.from({ length: matrix.rows }, () => Array(matrix.cols).fill(65535))
    );
    const saved = parse(envelope({ definition: { name: 'Maximum', matrix }, layerCount: 16, keymap }));
    const result = compare(saved, {
      ...saved,
      keymap: keymap.map(layer => layer.map(row => row.map(() => 0)))
    });
    assert.equal(result.count, 4096);
    assert.equal(result.total, 4096);
    assert.deepEqual(
      result.differences.map(items => items.length),
      Array(16).fill(256)
    );
  }
  assert.equal(KEYBOARD_SNAPSHOT_MAX_BYTES, 4194304);
});
