import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  LENOVO_LAC_M600_BINDINGS, compareLenovoLacM600Images, copyLenovoLacM600Image,
  decodeLenovoLacM600Dpi, decodeLenovoLacM600ProfileImage, decodeLenovoLacM600SyncImage,
  lenovoLacM600Binding,
} from '../lib/protocols/lenovo-lac-m600-image.ts';

const fixture = JSON.parse(await readFile(new URL('./fixtures/lenovo-lac-m600-images.json', import.meta.url), 'utf8'));
const makeInput = (model = 'M600', kind = 'profile') => {
  const value = fixture.models[model][kind];
  return { ...value, bytes: Uint8Array.from(value.bytes) };
};
const code = (expected) => (error) => error?.code === expected;

for (const model of ['M600', 'M600S', 'M600SQI']) {
  test(`${model}: independent 142-byte layout and source DPI interpretation`, () => {
    const input = makeInput(model);
    const image = decodeLenovoLacM600ProfileImage(input);
    assert.deepEqual(image.dpi.map(({ xDpi, yDpi }) => [xDpi, yDpi]), fixture.models[model].expectedDpi);
    assert.equal(image.buttonRecords.length, 11);
    for (let i = 0; i < 11; i++) assert.deepEqual(image.buttonRecords[i], Array.from(input.bytes.slice(32 + 5 * i, 37 + 5 * i)));
    assert.deepEqual(image.lockBytes, Array.from(input.bytes.slice(107, 113)));
    assert.deepEqual(image.surfaceBytes, Array.from(input.bytes.slice(113, 115)));
    assert.deepEqual(image.unusedBytes, Array.from(input.bytes.slice(115, 118)));
    assert.deepEqual(image.lightingChannels, [Array.from(input.bytes.slice(118, 130)), Array.from(input.bytes.slice(130, 142))]);
    assert.equal(image.rate.rawCode, 2);
    assert.equal(image.rate.uiIndex, 2);
    assert.equal(image.rate.hertz, null);
    assert.equal(image.activeDpiIndexRaw, 2);
    assert.equal(image.defaultDpiIndexRaw, 1);
    assert.equal(image.decodedDpiCount, 4);
    assert.equal(image.canWrite, false);
    assert.equal(image.firmwareCompatibilityVerified, false);
    assert.equal(image.connectionIdentity, 'unproven');
    assert.deepEqual(copyLenovoLacM600Image(image), input.bytes);
  });

  test(`${model}: two complete profiles and all three header bytes survive`, () => {
    const input = makeInput(model, 'sync');
    const image = decodeLenovoLacM600SyncImage(input);
    assert.equal(image.profiles.length, 2);
    assert.equal(image.currentProfileIndexRaw, 1);
    assert.equal(image.profileIndexWithinStorage, true);
    assert.equal(image.stealthRaw, 0xa6);
    assert.deepEqual(image.headerBytes, [0xe1, 1, 0xa6]);
    assert.deepEqual(copyLenovoLacM600Image(image.profiles[0]), input.bytes.slice(3, 145));
    assert.deepEqual(copyLenovoLacM600Image(image.profiles[1]), input.bytes.slice(145));
    assert.deepEqual(copyLenovoLacM600Image(image), input.bytes);
    assert.equal(image.hardwareReadVerified, false);
    assert.equal(image.persistenceVerified, false);
    assert.equal(image.canWrite, false);
  });

  test(`${model}: unknown counts, rate and sync values are not repaired`, () => {
    const input = makeInput(model);
    input.bytes[103] = 0x99;
    input.bytes[104] = 0xff;
    input.bytes[106] = 0xff;
    const image = decodeLenovoLacM600ProfileImage(input);
    assert.equal(image.rate.uiIndex, null);
    assert.equal(image.rate.rawCode, 0x99);
    assert.equal(image.decodedDpiCount, 256);
    assert.equal(image.activeDpiIndexWithinStorage, false);
    assert.equal(image.dpiCountWithinStorage, false);
    assert.deepEqual(copyLenovoLacM600Image(image), input.bytes);
    const sync = makeInput(model, 'sync');
    sync.bytes[1] = 0xff;
    sync.bytes[2] = 0;
    const parsed = decodeLenovoLacM600SyncImage(sync);
    assert.equal(parsed.currentProfileIndexRaw, 0xff);
    assert.equal(parsed.profileIndexWithinStorage, false);
    assert.equal(parsed.stealthRaw, 0);
  });

  test(`${model}: short, extended, wrong-kind and wrong-source images fail`, () => {
    const input = makeInput(model);
    for (const bytes of [input.bytes.slice(1), new Uint8Array(143), new Uint8Array(0)])
      assert.throws(() => decodeLenovoLacM600ProfileImage({ ...input, bytes }), code('length'));
    const sync = makeInput(model, 'sync');
    for (const bytes of [sync.bytes.slice(1), new Uint8Array(288)])
      assert.throws(() => decodeLenovoLacM600SyncImage({ ...sync, bytes }), code('length'));
    assert.throws(() => decodeLenovoLacM600ProfileImage(sync), code('kind'));
    assert.throws(() => decodeLenovoLacM600SyncImage(input), code('kind'));
    for (const patch of [{ softwareVersion: '2.0.6.06161' }, { uiSha256: 'f'.repeat(64) },
      { pluginSha256: '0'.repeat(64) }, { model: 'M300' }])
      assert.throws(() => decodeLenovoLacM600ProfileImage({ ...input, ...patch }), code('identity'));
    for (const kind of ['hid-report', 'hid-ack', 'request-echo', 'pairing-result', 'firmware-image'])
      assert.throws(() => decodeLenovoLacM600ProfileImage({ ...input, kind }), code('kind'));
  });

  test(`${model}: fresh comparisons include changed reserved bytes`, () => {
    const input = makeInput(model, 'sync');
    const first = decodeLenovoLacM600SyncImage(input);
    assert.deepEqual(compareLenovoLacM600Images(first, first), []);
    for (const offset of [0, 2, 3, 80, 145, 286]) input.bytes[offset] ^= 0x5a;
    const second = decodeLenovoLacM600SyncImage(input);
    const changes = compareLenovoLacM600Images(first, second);
    assert.deepEqual(changes.map((change) => change.offset), [0, 2, 3, 80, 145, 286]);
    assert.throws(() => { changes[0].after = 0; }, TypeError);
    assert.equal(second.persistenceVerified, false);
  });
}

