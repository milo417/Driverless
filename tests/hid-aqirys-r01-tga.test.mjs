import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseAqirysTgaDefaults as parse, patchAqirysTgaDpiDefaults as patch } from '../lib/protocols/aqirys-r01-tga-config.ts';

const load = (family) => Uint8Array.from(readFileSync(new URL(`./fixtures/aqirys-r01-${family}.ini`, import.meta.url)));
const replace = (bytes, from, to) => Uint8Array.from(Buffer.from(Buffer.from(bytes).toString('latin1').replace(from, to), 'latin1'));
const sourceCases = [
  ['tga-wired', 'a47b54c351d06fe96b0e4042d1bed20f3fc4e203dc27e0a21aba075544ad6a46', 0x2ea8, [0x2203], 7, [400,800,1200,2400,3200,6400,16000], 9],
  ['tga-original-wireless', '2c50f925cbb1f22e9d3f4e5964bba3cbb8c37c6d16070f9db74dde7a0929e7ab', 0x25a7, [0xfa7b,0xfa7c], 6, [400,800,1600,2400,3200,6400], 10],
  ['tga-alpha', '8f9293d5f31f9db365c5e9881530c23781d13619a9c05a46def468dcab57de0c', 0x25a7, [0xfa7b,0xfa7c], 6, [400,800,1600,2400,3200,6400], 10],
];

for (const [family, sha, vid, pids, count, dpis, keyCount] of sourceCases) {
  test(`[source] ${family} fixture SHA matches original bytes`, () => {
    assert.equal(createHash('sha256').update(load(family)).digest('hex'), sha);
  });
  test(`[source] ${family} literal defaults and identity`, () => {
    const bytes = load(family);
    const parsed = parse(family, bytes);
    assert.equal(parsed.vendorId, vid);
    assert.deepEqual(parsed.productIds, pids);
    assert.equal(parsed.stageCount, count);
    assert.deepEqual(parsed.dpiDefaults, dpis);
    assert.equal(parsed.keyDefaults.length, keyCount);
    assert.deepEqual(parsed.keyDefaults[0].tuple, [1, 17, 0, 1]);
    assert.deepEqual(parsed.dpiColors[0], [255, 0, 0]);
    assert.deepEqual(parsed.rawImage, bytes);
    assert.equal(parsed.qualification, 'offline-vendor-template');
  });
}

test('[source] original and Alpha retain different MID and executable identity', () => {
  const original = parse('tga-original-wireless', load('tga-original-wireless'));
  const alpha = parse('tga-alpha', load('tga-alpha'));
  assert.equal(original.cid, 15);
  assert.equal(alpha.cid, 15);
  assert.equal(original.mid, 1);
  assert.equal(alpha.mid, 2);
  assert.notEqual(original.sourceExecutableSha256, alpha.sourceExecutableSha256);
});

test('[source] DR stays an opaque token without an inferred Hz conversion', () => {
  const wired = parse('tga-wired', load('tga-wired'));
  const alpha = parse('tga-alpha', load('tga-alpha'));
  assert.equal(wired.reportRateToken, '0x500');
  assert.equal(wired.reportRateRaw, 1280);
  assert.equal(alpha.reportRateToken, '0x1000');
  assert.equal(alpha.reportRateRaw, 4096);
  assert.equal(wired.defaultLevelRaw, 2);
  assert.equal(alpha.defaultLevelRaw, 1);
});

test('[source-derived] range triples support both resolution bands', () => {
  const input = load('tga-original-wireless');
  const output = patch('tga-original-wireless', input, [50,500,10000,10100,19000,800]);
  const expected = replace(input, 'DPI=400,800,1600,2400,3200,6400', 'DPI=50,500,10000,10100,19000,800');
  assert.deepEqual(output, expected);
});

test('[source-derived] wired edits use only the explicit default-value set', () => {
  const input = load('tga-wired');
  assert.deepEqual(patch('tga-wired', input, [16000,6400,3200,2400,1200,800,400]),
    replace(input, 'DPI=400,800,1200,2400,3200,6400,16000', 'DPI=16000,6400,3200,2400,1200,800,400'));
});

