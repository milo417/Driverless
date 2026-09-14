import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOODY_ESPORTS_IMAGE_SCOPE as scope,
  inspectBloodyEsportsSensitivityImage as inspect,
  interpretBloodyEsportsPollingWord as polling,
  diffBloodyEsportsSensitivityImages as diff,
} from '../lib/protocols/bloody-esports-image.ts';
import { syntheticSensitivityImage, withSyntheticChecksums } from './fixtures/bloody-esports-image.mjs';

test('source scope stays pinned and unregistered', () => {
  const image = inspect(scope, syntheticSensitivityImage());
  assert.equal(image.status, 'experimental-offline-read-only');
  assert.equal(image.hardwareQualified, false);
  assert.equal(image.persistenceVerified, false);
  assert.ok(Object.isFrozen(scope));
  assert.equal('write' in image, false);
});

test('rejects the SG5 family', () => {
  assert.throws(() => inspect({ ...scope, family: 'bloody-wireless-8km-20260828' }, syntheticSensitivityImage()), /scope mismatch/);
});

test('rejects other component hashes, layouts and missing scope', () => {
  for (const other of [null, {}, { ...scope, componentSha256: '0'.repeat(64) }, { ...scope, layout: 'wire-report' }]) {
    assert.throws(() => inspect(other, syntheticSensitivityImage()), /scope mismatch/);
  }
});

test('rejects non-byte inputs', () => {
  for (const value of [null, {}, [], new Uint16Array(128), new ArrayBuffer(256), new DataView(new ArrayBuffer(256))]) {
    assert.throws(() => inspect(scope, value), /256 bytes/);
  }
});

test('requires a complete image', () => {
  for (const length of [0, 8, 64, 72, 128, 255, 257, 512]) {
    assert.throws(() => inspect(scope, new Uint8Array(length)), /256 bytes/);
  }
});

test('respects the view offset', () => {
  const raw = syntheticSensitivityImage();
  const backing = new Uint8Array(300);
  backing.set(raw, 17);
  assert.deepEqual(inspect(scope, backing.subarray(17, 273)).rawBytes(), raw);
});

test('preserves every unknown byte', () => {
  const raw = syntheticSensitivityImage();
  const parsed = inspect(scope, raw);
  assert.deepEqual(parsed.rawBytes(), raw);
  assert.equal(parsed.rawBytes()[255], raw[255]);
});

test('copies input before exposing a snapshot', () => {
  const raw = syntheticSensitivityImage();
  const expected = new Uint8Array(raw);
  const parsed = inspect(scope, raw);
  raw.fill(0);
  assert.deepEqual(parsed.rawBytes(), expected);
});

test('copies every raw output', () => {
  const parsed = inspect(scope, syntheticSensitivityImage());
  const copy = parsed.rawBytes();
  copy.fill(0);
  assert.notDeepEqual(parsed.rawBytes(), copy);
});

test('freezes nested metadata', () => {
  const parsed = inspect(scope, syntheticSensitivityImage());
  for (const value of [parsed, parsed.polling, parsed.checksums, parsed.stages, ...parsed.stages]) {
    assert.ok(Object.isFrozen(value));
  }
  assert.throws(() => { parsed.stages[0].xWord = 1; }, TypeError);
});

test('decodes stored words without claiming DPI units', () => {
  const parsed = inspect(scope, syntheticSensitivityImage());
  assert.equal(parsed.declaredStageCount, 5);
  assert.equal(parsed.selectedStageWord, 2);
  assert.equal(parsed.stages[0].xWord, 0x1234);
  assert.equal(parsed.stages[4].yWord, 0x567c);
  assert.equal(parsed.stages[4].extraWord, 0x9ac0);
  assert.equal(parsed.stages[0].units, 'unresolved-sensor-dependent');
});

test('keeps out-of-range stage metadata unmodified', () => {
  const raw = syntheticSensitivityImage();
  const view = new DataView(raw.buffer);
  view.setUint16(8, 0xffff, true);
  view.setUint16(10, 0xabcd, true);
  const parsed = inspect(scope, raw);
  assert.equal(parsed.declaredStageCount, 65536);
  assert.equal(parsed.selectedStageWord, 0xabcd);
  assert.equal(parsed.observedUiStageRange, false);
  assert.deepEqual(parsed.rawBytes(), raw);
});

