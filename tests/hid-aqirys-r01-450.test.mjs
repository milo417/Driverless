import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { aqirys450Definition as definition, aqirys450Candidates as candidates, aqirys450DefaultMatrix as matrix } from '../lib/protocols/aqirys-r01-450-models.ts';
import { buildAqirys450ReadDraft as readDraft, parseAqirys450DpiImage as dpiImage,
  parseAqirys450OptionsImage as optionsImage, patchAqirys450RateDraft as rateDraft,
  patchAqirys450DpiDraft as dpiDraft, parseAqirys450MatrixImage as matrixImage,
  buildAqirys450ButtonRestoreDraft as buttonDraft, parseAqirys450ReadOutcome as outcome,
} from '../lib/protocols/aqirys-r01-450-codec.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/aqirys-r01-450-vectors.json', import.meta.url), 'utf8'));
const bytes = (hex) => Uint8Array.from(Buffer.from(hex, 'hex'));
const hex = (data) => Buffer.from(data).toString('hex');
const dpi = () => bytes(fixture.dpiImageHex);
const options = () => bytes(fixture.optionsImageHex);

for (const [variant, id, max, slots, rates] of [
  ['m32-402a',1776,24000,7,[125,250,500,1000]],
  ['m32-402d',-2147485424,24000,7,[125,250,500,1000]],
  ['m60-402a',1775,26000,8,[125,250,500,1000]],
  ['m60-402d',-2147485423,26000,8,[125,250,500,1000,2000,4000]],
]) {
  test(`[source] ${variant} exact source declaration boundaries`, () => {
    const def = definition(variant);
    assert.equal(def.internalId, id);
    assert.equal(def.vendorId, 12625);
    assert.equal(def.productId, variant.endsWith('402a') ? 16426 : 16429);
    assert.equal(def.usagePage, 65535);
    assert.equal(def.usage, 2);
    assert.equal(def.featureReportByteLength, 65);
    assert.equal(def.maxDpi, max);
    assert.equal(def.declaredSlots, slots);
    assert.deepEqual(def.reportRates, rates);
  });
}

for (const [variant, model] of [['m32-402a','M32'], ['m60-402d','M60']]) {
  test(`[source] ${model} 64-byte literal default matrix`, () => {
    assert.deepEqual(Array.from(matrix(variant)), fixture.matrices[model]);
  });
}

test('[source] shared USB tuples yield two candidates, with no automatic model admission', () => {
  const found = candidates({ vendorId:12625, productId:16426, usagePage:65535, usage:2 });
  assert.deepEqual(found.map((entry) => entry.model), ['M32','M60']);
  assert.notEqual(found[0].internalId, found[1].internalId);
});

test('[source-derived] GET option requests match literal opcode and profile positions', () => {
  assert.equal(hex(readDraft('m32-402a', 'dpi', 2).bytes), fixture.readDpiProfile2Hex);
  assert.equal(hex(readDraft('m60-402d', 'options').bytes), fixture.readOptionsHex);
});

test('[source-derived] matrix and profile reads use 64-byte source buffers', () => {
  const expectedMatrix = new Uint8Array(64);
  expectedMatrix.set([208,3]);
  const expectedProfile = new Uint8Array(64);
  expectedProfile[0] = 133;
  assert.deepEqual(readDraft('m32-402d', 'matrix', 3).bytes, expectedMatrix);
  assert.deepEqual(readDraft('m60-402a', 'profile').bytes, expectedProfile);
});

test('[source-derived] DPI image decodes independent LE vectors at both fixed offsets', () => {
  const parsed = dpiImage(dpi());
  assert.equal(parsed.currentStage, 1);
  assert.equal(parsed.slotCount, 7);
  assert.deepEqual(parsed.xDpi, fixture.xDpi);
  assert.deepEqual(parsed.yDpi, fixture.yDpi);
  assert.equal(parsed.colors[0], 0x28292a);
  assert.equal(parsed.colors[7], 0x3d3e3f);
});

test('[source-derived] DPI patch matches independently packed full expected image', () => {
  const result = dpiDraft('m32-402a', dpi(), { currentStage:2, stages:[{ slot:2, dpi:3200 }] });
  assert.equal(hex(result.bytes), fixture.dpiPatchedHex);
});

