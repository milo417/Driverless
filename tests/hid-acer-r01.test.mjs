import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import ts from 'typescript';

const source = await readFile(new URL('../lib/protocols/acer-r01-quartermaster-record.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const codec = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`);
const { decodeQuarterMasterSystemRecord: decode, encodeQuarterMasterSystemRecord: encode, quarterMasterPollingLabel: label } = codec;
const evidence = JSON.parse(await readFile(new URL('./fixtures/acer-r01-native-evidence.json', import.meta.url), 'utf8'));
const fields = ['doubleClickTime', 'mouseSpeed', 'pointerPrecision', 'scrollPage', 'wheelScrollLines', 'pollingIndexRaw'];
const fromValues = values => Object.fromEntries(fields.map((field, i) => [field, values[i]]));
const zero = () => fromValues([0, 0, 0, 0, 0, 0]);
const hex = bytes => Buffer.from(bytes).toString('hex');

test('[source] exact default-file snapshot SHA', async () => {
  const bytes = await readFile(new URL('./fixtures/acer-r01-default-game.json', import.meta.url));
  assert.equal(bytes.length, 56835);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), 'ea9cd17aaf3d41ff7d492f51df2eb18120484fbcd526ca954eb8cfc5eba15eee');
});

test('[source] native field stores independently establish six uint16 offsets', () => {
  assert.equal(evidence.sourceSha256, '3b3539fe21759fc6123c02718714279fe396ef48829657d6e20691c36c3c223b');
  assert.deepEqual(evidence.fields.map(x => x.name), ['DoubleClickTime', 'MouseSpeed', 'PointerPrecision', 'ScorllPage', 'WheelScorlllinse', 'StageActive']);
  assert.equal(evidence.length, 12);
  evidence.fields.forEach((field, index) => {
    assert.equal(field.offset, index * 2);
    assert.equal(field.width, 2);
    assert.equal(field.endian, 'little');
    assert.equal(field.storeHex, `668945${(0xf0 + index * 2).toString(16)}`);
    assert.equal(Buffer.from(field.stringHex, 'hex').toString(), field.name + '\0');
  });
});

for (const [index, rate] of [[1, 3], [6, 3], [7, 4], [9, 4], [10, 3]]) {
  test(`[source] template ${index} independent default/native record vector`, () => {
    const vector = evidence.vectors.find(x => x.templateIndex === index);
    const expected = fromValues([5, 6, 6, 0, 6, rate]);
    const expectedHex = rate === 3 ? '050006000600000006000300' : '050006000600000006000400';
    assert.equal(vector.expectedHex, expectedHex);
    assert.deepEqual(vector.values, [5, 6, 6, 0, 6, rate]);
    assert.deepEqual(decode(Buffer.from(expectedHex, 'hex')), expected);
    assert.equal(hex(encode(expected)), expectedHex);
  });
}

test('[source] polling labels match AYX resource indices, with no capability inference', () => {
  for (const [index, hz] of [[0, 125], [1, 250], [2, 500], [3, 1000], [4, 2000]]) {
    const element = evidence.uiRates.elements.find(x => x.tag.includes(`name="polling_rate_option_${index}"`));
    assert.ok(element?.tag.includes(`${hz}HZ`));
    assert.equal(label(index), hz);
  }
  assert.equal(evidence.transportBinding, null);
});

for (const length of [0, 1, 11, 13, 64]) {
  test(`[synthetic] reject record length ${length} without truncation`, () => {
    assert.throws(() => decode(new Uint8Array(length)), RangeError);
  });
}

test('[synthetic] reject non-byte input', () => {
  for (const input of [null, undefined, {}, Array(12).fill(0), '000000000000', new DataView(new ArrayBuffer(12))]) {
    assert.throws(() => decode(input), RangeError);
  }
});

test('[synthetic] honor subarray byteOffset and little-endian order', () => {
  const backing = Buffer.from('aaaa34127856bc9af0de0100ffffbbbb', 'hex');
  assert.deepEqual(decode(backing.subarray(2, 14)), fromValues([0x1234, 0x5678, 0x9abc, 0xdef0, 1, 0xffff]));
});

test('[synthetic] encode explicit independent endian vector', () => {
  assert.equal(hex(encode(fromValues([0x1234, 0x5678, 0x9abc, 0xdef0, 1, 0xffff]))), '34127856bc9af0de0100ffff');
});

test('[synthetic] unknown enum values remain intact', () => {
  const record = decode(Buffer.from('05000600060000000600ffff', 'hex'));
  assert.equal(record.pollingIndexRaw, 65535);
  assert.equal(label(record.pollingIndexRaw), undefined);
  assert.equal(hex(encode(record)), '05000600060000000600ffff');
});

for (const field of fields) {
  test(`[synthetic] reject invalid ${field} rather than narrowing it`, () => {
    for (const value of [-1, 65536, NaN, Infinity, 1.25, '1', undefined, null]) {
      assert.throws(() => encode({ ...zero(), [field]: value }), RangeError);
    }
  });
}

test('[synthetic] reject missing or invalid record object', () => {
  assert.throws(() => encode(null), TypeError);
  assert.throws(() => encode(undefined), TypeError);
  assert.throws(() => encode({}), RangeError);
});

test('[synthetic] accept exact uint16 endpoints', () => {
  assert.equal(hex(encode(zero())), '00'.repeat(12));
  assert.equal(hex(encode(fromValues(Array(6).fill(65535)))), 'ff'.repeat(12));
});

test('[synthetic] decoding cannot alter input and returns detached values', () => {
  const input = Buffer.from('050006000600000006000300', 'hex');
  const before = Buffer.from(input);
  const result = decode(input);
  result.doubleClickTime = 99;
  assert.deepEqual(input, before);
  input.fill(0);
  assert.equal(result.mouseSpeed, 6);
});

test('[synthetic] encoding returns a fresh buffer and preserves the caller object', () => {
  const input = Object.freeze(fromValues([5, 6, 6, 0, 6, 3]));
  const first = encode(input);
  first.fill(0);
  assert.equal(hex(encode(input)), '050006000600000006000300');
  assert.deepEqual(input, fromValues([5, 6, 6, 0, 6, 3]));
});

test('[synthetic] unknown or malformed UI index has no label', () => {
  for (const index of [-1, 5, 65535, NaN, Infinity, 0.5, '3', null, undefined]) {
    assert.equal(label(index), undefined);
  }
});

test('[synthetic] module exposes no connection, request, save or firmware entrypoint', () => {
  assert.deepEqual(Object.keys(codec).sort(), [
    'QUARTERMASTER_SYSTEM_RECORD_LENGTH',
    'decodeQuarterMasterSystemRecord',
    'encodeQuarterMasterSystemRecord',
    'quarterMasterPollingLabel',
  ].sort());
});
