import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  compareLenovoLacSyncImages, copyLenovoLacSyncImage, decodeLenovoLacSyncImage,
} from '../lib/protocols/lenovo-lac-sync-image.ts';
import { copyLenovoLacProfileImage } from '../lib/protocols/lenovo-lac-profile-image.ts';

const fixtures = JSON.parse(await readFile(new URL('./fixtures/lenovo-lac-sync-images.json', import.meta.url), 'utf8'));
const input = (model) => ({ ...fixtures[model].input, bytes: Uint8Array.from(fixtures[model].input.bytes) });
const code = (expected) => (error) => error?.code === expected;

for (const model of ['M300', 'M300S', 'M500']) {
  test(`${model}: complete sync image retains every profile and header byte`, () => {
    const value = input(model);
    const image = decodeLenovoLacSyncImage(value);
    const expected = fixtures[model].expected;
    assert.deepEqual(image.headerBytes, expected.header);
    assert.equal(image.profiles.length, expected.profileCount);
    assert.deepEqual(image.profiles.map((profile) => profile.dpi[0].xDpi), expected.firstDpiValues);
    for (let i = 0; i < image.profiles.length; i++) {
      const start = expected.header.length + i * expected.profileBytes;
      assert.deepEqual(copyLenovoLacProfileImage(image.profiles[i]), value.bytes.slice(start, start + expected.profileBytes));
    }
    assert.deepEqual(copyLenovoLacSyncImage(image), value.bytes);
    assert.equal(image.canWrite, false);
    assert.equal(image.hardwareReadVerified, false);
    assert.equal(image.persistenceVerified, false);
    assert.equal(image.firmwareCompatibilityVerified, false);
  });

  test(`${model}: native capacity, partial images and appended bytes are not accepted as complete`, () => {
    const value = input(model);
    const lengths = model === 'M500' ? [154, 620, 621, 623, 261] : [129, 131, 133, 261];
    for (const length of lengths)
      assert.throws(() => decodeLenovoLacSyncImage({ ...value, bytes: new Uint8Array(length) }), code('length'));
    for (const kind of ['hid-ack', 'request-echo', 'cached-request', 'hid-report', 'lac-profile-image'])
      assert.throws(() => decodeLenovoLacSyncImage({ ...value, kind }), code('kind'));
    assert.throws(() => decodeLenovoLacSyncImage({ ...value, softwareVersion: '2.0.6.06161' }), code('identity'));
  });

  test(`${model}: changes in the last profile or unknown header remain visible`, () => {
    const value = input(model);
    const first = decodeLenovoLacSyncImage(value);
    const offsets = [0, value.bytes.length - 1];
    for (const offset of offsets) value.bytes[offset] ^= 0x7f;
    const second = decodeLenovoLacSyncImage(value);
    assert.deepEqual(compareLenovoLacSyncImages(first, first), []);
    const changes = compareLenovoLacSyncImages(first, second);
    assert.deepEqual(changes.map((change) => change.offset), offsets);
    assert.throws(() => { changes[0].after = 0; }, TypeError);
    assert.equal(second.persistenceVerified, false);
  });
}

test('equal-length M300 and M300s sync images cannot cross source identity', () => {
  const first = decodeLenovoLacSyncImage(input('M300'));
  const second = decodeLenovoLacSyncImage(input('M300S'));
  assert.throws(() => compareLenovoLacSyncImages(first, second), code('identity'));
  assert.throws(() => decodeLenovoLacSyncImage({ ...input('M300'), model: 'M300S' }), code('identity'));
  assert.throws(() => decodeLenovoLacSyncImage({ ...input('M300'), model: 'M600' }), code('identity'));
});

test('input slices, profile copies, sync copies and shared buffers preserve ownership', () => {
  const value = input('M500');
  const data = new Uint8Array(value.bytes.length + 12);
  data.set(value.bytes, 5);
  const image = decodeLenovoLacSyncImage({ ...value, bytes: data.subarray(5, 5 + value.bytes.length) });
  data.fill(0);
  copyLenovoLacSyncImage(image).fill(0);
  for (const profile of image.profiles) copyLenovoLacProfileImage(profile).fill(0);
  assert.deepEqual(copyLenovoLacSyncImage(image), value.bytes);
  assert.throws(() => { image.headerBytes[0] = 0; }, TypeError);
  assert.throws(() => { image.profiles[3].dpi[0].xDpi = 0; }, TypeError);
  assert.throws(() => decodeLenovoLacSyncImage({ ...value, bytes: Array.from(value.bytes) }), code('bytes'));
  assert.throws(() => decodeLenovoLacSyncImage({ ...value,
    bytes: new Uint8Array(new SharedArrayBuffer(value.bytes.length)) }), code('shared-buffer'));
  assert.throws(() => copyLenovoLacSyncImage({}), code('image'));
  assert.throws(() => compareLenovoLacSyncImages({}, {}), code('image'));
});