test('[source-derived] options decode flags, raw fields, and source rate code', () => {
  const parsed = optionsImage(options());
  assert.equal(parsed.profile, 3);
  assert.equal(parsed.rateHz, 1000);
  assert.equal(parsed.debounceRaw, 4);
  assert.equal(parsed.flagsRaw, 0xa015);
  assert.equal(parsed.unknownFlags, 0xa000);
  assert.equal(parsed.lightOff, true);
  assert.equal(parsed.wheelLightOff, false);
  assert.equal(parsed.smooth, true);
  assert.equal(parsed.powerSaveMode, true);
});

test('[source-derived] 4 kHz patch matches source-derived byte image', () => {
  assert.equal(hex(rateDraft('m60-402d', options(), 4000).bytes), fixture.ratePatchedHex);
});

for (const [variant, field] of [['m32-402a','buttonM32RestoreHex'], ['m60-402d','buttonM60RestoreHex']]) {
  test(`[source-derived] ${variant} restores its own fourth matrix slot`, () => {
    assert.equal(hex(buttonDraft(variant, 2, 3).bytes), fixture[field]);
  });
}

test('[synthetic] all draft kinds are explicitly unfinalized and not transport-ready', () => {
  for (const item of [readDraft('m32-402a','dpi'), rateDraft('m60-402d',options(),125),
    dpiDraft('m32-402a',dpi(),{}), buttonDraft('m32-402a',0,0)]) {
    assert.equal(item.qualification, 'offline-unfinalized');
    assert.equal(item.transportReady, false);
    assert.equal(item.checksumEnum, 0);
    assert.equal(item.checksumPolicy, 'BIT7-native-unresolved');
  }
});

test('[synthetic] rate patch preserves every unknown byte and the input', () => {
  const input = options();
  const before = Uint8Array.from(input);
  const result = rateDraft('m60-402d', input, 2000).bytes;
  for (let index=0; index<64; index++) if (![0,9].includes(index)) assert.equal(result[index], before[index]);
  assert.equal(result[9], 132);
  assert.deepEqual(input, before);
});

test('[synthetic] M32 hidden eighth storage slot and colors survive a DPI patch', () => {
  const before = dpi();
  const after = dpiDraft('m32-402a', before, { stages:[{ slot:0, dpi:1000 }] }).bytes;
  for (let index=0; index<64; index++) if (![0,8,9,24,25].includes(index)) assert.equal(after[index], before[index]);
  assert.deepEqual(before, dpi());
});

test('[synthetic] inactive zero stages are allowed while selected stages remain enabled', () => {
  const after = dpiDraft('m32-402d', dpi(), { stages:[{ slot:2, dpi:0 }] }).bytes;
  assert.equal(dpiImage(after).xDpi[2], 0);
  assert.throws(() => dpiDraft('m32-402d', dpi(), { stages:[{ slot:1, dpi:0 }] }), { code:'disabled-stage' });
});

test('[synthetic] stage-count reduction preserves hidden data and validates selection', () => {
  const after = dpiDraft('m60-402d', dpi(), { slotCount:2 }).bytes;
  assert.equal(after[3], 2);
  assert.deepEqual(after.slice(8), dpi().slice(8));
  assert.throws(() => dpiDraft('m60-402d', dpi(), { slotCount:1 }), { code:'range' });
});

test('[synthetic] unknown rate codes and flag bits remain explicit', () => {
  const input = options();
  input[9] = 127;
  const parsed = optionsImage(input);
  assert.equal(parsed.rateCode, 127);
  assert.equal(parsed.rateHz, undefined);
  assert.equal(parsed.unknownFlags, 0xa000);
  assert.deepEqual(parsed.rawImage, input);
});

test('[synthetic] matrix parser retains unknown tuples without remapping them', () => {
  const input = matrix('m60-402d');
  input.set([250,254,99,64], 28);
  const parsed = matrixImage('m60-402d', input);
  assert.deepEqual(Array.from(parsed.entries[7].tuple), [250,254,99,64]);
  assert.equal(parsed.entries[7].matchesSourceDefault, false);
  assert.equal(parsed.entries[3].matchesSourceDefault, true);
  assert.deepEqual(parsed.rawImage, input);
});

