import test from 'node:test';
import assert from 'node:assert/strict';
import { parseHubOrdinaryImage, patchHubOrdinaryImage, encodeHub3950LinearDpi, decodeHub3950LinearDpi } from '../lib/protocols/hator-r01-hub-codec.ts';
import { parseHubCatalog } from '../lib/protocols/hator-r01-hub-catalog.ts';
import { parseWiredQmlParameters, patchWiredQmlParameters } from '../lib/protocols/hator-r01-wired-codec.ts';
import { parseWiredProfile, patchWiredProfile, parseWiredDeviceCandidates } from '../lib/protocols/hator-r01-wired-profile.ts';
import { parseIni, uniqueSection, iniValue, replaceIniValues, csvNumbers } from '../lib/protocols/hator-r01-common.ts';
import { hubImage, wiredImage, fromHex, textFixture, errorCode, unchangedExcept } from './helpers/hator-r01-fixtures.mjs';

test('[synthetic] hub rejects incomplete or oversized ordinary image spans', () => {
  errorCode(() => parseHubOrdinaryImage(new Uint8Array(186)), 'LENGTH');
  errorCode(() => parseHubOrdinaryImage(new Uint8Array(65537)), 'LENGTH');
  errorCode(() => parseHubOrdinaryImage([]), 'TYPE');
  assert.equal(parseHubOrdinaryImage(hubImage().slice(0, 187)).raw.length, 187);
  assert.equal(parseHubOrdinaryImage(new Uint8Array(65536)).raw.length, 65536);
});

test('[synthetic] nonzero byteOffset views do not expose bytes outside the image', () => {
  const full = new Uint8Array(208).fill(0xac);
  full.set(hubImage(), 5);
  const view = full.subarray(5, 201);
  const parsed = parseHubOrdinaryImage(view);
  assert.equal(parsed.rateHz, 1000);
  const output = patchHubOrdinaryImage(view, [{ kind: 'rate', hz: 125 }]);
  assert.equal(output[0], 8);
  assert.equal(full[4], 0xac);
  assert.equal(full[5], 1);
  assert.equal(full[201], 0xac);
});

test('[synthetic] failed checksum remains explicit without native default substitution', () => {
  const image = hubImage();
  image[1] ^= 1;
  const p = parseHubOrdinaryImage(image);
  assert.equal(p.rateCode, 1);
  assert.equal(p.rateHz, undefined);
  assert.ok(p.issues.includes('checksum@0'));
  assert.deepEqual(p.raw, image);
  errorCode(() => patchHubOrdinaryImage(image, [{ kind: 'rate', hz: 500 }]), 'CHECKSUM');
});

test('[synthetic] unknown checksummed hub enum is retained verbatim', () => {
  const image = hubImage();
  image[0] = 3;
  image[1] = 0x52;
  const p = parseHubOrdinaryImage(image);
  assert.equal(p.rateHz, undefined);
  assert.equal(p.rateCode, 3);
  assert.ok(p.issues.includes('unknown-rate-code'));
  assert.deepEqual(patchHubOrdinaryImage(image, []), image);
});

test('[synthetic] hub invalid stage count and active index stay unresolved', () => {
  const image = hubImage();
  image[2] = 9;
  image[3] = 0x4c;
  let p = parseHubOrdinaryImage(image);
  assert.equal(p.stageCount, undefined);
  assert.equal(p.currentStage, undefined);
  image[2] = 6;
  image[3] = 0x4f;
  image[4] = 6;
  image[5] = 0x4f;
  p = parseHubOrdinaryImage(image);
  assert.equal(p.stageCount, 6);
  assert.equal(p.currentStage, undefined);
  assert.ok(p.issues.includes('invalid-current-stage'));
});

