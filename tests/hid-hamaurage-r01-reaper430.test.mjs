import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { loadHamaModule } from './helpers/hamaurage-r01-load.mjs';

const { parseReaper430Defaults: parse, reaper430AttributeRow: row, REAPER430_DEFAULTS_SOURCE } =
  await loadHamaModule('reaper430-defaults');
const { parseHamaIni, requiredHamaField, restoreHamaIniBytes, hamaUnsigned, HamaIniError } =
  await loadHamaModule('ini');
const fixture = readFileSync(new URL('./fixtures/hamaurage-r01-reaper430-data.ini', import.meta.url));
const text = fixture.toString('utf8');
const bytes = text => Buffer.from(text, 'utf8');
const change = (from, to) => bytes(text.replace(from, to));
const error = (run, code) => assert.throws(run, e => e instanceof HamaIniError && e.code === code);

test('frozen source bytes match independent acquisition SHA', () => {
  assert.equal(fixture.length, 1210);
  assert.equal(createHash('sha256').update(fixture).digest('hex'),
    'f682a69da6c3491158e99c657c9e82d029ff8646a76ff11a65583dfad32fa60f');
  assert.equal(REAPER430_DEFAULTS_SOURCE.bytes, fixture.length);
});

test('source identity is a candidate without device qualification', () => {
  const result = parse(fixture);
  assert.deepEqual(result.identityCandidate, { vendorId: 0x04d9, productId: 0xa23a, basis: 'Data.ini only' });
  assert.equal(result.status.writeBaselineEligible, false);
  assert.equal(result.status.productionRegistered, false);
  for (const key of ['connection', 'independentGet', 'set', 'ack', 'persistence']) assert.equal(result.status[key], 'unknown');
  assert.equal(result.status.hardware, 'unverified');
  assert.equal(result.status.freshness, 'unproven');
  assert.equal(result.status.cacheExclusion, 'unproven');
});

test('attribute row zero equals the fixed source record', () => {
  assert.deepEqual([...row(parse(fixture), 0)], [0x8e,0,0x3f,0,0x42,3,0xfe,0x0f,0,0,0,0,0,0,0,0]);
});

test('attribute row four is preserved without assigning wire semantics', () => {
  assert.deepEqual([...row(parse(fixture), 4)], [0x8f,4,10,10,25,25,6,5,255,4,100,100,1,192,240,3]);
});

test('source declarations stay raw when units and mappings are unknown', () => {
  const value = parse(fixture).declarations;
  assert.equal(value.dpiToken, '8');
  assert.equal(value.sensorToken, '3360');
  assert.equal(value.distanceMaxToken, '2');
  assert.equal(value.distanceValuesToken, '0,1,2,0,0,0,0,0');
});

test('button record eight preserves non-default source bytes and tail', () => {
  assert.deepEqual(parse(fixture).buttonRecords[7], {
    index: 8, firstFour: [10,240,50,3], tailToken: '1', semantics: 'unknown',
  });
});

test('file round-trip preserves exact bytes including source line endings', () => {
  assert.deepEqual(Buffer.from(restoreHamaIniBytes(parse(fixture).document)), fixture);
});

test('unknown sections, fields and comments remain unchanged', () => {
  const value = bytes(text + '\r\n;opaque comment\r\n[Future]\r\nValue=a=b;z\r\nValue=other\r\n__proto__=safe\r\n');
  const result = parse(value);
  assert.deepEqual(Buffer.from(restoreHamaIniBytes(result.document)), value);
  assert.equal(result.document.entries.filter(e => e.section === 'Future').length, 3);
});

test('input and output mutations cannot alter the parsed snapshot', () => {
  const input = Buffer.from(fixture);
  const result = parse(input);
  input.fill(0);
  const exported = row(result, 0);
  exported.fill(0);
  assert.equal(row(result, 0)[0], 0x8e);
  assert.throws(() => { result.attributeRows[0][0] = 0; }, TypeError);
  assert.throws(() => { result.status.writeBaselineEligible = true; }, TypeError);
  assert.deepEqual(Buffer.from(restoreHamaIniBytes(result.document)), fixture);
});

