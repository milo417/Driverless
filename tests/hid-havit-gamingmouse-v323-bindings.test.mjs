import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectHavitV323Binding, observeHavitV323KeyMatrix } from '../lib/protocols/havit-gamingmouse-v323-bindings.ts';

const code = expected => error => error?.code === expected;
for (const [value, name] of [[240, 'left'], [241, 'right'], [242, 'middle'], [243, 'back'], [244, 'forward']])
  test(`exact four-byte ordinary mouse record: ${name}`, () => {
    const raw = Uint8Array.of(1, 0, value, 0);
    const result = inspectHavitV323Binding(raw);
    assert.equal(result.kind, 'mouse');
    assert.equal(result.button, name);
    assert.deepEqual(result.raw, raw);
  });
for (const raw of [[1, 1, 240, 0], [1, 0, 240, 1], [1, 0, 249, 1], [1, 0, 245, 1], [1, 0, 247, 251]])
  test(`noncanonical mouse bytes remain opaque: ${raw.join(',')}`, () => {
    const result = inspectHavitV323Binding(Uint8Array.from(raw));
    assert.equal(result.kind, 'opaque');
    assert.deepEqual([...result.raw], raw);
  });
for (const marker of [1, 3]) test(`vendor special marker ${marker} is never silently dropped`, () => {
  const result = inspectHavitV323Binding(Uint8Array.of(0, 0, marker, 0));
  assert.equal(result.kind, 'opaque');
  assert.equal(result.reason, 'vendor-special-marker');
});
test('zero record retains the empty-versus-disabled ambiguity', () => {
  const result = inspectHavitV323Binding(new Uint8Array(4));
  assert.equal(result.kind, 'zero-record');
  assert.equal(result.meaning, 'empty-or-disabled-unqualified');
});
test('keyboard fields remain raw and do not infer a modifier bitmask', () => {
  const result = inspectHavitV323Binding(Uint8Array.of(0, 227, 225, 114));
  assert.equal(result.kind, 'keyboard-combo');
  assert.equal(result.modifierRaw, 227);
  assert.equal(result.keyRaw, 225);
  assert.equal(result.secondKeyRaw, 114);
});
for (const raw of [[9, 255, 31, 9], [10, 5, 0, 0], [20, 200, 4, 0], [24, 4, 5, 255], [255, 255, 255, 255]])
  test(`out-of-scope or unknown record stays opaque: ${raw.join(',')}`, () => {
    const result = inspectHavitV323Binding(Uint8Array.from(raw));
    assert.equal(result.kind, 'opaque');
    assert.deepEqual([...result.raw], raw);
  });
test('record parser respects a nonzero DataView offset', () => {
  const storage = Uint8Array.of(99, 99, 1, 0, 242, 0, 99, 99);
  const result = inspectHavitV323Binding(new DataView(storage.buffer, 2, 4));
  assert.equal(result.kind, 'mouse');
  assert.equal(result.button, 'middle');
  result.raw.fill(0);
  assert.equal(storage[4], 242);
});
for (const length of [0, 3, 5, 64]) test(`record parser rejects length ${length}`, () => {
  assert.throws(() => inspectHavitV323Binding(new Uint8Array(length)), code('WRONG_LENGTH'));
});
test('matrix observer preserves every slot including unchanged and unknown ones', () => {
  const reference = new Uint8Array(64);
  reference.set([1, 0, 240, 0, 1, 0, 240, 0, 0, 0, 4, 0]);
  const current = reference.slice();
  current.set([0, 0, 3, 0], 12);
  current.set([255, 9, 99, 88], 60);
  const result = observeHavitV323KeyMatrix(reference, current);
  assert.equal(result.records.length, 16);
  assert.equal(result.records[0].matchesReference, true);
  assert.equal(result.records[1].referenceOccurrence, 1);
  assert.equal(result.records[3].current.reason, 'vendor-special-marker');
  assert.equal(result.records[15].current.kind, 'opaque');
  assert.deepEqual(Uint8Array.from(result.records.flatMap(record => [...record.current.raw])), current);
  assert.equal(result.physicalLayout, 'unqualified');
  assert.equal(result.writable, false);
});
test('returned matrices, records and caller input never alias each other', () => {
  const reference = new Uint8Array(64), current = Uint8Array.from({ length: 64 }, (_, index) => index);
  const result = observeHavitV323KeyMatrix(reference, current);
  result.currentRaw.fill(255);
  result.records[0].current.raw.fill(99);
  result.referenceRaw.fill(1);
  assert.equal(current[0], 0);
  assert.equal(current[63], 63);
  assert.equal(reference[0], 0);
  assert.equal(result.records[0].original.raw[0], 0);
  assert.equal(result.records[15].current.raw[3], 63);
});
test('matrix input lengths are exact and never padded', () => {
  assert.throws(() => observeHavitV323KeyMatrix(new Uint8Array(63), new Uint8Array(64)), code('WRONG_LENGTH'));
  assert.throws(() => observeHavitV323KeyMatrix(new Uint8Array(64), new Uint8Array(65)), code('WRONG_LENGTH'));
  assert.throws(() => inspectHavitV323Binding([1, 0, 240, 0]), code('INVALID_BYTES'));
});