test('[synthetic] hub unrelated invalid records survive an independent valid patch', () => {
  const image = hubImage();
  image[0x0f] ^= 1;
  const output = patchHubOrdinaryImage(image, [{ kind: 'rate', hz: 250 }]);
  unchangedExcept(image, output, [0, 1]);
  assert.equal(output[0x0f], image[0x0f]);
  errorCode(() => patchHubOrdinaryImage(image, [{ kind: 'dpi-raw', slot: 0, value: [1, 1, 0] }]), 'CHECKSUM');
});

test('[synthetic] hub rate inputs require a numeric source enum', () => {
  for (const hz of [0, 3, 999, NaN, Infinity, '500', null, undefined]) {
    errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'rate', hz }]), 'ENUM');
  }
});

test('[synthetic] hub stage and storage bounds reject wraparound', () => {
  for (const count of [0, 9, -1, 1.5, NaN]) {
    errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'stages', count, current: 0 }]), 'RANGE');
  }
  errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'stages', count: 3, current: 3 }]), 'RANGE');
  errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'dpi-raw', slot: 8, value: [1, 2, 3] }]), 'RANGE');
  errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'key-raw', slot: 16, value: [1, 2, 3] }]), 'RANGE');
});

test('[synthetic] hub raw triples reject invalid shapes and values', () => {
  for (const value of [[1, 2], [1, 2, 3, 4]]) {
    errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'color', slot: 0, value }]), 'LENGTH');
  }
  for (const value of [[1, -1, 0], [1, 256, 0], [1, 0.5, 0], [1, '2', 0], new Array(3)]) {
    errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'color', slot: 0, value }]), 'RANGE');
  }
  errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'color', slot: 0, value: {} }]), 'TYPE');
});

test('[synthetic] hub known-field allowlist rejects accidental extended operations', () => {
  errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'rate', hz: 500, persist: true }]), 'FIELD');
  errorCode(() => patchHubOrdinaryImage(hubImage(), [{ kind: 'sleep', seconds: 10 }]), 'FIELD');
  for (const change of [null, 1, []]) errorCode(() => patchHubOrdinaryImage(hubImage(), [change]), 'TYPE');
  errorCode(() => patchHubOrdinaryImage(hubImage(), null), 'TYPE');
  errorCode(() => patchHubOrdinaryImage(hubImage(), Array(65).fill({ kind: 'rate', hz: 500 })), 'LENGTH');
});

test('[synthetic] hub duplicate writes fail without mutating source buffers', () => {
  const image = hubImage();
  const before = image.slice();
  errorCode(() => patchHubOrdinaryImage(image, [{ kind: 'rate', hz: 500 }, { kind: 'rate', hz: 250 }]), 'AMBIGUOUS');
  errorCode(() => patchHubOrdinaryImage(image, [{ kind: 'rate', hz: 500 }, { kind: 'stages', count: 0, current: 0 }]), 'RANGE');
  assert.deepEqual(image, before);
});

test('[synthetic] linear DPI encoder rejects unsupported step and range', () => {
  errorCode(() => encodeHub3950LinearDpi(75), 'STEP');
  for (const dpi of [0, 30050, -50, NaN, 800.5, '800']) errorCode(() => encodeHub3950LinearDpi(dpi), 'RANGE');
});

test('[synthetic] linear DPI decoder rejects opaque modes and unequal axes', () => {
  for (const value of ['070701', '070722', '070844', '070704']) errorCode(() => decodeHub3950LinearDpi(fromHex(value)), 'MODE');
  errorCode(() => decodeHub3950LinearDpi(fromHex('ffffcc')), 'RANGE');
  errorCode(() => decodeHub3950LinearDpi(fromHex('0707')), 'LENGTH');
  const image = hubImage();
  image[14] = 0x22;
  image[15] = 0x25;
  errorCode(() => patchHubOrdinaryImage(image, [{ kind: 'dpi-3950-linear50', slot: 0, dpi: 800 }]), 'MODE');
});

