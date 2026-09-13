import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NZXT_RYE_FESCUE_BOUNDARY, decodeNzxtRyeFescueCpiField as decode,
  parseNzxtRyeFescueCamSnapshot as parse, compareNzxtRyeFescueCamSnapshots as compare,
} from '../lib/protocols/nzxt-rye-fescue-settings-codec.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/nzxt-rye-fescue-settings.json', import.meta.url), 'utf8'));
const fresh = (change = {}) => JSON.stringify({ ...fixture.snapshot, ...change });

test('Rye/Fescue: independent big-endian offset vector', () => {
  assert.deepEqual(decode(Uint8Array.from(fixture.packedCpi)), fixture.expectedCpi);
  assert.deepEqual(decode(Uint8Array.from(fixture.boundaryPackedCpi)), fixture.boundaryExpectedCpi);
});
test('Rye/Fescue: honor subarray byte offsets', () => {
  const buffer = Uint8Array.from([255, ...fixture.boundaryPackedCpi, 255]);
  assert.deepEqual(decode(buffer.subarray(1, 11)), fixture.boundaryExpectedCpi);
});
for (const length of [0, 4, 8, 9, 11, 64]) {
  test(`Rye/Fescue: reject field length ${length}`, () => assert.throws(() => decode(new Uint8Array(length)), RangeError));
}
test('Rye/Fescue: reject noncanonical words and arithmetic aliases at every slot', () => {
  for (let index = 0; index < 5; index++) for (const word of [520, 1311, 32768, 65535]) {
    const bytes = Uint8Array.from(fixture.packedCpi);
    bytes[index * 2] = word >> 8;
    bytes[index * 2 + 1] = word & 255;
    assert.throws(() => decode(bytes), RangeError);
  }
});
test('Rye/Fescue: wrong byte-container types are rejected', () => {
  for (const value of [null, [], fixture.packedCpi, '0007', new Uint16Array(5), new DataView(new ArrayBuffer(10))]) {
    assert.throws(() => decode(value), TypeError);
  }
});
test('Rye/Fescue: input and returned field values remain independent', () => {
  const bytes = Uint8Array.from(fixture.packedCpi);
  const result = decode(bytes);
  assert.deepEqual([...bytes], fixture.packedCpi);
  bytes[1] = 0;
  assert.deepEqual(result, fixture.expectedCpi);
  assert.throws(() => { result[0] = 50; }, TypeError);
});
test('Rye/Fescue: default CAM snapshot has independently specified expected values', () => {
  const result = parse(fresh());
  for (const [key, value] of Object.entries(fixture.expectedSnapshot)) assert.equal(result[key], value);
  assert.deepEqual(result.cpiIndices, fixture.expectedCpi);
});
for (const [label, expected] of [['Hz125', 125], ['Hz250', 250], ['Hz500', 500], ['Hz1000', 1000], ['Hz2000', 2000], ['Hz4000', 4000], ['Hz8000', 8000]]) {
  test(`Rye/Fescue: native enum label ${label} maps to ${expected} Hz`, () => {
    assert.equal(parse(fresh({ pollingRate: label })).pollingRateHz, expected);
  });
}
test('Rye/Fescue: both lift-off labels map independently to millimeters', () => {
  assert.equal(parse(fresh({ liftOffDistance: 'Mm1' })).liftOffDistanceMm, 1);
  assert.equal(parse(fresh({ liftOffDistance: 'Mm2' })).liftOffDistanceMm, 2);
});
test('Rye/Fescue: native 50 CPI field and 100 CPI UI minimum stay distinct', () => {
  assert.equal(decode(new Uint8Array(10))[0], 50);
  assert.throws(() => parse(fresh({ cpiIndices: [50, 800, 1600, 3200, 6400] })), RangeError);
  assert.deepEqual(parse(fresh({ cpiIndices: [100, 150, 12850, 25950, 26000] })).cpiIndices, [100, 150, 12850, 25950, 26000]);
});
test('Rye/Fescue: exact settings kind excludes MouseV1 and MouseV2 objects', () => {
  for (const kind of [0, 2, '1', null, false]) assert.throws(() => parse(fresh({ kind })));
});
test('Rye/Fescue: require all settings fields without synthesizing defaults', () => {
  for (const key of Object.keys(fixture.snapshot)) {
    const value = { ...fixture.snapshot };
    delete value[key];
    assert.throws(() => parse(JSON.stringify(value)), key);
  }
});
test('Rye/Fescue: active count and initial index are validated independently', () => {
  const result = parse(fresh({ activeCpiIndices: 1, initialCpiIndex: 0, cpiIndices: [800, 100, 100, 100, 100] }));
  assert.equal(result.activeCpiCount, 1);
  assert.equal(result.cpiIndices.length, 5);
  for (const activeCpiIndices of [0, 6, 2.5, '5']) assert.throws(() => parse(fresh({ activeCpiIndices })));
  for (const initialCpiIndex of [-1, 5, 1.5, '2']) assert.throws(() => parse(fresh({ initialCpiIndex })));
  assert.throws(() => parse(fresh({ activeCpiIndices: 2, initialCpiIndex: 2 })));
});
test('Rye/Fescue: reject wrong CPI width, bounds, step and units', () => {
  for (const cpiIndices of [[400, 800, 1600, 3200], [400, 800, 1600, 3200, 6400, 100],
    [0, 800, 1600, 3200, 6400], [125, 800, 1600, 3200, 6400],
    [26050, 800, 1600, 3200, 6400], ['400', 800, 1600, 3200, 6400]]) {
    assert.throws(() => parse(fresh({ cpiIndices })));
  }
});
test('Rye/Fescue: reject unknown labels and inherited property names', () => {
  for (const pollingRate of ['Hz16000', '__proto__', 'constructor', 'toString', 1000, null]) assert.throws(() => parse(fresh({ pollingRate })));
  for (const liftOffDistance of ['Mm3', 1, 2, null]) assert.throws(() => parse(fresh({ liftOffDistance })));
});
test('Rye/Fescue: preserve unmodeled data without mutating caller state', () => {
  const text = fresh({ reserved: { flags: [128, 17] }, brightness: 17, afkTimeout: 123 });
  const result = parse(text.slice(0, -1) + ',"__proto__":{"nzxtPolluted":true}}');
  assert.equal(result.raw.brightness, 17);
  assert.equal(result.raw.afkTimeout, 123);
  assert.deepEqual(result.raw.reserved.flags, [128, 17]);
  assert.equal(result.raw.__proto__.nzxtPolluted, true);
  assert.equal({}.nzxtPolluted, undefined);
  assert.equal(Object.getPrototypeOf(result.raw), null);
  assert.throws(() => { result.raw.reserved.flags[0] = 0; }, TypeError);
});
test('Rye/Fescue: reject malformed, non-finite, oversized and overly complex JSON', () => {
  for (const text of ['{', '[]', '{}', 'null', '(()=>1)()', ' '.repeat(1_048_577)]) assert.throws(() => parse(text));
  assert.throws(() => parse(fresh().replace('"initialCpiIndex":2', '"initialCpiIndex":1e999')));
  assert.throws(() => parse(fresh({ reserved: Array(16_385).fill(1) })));
});
test('Rye/Fescue: compare initial index and unknown fields, without a saved-success flag', () => {
  const baseline = parse(fresh({ opaque: { flags: [1, 2] } }));
  const changed = parse(fresh({ initialCpiIndex: 1, opaque: { flags: [1, 3] } }));
  assert.deepEqual(compare(baseline, changed), { sameData: false, changedFields: ['initialCpiIndex', 'opaque'] });
  assert.equal('success' in compare(baseline, baseline), false);
  assert.equal('saved' in compare(baseline, baseline), false);
});
test('Rye/Fescue: comparisons retain presence and array order, ignoring object key order', () => {
  const a = parse(fresh({ extra: { a: 1, b: 2 } }));
  const b = parse(fresh({ extra: { b: 2, a: 1 } }));
  assert.equal(compare(a, b).sameData, true);
  assert.deepEqual(compare(a, parse(fresh())).changedFields, ['extra']);
  assert.deepEqual(compare(parse(fresh()), parse(fresh({ cpiIndices: [800, 400, 1600, 3200, 6400] }))).changedFields, ['cpiIndices']);
});
test('Rye/Fescue: interleaved immutable snapshots have no shared mutable state', () => {
  const a = parse(fresh());
  const b = parse(fresh({ pollingRate: 'Hz8000', liftOffDistance: 'Mm2' }));
  assert.notEqual(a.raw, b.raw);
  assert.throws(() => { a.cpiIndices[0] = 50; }, TypeError);
  assert.equal(a.pollingRateHz, 1000);
  assert.equal(b.pollingRateHz, 8000);
  assert.equal(compare(a, parse(fresh())).sameData, true);
});
test('Rye/Fescue: no hardware, shape or shared-protocol admission', () => {
  for (const key of ['registered', 'hardwareRead', 'hardwareWrite', 'sharedHidProtocolProven', 'shapeAssignmentProven']) {
    assert.equal(NZXT_RYE_FESCUE_BOUNDARY[key], false);
  }
  assert.ok(Object.isFrozen(NZXT_RYE_FESCUE_BOUNDARY));
});
