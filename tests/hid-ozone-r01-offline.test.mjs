import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  OZONE_R01_LIMITS, createNeonModeGetSeed, decodeNeonModeReport,
  patchNeonModeReport, createExonModeQuery, createExonModeGetSeed,
  encodeExonModeSet, decodeExonModeResponse, parseOzoneSourceConfig,
} from '../lib/protocols/ozone-r01-offline.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/ozone-r01-source.json', import.meta.url)));
const vectors = fixture.vectors;
const bytes = (hex) => Uint8Array.from(Buffer.from(hex, 'hex'));
const hex = (value) => Buffer.from(value).toString('hex');
const config = (variant) => fixture.configs.find((item) => item.variant === variant);
const text = (variant) => Buffer.from(config(variant).base64, 'base64').toString('utf8');
const source = (variant) => parseOzoneSourceConfig(text(variant));
const anchor = (id) => fixture.anchors.find((item) => item.id === id);

test('source: three exact archived configuration byte hashes', () => {
  const expected = [
    ['neon-base', 1723, 'e2aadb0b19963a2b21341085db4e490408643db9dacf080a517be2d30335613a'],
    ['neon-0814', 1723, '0bde43157110aafa7c7a17ef6b3b05c53f5b48b91bfe9b63d78272fb99bea613'],
    ['exon-1808', 2059, '80d12e654e44a510b8dffa88bf2bff36ea7f215160d7daa63101b385e0f3bbd2'],
  ];
  for (const [variant, length, hash] of expected) {
    const raw = Buffer.from(config(variant).base64, 'base64');
    assert.equal(raw.length, length);
    assert.equal(createHash('sha256').update(raw).digest('hex'), hash);
  }
});

test('source: Neon defaults and non-default DPI choices', () => {
  const cfg = source('neon-base');
  assert.equal(cfg.title, 'Ozone Neon X40');
  assert.equal(cfg.version, '1.0.3');
  assert.equal(cfg.softwareFamilySelector, 7);
  assert.equal(cfg.configuredSensor, 0x3330);
  assert.deepEqual(cfg.dpiDefaults, [400, 800, 1600, 2400, 3200, 7200]);
  assert.equal(cfg.dpiChoices.length, 72);
  assert.deepEqual([cfg.dpiChoices[0], cfg.dpiChoices[22], cfg.dpiChoices.at(-1)], [100, 2300, 7200]);
  assert.equal(cfg.nativeDefaultRateToken, 0x500);
});

test('source: Neon variants retain different configured USB identities', () => {
  const base = source('neon-base');
  const alternate = source('neon-0814');
  assert.deepEqual([base.configuredVendorId, base.configuredProductId], [0x1222, 0x2018]);
  assert.deepEqual([alternate.configuredVendorId, alternate.configuredProductId], [0x258a, 0x1007]);
  assert.equal(base.applicationDirectory, 'BY-COMBO');
  assert.equal(alternate.applicationDirectory, 'BY-COMBO');
});

test('source: only the six recorded Neon configuration lines differ', () => {
  const left = text('neon-base').split(/\r?\n/);
  const right = text('neon-0814').split(/\r?\n/);
  assert.deepEqual(left.flatMap((line, index) => line === right[index] ? [] : [index + 1]), [40, 41, 69, 70, 71, 72]);
  const keys = (variant) => source(variant).keyBindings.slice(4, 8).map((binding) => binding.fields[3]);
  assert.deepEqual(keys('neon-base'), [6, 5, 8, 7]);
  assert.deepEqual(keys('neon-0814'), [8, 7, 6, 5]);
});

test('source: Exon identity and distinct configuration defaults', () => {
  const cfg = source('exon-1808');
  assert.deepEqual([cfg.configuredVendorId, cfg.configuredProductId, cfg.configuredSensor], [0x258a, 0x28, 0x3360]);
  assert.equal(cfg.title, 'Ozone Exon X90');
  assert.equal(cfg.version, '1.0.4');
  assert.equal(cfg.softwareFamilySelector, 2);
  assert.equal(cfg.applicationDirectory, 'BY-COMBO2');
  assert.deepEqual(cfg.psd, [0x49, 0x4d, 0x30, 0x33]);
  assert.deepEqual(cfg.dpiDefaults, [800, 1600, 2400, 3200]);
  assert.equal(cfg.dpiChoices.length, 120);
  assert.deepEqual([cfg.dpiChoices[0], cfg.dpiChoices.at(-1)], [100, 12000]);
  assert.equal(cfg.defaultLevel, 0);
  assert.equal(cfg.sourceMdnum, 9);
});

