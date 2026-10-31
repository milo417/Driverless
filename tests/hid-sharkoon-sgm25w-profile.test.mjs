import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {offlineFixturePath} from './helpers/offline-capture-fixtures.mjs';
import {
  SGM25W_PROFILE_SOURCE, decodeSgm25wSoftwareProfile as decode,
  copySgm25wProfileSource as original, readSgm25wProfileField as field,
} from '../lib/protocols/sharkoon-sgm25w-profile.ts';

const bytes = text => new TextEncoder().encode(text);
const parse = text => decode(bytes(text));

test('SGM25W software profiles never imply device data, firmware or writes', () => {
  assert.equal(SGM25W_PROFILE_SOURCE.evidenceKind, 'software-file-only');
  for (const key of ['deviceReported', 'firmwareCompatibilityKnown', 'liveRegistration', 'writesEnabled'])
    assert.equal(SGM25W_PROFILE_SOURCE[key], false);
  const p = parse('[PROFILE]\npollrate=1\nDPI_INFO_0_xy=4\n');
  assert.equal(p.polling.raw.integerValue, 1);
  assert.equal(p.polling.hertz, null);
  assert.equal(p.dpiRecords[0].xy.integerValue, 4);
  assert.equal(p.dpiUnit, null);
  assert.equal(p.deviceReported, false);
});

test('SGM25W pinned default member is read only as data', () => {
  const url = new URL(`../${offlineFixturePath('output/reviews/brand-parallel-20260912/pro/sharkoon/static/package-00/expanded/app/DefaultProfile.bin')}`, import.meta.url);
  const source = readFileSync(url);
  assert.equal(createHash('sha256').update(source).digest('hex'), SGM25W_PROFILE_SOURCE.memberSha256);
  const p = decode(source);
  assert.equal(p.declaredModel, 'SKILLER SGM25W');
  assert.equal(p.identityFields.vid1.integerValue, 9354);
  assert.equal(p.identityFields.pid1.integerValue, 64002);
  assert.equal(p.identityFields.pid2.integerValue, 64257);
  assert.equal(p.identityFields.Version.asciiValue, 'www.sharkoon.com');
  assert.equal(p.identityFields.ButtonCount.integerValue, 4658);
  assert.deepEqual(p.dpiRecords.map(row => row.xy.integerValue), [4, 8, 16, 24, 48, 120, 500, 600]);
  assert.deepEqual(p.buttons.slice(0, 9).map(row => row.Fun.integerValue), [1, 2, 3, 4, 5, 47, 63, 47, 29]);
  assert.equal(field(p, 'PROFILE', 'LedMode\\LED_MODE_0_RGB').integerValue, null);
  assert.deepEqual(original(p), Uint8Array.from(source));
});

test('SGM25W pinned bundled profile remains an independent software observation', () => {
  const url = new URL(`../${offlineFixturePath('output/reviews/brand-parallel-20260912/pro/sharkoon/static/package-00/expanded/userappdata/J Gaming Mouse/SKILLER SGM25W/Configs/Profile/DefaultProfile.prof')}`, import.meta.url);
  const source = readFileSync(url);
  assert.equal(createHash('sha256').update(source).digest('hex'), '17cfaf4d145abf9fbf7e3482c001cbee709d2c7446d225635f34a2661e617f05');
  const p = decode(source);
  assert.equal(p.evidenceKind, 'software-file-only');
  assert.deepEqual(original(p), Uint8Array.from(source));
});

test('SGM25W unknown bytes, comments and mixed line endings survive exactly', () => {
  const source = Uint8Array.from([...bytes('\ufeff;note\r\n[PROFILE]\rpollrate=8\nMystery='), 255, 0, 128, ...bytes('\r\n#last')]);
  const p = decode(source);
  assert.equal(p.polling.raw.integerValue, 8);
  assert.equal(field(p, 'PROFILE', 'Mystery').asciiValue, null);
  assert.equal(p.records.reduce((total, row) => total + row.byteLength, 0), source.length);
  assert.deepEqual(original(p), source);
});

test('SGM25W byte offsets address the original file and include line endings', () => {
  const p = parse('[PROFILE]\r\n dpi = 12 \r\n');
  assert.equal(p.records[1].byteOffset, 11);
  assert.equal(p.records[1].valueByteOffset, 17);
  assert.equal(p.records[1].valueByteLength, 4);
  assert.equal(p.records[1].line, 2);
  assert.equal(p.activeDpi.integerValue, 12);
});

test('SGM25W repeated keys remain ambiguous even when values agree', () => {
  for (const tail of ['pollrate=1', 'pollrate=2']) {
    const p = parse(`[PROFILE]\npollrate=1\n${tail}\n`);
    assert.equal(p.polling.raw.status, 'ambiguous');
    assert.equal(p.polling.raw.integerValue, null);
    assert.deepEqual(p.polling.raw.recordIndexes, [1, 2]);
  }
});

test('SGM25W repeated sections do not silently select a precedence rule', () => {
  const p = parse('[PROFILE]\ndpi=1\n[PROFILE]\ndpi=4');
  assert.equal(p.activeDpi.status, 'ambiguous');
});

