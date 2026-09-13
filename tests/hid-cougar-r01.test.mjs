import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { COUGAR_R01_STATUS, CougarUixFormatError, parseCougarUixRecord, parseCougarUixInstaller } from '../lib/protocols/cougar-r01-uix-parser.ts';
import { decodeCougarRps, encodeCougarRps, replaceCougarRpsByte } from '../lib/protocols/cougar-r01-rps-codec.ts';

const fixture = readFileSync(new URL('./fixtures/cougar-r01-airblader-record.bin', import.meta.url));
const evidence = JSON.parse(readFileSync(new URL('./fixtures/cougar-r01-evidence.json', import.meta.url), 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function record(name, path, version, size, payload) {
  return Buffer.concat([Buffer.from([name, path, version, size, ''].join('\0'), 'utf16le'), payload]);
}

function syntheticInstaller(records) {
  const header = Buffer.alloc(256);
  header.writeUInt16LE(0x5a4d, 0);
  header.writeUInt32LE(64, 60);
  header.writeUInt32LE(0x4550, 64);
  header.writeUInt16LE(1, 70);
  header.writeUInt16LE(2, 84);
  header.writeUInt16LE(0x10b, 88);
  header.writeUInt32LE(126, 106);
  header.writeUInt32LE(130, 110);
  const count = Buffer.alloc(4);
  count.writeUInt32LE(records.length);
  return Buffer.concat([header, count, ...records]);
}

test('source-copied record has independent provenance and expected fields', () => {
  assert.equal(sha(fixture), evidence.record.sha256);
  const parsed = parseCougarUixRecord(fixture);
  assert.equal(parsed.name, '0x0404.ini');
  assert.equal(parsed.archivePath, 'Disk1\\0x0404.ini');
  assert.equal(parsed.version, '0.0.0.0');
  assert.equal(parsed.sizeText, '10668');
  assert.equal(parsed.dataOffset, 84);
  assert.equal(parsed.endOffset, 10752);
  assert.equal(sha(parsed.data), evidence.record.payloadSha256);
  assert.equal(parsed.data[0], 0xff);
  assert.equal(parsed.data[1], 0xfe);
});

test('parser copies payload and respects nonzero byteOffset', () => {
  const input = Buffer.concat([Buffer.alloc(3), fixture, Buffer.alloc(2)]);
  const parsed = parseCougarUixRecord(input.subarray(3, input.length - 2));
  parsed.data.fill(0);
  assert.deepEqual(input.subarray(3, 3 + fixture.length), fixture);
});

test('truncated record header, text, and payload fail closed', () => {
  for (const length of [0, 1, 20, 81, 83, 84, fixture.length - 1]) {
    assert.throws(() => parseCougarUixRecord(fixture.subarray(0, length)), CougarUixFormatError);
  }
  for (const offset of [-1, 0.5, NaN, Infinity]) assert.throws(() => parseCougarUixRecord(fixture, offset));
});

test('size syntax and overflowing claims are rejected', () => {
  for (const size of ['-1', '+1', '1.0', '0x01', '1e2', '', '9007199254740993', '134217729']) {
    assert.throws(() => parseCougarUixRecord(record('a', 'Disk1\\a', '', size, Buffer.alloc(0))));
  }
});

test('path traversal, absolute paths, and name mismatches are rejected', () => {
  for (const path of ['../a', 'Disk1\\..\\a', '/a', 'C:\\a', 'Disk1\\b', 'Disk1//a']) {
    assert.throws(() => parseCougarUixRecord(record('a', path, '', '0', Buffer.alloc(0))));
  }
});

test('unknown record data and version remain opaque', () => {
  const data = Buffer.from([0, 255, 127, 3]);
  const parsed = parseCougarUixRecord(record('future.dat', 'Disk1\\future.dat', 'future', '0004', data));
  assert.equal(parsed.version, 'future');
  assert.equal(parsed.sizeText, '0004');
  assert.deepEqual(Buffer.from(parsed.data), data);
});

test('malformed and excessive UTF-16 are rejected', () => {
  const malformed = Buffer.from(fixture);
  malformed.writeUInt16LE(0xd800, 0);
  assert.throws(() => parseCougarUixRecord(malformed), /UTF-16/);
  assert.throws(() => parseCougarUixRecord(Buffer.alloc(2054, 65)), /limit/);
});

test('synthetic PE envelope preserves a real source record', () => {
  const parsed = parseCougarUixInstaller(syntheticInstaller([fixture]));
  assert.equal(parsed.overlayOffset, 256);
  assert.equal(parsed.records.length, 1);
  assert.equal(parsed.records[0].dataOffset, 344);
  assert.equal(sha(parsed.records[0].data), evidence.record.payloadSha256);
});

test('invalid PE signatures, counts, section bounds and trailing data fail', () => {
  const mutations = [
    b => b.writeUInt16LE(0, 0), b => b.writeUInt32LE(1, 60),
    b => b.writeUInt16LE(0, 70), b => b.writeUInt16LE(97, 70),
    b => b.writeUInt16LE(1, 88), b => b.writeUInt32LE(129, 110),
    b => b.writeUInt32LE(0xffffffff, 106), b => b.writeUInt32LE(0, 256),
    b => b.writeUInt32LE(129, 256),
  ];
  for (const mutate of mutations) {
    const input = syntheticInstaller([fixture]);
    mutate(input);
    assert.throws(() => parseCougarUixInstaller(input), CougarUixFormatError);
  }
  assert.throws(() => parseCougarUixInstaller(Buffer.concat([syntheticInstaller([fixture]), Buffer.from([0])])), /trailing/);
  assert.throws(() => parseCougarUixInstaller(syntheticInstaller([fixture, fixture])), /Duplicate/);
});

test('native RPS mapping matches independent x86 source immediates', () => {
  const code = Buffer.from(evidence.rps.codeHex, 'hex');
  assert.equal(code.subarray(30, 32).toString('hex'), '33f6');
  const raw = [0];
  for (const offset of [34, 41, 48]) {
    assert.equal(code[offset], 0xbe);
    raw.push(code.readUInt32LE(offset + 1));
  }
  for (let index = 0; index < raw.length; index++) {
    assert.equal(encodeCougarRps(0x80 + index), raw[index]);
    assert.deepEqual(decodeCougarRps(raw[index]), { kind: 'known', raw: raw[index], nativeEnum: 0x80 + index });
  }
});

test('unknown RPS values remain unknown; malformed enum and byte inputs fail', () => {
  assert.deepEqual(decodeCougarRps(255), { kind: 'unknown', raw: 255, nativeEnum: null });
  for (const value of [-1, 256, NaN, Infinity, 1.5]) assert.throws(() => decodeCougarRps(value), RangeError);
  for (const value of [0, 0x7f, 0x84, 255, NaN, 128.5]) assert.throws(() => encodeCougarRps(value), RangeError);
});

test('caller-selected byte patch preserves every unrelated byte and input', () => {
  const input = Uint8Array.from([0xaa, 0xff, 0xcc, 0xdd]);
  assert.deepEqual(replaceCougarRpsByte(input, 1, 0x82), Uint8Array.from([0xaa, 0x90, 0xcc, 0xdd]));
  assert.deepEqual(input, Uint8Array.from([0xaa, 0xff, 0xcc, 0xdd]));
  for (const offset of [-1, 4, NaN, 0.5]) assert.throws(() => replaceCougarRpsByte(input, offset, 0x80));
  const buffer = Buffer.from(input);
  const patched = replaceCougarRpsByte(buffer, 1, 0x83);
  assert.deepEqual(Buffer.from(patched), Buffer.from([0xaa, 0xb0, 0xcc, 0xdd]));
  assert.deepEqual(buffer, Buffer.from(input));
});

test('static helpers do not claim a registered or hardware-validated transport', () => {
  assert.deepEqual(COUGAR_R01_STATUS, { registered: false, hardwareValidated: false, transportImplemented: false, evidence: 'static-source-only' });
  assert.equal(Object.isFrozen(COUGAR_R01_STATUS), true);
});