test('[synthetic] unknown bytes, fields, comments, and CRLF survive an edit', () => {
  const original = load('tga-alpha');
  const input = Uint8Array.from(Buffer.concat([original, Buffer.from('\r\n[EXTRA]\r\nOpaque=', 'latin1'), Buffer.from([0x81,0x82,0xfe,0xff]), Buffer.from('\r\n; untouched\r\n')]));
  const expected = replace(input, 'DPI=400,800,1600,2400,3200,6400', 'DPI=800,800,1600,2400,3200,6400');
  assert.deepEqual(patch('tga-alpha', input, [800,800,1600,2400,3200,6400]), expected);
  assert.deepEqual(input.slice(0, original.length), original);
});

test('[synthetic] parsed image does not alias caller bytes', () => {
  const input = load('tga-wired');
  const value = input[0];
  parse('tga-wired', input).rawImage[0] = 0;
  assert.equal(input[0], value);
});

test('[synthetic] unknown duplicate keys are retained without choosing semantics', () => {
  const input = Uint8Array.from(Buffer.concat([load('tga-wired'), Buffer.from('\r\n[OTHER]\r\nX=1\r\nX=2\r\n')]));
  assert.deepEqual(parse('tga-wired', input).rawImage, input);
});

test('[synthetic] family substitution and MID spoof mismatch fail', () => {
  assert.throws(() => parse('tga-alpha', load('tga-original-wireless')), { code: 'family-mismatch' });
  assert.throws(() => parse('tga-alpha', replace(load('tga-alpha'), 'MID=0x02', 'MID=0x01')), { code: 'family-mismatch' });
  assert.throws(() => parse('other', load('tga-wired')), { code: 'family' });
});

test('[synthetic] ambiguous identity key is rejected', () => {
  const input = Uint8Array.from(Buffer.concat([load('tga-alpha'), Buffer.from('\r\n[OPT]\r\nVID=0x25A7\r\n')]));
  assert.throws(() => parse('tga-alpha', input), { code: 'field' });
});

test('[synthetic] empty, oversized, and UTF-16-like inputs are rejected', () => {
  for (const input of [new Uint8Array(), new Uint8Array(65537)])
    assert.throws(() => parse('tga-wired', input), { code: 'length' });
  assert.throws(() => parse('tga-wired', Uint8Array.of(0xff,0xfe,0,0)), { code: 'encoding' });
});

test('[synthetic] malformed numeric DPI tokens are rejected', () => {
  for (const token of ['-1', 'NaN', '1e3', '0xGG', '65536']) {
    const bytes = replace(load('tga-alpha'), 'DPI=400,800', `DPI=${token},800`);
    assert.throws(() => parse('tga-alpha', bytes), { code: 'number' });
  }
});

test('[synthetic] DPI cardinality, color cardinality, and tuple lengths are checked', () => {
  assert.throws(() => parse('tga-alpha', replace(load('tga-alpha'), 'DM=6', 'DM=5')), { code: 'stages' });
  assert.throws(() => parse('tga-alpha', replace(load('tga-alpha'), 'DC=255,0,0,', 'DC=255,0,')), { code: 'colors' });
  assert.throws(() => parse('tga-alpha', replace(load('tga-alpha'), 'K1_1=0x01,0x11,0x00,0x01', 'K1_1=1,2,3')), { code: 'key' });
});

test('[synthetic] source range gap, invalid step, and guessed wired limits fail', () => {
  for (const value of [10050,10150,19050,0,NaN,Infinity])
    assert.throws(() => patch('tga-alpha', load('tga-alpha'), [value,800,1600,2400,3200,6400]), { code: 'dpi' });
  assert.throws(() => patch('tga-wired', load('tga-wired'), [17000,800,1200,2400,3200,6400,16000]), { code: 'dpi' });
  assert.throws(() => patch('tga-alpha', load('tga-alpha'), [400]), { code: 'stages' });
});

test('[synthetic] missing and malformed source range fields fail safely', () => {
  assert.throws(() => parse('tga-alpha', replace(load('tga-alpha'), 'DPIRANGE=50,10000,50,10100,19000,100', 'DPIRANGE=50,10000')), { code: 'range' });
  assert.throws(() => parse('tga-alpha', replace(load('tga-alpha'), 'DPIRANGE=50,10000,50,10100,19000,100', 'DPIRANGE=50,10000,0')), { code: 'range' });
  assert.throws(() => parse('tga-alpha', replace(load('tga-alpha'), 'VID=0x25A7', ';VID=0x25A7')), { code: 'field' });
});