test('source: Exon K9 third integer retains 0x950 without byte truncation', () => {
  assert.deepEqual(source('exon-1808').keyBindings.find((entry) => entry.key === 'K9_1').fields, [8, 0xad, 0x950, 9]);
});

test('source: shared DLL forwarder and HID thunk fixed bytes', () => {
  const forwarder = anchor('lowerdev/feature-forwarders');
  assert.equal(forwarder.offset, 2288);
  assert.equal(forwarder.va, 0x100014f0);
  assert.equal(forwarder.hex, '8b44240c8b4c24088b542404505152e83e010000c3cccccccccccccccccccccc8b44240c8b4c24088b542404505152e824010000c3');
  assert.ok(anchor('lowerdev/hid-import-thunks').hex.includes('ff2520b00010ff2524b00010'));
  assert.equal(fixture.sources.lowerdev.sha256, 'f565b735a294bcf647efbb82566b8d3257c0539177495406cb2150a7295fe13f');
});

test('source: Exon mode constructors contain opcode 2 and explicit 1/2/3 checks', () => {
  const get = anchor('exon/mode-get');
  const set = anchor('exon/mode-set');
  assert.equal(get.offset, 75104);
  assert.equal(set.offset, 75216);
  assert.ok(get.hex.includes('c644240402'));
  assert.ok(get.hex.includes('3c01740a3c0274063c0374020cff'));
  assert.ok(set.hex.includes('fec0c7442405000000008d4c2404c64424040288442405'));
});

test('source: Neon feature-cap predicate fixed bytes and offset', () => {
  const cap = anchor('neon/mode-feature-length-filter');
  assert.equal(cap.offset, 44944);
  assert.equal(cap.va, 0x40bb90);
  assert.equal(cap.hex, 'a1e87b5f004033c93b4424100f94c18bc1c3');
});

test('synthetic: offline qualification remains false and immutable', () => {
  assert.equal(OZONE_R01_LIMITS.writeBaselineEligible, false);
  assert.equal(OZONE_R01_LIMITS.productionRegistered, false);
  assert.equal(OZONE_R01_LIMITS.hardware, 'unverified');
  assert.equal(OZONE_R01_LIMITS.freshness, 'unproven');
  assert.equal(OZONE_R01_LIMITS.cacheExclusion, 'unproven');
  assert.throws(() => { OZONE_R01_LIMITS.writeBaselineEligible = true; }, TypeError);
});

test('synthetic: unknown config entries and original comments are preserved', () => {
  const input = text('exon-1808') + '\n; unknown source data\n[EXTRA]\nOpaque=alpha,beta\n';
  const cfg = parseOzoneSourceConfig(input);
  assert.equal(cfg.originalText, input);
  assert.deepEqual(cfg.entries.at(-1).value, 'alpha,beta');
  assert.equal(cfg.entries.at(-1).section, 'EXTRA');
  assert.throws(() => { cfg.entries.at(-1).value = 'changed'; }, TypeError);
  assert.throws(() => { cfg.keyBindings[0].fields[0] = 0; }, TypeError);
});

test('synthetic: config BOM and case-insensitive section/key parsing', () => {
  const input = '\ufeff' + text('neon-base').replace('[MS]', '[ms]').replace('VID= 0x1222', 'vid = 4642');
  const cfg = parseOzoneSourceConfig(input);
  assert.equal(cfg.configuredVendorId, 0x1222);
  assert.equal(cfg.originalText, input);
});

test('synthetic: duplicate configuration keys fail closed', () => {
  assert.throws(() => parseOzoneSourceConfig(text('neon-base') + '\n[ms]\nvid=1\n'), /Duplicate/);
});

test('synthetic: missing, malformed, oversized and NUL configuration input', () => {
  for (const value of ['', '[MS]\nVID=1', text('neon-base') + '\ninvalid line', 'x'.repeat(65537), '\0']) {
    assert.throws(() => parseOzoneSourceConfig(value));
  }
  assert.throws(() => parseOzoneSourceConfig(null), TypeError);
});

