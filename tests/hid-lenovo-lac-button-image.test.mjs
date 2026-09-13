import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { decodeLenovoLacButtonImage, copyLenovoLacButtonImage } from '../lib/protocols/lenovo-lac-button-image.ts';

const fixture = JSON.parse(await readFile(new URL('./fixtures/lenovo-lac-button-images.json', import.meta.url), 'utf8'));
const input = (model, bytes) => ({ ...fixture.models[model].source, kind: 'lac-button-image', bytes: Uint8Array.from(bytes) });
const code = (expected) => (error) => error?.code === expected;

for (const [model, data] of Object.entries(fixture.models)) {
  test(`${model}: each independently extracted ordinary table entry decodes`, () => {
    for (const entry of data.entries) {
      const value = input(model, entry.canonicalRecord);
      const image = decodeLenovoLacButtonImage(value);
      assert.equal(image.uiAction, entry.action);
      assert.equal(image.canonicalAction, entry.action);
      assert.equal(image.interpretation, 'ordinary-ui-prefix');
      assert.equal(image.unknownTailPresent, false);
      assert.deepEqual(copyLenovoLacButtonImage(image), value.bytes);
      assert.equal(image.canWrite, false);
      assert.equal(image.hardwareReadVerified, false);
      assert.equal(image.persistenceVerified, false);
    }
  });

  test(`${model}: every unlisted prefix stays unknown or opaque`, () => {
    const known = new Set(data.entries.map((entry) => entry.canonicalRecord[0]));
    for (let prefix = 0; prefix < 256; prefix++) {
      if (known.has(prefix)) continue;
      const value = input(model, [prefix, 0x55, 0xaa, 0x7f, 0xff]);
      const image = decodeLenovoLacButtonImage(value);
      assert.equal(image.uiAction, null);
      assert.equal(image.canonicalAction, null);
      assert.equal(image.interpretation, prefix === 0xf2 ? 'opaque-macro' : 'unknown');
      assert.deepEqual(copyLenovoLacButtonImage(image), value.bytes);
    }
  });

  test(`${model}: unknown tail bytes survive the vendor's prefix-only interpretation`, () => {
    const value = input(model, [0xb0, 1, 2, 3, 4]);
    const image = decodeLenovoLacButtonImage(value);
    assert.equal(image.uiAction, 'left');
    assert.equal(image.canonicalAction, null);
    assert.equal(image.unknownTailPresent, true);
    value.bytes.fill(0);
    copyLenovoLacButtonImage(image).fill(0);
    assert.deepEqual(image.raw, [0xb0, 1, 2, 3, 4]);
    assert.deepEqual(copyLenovoLacButtonImage(image), Uint8Array.from([0xb0, 1, 2, 3, 4]));
    assert.throws(() => { image.raw[1] = 0; }, TypeError);
  });
}

test('source, model, payload kind and length guards reject mismatches', () => {
  const value = input('M300', [0xb0, 0, 0, 0, 0]);
  for (const patch of [{ model: 'M500' }, { model: '__proto__' }, { model: 'UNKNOWN' },
    { softwareVersion: '2.0.6.06161' }, { pluginSha256: '0'.repeat(64) }, { uiSha256: 'f'.repeat(64) }])
    assert.throws(() => decodeLenovoLacButtonImage({ ...value, ...patch }), code('identity'));
  for (const kind of ['hid-ack', 'request-echo', 'hid-report', 'lac-profile-image'])
    assert.throws(() => decodeLenovoLacButtonImage({ ...value, kind }), code('kind'));
  for (const bytes of [new Uint8Array(0), new Uint8Array(4), new Uint8Array(6)])
    assert.throws(() => decodeLenovoLacButtonImage({ ...value, bytes }), code('length'));
  assert.throws(() => decodeLenovoLacButtonImage({ ...value, bytes: [0, 0, 0, 0, 0] }), code('bytes'));
  assert.throws(() => decodeLenovoLacButtonImage({ ...value,
    bytes: new Uint8Array(new SharedArrayBuffer(5)) }), code('shared-buffer'));
  assert.throws(() => copyLenovoLacButtonImage({}), code('image'));
});

test('M500 profile and separate DPI actions do not leak into other models', () => {
  assert.equal(decodeLenovoLacButtonImage(input('M500', [0xca, 0, 0, 0, 0])).uiAction, 'profile-cycle');
  assert.equal(decodeLenovoLacButtonImage(input('M500', [0xc4, 0, 0, 0, 0])).uiAction, 'dpi-up');
  assert.equal(decodeLenovoLacButtonImage(input('M500', [0xc5, 0, 0, 0, 0])).uiAction, 'dpi-down');
  for (const model of ['M300', 'M300S', 'M600', 'M600S', 'M600SQI'])
    assert.equal(decodeLenovoLacButtonImage(input(model, [0xca, 0, 0, 0, 0])).uiAction, null);
  assert.equal(decodeLenovoLacButtonImage(input('M500', [0, 0, 0, 0, 0])).uiAction, null);
});

test('M600 stealth action remains exclusive to its own extracted table', () => {
  assert.equal(decodeLenovoLacButtonImage(input('M600', [0xd0, 0, 0, 0, 0])).uiAction, 'stealth');
  for (const model of ['M300', 'M300S', 'M500', 'M600S', 'M600SQI'])
    assert.equal(decodeLenovoLacButtonImage(input(model, [0xd0, 0, 0, 0, 0])).uiAction, null);
});