test('[synthetic] returned model data and matrices cannot mutate shared definitions', () => {
  const def = definition('m32-402a');
  def.reportRates.push(8000);
  def.maxDpi = 65535;
  const defaults = matrix('m32-402a');
  defaults[0] = 255;
  assert.equal(definition('m32-402a').reportRates.includes(8000), false);
  assert.equal(definition('m32-402a').maxDpi, 24000);
  assert.equal(matrix('m32-402a')[0], 1);
});

test('[synthetic] outside model, usage, and endpoint declarations stay unmatched', () => {
  assert.throws(() => definition('m92-402a'), RangeError);
  assert.deepEqual(candidates({ vendorId:12625,productId:16426,usagePage:1,usage:2 }), []);
  assert.deepEqual(candidates({ vendorId:12625,productId:16422,usagePage:65535,usage:2 }), []);
});

test('[synthetic] invalid lengths and non-byte-array images fail', () => {
  for (const input of [new Uint8Array(),new Uint8Array(63),new Uint8Array(65),Array(64).fill(0)]) {
    assert.throws(() => dpiImage(input), { code:'length' });
    assert.throws(() => optionsImage(input), { code:'length' });
    assert.throws(() => matrixImage('m32-402a',input), { code:'length' });
  }
});

test('[synthetic] malformed stage headers fail without clamping', () => {
  for (const [current,count] of [[0,0],[0,9],[7,7],[255,7]]) {
    const input = dpi(); input[2]=current; input[3]=count;
    assert.throws(() => dpiImage(input), { code:'stages' });
  }
});

test('[synthetic] editing rejects model-overcapacity slots and out-of-range DPI', () => {
  assert.throws(() => dpiDraft('m32-402a',dpi(),{slotCount:8}), {code:'range'});
  assert.throws(() => dpiDraft('m32-402a',dpi(),{stages:[{slot:7,dpi:800}]}), {code:'range'});
  for (const value of [-1,NaN,Infinity,24050])
    assert.throws(() => dpiDraft('m32-402a',dpi(),{stages:[{slot:0,dpi:value}]}), {code:'range'});
  assert.throws(() => dpiDraft('m32-402a',dpi(),{stages:[{slot:0,dpi:51}]}), {code:'dpi'});
});

test('[synthetic] duplicate patch slots and invalid current stages fail', () => {
  assert.throws(() => dpiDraft('m32-402a',dpi(),{stages:[{slot:0,dpi:400},{slot:0,dpi:800}]}), {code:'duplicate'});
  assert.throws(() => dpiDraft('m32-402a',dpi(),{currentStage:7}), {code:'range'});
});

test('[synthetic] source variants reject unsupported polling enums', () => {
  for (const [variant,rate] of [['m32-402a',2000],['m60-402a',2000],['m60-402d',8000],['m60-402d',333]])
    assert.throws(() => rateDraft(variant,options(),rate), {code:'rate'});
});

test('[synthetic] byte fields and read kinds reject invalid arguments', () => {
  assert.throws(() => readDraft('m32-402a','dpi',256), {code:'range'});
  assert.throws(() => readDraft('m32-402a','unknown'), {code:'kind'});
  assert.throws(() => buttonDraft('m32-402a',-1,0), {code:'range'});
  assert.throws(() => buttonDraft('m32-402a',0,16), {code:'range'});
  assert.throws(() => buttonDraft('m32-402a',0,1.5), {code:'range'});
});

for (const [status,code] of [['missing','missing-response'],['disconnected','disconnected'],['error','read-error'],['invalid','outcome']]) {
  test(`[synthetic] offline ${status} outcome never becomes successful state`, () => {
    assert.throws(() => outcome('m32-402a','dpi',{status}), {code});
  });
}

test('[source-derived] profile parser preserves the raw profile byte without a profile-count claim', () => {
  const image = new Uint8Array(64); image[1]=7;
  assert.equal(outcome('m60-402d','profile',{status:'image',bytes:image}).profileByteRaw, 7);
});

test('[synthetic] successful offline outcomes still require valid payload shapes', () => {
  assert.throws(() => outcome('m32-402a','dpi',{status:'image',bytes:new Uint8Array(2)}), {code:'length'});
  assert.throws(() => outcome('m32-402a','unknown',{status:'image',bytes:dpi()}), {code:'kind'});
  assert.equal(outcome('m32-402a','dpi',{status:'image',bytes:dpi()}).slotCount, 7);
});