test('flags a selected slot beyond the declared count', () => {
  const raw = syntheticSensitivityImage();
  new DataView(raw.buffer).setUint16(10, 5, true);
  assert.equal(inspect(scope, raw).observedUiStageRange, false);
});

test('maps only the five observed polling values', () => {
  for (const [word, hz] of [[8, 125], [4, 250], [2, 500], [1, 1000], [17, 2000]]) {
    assert.equal(polling(word), hz);
  }
  for (const word of [0, 3, 5, 16, 18, 255, 0xffff]) assert.equal(polling(word), null);
});

test('rejects invalid numeric polling words', () => {
  for (const word of [-1, 65536, 1.5, NaN, Infinity, '1', null]) {
    assert.throws(() => polling(word), /unsigned 16-bit/);
  }
});

test('polling interpretation never establishes a model capability', () => {
  const parsed = inspect(scope, syntheticSensitivityImage());
  assert.equal(parsed.polling.sourceFormulaHz, 2000);
  assert.equal(parsed.polling.modelCapabilityVerified, false);
});

test('preserves an unknown polling word', () => {
  const raw = syntheticSensitivityImage();
  new DataView(raw.buffer).setUint16(60, 0xbeef, true);
  const parsed = inspect(scope, raw);
  assert.equal(parsed.polling.word, 0xbeef);
  assert.equal(parsed.polling.sourceFormulaHz, null);
});

test('checks both native modulo-16-bit sums', () => {
  const parsed = inspect(scope, syntheticSensitivityImage());
  assert.equal(parsed.checksums.match, true);
  assert.equal(parsed.checksums.storedSum, parsed.checksums.computedSum);
  assert.equal(parsed.checksums.storedWeightedSum, parsed.checksums.computedWeightedSum);
});

test('detects unknown-tail corruption', () => {
  const raw = syntheticSensitivityImage();
  raw[255] ^= 1;
  assert.equal(inspect(scope, raw).checksums.match, false);
});

test('handles checksum overflow', () => {
  const parsed = inspect(scope, withSyntheticChecksums(new Uint8Array(256).fill(255)));
  assert.equal(parsed.checksums.computedSum, (124 * 65535) % 65536);
  assert.equal(parsed.checksums.computedWeightedSum, (8122 * 65535) % 65536);
  assert.equal(parsed.checksums.match, true);
});

test('header markers are excluded from the native checksums', () => {
  const raw = syntheticSensitivityImage();
  raw[0] = 0;
  raw[2] = 3;
  const parsed = inspect(scope, raw);
  assert.equal(parsed.checksums.match, true);
  assert.equal(parsed.markerWord, 0xa400);
  assert.equal(parsed.secondHeaderWord, 0xff03);
  assert.equal(parsed.hardwareQualified, false);
});

test('equal checksums cannot establish equal images or successful persistence', () => {
  const first = withSyntheticChecksums(new Uint8Array(256));
  const second = new Uint8Array(first);
  const view = new DataView(second.buffer);
  view.setUint16(8, 1, true);
  view.setUint16(10, 65534, true);
  view.setUint16(12, 1, true);
  assert.equal(inspect(scope, second).checksums.match, true);
  assert.notDeepEqual(diff(scope, first, second), []);
  assert.equal(inspect(scope, second).persistenceVerified, false);
});

test('diff checks all 256 bytes without altering inputs', () => {
  const first = syntheticSensitivityImage();
  const second = new Uint8Array(first);
  second[0] ^= 1;
  second[200] ^= 1;
  second[255] ^= 1;
  const before = new Uint8Array(first);
  const result = diff(scope, first, second);
  assert.deepEqual(result, [0, 200, 255]);
  assert.deepEqual(first, before);
  assert.ok(Object.isFrozen(result));
});

test('diff validates both complete inputs and scope', () => {
  const raw = syntheticSensitivityImage();
  assert.deepEqual(diff(scope, raw, raw), []);
  assert.throws(() => diff(scope, raw, new Uint8Array(255)), /256 bytes/);
  assert.throws(() => diff(scope, new Uint8Array(255), raw), /256 bytes/);
  assert.throws(() => diff({ ...scope, family: 'bloody7' }, raw, raw), /scope mismatch/);
});
