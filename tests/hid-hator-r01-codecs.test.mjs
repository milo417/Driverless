import test from 'node:test';
import assert from 'node:assert/strict';
import { hubChecksum, parseHubOrdinaryImage, patchHubOrdinaryImage, encodeHub3950LinearDpi, decodeHub3950LinearDpi, HUB_CODEC_STATUS } from '../lib/protocols/hator-r01-hub-codec.ts';
import { parseWiredQmlParameters, patchWiredQmlParameters, WIRED_CODEC_STATUS } from '../lib/protocols/hator-r01-wired-codec.ts';
import { parseWiredProfile, patchWiredProfile } from '../lib/protocols/hator-r01-wired-profile.ts';
import { parseIni, uniqueSection, iniValue, replaceIniValues } from '../lib/protocols/hator-r01-common.ts';
import { hubImage, wiredImage, fromHex, asHex, golden, textFixture, unchangedExcept } from './helpers/hator-r01-fixtures.mjs';

test('[synthetic] checksum literal arithmetic covers zero and byte wrapping', () => {
  for (const [hex, expected] of [['', 0x55], ['01', 0x54], ['ff', 0x56], ['ffffff', 0x58], ['575788', 0x1f]]) {
    assert.equal(hubChecksum(fromHex(hex)), expected);
  }
});

test('[synthetic] hub source-derived image exposes checked ordinary fields', () => {
  const p = parseHubOrdinaryImage(hubImage());
  assert.equal(p.rateHz, 1000);
  assert.equal(p.stageCount, 6);
  assert.equal(p.currentStage, 2);
  assert.deepEqual([p.scalars.length, p.dpi.length, p.colors.length, p.keys.length], [15, 8, 8, 16]);
  assert.deepEqual(p.issues, []);
  assert.equal(asHex(p.raw.slice(-4)), 'deadbeef');
  assert.equal(asHex(p.dpi[0].data), '070700');
});

for (const pair of golden.hub3950Pairs) {
  test(`[synthetic] 3950 linear ${pair.dpi} DPI matches independently derived literal bytes`, () => {
    assert.equal(asHex(encodeHub3950LinearDpi(pair.dpi)), pair.hex);
    assert.equal(decodeHub3950LinearDpi(fromHex(pair.hex)), pair.dpi);
  });
}

test('[synthetic] hub report rate changes only its value and checksum', () => {
  const original = hubImage();
  const before = original.slice();
  const output = patchHubOrdinaryImage(original, [{ kind: 'rate', hz: 500 }]);
  assert.equal(asHex(output.slice(0, 2)), '0253');
  unchangedExcept(original, output, [0, 1]);
  assert.deepEqual(original, before);
});

test('[synthetic] hub active count and current stage are updated atomically', () => {
  const input = hubImage();
  const output = patchHubOrdinaryImage(input, [{ kind: 'stages', count: 4, current: 0 }]);
  assert.equal(asHex(output.slice(2, 6)), '04510055');
  unchangedExcept(input, output, [2, 3, 4, 5]);
});

test('[synthetic] hub DPI checksum and payload use the native four-byte record', () => {
  const input = hubImage();
  const output = patchHubOrdinaryImage(input, [{ kind: 'dpi-3950-linear50', slot: 5, dpi: 1600 }]);
  assert.equal(asHex(output.slice(0x20, 0x24)), '1f1f0017');
  unchangedExcept(input, output, [0x20, 0x21, 0x22, 0x23]);
});

test('[synthetic] hub raw button mapping retains every unrelated byte', () => {
  const input = hubImage();
  const output = patchHubOrdinaryImage(input, [{ kind: 'key-raw', slot: 2, value: [1, 2, 0] }]);
  assert.equal(asHex(output.slice(0x68, 0x6c)), '01020052');
  unchangedExcept(input, output, [0x68, 0x69, 0x6a, 0x6b]);
});

test('[synthetic] hub RGB and raw DPI use separate three-byte blocks', () => {
  const input = hubImage();
  const output = patchHubOrdinaryImage(input, [
    { kind: 'color', slot: 1, value: [10, 20, 30] },
    { kind: 'dpi-raw', slot: 0, value: [255, 255, 255] },
  ]);
  assert.equal(asHex(output.slice(0x30, 0x34)), '0a141e19');
  assert.equal(asHex(output.slice(0x0c, 0x10)), 'ffffff58');
  unchangedExcept(input, output, [12, 13, 14, 15, 48, 49, 50, 51]);
});

test('[synthetic] hub no-op and parsed records cannot alias the caller buffer', () => {
  const input = hubImage();
  const original = input.slice();
  const p = parseHubOrdinaryImage(input);
  const output = patchHubOrdinaryImage(input, []);
  assert.deepEqual(output, input);
  output[0] = 0;
  p.raw[1] = 0;
  p.dpi[0].data[0] = 0;
  assert.deepEqual(input, original);
  assert.equal(p.raw[12], 7);
});

test('[synthetic] wired logical blocks retain full source-derived state', () => {
  const { p0, p1 } = wiredImage();
  const p = parseWiredQmlParameters(p0, p1);
  assert.equal(p.rateHz, 1000);
  assert.equal(p.stageCount, 6);
  assert.equal(p.currentStage, 2);
  assert.equal(p.lodRaw, 1);
  assert.deepEqual(p.dpi.map((value) => value.x), golden.dpiValues);
  assert.deepEqual(p.dpi.map((value) => value.y), golden.dpiValues);
  assert.deepEqual([...p.keys[15]], [1, 0, 255, 0]);
  assert.deepEqual(p.issues, []);
});