test('synthetic: numeric config errors never silently coerce or overflow', () => {
  for (const value of ['-1', '1.5', '0x', 'NaN', '65536', '0x10000', '999999999999999999999999']) {
    assert.throws(() => parseOzoneSourceConfig(text('neon-base').replace('VID= 0x1222', `VID=${value}`)));
  }
  assert.throws(() => parseOzoneSourceConfig(text('exon-1808').replace('0x00000950', '0x100000000')), RangeError);
});

test('synthetic: source key tuple arity is checked without assuming byte width', () => {
  for (const tuple of ['1,2,3', '1,2,3,4,5', '1,,3,4']) {
    assert.throws(() => parseOzoneSourceConfig(text('neon-base').replace('K1_1=0x01,0x11,0x00,0x01', `K1_1=${tuple}`)));
  }
});

test('synthetic: Neon GET buffer matches independent nine-byte expectation', () => {
  assert.equal(hex(createNeonModeGetSeed()), vectors.neonGetSeed);
});

test('synthetic: Neon report field interpretation matches fixed specimen', () => {
  const value = decodeNeonModeReport(bytes(vectors.neonSnapshot));
  assert.equal(value.modeIndex, 1);
  assert.equal(value.rawMode, 2);
  assert.deepEqual(value.rateCodes, [1, 2, 3]);
  assert.deepEqual(value.nativePollingTokens, [0x125, 0x250, 0x500]);
  assert.deepEqual(value.opaqueTail, [0x7d, 0x80, 0xa5, 0xff]);
});

test('synthetic: non-default Neon update matches independent golden bytes', () => {
  const specimen = bytes(vectors.neonSnapshot);
  const { modeIndex, nativePollingTokens, expectedHex } = vectors.neonUpdate;
  assert.equal(hex(patchNeonModeReport(specimen, modeIndex, nativePollingTokens)), expectedHex);
  assert.equal(hex(specimen), vectors.neonSnapshot);
});

test('synthetic: all four native rate tokens and mode boundaries', () => {
  const expected = [[0x125, 1], [0x250, 2], [0x500, 3], [0x1000, 4]];
  for (const [token, code] of expected) {
    assert.deepEqual(Array.from(patchNeonModeReport(bytes(vectors.neonSnapshot), 2, [token, token, token])), [8, 3, code, code, code, 0x7d, 0x80, 0xa5, 0xff]);
  }
});

test('synthetic: unknown Neon rate bytes remain available without invented enums', () => {
  const raw = bytes('080200ff047d80a5ff');
  const value = decodeNeonModeReport(raw);
  assert.deepEqual(value.rateCodes, [0, 255, 4]);
  assert.deepEqual(value.nativePollingTokens, [null, null, 0x1000]);
  assert.equal(hex(value.copyReport()), hex(raw));
});

test('synthetic: unknown Neon mode is preserved as unqualified data', () => {
  for (const mode of [0, 4, 255]) {
    const raw = bytes(vectors.neonSnapshot);
    raw[1] = mode;
    const value = decodeNeonModeReport(raw);
    assert.equal(value.rawMode, mode);
    assert.equal(value.modeIndex, null);
    assert.equal(value.writeBaselineEligible, false);
  }
});

test('synthetic: builders reject invalid mode enums', () => {
  for (const value of [-1, 3, 255, 0.5, NaN, Infinity, '1', null]) {
    assert.throws(() => encodeExonModeSet(value), RangeError);
    assert.throws(() => patchNeonModeReport(bytes(vectors.neonSnapshot), value, [0x125, 0x250, 0x500]), RangeError);
  }
});

test('synthetic: Neon rejects invalid, sparse and wrongly-sized rate input', () => {
  for (const values of [[], [0x125], [0x125, 0x250, 0x500, 0x1000], [125, 250, 500], [0, 0x250, 0x500], [NaN, 0x250, 0x500], new Array(3), null]) {
    assert.throws(() => patchNeonModeReport(bytes(vectors.neonSnapshot), 1, values), RangeError);
  }
});

test('synthetic: Neon truncation, excess length and report ID guards', () => {
  for (let length = 0; length < 9; length++) {
    const raw = bytes(vectors.neonSnapshot).subarray(0, length);
    assert.throws(() => decodeNeonModeReport(raw), RangeError);
    assert.throws(() => patchNeonModeReport(raw, 0, [0x125, 0x250, 0x500]), RangeError);
  }
  assert.throws(() => decodeNeonModeReport(new Uint8Array(10)), RangeError);
  assert.throws(() => decodeNeonModeReport(bytes('07020102037d80a5ff')), RangeError);
});

