import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { loadEgSyncImage } from './helpers/elecom-r01-load-ts.mjs';

const api = await loadEgSyncImage();
const source = JSON.parse(await readFile(new URL('./fixtures/elecom-r01-eg-sync-source.json', import.meta.url), 'utf8'));
const { parseEgToolSyncImage: parse, serializeEgToolSyncImage: serialize, parseEgToolSyncObservation: observe } = api;
const hasCode = code => error => error instanceof api.EgSyncImageError && error.code === code;
const vector = (length = 292) => {
  const bytes = Uint8Array.from({ length }, (_, i) => (i * 29 + 7) & 255);
  bytes.set([0xa7, 0xfe, 0xd2]);
  return bytes;
};

for (const method of source.methods) {
  test(`source: ${method.module} CIL anchors and independently derived image boundaries`, () => {
    const code = Buffer.from(method.codeHex, 'hex');
    assert.equal(createHash('sha256').update(code).digest('hex'), method.codeSha256);
    assert.equal(code.length, 238);
    for (const offset of [0x01, 0x09, 0x15]) {
      assert.equal(code[offset], 0x6f);
      assert.equal(code.readUInt32LE(offset + 1), 0x0a0003c6);
    }
    assert.equal(code[0x06], 0x26);
    assert.equal(code[0x20], 0x17);
    assert.deepEqual([...code.subarray(0x72, 0x77)], [0x20, 0x8e, 0, 0, 0]);
    assert.equal(code[0x6a], 0x18);
    assert.equal(code[0xea], 0x18);
    assert.equal(method.derivation.minimumImageBytes, 3 + 2 * 142);
    const bytes = vector();
    const image = parse(method.module, bytes);
    assert.equal(image.module, method.module);
    assert.deepEqual(image.header, { unknown0: 0xa7, currentProfileIndexRaw: 0xfe, stealthRaw: 0xd2 });
    assert.deepEqual(image.profiles.map(p => p.length), [142, 142]);
    assert.deepEqual(image.profiles[0], bytes.slice(3, 145));
    assert.deepEqual(image.profiles[1], bytes.slice(145, 287));
    assert.deepEqual(image.trailing, bytes.slice(287));
  });
}

test('synthetic: reject unsupported families, retail leads, keyboard and prototype names', () => {
  for (const moduleName of ['Mouse Assistant', 'VM500', 'KG828U', 'constructor', '__proto__', '', null, 1]) {
    assert.throws(() => parse(moduleName, vector()), hasCode('unsupported-module'));
  }
});

test('synthetic: every truncated prefix is rejected', () => {
  const bytes = vector();
  for (let length = 0; length < 287; length++) {
    assert.throws(() => parse('MG638', bytes.slice(0, length)), hasCode('invalid-length'));
  }
});

test('synthetic: accept the complete prefix without a trailing section', () => {
  const image = parse('MG638', vector(287));
  assert.equal(image.trailing.length, 0);
  assert.equal(image.profiles[1].length, 142);
});

test('synthetic: reject non-byte inputs', () => {
  for (const input of [null, undefined, [], new ArrayBuffer(287), new Uint16Array(287), 'bytes']) {
    assert.throws(() => parse('MG638', input), hasCode('invalid-input'));
  }
});

test('synthetic: enforce the documented local allocation cap', () => {
  assert.equal(parse('MG638', vector(65536)).trailing.length, 65536 - 287);
  assert.throws(() => parse('MG638', vector(65537)), hasCode('invalid-length'));
});

test('synthetic: do not alias Buffer input or profile slices', () => {
  const input = Buffer.from(vector());
  const before = Uint8Array.from(input);
  const image = parse('MG638', input);
  input.fill(0);
  assert.deepEqual(image.profiles[0], before.slice(3, 145));
  image.profiles[0].fill(9);
  assert.deepEqual(image.profiles[1], before.slice(145, 287));
  assert.deepEqual(image.trailing, before.slice(287));
});