test('wrong family and out-of-range source identity fail closed', () => {
  error(() => parse(change('VID=04D9', 'VID=258A')), 'identity');
  error(() => parse(change('PID=A23A', 'PID=1007')), 'identity');
  error(() => parse(change('VID=04D9', 'VID=10000')), 'number');
});

test('duplicate known entries remain ambiguous across casing and sections', () => {
  error(() => parse(bytes(text + '\n[default]\nvid=04D9\n')), 'duplicate');
  error(() => parse(bytes(text + '\n[ATTRIBUTE]\n0=00\n')), 'duplicate');
});

test('truncated source and missing rows cannot be silently defaulted', () => {
  error(() => parse(fixture.subarray(0, 100)), 'syntax');
  error(() => parse(change('7=00,ff,ff,00,00,ff,ff,ff,00,ff,ff,55,00,ff,ff,ff', ';row removed')), 'missing');
});

test('attribute row length and byte width are exact', () => {
  error(() => parse(change('0=8e,00,3f', '0=00,8e,00,3f')), 'length');
  error(() => parse(change('0=8e,00,3f', '0=8e,3f')), 'length');
  error(() => parse(change('0=8e,00,3f', '0=100,00,3f')), 'number');
  error(() => parse(change('0=8e,00,3f', '0=GG,00,3f')), 'number');
});

test('non-default opaque byte values accept both byte boundaries', () => {
  assert.deepEqual([...row(parse(change('0=8e,00,3f', '0=00,ff,3f')), 0)].slice(0, 3), [0,255,63]);
});

test('button truncation and over-wide byte values are rejected', () => {
  error(() => parse(change('1=01,00,F0,00,1', '1=01,00,F0,1')), 'length');
  error(() => parse(change('1=01,00,F0,00,1', '1=100,00,F0,00,1')), 'number');
});

test('attribute row accessor rejects invalid indices', () => {
  const result = parse(fixture);
  for (const index of [-1, 8, 0.5, NaN, Infinity]) error(() => row(result, index), 'number');
  assert.equal(row(result, 7).length, 16);
});

test('UTF-8 BOM, CRLF and mixed source whitespace are preserved', () => {
  const value = bytes('\uFEFF' + text.replace(/\r?\n/g, '\r\n'));
  assert.deepEqual(Buffer.from(restoreHamaIniBytes(parse(value).document)), value);
  const doc = parseHamaIni(bytes('[ A ]\r\n K = value=tail \r\n'));
  assert.equal(requiredHamaField(doc, 'a', 'k'), 'value=tail');
});

test('invalid encoding and NUL fail without replacement decoding', () => {
  error(() => parseHamaIni(Uint8Array.from([0xc3, 0x28])), 'encoding');
  error(() => parseHamaIni(bytes('[A]\nx=\0')), 'syntax');
});

test('resource and syntax bounds are parser rules, not device limits', () => {
  error(() => parseHamaIni(new Uint8Array()), 'input');
  error(() => parseHamaIni(new Uint8Array(65537)), 'input');
  error(() => parseHamaIni(bytes('\n'.repeat(4096))), 'length');
  error(() => parseHamaIni(bytes('key=value')), 'syntax');
  error(() => parseHamaIni(bytes('[A] trailing\nx=1')), 'syntax');
});

test('numeric parsing rejects malformed tokens and does not confuse radix', () => {
  assert.equal(hamaUnsigned('100', 'decimal', 255), 100);
  assert.equal(hamaUnsigned('FF', 'bare-hex', 255), 255);
  assert.equal(hamaUnsigned('0x0750', 'c-literal', 65535), 1872);
  for (const token of ['-1', '1e2', '2.5', '1junk', 'NaN', '9007199254740992']) {
    error(() => hamaUnsigned(token, 'decimal', Number.MAX_SAFE_INTEGER), 'number');
  }
  error(() => hamaUnsigned('0x', 'prefixed-hex', 255), 'number');
});