test('synthetic: binary inputs require byte arrays', () => {
  for (const raw of [null, [], new ArrayBuffer(9), new Uint16Array(9), '080000000000000000']) {
    assert.throws(() => decodeNeonModeReport(raw), TypeError);
    assert.throws(() => decodeExonModeResponse(raw), TypeError);
  }
});

test('synthetic: Neon snapshots cannot be changed by caller buffers or copies', () => {
  const storage = Buffer.from('cc' + vectors.neonSnapshot + 'dd', 'hex');
  const input = storage.subarray(1, 10);
  const value = decodeNeonModeReport(input);
  input.fill(0);
  value.copyReport().fill(0xff);
  assert.equal(hex(value.copyReport()), vectors.neonSnapshot);
  assert.equal(value.modeIndex, 1);
  assert.throws(() => { value.opaqueTail[0] = 0; }, TypeError);
});

test('synthetic: Exon query and separate GET seed are distinct fixed frames', () => {
  assert.equal(hex(createExonModeQuery()), vectors.exonModeQuery);
  assert.equal(hex(createExonModeGetSeed()), vectors.exonGetSeed);
});

test('synthetic: Exon mode SET golden vectors cover all three mode values', () => {
  for (const item of vectors.exonModeSets) assert.equal(hex(encodeExonModeSet(item.modeIndex)), item.hex);
});

test('synthetic: Exon mode response retains opaque tail', () => {
  const value = decodeExonModeResponse(bytes(vectors.exonModeResponse));
  assert.equal(value.observedCommand, 2);
  assert.equal(value.rawMode, 3);
  assert.equal(value.modeIndex, 2);
  assert.equal(value.nativeModeResult, 3);
  assert.deepEqual(value.opaqueTail, [0xa5, 0x5a, 0xc3]);
});

test('synthetic: unknown Exon command never becomes a correlated readback claim', () => {
  const value = decodeExonModeResponse(bytes(vectors.exonUnknownCommandResponse));
  assert.equal(value.observedCommand, 0x99);
  assert.equal(value.commandCorrelation, 'unproven');
  assert.equal(value.evidence, 'caller-supplied-offline-bytes');
  assert.equal(value.writeBaselineEligible, false);
  assert.equal(hex(value.copyReport()), vectors.exonUnknownCommandResponse);
});

test('synthetic: Exon invalid mode preserves raw value and native error sentinel', () => {
  for (const rawMode of [0, 4, 255]) {
    const raw = bytes(vectors.exonInvalidModeResponse);
    raw[2] = rawMode;
    const value = decodeExonModeResponse(raw);
    assert.equal(value.rawMode, rawMode);
    assert.equal(value.modeIndex, null);
    assert.equal(value.nativeModeResult, 255);
  }
});

test('synthetic: Exon snapshots are immune to input and returned-copy mutation', () => {
  const input = bytes(vectors.exonModeResponse);
  const value = decodeExonModeResponse(input);
  input.fill(0);
  value.copyReport().fill(0);
  assert.equal(hex(value.copyReport()), vectors.exonModeResponse);
  assert.throws(() => { value.opaqueTail[0] = 0; }, TypeError);
});

test('synthetic: Exon truncation and cross-family shape checks', () => {
  for (let length = 0; length < 6; length++) assert.throws(() => decodeExonModeResponse(bytes(vectors.exonModeResponse).subarray(0, length)), RangeError);
  assert.throws(() => decodeExonModeResponse(new Uint8Array(7)), RangeError);
  assert.throws(() => decodeExonModeResponse(bytes('060203a55ac3')), RangeError);
  assert.throws(() => decodeExonModeResponse(createNeonModeGetSeed()), RangeError);
  assert.throws(() => decodeNeonModeReport(createExonModeQuery()), RangeError);
});

test('synthetic: frame factories never share mutable output buffers', () => {
  for (const [factory, expected] of [[createNeonModeGetSeed, vectors.neonGetSeed], [createExonModeQuery, vectors.exonModeQuery], [createExonModeGetSeed, vectors.exonGetSeed], [() => encodeExonModeSet(2), '050203000000']]) {
    factory().fill(255);
    assert.equal(hex(factory()), expected);
  }
});