test('synthetic: honor a Uint8Array subview byte offset', () => {
  const input = new Uint8Array(310);
  input.set(vector(), 11);
  assert.deepEqual(parse('MG638', input.subarray(11, 303)).profiles[1], vector().slice(145, 287));
});

test('synthetic: preserve every raw index and stealth value without enum guesses', () => {
  for (let raw = 0; raw < 256; raw++) {
    const input = vector(287);
    input[1] = raw;
    input[2] = 255 - raw;
    const image = parse('MG638', input);
    assert.equal(image.header.currentProfileIndexRaw, raw);
    assert.equal(image.header.stealthRaw, 255 - raw);
    assert.deepEqual(serialize(image), input);
  }
});

test('synthetic: serializer obeys literal offsets without invoking the parser', () => {
  const first = new Uint8Array(142).fill(0x21);
  const second = new Uint8Array(142).fill(0x43);
  const image = { module: 'MG638A', header: { unknown0: 7, currentProfileIndexRaw: 255, stealthRaw: 9 }, profiles: [first, second], trailing: Uint8Array.of(0xab, 0xcd) };
  const actual = serialize(image);
  assert.equal(actual.length, 289);
  assert.deepEqual([...actual.slice(0, 4)], [7, 255, 9, 0x21]);
  assert.equal(actual[144], 0x21);
  assert.equal(actual[145], 0x43);
  assert.equal(actual[286], 0x43);
  assert.deepEqual([...actual.slice(287)], [0xab, 0xcd]);
  actual[3] = 0;
  assert.equal(first[0], 0x21);
});

test('synthetic: reject invalid serialized structure and opaque body lengths', () => {
  const image = parse('MG638', vector());
  for (const value of [null, {}, { ...image, header: null }, { ...image, profiles: [] }, { ...image, profiles: [image.profiles[0]] }, { ...image, trailing: [] }]) {
    assert.throws(() => serialize(value), e => e instanceof api.EgSyncImageError);
  }
  for (const length of [0, 131, 141, 143]) {
    assert.throws(() => serialize({ ...image, profiles: [new Uint8Array(length), image.profiles[1]] }), hasCode('invalid-length'));
  }
  assert.throws(() => serialize({ ...image, trailing: new Uint8Array(65537) }), hasCode('invalid-length'));
});

test('synthetic: reject out-of-range, non-integral and non-numeric header fields', () => {
  const image = parse('MG638', vector());
  for (const key of ['unknown0', 'currentProfileIndexRaw', 'stealthRaw']) {
    for (const value of [-1, 256, 0.5, NaN, Infinity, '1', null]) {
      assert.throws(() => serialize({ ...image, header: { ...image.header, [key]: value } }), hasCode('invalid-field'));
    }
  }
});

test('synthetic: caller-reported error refuses even an attached image', () => {
  const cause = new Error('capture failed');
  assert.throws(() => observe('MG638', { status: 'error', error: cause, image: vector() }), e => hasCode('capture-error')(e) && e.cause === cause);
});

test('synthetic: disconnect cannot fall back to a previous successful image', () => {
  observe('MG638', { status: 'ok', image: vector() });
  assert.throws(() => observe('MG638', { status: 'disconnected', image: vector() }), hasCode('disconnected'));
});

test('synthetic: reject missing or unknown observation status', () => {
  for (const observation of [null, {}, { status: 'success', image: vector() }]) {
    assert.throws(() => observe('MG638', observation), hasCode('invalid-input'));
  }
  assert.throws(() => observe('MG638', { status: 'ok', image: new Uint8Array(10) }), hasCode('invalid-length'));
});

test('synthetic: detached images fail without partial state', () => {
  const bytes = vector();
  structuredClone(bytes, { transfer: [bytes.buffer] });
  assert.throws(() => parse('MG638', bytes), hasCode('invalid-length'));
});