test('[synthetic] wired QML blocks reject HID-sized substitutes and short final records', () => {
  const { p0, p1 } = wiredImage();
  for (const size of [0, 6, 8, 9, 64]) errorCode(() => parseWiredQmlParameters(new Uint8Array(size), p1), 'LENGTH');
  for (const size of [0, 64, 191, 193]) errorCode(() => parseWiredQmlParameters(p0, new Uint8Array(size)), 'LENGTH');
  errorCode(() => parseWiredQmlParameters([], p1), 'TYPE');
});

test('[synthetic] wired unknown state can be archived but cannot be patched', () => {
  const { p0, p1 } = wiredImage();
  p0[0] = 3;
  p1[4] = 0;
  const p = parseWiredQmlParameters(p0, p1);
  assert.equal(p.rateHz, undefined);
  assert.equal(p.stageCount, undefined);
  assert.equal(p.currentStage, undefined);
  assert.deepEqual(p.issues, ['unknown-rate-code', 'invalid-stage-count', 'invalid-current-stage']);
  assert.deepEqual(patchWiredQmlParameters(p0, p1, []), { p0, p1 });
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'rate', hz: 500 }]), 'STATE');
});

test('[synthetic] wired active index must be below the enabled count', () => {
  const { p0, p1 } = wiredImage();
  p0[1] = 6;
  assert.deepEqual(parseWiredQmlParameters(p0, p1).issues, ['invalid-current-stage']);
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'stages', count: 6, current: 0 }]), 'STATE');
});

test('[synthetic] wired rate values do not inherit wireless high-rate enums', () => {
  const { p0, p1 } = wiredImage();
  for (const hz of [2000, 4000, 8000, '500', NaN, null]) {
    errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'rate', hz }]), 'ENUM');
  }
});

test('[synthetic] wired DPI words and stage bounds reject invalid inputs', () => {
  const { p0, p1 } = wiredImage();
  for (const dpi of [0, 65536, -1, NaN, 12.5]) errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'dpi-paired', slot: 0, dpi }]), 'RANGE');
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'dpi-paired', slot: 8, dpi: 800 }]), 'RANGE');
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'stages', count: 8, current: 8 }]), 'RANGE');
});

test('[synthetic] wired records reject excess bytes and numeric truncation', () => {
  const { p0, p1 } = wiredImage();
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'key-raw', slot: 0, value: [1, 2, 3] }]), 'LENGTH');
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'key-raw', slot: 0, value: [1, 2, 3, 256] }]), 'RANGE');
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'key-raw', slot: 16, value: [1, 2, 3, 4] }]), 'RANGE');
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'color', slot: 8, value: [1, 2, 3] }]), 'RANGE');
});

test('[synthetic] wired updates fail atomically on duplicate or unknown fields', () => {
  const { p0, p1 } = wiredImage();
  const before = { p0: p0.slice(), p1: p1.slice() };
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'rate', hz: 500 }, { kind: 'rate', hz: 250 }]), 'AMBIGUOUS');
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'rate', hz: 500, profile: 1 }]), 'FIELD');
  errorCode(() => patchWiredQmlParameters(p0, p1, [{ kind: 'save' }]), 'FIELD');
  errorCode(() => patchWiredQmlParameters(p0, p1, [null]), 'TYPE');
  errorCode(() => patchWiredQmlParameters(p0, p1, Array(65).fill({ kind: 'rate', hz: 500 })), 'LENGTH');
  assert.deepEqual({ p0, p1 }, before);
});

test('[synthetic] profile mutations validate known file values and sparse arrays', () => {
  const text = textFixture('wired-default-3909.ini');
  errorCode(() => patchWiredProfile(text, { enabledStages: 7 }), 'RANGE');
  errorCode(() => patchWiredProfile(text, { rateHz: 2000 }), 'ENUM');
  errorCode(() => patchWiredProfile(text, { dpiValues: [800] }), 'LENGTH');
  errorCode(() => patchWiredProfile(text, { dpiValues: Array(8) }), 'RANGE');
  errorCode(() => patchWiredProfile(text, { dpiValues: Array(8).fill(65536) }), 'RANGE');
  errorCode(() => patchWiredProfile(text, { keys: [] }), 'FIELD');
  errorCode(() => patchWiredProfile(text, null), 'TYPE');
});

