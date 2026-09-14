import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOODY_WORKSHOP8_IMAGE_SCOPE as scope,
  inspectBloodyWorkshop8Image as inspect,
  diffBloodyWorkshop8Images as diff,
} from '../lib/protocols/bloody-workshop8-image.ts';
import { workshop8Image, workshop8Checksums } from './fixtures/bloody-workshop8-image.mjs';

test('WorkShop8 stays source-pinned and offline', () => {
  const result = inspect(scope, workshop8Image());
  assert.equal(result.status, 'experimental-offline-read-only');
  assert.equal(result.hardwareQualified, false);
  assert.equal(result.persistenceVerified, false);
  assert.equal('write' in result, false);
  assert.equal('send' in result, false);
});

test('rejects foreign family, component and layout', () => {
  for (const other of [null, {}, { ...scope, family: 'bloody-esports-v2026.0525' }, { ...scope, family: 'bloody7' }, { ...scope, componentSha256: '0'.repeat(64) }, { ...scope, layout: 'report-7' }]) {
    assert.throws(() => inspect(other, workshop8Image()), /scope mismatch/);
  }
});

test('rejects wrong input types', () => {
  for (const input of [null, {}, [], new Uint16Array(128), new DataView(new ArrayBuffer(256))]) {
    assert.throws(() => inspect(scope, input), /256 bytes/);
  }
});

test('rejects truncated and oversized images', () => {
  for (const length of [0, 8, 40, 64, 72, 128, 255, 257, 512]) {
    assert.throws(() => inspect(scope, new Uint8Array(length)), /256 bytes/);
  }
});

test('handles nonzero byte offsets', () => {
  const input = workshop8Image();
  const buffer = new Uint8Array(300);
  buffer.set(input, 21);
  assert.deepEqual(inspect(scope, buffer.subarray(21, 277)).rawBytes(), input);
});

test('preserves all bytes and arbitrary header words', () => {
  const raw = workshop8Image();
  const image = inspect(scope, raw);
  assert.deepEqual(image.rawBytes(), raw);
  assert.deepEqual(image.headerWords, [0xa4a4, 0xb6b6]);
  assert.equal(image.rawBytes()[255], raw[255]);
});

test('input and output mutations cannot alter a snapshot', () => {
  const raw = workshop8Image();
  const expected = new Uint8Array(raw);
  const image = inspect(scope, raw);
  raw.fill(0);
  image.rawBytes().fill(0);
  assert.deepEqual(image.rawBytes(), expected);
});

test('independent snapshots remain isolated', () => {
  const raw = workshop8Image();
  const first = inspect(scope, raw);
  raw[200] ^= 1;
  const second = inspect(scope, raw);
  assert.notDeepEqual(first.rawBytes(), second.rawBytes());
  assert.equal(first.checksums.match, true);
  assert.equal(second.checksums.match, false);
});

test('metadata and stage records are immutable', () => {
  const image = inspect(scope, workshop8Image());
  for (const value of [scope, image, image.headerWords, image.stages, image.stages[0], image.polling, image.checksums]) assert.ok(Object.isFrozen(value));
  assert.throws(() => { image.stages[0].xWord = 1; }, TypeError);
});

test('exposes little-endian words with unresolved sensor units', () => {
  const image = inspect(scope, workshop8Image());
  assert.equal(image.stages.length, 5);
  assert.equal(image.stages[0].xWord, 0x8123);
  assert.equal(image.stages[4].yWord, 0x456b);
  assert.equal(image.stages[4].extraWord, 0xcd8d);
  assert.equal(image.stages[0].units, 'unresolved-sensor-dependent');
});

test('observes the five-slot UI bound', () => {
  const image = inspect(scope, workshop8Image());
  assert.equal(image.declaredStageCount, 5);
  assert.equal(image.selectedSlot, 3);
  assert.equal(image.observedUiStageRange, true);
});

test('does not normalize unknown counts or selected slots', () => {
  const raw = workshop8Image();
  const view = new DataView(raw.buffer);
  view.setUint16(8, 0xffff, true);
  view.setUint16(10, 0xabcd, true);
  const image = inspect(scope, raw);
  assert.equal(image.declaredStageCount, 65536);
  assert.equal(image.selectedSlot, 0xabcd);
  assert.equal(image.observedUiStageRange, false);
  assert.deepEqual(image.rawBytes(), raw);
});

test('maps the independently observed polling encodings', () => {
  for (const [value, hz] of [[8, 125], [4, 250], [2, 500], [1, 1000], [17, 2000]]) {
    const raw = workshop8Image();
    new DataView(raw.buffer).setUint16(60, value, true);
    const image = inspect(scope, raw);
    assert.equal(image.polling.sourceFormulaHz, hz);
    assert.equal(image.polling.modelCapabilityVerified, false);
  }
});

test('preserves unknown polling words', () => {
  for (const value of [0, 3, 16, 18, 0xbeef, 0xffff]) {
    const raw = workshop8Image();
    new DataView(raw.buffer).setUint16(60, value, true);
    const image = inspect(scope, raw);
    assert.equal(image.polling.word, value);
    assert.equal(image.polling.sourceFormulaHz, null);
  }
});

test('checks the two native sums', () => {
  const image = inspect(scope, workshop8Image());
  assert.equal(image.checksums.match, true);
  assert.equal(image.checksums.storedSum, image.checksums.computedSum);
  assert.equal(image.checksums.storedWeightedSum, image.checksums.computedWeightedSum);
});

test('uses modulo-16-bit arithmetic through the final word', () => {
  const raw = workshop8Checksums(new Uint8Array(256).fill(255));
  const image = inspect(scope, raw);
  assert.equal(image.checksums.computedSum, (124 * 65535) % 65536);
  assert.equal(image.checksums.computedWeightedSum, (8122 * 65535) % 65536);
  raw[255] ^= 1;
  assert.equal(inspect(scope, raw).checksums.match, false);
});

test('header changes are outside the native checksum coverage', () => {
  const raw = workshop8Image();
  raw[0] ^= 1;
  raw[3] ^= 1;
  assert.equal(inspect(scope, raw).checksums.match, true);
  assert.equal(inspect(scope, raw).persistenceVerified, false);
});

test('checksum collisions never imply persistence', () => {
  const first = workshop8Checksums(new Uint8Array(256));
  const second = new Uint8Array(first);
  const view = new DataView(second.buffer);
  view.setUint16(8, 1, true);
  view.setUint16(10, 65534, true);
  view.setUint16(12, 1, true);
  assert.equal(inspect(scope, second).checksums.match, true);
  assert.notDeepEqual(diff(scope, first, second), []);
  assert.equal(inspect(scope, second).persistenceVerified, false);
});

test('diff includes unknown data and keeps inputs intact', () => {
  const first = workshop8Image();
  const before = new Uint8Array(first);
  const second = new Uint8Array(first);
  second[0] ^= 1;
  second[200] ^= 1;
  second[255] ^= 1;
  const offsets = diff(scope, first, second);
  assert.deepEqual(offsets, [0, 200, 255]);
  assert.ok(Object.isFrozen(offsets));
  assert.deepEqual(first, before);
});

test('diff rejects mismatched scope and incomplete inputs', () => {
  const raw = workshop8Image();
  assert.deepEqual(diff(scope, raw, raw), []);
  assert.throws(() => diff(null, raw, raw), /scope mismatch/);
  assert.throws(() => diff(scope, raw, new Uint8Array(255)), /256 bytes/);
  assert.throws(() => diff(scope, new Uint8Array(255), raw), /256 bytes/);
});