test('[synthetic] wired rate changes only P0 byte zero', () => {
  const { p0, p1 } = wiredImage();
  const output = patchWiredQmlParameters(p0, p1, [{ kind: 'rate', hz: 500 }]);
  assert.equal(output.p0[0], 2);
  unchangedExcept(p0, output.p0, [0]);
  assert.deepEqual(p1, output.p1);
});

test('[synthetic] wired stage selection does not erase inactive DPI slots', () => {
  const { p0, p1 } = wiredImage();
  const output = patchWiredQmlParameters(p0, p1, [{ kind: 'stages', count: 3, current: 1 }]);
  assert.equal(output.p0[1], 1);
  assert.equal(output.p1[4], 3);
  unchangedExcept(p0, output.p0, [1]);
  unchangedExcept(p1, output.p1, [4]);
});

test('[synthetic] wired paired DPI uses independent little-endian offsets', () => {
  const { p0, p1 } = wiredImage();
  const output = patchWiredQmlParameters(p0, p1, [{ kind: 'dpi-paired', slot: 3, dpi: 3200 }]);
  assert.equal(asHex(output.p1.slice(15, 17)), '800c');
  assert.equal(asHex(output.p1.slice(31, 33)), '800c');
  unchangedExcept(p1, output.p1, [15, 16, 31, 32]);
  assert.deepEqual(output.p0, p0);
});

test('[synthetic] wired final key byte reaches index 191', () => {
  const { p0, p1 } = wiredImage();
  const output = patchWiredQmlParameters(p0, p1, [{ kind: 'key-raw', slot: 15, value: [12, 1, 77, 88] }]);
  assert.equal(asHex(output.p1.slice(188)), '0c014d58');
  unchangedExcept(p1, output.p1, [188, 189, 190, 191]);
});

test('[synthetic] wired final RGB record leaves following reserved bytes intact', () => {
  const { p0, p1 } = wiredImage();
  const output = patchWiredQmlParameters(p0, p1, [{ kind: 'color', slot: 7, value: [7, 8, 9] }]);
  assert.equal(asHex(output.p1.slice(109, 112)), '070809');
  unchangedExcept(p1, output.p1, [109, 110, 111]);
});

test('[synthetic] wired parsing and no-op outputs own all byte arrays', () => {
  const { p0, p1 } = wiredImage();
  const before0 = p0.slice();
  const before1 = p1.slice();
  const parsed = parseWiredQmlParameters(p0, p1);
  const output = patchWiredQmlParameters(p0, p1, []);
  assert.deepEqual(output, { p0, p1 });
  output.p0[0] = 0;
  parsed.p1[0] = 0;
  parsed.keys[0][0] = 0;
  assert.deepEqual(p0, before0);
  assert.deepEqual(p1, before1);
  assert.equal(parsed.p1[128], 1);
});

test('[synthetic] wired profile updates file index and enabled count only', () => {
  const input = textFixture('wired-default-3909.ini');
  const output = patchWiredProfile(input, { rateHz: 500, enabledStages: 5 });
  assert.equal(output, input.replace('reportRate=3', 'reportRate=2').replace('currentDpiCount=6', 'currentDpiCount=5'));
  const parsed = parseWiredProfile(output);
  assert.equal(parsed.maxStages, 6);
  assert.equal(parsed.enabledStages, 5);
  assert.deepEqual(parsed.hostKeys, parseWiredProfile(input).hostKeys);
});

test('[synthetic] wired DPI file edit preserves unknown lines and both key matrices', () => {
  const original = textFixture('wired-default-3910.ini');
  const input = '\uFEFF' + original + '\r\n[Future]\r\nopaque = keep me  \r\n';
  const values = [200, 400, 800, 1600, 3200, 6400, 11000, 12000];
  const output = patchWiredProfile(input, { dpiValues: values });
  assert.equal(output, input.replace('dpiValueArray=400, 800, 1000, 1200, 1600, 3200, 2000, 2000', `dpiValueArray=${values.join(', ')}`));
  assert.equal(patchWiredProfile(input, {}), input);
});

test('[synthetic] mixed INI endings BOM comments and spacing are lossless', () => {
  const text = '\uFEFF; comment\r\n[Section]\ra  =  9  \nunknown line\r\nempty=   ';
  const doc = parseIni(text);
  assert.equal(replaceIniValues(doc, []), text);
  assert.equal(replaceIniValues(doc, [{ section: 'Section', key: 'a', value: '10' }]), text.replace('a  =  9  ', 'a  =  10  '));
  assert.equal(iniValue(uniqueSection(doc, 'Section'), 'empty'), '');
});

test('[synthetic] all exported implementations remain transport-free', () => {
  assert.equal(HUB_CODEC_STATUS.transport, 'none');
  assert.equal(HUB_CODEC_STATUS.registration, 'none');
  assert.equal(HUB_CODEC_STATUS.hardwareValidated, false);
  assert.equal(WIRED_CODEC_STATUS.input, 'qml-logical-arrays');
  assert.equal(WIRED_CODEC_STATUS.transport, 'none');
  assert.equal(WIRED_CODEC_STATUS.hardwareValidated, false);
});