test('SGM25W other sections cannot overwrite PROFILE observations', () => {
  const p = parse('[PROFILE]\npollrate=1\n[GX43WR-3395]\npollrate=9');
  assert.equal(p.polling.raw.integerValue, 1);
  assert.equal(field(p, 'GX43WR-3395', 'pollrate').integerValue, 9);
});

test('SGM25W section and field names use exact spelling', () => {
  const p = parse('[profile]\npollrate=3\n[PROFILE]\nPollrate=4');
  assert.equal(p.polling.raw.status, 'missing');
});

test('SGM25W malformed or non-ASCII sections terminate known attribution', () => {
  for (const header of ['[PROFILE]extra', '[', '[\u00e9]', '[]']) {
    const p = parse(`[PROFILE]\npollrate=1\n${header}\npollrate=2`);
    assert.equal(p.polling.raw.integerValue, 1);
    assert.equal(p.records[2].kind, 'opaque');
    assert.equal(p.records[3].section, null);
  }
});

test('SGM25W absent values are not populated from defaults', () => {
  const p = parse('[PROFILE]\n');
  assert.equal(p.declaredModel, 'unresolved');
  assert.equal(p.activeDpi.status, 'missing');
  assert.ok(p.dpiRecords.every(row => row.xy.integerValue === null));
  assert.ok(p.buttons.every(row => row.Fun.integerValue === null));
});

test('SGM25W model names are declarations only and duplicate declarations are unresolved', () => {
  assert.equal(parse('[PROFILE]\nProductName=other').declaredModel, 'other');
  assert.equal(parse('[PROFILE]\nProductName=SKILLER SGM25W\nProductName=SKILLER SGM25W').declaredModel, 'unresolved');
});

test('SGM25W variants, expressions and unsafe integers stay uninterpreted', () => {
  for (const value of ['@Variant(\\0\\x43)', '1e3', '0xff', '1.0', '9007199254740992', '1;comment', 'process.exit()'])
    assert.equal(parse(`[PROFILE]\ndpi=${value}`).activeDpi.integerValue, null);
  for (const [value, expected] of [['+12', 12], ['-1', -1], ['0008', 8]])
    assert.equal(parse(`[PROFILE]\ndpi=${value}`).activeDpi.integerValue, expected);
});

test('SGM25W inputs are copied before later caller mutations', () => {
  const input = bytes('[PROFILE]\ndpi=7');
  const p = decode(input);
  input.fill(0);
  p.raw.fill(0);
  assert.equal(field(p, 'PROFILE', 'dpi').integerValue, 7);
  assert.deepEqual(original(p), bytes('[PROFILE]\ndpi=7'));
});

test('SGM25W copied originals cannot corrupt later reads', () => {
  const p = parse('[PROFILE]\ndpi=7');
  original(p).fill(0);
  assert.equal(field(p, 'PROFILE', 'dpi').integerValue, 7);
});

test('SGM25W forged snapshots and malformed lookup keys are rejected', () => {
  const p = parse('[PROFILE]\ndpi=1');
  assert.throws(() => original({ ...p }), /unknown-snapshot/);
  assert.throws(() => field({ ...p }, 'PROFILE', 'dpi'), /unknown-snapshot/);
  assert.throws(() => field(p, null, 'dpi'), /field-key/);
  assert.throws(() => field(p, 'PROFILE', 2), /field-key/);
});

test('SGM25W independent source observations never borrow cached values', () => {
  const a = parse('[PROFILE]\ndpi=1');
  const b = parse('[PROFILE]\ndpi=3');
  assert.equal(field(a, 'PROFILE', 'dpi').integerValue, 1);
  assert.equal(field(b, 'PROFILE', 'dpi').integerValue, 3);
  assert.notDeepEqual(original(a), original(b));
});

test('SGM25W record metadata and field observations are immutable', () => {
  const p = parse('[PROFILE]\ndpi=3');
  assert.throws(() => { p.records[1].key = 'pollrate'; }, TypeError);
  assert.throws(() => { p.activeDpi.recordIndexes.push(5); }, TypeError);
  assert.throws(() => { p.dpiRecords[0].xy = {}; }, TypeError);
});

test('SGM25W binary inputs and parser budgets are bounded', () => {
  for (const input of [null, {}, [], new DataView(new ArrayBuffer(2)), new Uint8Array(), new Uint8Array(1024 * 1024 + 1)])
    assert.throws(() => decode(input), /profile-bytes/);
  assert.throws(() => decode(new Uint8Array(new SharedArrayBuffer(10))), /profile-bytes/);
  assert.throws(() => parse('\n'.repeat(32769)), /record-limit/);
});

test('SGM25W single byte, final unterminated line and empty value remain lossless', () => {
  for (const text of ['x', '\n', '[PROFILE]\ndpi=', '[PROFILE]\nopaque']) {
    const p = parse(text);
    assert.deepEqual(original(p), bytes(text));
  }
});