test('[synthetic] unknown file enums and duplicate sections are never silently overwritten', () => {
  const source = textFixture('wired-default-3909.ini');
  const unknown = source.replace('reportRate=3', 'reportRate=255');
  assert.equal(parseWiredProfile(unknown).rateHz, undefined);
  assert.equal(patchWiredProfile(unknown, {}), unknown);
  errorCode(() => patchWiredProfile(unknown, { rateHz: 500 }), 'STATE');
  errorCode(() => parseWiredProfile(source + '\n[mouse]\nreportRate=3\n'), 'AMBIGUOUS');
  errorCode(() => parseWiredProfile(source.replace('reportRate=3', 'reportRate=3\nreportRate=2')), 'AMBIGUOUS');
});

test('[synthetic] INI parser rejects NUL oversized input and numeric ambiguity', () => {
  errorCode(() => parseIni('[x]\na=1\0'), 'SYNTAX');
  errorCode(() => parseIni('x'.repeat(1048577)), 'LENGTH');
  errorCode(() => parseIni(null), 'TYPE');
  for (const text of ['1,,2', '1,2x', '-1', '1e2', '1.0']) errorCode(() => csvNumbers(text, 255, 'test'), 'NUMBER');
  errorCode(() => csvNumbers('256', 255, 'test'), 'RANGE');
});

test('[synthetic] INI replacement protects ambiguous targets and line boundaries', () => {
  const doc = parseIni('[x]\na=1\na=2\n');
  errorCode(() => iniValue(uniqueSection(doc, 'x'), 'a'), 'AMBIGUOUS');
  const simple = parseIni('[x]\na=1\n');
  errorCode(() => replaceIniValues(simple, [{ section: 'x', key: 'a', value: '2\n[x]' }]), 'SYNTAX');
  errorCode(() => replaceIniValues(simple, [{ section: 'x', key: 'missing', value: '2' }]), 'MISSING');
  errorCode(() => replaceIniValues(simple, [{ section: 'x', key: 'a', value: '2' }, { section: 'x', key: 'a', value: '3' }]), 'AMBIGUOUS');
  errorCode(() => uniqueSection(parseIni('[x]\n[x]\n'), 'x'), 'AMBIGUOUS');
});

test('[synthetic] catalog strict decoding refuses malformed base64 and identity claims', () => {
  const text = textFixture('quasar-ultima.ini');
  errorCode(() => parseHubCatalog(text, 'unknown'), 'FAMILY');
  errorCode(() => parseHubCatalog(text.replace(/VID=[^\r\n]+/, 'VID=!!!!'), 'quasar-ultima'), 'BASE64');
  errorCode(() => parseHubCatalog(text.replace(/VID=[^\r\n]+/, 'VID=ZW1wdHk='), 'quasar-ultima'), 'IDENTITY');
  errorCode(() => parseHubCatalog(text.replace(/DPIGrade=[^\r\n]+/, 'DPIGrade=400,800'), 'quasar-ultima'), 'LENGTH');
});

test('[synthetic] wired device candidate parser rejects unsafe field coercion', () => {
  const text = textFixture('wired-devices.ini');
  errorCode(() => parseWiredDeviceCandidates(text.replace('vid=379A', 'vid=garbage')), 'IDENTITY');
  errorCode(() => parseWiredDeviceCandidates(text.replace('isEncode=false', 'isEncode=FALSE')), 'ENUM');
  errorCode(() => parseWiredDeviceCandidates(text.replace('reportLength=64', 'reportLength=0')), 'RANGE');
  errorCode(() => parseWiredDeviceCandidates(text.replace('deviceCount=3', 'deviceCount=0')), 'RANGE');
});
