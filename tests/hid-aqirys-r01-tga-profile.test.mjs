import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AQIRYS_TGA_PROFILE_BYTES, decodeAqirysTgaProfileContainer as decode,
  encodeAqirysTgaProfileContainer as encode,
  buildAqirysTgaNativeProfileExport as nativeExport,
} from '../lib/protocols/aqirys-r01-tga-profile.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/aqirys-r01-tga-profile-vectors.json', import.meta.url), 'utf8'));
const fromHex = (hex) => Uint8Array.from(Buffer.from(hex, 'hex'));
const decoded = () => fromHex(fixture.decodedHex);
const encoded = () => fromHex(fixture.encodedHex);

for (const family of ['tga-original-wireless','tga-alpha']) {
  test(`[source-derived] ${family} decodes the independent 830-byte vector`, () => {
    const result = decode(family, encoded());
    assert.equal(AQIRYS_TGA_PROFILE_BYTES, 830);
    assert.deepEqual(result.decodedImage, decoded());
    assert.equal(result.sourceExecutableSha256, fixture.sourceSha256ByFamily[family]);
  });
  test(`[source-derived] ${family} encodes every byte against arithmetic-derived expected data`, () => {
    assert.deepEqual(encode(family, decoded()), encoded());
    assert.equal(Buffer.from(encoded().slice(0,4)).toString('hex'), '2866f2be');
  });
  test(`[source-derived] ${family} native export clears only the observed upper flag bits`, () => {
    const input = decoded();
    input[11] = 0xdb;
    const expected = encoded();
    expected[11] = 0xc6;
    const result = nativeExport(family, input);
    assert.deepEqual(result, expected);
    assert.equal(input[11], 0xdb);
  });
}

test('[source-derived] native rotate pair covers 00, 01, 02, 03, 80, and FF edges', () => {
  const input = decoded();
  input.set([0,1,2,3,128,255], 100);
  const result = encode('tga-alpha', input);
  assert.deepEqual(Array.from(result.slice(100,106)), [0,64,128,192,32,255]);
});

test('[synthetic] lossless container encoding retains unknown flags and body bytes', () => {
  const input = decoded();
  input[11] = 0xdb;
  const expected = encoded();
  expected[11] = 0xf6;
  assert.deepEqual(encode('tga-alpha', input), expected);
  assert.equal(input[11], 0xdb);
});

test('[synthetic] an unknown body mutation is preserved with no guessed checksum', () => {
  const input = encoded();
  input[829] = 255;
  const result = decode('tga-original-wireless', input);
  assert.equal(result.decodedImage[829], 255);
  assert.deepEqual(encode('tga-original-wireless', result.decodedImage), input);
});

test('[synthetic] shared marker never claims an authenticated model identity', () => {
  const original = decode('tga-original-wireless', encoded());
  const alpha = decode('tga-alpha', encoded());
  assert.equal(original.qualification, 'offline-container');
  assert.equal(alpha.modelIdentityVerified, false);
  assert.equal(original.modelIdentityVerified, false);
  assert.notEqual(original.sourceExecutableSha256, alpha.sourceExecutableSha256);
  assert.equal(original.family, 'tga-original-wireless');
  assert.equal(alpha.family, 'tga-alpha');
});

test('[synthetic] decoded and encoded results never alias caller bytes', () => {
  const input = encoded();
  const result = decode('tga-alpha', input);
  result.encodedImage[0] = 0;
  result.decodedImage[0] = 0;
  assert.equal(input[0], 0x28);
  const plain = decoded();
  encode('tga-alpha', plain)[0] = 0;
  assert.equal(plain[0], 0xa0);
});

test('[synthetic] truncation, extra bytes, and unsupported types fail', () => {
  for (const input of [new Uint8Array(),new Uint8Array(829),new Uint8Array(831),Array(830).fill(0)]) {
    assert.throws(() => decode('tga-alpha', input), {code:'length'});
    assert.throws(() => encode('tga-alpha', input), {code:'length'});
    assert.throws(() => nativeExport('tga-alpha', input), {code:'length'});
  }
});

test('[synthetic] each marker byte is validated before exposing a profile', () => {
  for (let index=0; index<4; index++) {
    const disk = encoded(); disk[index] ^= 1;
    const plain = decoded(); plain[index] ^= 1;
    assert.throws(() => decode('tga-alpha', disk), {code:'magic'});
    assert.throws(() => encode('tga-alpha', plain), {code:'magic'});
    assert.throws(() => nativeExport('tga-alpha', plain), {code:'magic'});
  }
});

test('[synthetic] wired and unrelated families have no inferred container admission', () => {
  for (const family of ['tga-wired','m32','unknown','toString']) {
    assert.throws(() => decode(family, encoded()), {code:'family'});
    assert.throws(() => encode(family, decoded()), {code:'family'});
    assert.throws(() => nativeExport(family, decoded()), {code:'family'});
  }
});
