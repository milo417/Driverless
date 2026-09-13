import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import ts from 'typescript';

const sourceUrl = new URL('../lib/protocols/krom-r01-korps-source.ts', import.meta.url);
const code = ts.transpileModule(readFileSync(sourceUrl, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2017 },
}).outputText;
const { inspectKorpsSourceIni, KorpsSourceError, KORPS_SOURCE_LIMITS } = await import(
  `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
);
const fixture = readFileSync(new URL('./fixtures/krom-r01-korps-setup.ini', import.meta.url));
const text = fixture.toString('latin1');
const parse = (value = text) => inspectKorpsSourceIni(value);
const rect = ({ x, y, width, height }) => [x, y, width, height];
const reject = (value, code) => assert.throws(() => parse(value), (error) => error instanceof KorpsSourceError && error.code === code);

test('source: fixture is the exact frozen Setup.ini', () => {
  assert.equal(fixture.length, 13091);
  assert.equal(createHash('sha256').update(fixture).digest('hex'), 'f79033beb4a152e90806eb34a3c6dd5bd892c759b8b928a7505dd0e43c4ae35b');
});

test('source: ProductID is an application identifier with no USB-ID inference', () => {
  const value = parse();
  assert.equal(value.applicationProductId, 0x00611210);
  assert.equal(value.matchesFrozenApplicationProductId, true);
  assert.equal(value.qualification.usbVendorId, null);
  assert.equal(value.qualification.usbProductId, null);
});

test('source: CPI controls have independent fixed source coordinates', () => {
  const { sensitivity } = parse();
  assert.equal(sensitivity.declaredVisible, true);
  assert.deepEqual(rect(sensitivity.xSlider), [552, 325, 292, 18]);
  assert.deepEqual(rect(sensitivity.ySlider), [552, 389, 292, 18]);
  assert.deepEqual(rect(sensitivity.xySync), [538, 452, 18, 18]);
});

test('source: light on/off controls are separate source rectangles', () => {
  const { lighting } = parse();
  assert.equal(lighting.declaredVisible, true);
  assert.deepEqual(rect(lighting.on), [406, 377, 21, 21]);
  assert.deepEqual(rect(lighting.off), [406, 429, 21, 21]);
});

test('source: unused fields and legacy comment bytes remain available', () => {
  const value = parse();
  assert.equal(value.raw, text);
  const field = value.records.find((entry) => entry.section === 'LightSettingPage' && entry.key === 'KeyDPI8200');
  assert.equal(field.value, '0,0,0,0');
  assert.ok(value.records.some((entry) => /[^\x00-\x7f]/.test(entry.raw)));
  assert.ok(value.records.some((entry) => entry.raw.includes(';KeySystemSettingRect')));
});

test('synthetic: nondefault source values are parsed without device qualification', () => {
  const changed = text.replace('0x00611210', '0x12345678').replace('552,325,292,18', '42,73,120,9');
  const value = parse(changed);
  assert.equal(value.applicationProductId, 0x12345678);
  assert.equal(value.matchesFrozenApplicationProductId, false);
  assert.deepEqual(rect(value.sensitivity.xSlider), [42, 73, 120, 9]);
  assert.equal(value.qualification.writeBaselineEligible, false);
});

test('synthetic: unknown sections, duplicate unknown keys and malformed lines are retained', () => {
  const extra = '\n[Unknown]\n__proto__=safe\nKey=1\nKey=2\nopaque line\n';
  const value = parse(text + extra);
  assert.equal(value.records.filter((entry) => entry.section === 'Unknown' && entry.key === 'Key').length, 2);
  assert.ok(value.records.some((entry) => entry.raw === 'opaque line'));
  assert.equal({}.safe, undefined);
  assert.ok(value.raw.endsWith(extra));
});

test('synthetic: missing field and truncation fail closed', () => {
  reject(text.slice(0, text.indexOf('[ProductID]')), 'missing');
  reject(text.replace('KeyLightSwitchOFFRect', 'UnknownLightField'), 'missing');
});

test('synthetic: duplicate known keys and duplicate sections are ambiguous', () => {
  reject(text + '\n[ProductID]\nProductID=0x00611210\n', 'duplicate');
  reject(text.replace('KeyLightSwitchONRect =', 'KeyLightSwitchONRect = 1,2,3,4\nKeyLightSwitchONRect ='), 'duplicate');
});

test('synthetic: illegal visibility enumeration is rejected', () => {
  reject(text.replace(/Visable = 1/g, 'Visable = 2'), 'format');
});

test('synthetic: rectangle boundaries are parser limits, not device limits', () => {
  assert.deepEqual(rect(parse(text.replace('552,325,292,18', '0,32767,0,32767')).sensitivity.xSlider), [0, 32767, 0, 32767]);
  reject(text.replace('552,325,292,18', '0,32768,0,1'), 'range');
  reject(text.replace('552,325,292,18', '-1,2,3,4'), 'format');
  reject(text.replace('552,325,292,18', '1,2,3'), 'format');
  reject(text.replace('552,325,292,18', '1,2,3,4,5'), 'format');
});

test('synthetic: product literal bounds do not invent USB identity', () => {
  assert.equal(parse(text.replace('0x00611210', '0xffffffff')).applicationProductId, 0xffffffff);
  assert.equal(parse(text.replace('0x00611210', '0x0')).applicationProductId, 0);
  for (const value of ['0x100000000', 'garbage', '-1', '1.5', '0x12zz']) {
    reject(text.replace('0x00611210', value), 'format');
  }
});

test('synthetic: empty, NUL, oversized and wrong-type input fail', () => {
  for (const value of ['', '\0', 'x'.repeat(65537), null, new Uint8Array(8)]) reject(value, 'input');
});

test('synthetic: line endings and inline source comments are accepted', () => {
  const changed = text.replace(/\r\n|\r|\n/g, '\r\n').replace('0x00611210', '0x00611210 ; source note');
  assert.equal(parse(changed).applicationProductId, 0x00611210);
  assert.deepEqual(rect(parse(changed).lighting.off), [406, 429, 21, 21]);
});

test('synthetic: source inspection records and qualification are immutable', () => {
  const value = parse();
  assert.throws(() => { value.sensitivity.xSlider.x = 0; }, TypeError);
  assert.throws(() => { value.records[0].raw = 'changed'; }, TypeError);
  assert.throws(() => { value.records.push({}); }, TypeError);
  assert.throws(() => { KORPS_SOURCE_LIMITS.writeBaselineEligible = true; }, TypeError);
  assert.equal(value.qualification.freshness, 'unproven');
  assert.equal(value.qualification.cacheExclusion, 'unproven');
  assert.equal(value.qualification.productionRegistered, false);
});