test('M600 maps all 160 source literals without filling holes', () => {
  assert.equal(fixture.m600DpiPairs.length, 160);
  for (const [raw, expected] of fixture.m600DpiPairs) assert.equal(decodeLenovoLacM600Dpi('M600', raw), expected);
  for (const raw of fixture.m600UnmappedRawCodes) assert.equal(decodeLenovoLacM600Dpi('M600', raw), null);
  assert.equal(decodeLenovoLacM600Dpi('M600', 0), 100);
  assert.equal(decodeLenovoLacM600Dpi('M600', 9), 800);
  assert.equal(decodeLenovoLacM600Dpi('M600', 189), 16000);
  assert.equal(decodeLenovoLacM600Dpi('M600', 190), null);
  assert.equal(decodeLenovoLacM600Dpi('M600', 65535), null);
});

test('M600s and Qi use their active accessor rather than the M600 table', () => {
  for (const model of ['M600S', 'M600SQI']) {
    assert.equal(decodeLenovoLacM600Dpi(model, 1), 200);
    assert.equal(decodeLenovoLacM600Dpi(model, 8), 900);
    assert.equal(decodeLenovoLacM600Dpi(model, 189), 19000);
    assert.equal(decodeLenovoLacM600Dpi(model, 65535), 6553600);
  }
  for (const value of [-1, 65536, 0.5, NaN, Infinity, '1'])
    assert.throws(() => decodeLenovoLacM600Dpi('M600', value), code('dpi-raw'));
});

test('equal-size images cannot cross plugin or family boundaries', () => {
  const m600 = decodeLenovoLacM600ProfileImage(makeInput('M600'));
  const qi = decodeLenovoLacM600ProfileImage(makeInput('M600SQI'));
  assert.throws(() => compareLenovoLacM600Images(m600, qi), code('identity'));
  assert.throws(() => compareLenovoLacM600Images(m600, decodeLenovoLacM600SyncImage(makeInput('M600', 'sync'))), code('identity'));
  assert.throws(() => decodeLenovoLacM600ProfileImage({ ...makeInput('M600'),
    pluginSha256: LENOVO_LAC_M600_BINDINGS.M600S.pluginSha256 }), code('identity'));
  assert.throws(() => lenovoLacM600Binding('__proto__'), code('identity'));
});

test('input views, decoded arrays and exported copies cannot alter retained data', () => {
  const input = makeInput('M600S', 'sync');
  const backing = new Uint8Array(300);
  backing.set(input.bytes, 5);
  const image = decodeLenovoLacM600SyncImage({ ...input, bytes: backing.subarray(5, 292) });
  backing.fill(0);
  copyLenovoLacM600Image(image).fill(0);
  copyLenovoLacM600Image(image.profiles[0]).fill(0);
  assert.deepEqual(copyLenovoLacM600Image(image), input.bytes);
  assert.throws(() => { image.headerBytes[0] = 0; }, TypeError);
  assert.throws(() => { image.profiles[0].dpi[0].xRaw = 0; }, TypeError);
  assert.throws(() => { image.profiles[0].buttonRecords[0][0] = 0; }, TypeError);
  assert.throws(() => { image.binding.pluginSha256 = ''; }, TypeError);
});

test('shared buffers, ordinary arrays and fabricated objects fail closed', () => {
  const input = makeInput();
  assert.throws(() => decodeLenovoLacM600ProfileImage({ ...input, bytes: [...input.bytes] }), code('bytes'));
  assert.throws(() => decodeLenovoLacM600ProfileImage({ ...input,
    bytes: new Uint8Array(new SharedArrayBuffer(142)) }), code('shared-buffer'));
  assert.throws(() => copyLenovoLacM600Image({}), code('image'));
  assert.throws(() => compareLenovoLacM600Images({}, {}), code('image'));
});
