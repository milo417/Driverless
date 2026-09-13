import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NZXT_MOUSEV1_BOUNDARY, decodeNzxtMouseV1CpiField,
  parseNzxtMouseV1CamSnapshot as parse, compareNzxtMouseV1CamSnapshots as compare,
} from '../lib/protocols/nzxt-mousev1-settings-codec.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/nzxt-mousev1-settings.json', import.meta.url), 'utf8'));
const fresh = (change = {}) => JSON.stringify({ ...fixture.snapshot, ...change });

test('MouseV1: independently derived packed CPI vector', () => {
  assert.deepEqual(decodeNzxtMouseV1CpiField(Uint8Array.from(fixture.packedCpi)), fixture.expectedCpi);
  assert.deepEqual(decodeNzxtMouseV1CpiField(Uint8Array.of(1, 2, 159, 160)), [100, 200, 15900, 16000]);
});
for (const length of [0, 1, 3, 5, 64]) {
  test(`MouseV1: reject CPI field length ${length}`, () => {
    assert.throws(() => decodeNzxtMouseV1CpiField(new Uint8Array(length)), RangeError);
  });
}
test('MouseV1: reject invalid packed CPI at every position', () => {
  for (let index = 0; index < 4; index++) for (const invalid of [0, 161, 255]) {
    const field = Uint8Array.of(4, 9, 18, 36);
    field[index] = invalid;
    assert.throws(() => decodeNzxtMouseV1CpiField(field), RangeError);
  }
  for (const wrong of [null, [], '04091224', new DataView(new ArrayBuffer(4))]) {
    assert.throws(() => decodeNzxtMouseV1CpiField(wrong), TypeError);
  }
});
test('MouseV1: decoding never mutates or retains the input buffer', () => {
  const field = Uint8Array.of(4, 9, 18, 36);
  const decoded = decodeNzxtMouseV1CpiField(field);
  assert.deepEqual([...field], fixture.packedCpi);
  field[0] = 100;
  assert.deepEqual(decoded, fixture.expectedCpi);
  assert.ok(Object.isFrozen(decoded));
});
test('MouseV1: default software snapshot has independent expected units', () => {
  const result = parse(fresh());
  for (const [key, value] of Object.entries(fixture.expectedSnapshot)) assert.equal(result[key], value);
  assert.deepEqual(result.cpiIndices, fixture.expectedCpi);
  assert.equal(result.raw.brightness, 50);
  assert.equal(result.raw.afkTimeout, 0);
});
test('MouseV1: active count differs from padded field width', () => {
  const result = parse(fresh({ activeCpiIndices: 2, initialCpiIndex: 1, cpiIndices: [400, 900, 100, 100] }));
  assert.equal(result.activeCpiCount, 2);
  assert.deepEqual(result.cpiIndices, [400, 900, 100, 100]);
});
test('MouseV1: explicit second polling and lift-off choices', () => {
  const result = parse(fresh({ pollingRate: 'Hz500', liftOffDistance: 'Mm3' }));
  assert.equal(result.pollingRateHz, 500);
  assert.equal(result.liftOffDistanceMm, 3);
});
for (const kind of [1, 2, '0', null]) {
  test(`MouseV1: reject mismatched kind ${JSON.stringify(kind)}`, () => assert.throws(() => parse(fresh({ kind }))));
}
test('MouseV1: validate counts and initial indices without clamping', () => {
  for (const count of [0, 5, 1.5, '4']) assert.throws(() => parse(fresh({ activeCpiIndices: count })));
  for (const index of [-1, 4, 0.5, '2']) assert.throws(() => parse(fresh({ initialCpiIndex: index })));
  assert.throws(() => parse(fresh({ activeCpiIndices: 2, initialCpiIndex: 2 })));
});
test('MouseV1: validate logical CPI width, range, units and types', () => {
  for (const value of [[400, 900, 1800], [400, 900, 1800, 3600, 100], [0, 900, 1800, 3600],
    [150, 900, 1800, 3600], [16100, 900, 1800, 3600], ['400', 900, 1800, 3600]]) {
    assert.throws(() => parse(fresh({ cpiIndices: value })));
  }
});
test('MouseV1: do not admit other-family settings or unknown enums', () => {
  for (const pollingRate of ['Hz125', 'Hz8000', 0, 1000]) assert.throws(() => parse(fresh({ pollingRate })));
  for (const liftOffDistance of ['Mm1', 0, 2]) assert.throws(() => parse(fresh({ liftOffDistance })));
});
test('MouseV1: require complete emitted settings fields', () => {
  for (const key of Object.keys(fixture.snapshot)) {
    const value = { ...fixture.snapshot };
    delete value[key];
    assert.throws(() => parse(JSON.stringify(value)), key);
  }
  for (const brightness of [-1, 101, null, '50']) assert.throws(() => parse(fresh({ brightness })));
  for (const afkTimeout of [-1, 0.5, '0']) assert.throws(() => parse(fresh({ afkTimeout })));
});
test('MouseV1: reject malformed, oversized, deep and non-finite JSON', () => {
  for (const text of ['null', '[]', '{}', '{', '(()=>1)()', ' '.repeat(1_048_577)]) assert.throws(() => parse(text));
  assert.throws(() => parse(fresh().replace('"afkTimeout":0', '"afkTimeout":1e999')));
  let nested = null;
  for (let index = 0; index < 34; index++) nested = { nested };
  assert.throws(() => parse(fresh({ nested })));
});
test('MouseV1: preserve unknown data and prototype-like keys safely', () => {
  const json = fresh({ reserved: { flags: [7, 128, 'opaque'] } });
  const snapshot = parse(json.slice(0, -1) + ',"__proto__":{"nzxtPolluted":true}}');
  assert.deepEqual(snapshot.raw.reserved.flags, [7, 128, 'opaque']);
  assert.equal(snapshot.raw.__proto__.nzxtPolluted, true);
  assert.equal({}.nzxtPolluted, undefined);
  assert.equal(Object.getPrototypeOf(snapshot.raw), null);
  assert.throws(() => { snapshot.raw.reserved.flags[0] = 0; }, TypeError);
});
test('MouseV1: data comparison includes fields omitted by CAM comparison', () => {
  const baseline = parse(fresh({ opaque: { flags: [1, 2] } }));
  const changed = parse(fresh({ initialCpiIndex: 1, afkTimeout: 5, opaque: { flags: [1, 3] } }));
  assert.deepEqual(compare(baseline, changed), { sameData: false, changedFields: ['afkTimeout', 'initialCpiIndex', 'opaque'] });
  assert.equal('success' in compare(baseline, baseline), false);
});
test('MouseV1: comparison ignores key ordering, retains array order and missing keys', () => {
  const a = parse(fresh({ opaque: { a: 1, b: 2 } }));
  const b = parse(fresh({ opaque: { b: 2, a: 1 } }));
  assert.deepEqual(compare(a, b), { sameData: true, changedFields: [] });
  assert.deepEqual(compare(a, parse(fresh())).changedFields, ['opaque']);
  assert.deepEqual(compare(parse(fresh()), parse(fresh({ cpiIndices: [900, 400, 1800, 3600] }))).changedFields, ['cpiIndices']);
});
test('MouseV1: repeated and interleaved parses have isolated immutable state', () => {
  const a = parse(fresh());
  const b = parse(fresh({ pollingRate: 'Hz500' }));
  assert.throws(() => { a.cpiIndices[0] = 800; }, TypeError);
  assert.notEqual(a.raw, b.raw);
  assert.equal(a.pollingRateHz, 1000);
  assert.equal(b.pollingRateHz, 500);
  assert.equal(compare(a, parse(fresh())).sameData, true);
});
test('MouseV1: boundary exports grant no hardware qualification', () => {
  assert.equal(NZXT_MOUSEV1_BOUNDARY.registered, false);
  assert.equal(NZXT_MOUSEV1_BOUNDARY.hardwareRead, false);
  assert.equal(NZXT_MOUSEV1_BOUNDARY.hardwareWrite, false);
  assert.ok(Object.isFrozen(NZXT_MOUSEV1_BOUNDARY));
});
