import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import * as codec from '../protocols/arbiterstudio-r01-codec.ts';
import { AKITSU_MODELS, declaredAkitsuCandidate } from '../protocols/arbiterstudio-r01-models.ts';
import { SMALL, LAYOUT, reply, dpiReply, buttonBaseline, expectedPacket } from './helpers/arbiterstudio-r01-fixtures.mjs';

const root = new URL('../../', import.meta.url);
const read = path => fs.readFileSync(new URL(path, root));
const json = path => JSON.parse(read(path));
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const directory = 'output/reviews/brand-parallel-20260912/pro/arbiterstudio-r01/';
// Raw vendor archives are local research inputs, not repository fixtures.
// Keep all committed packet-vector tests active in a clean checkout.
const hasDocuments = ['SOURCE_EVIDENCE.json','UI_EVIDENCE.json'].every(name => fs.existsSync(new URL(directory + name, root)));
const evidence = hasDocuments ? json(directory + 'SOURCE_EVIDENCE.json') : null;
const ui = hasDocuments ? json(directory + 'UI_EVIDENCE.json') : null;
const hasArchives = hasDocuments && [evidence.manifest.path,...evidence.sources.map(source=>source.path),...ui.sources.map(source=>source.path)].every(path=>fs.existsSync(new URL(path,root)));
const sourceTest = (name, fn) => test(name, {skip:hasArchives ? false : 'Optional local vendor source archive is unavailable; committed protocol vectors still run'}, fn);
const vectors = json('research/tests/fixtures/arbiterstudio-r01-vectors.json');

sourceTest('source: frozen manifest matches assigned SHA', () => {
  assert.equal(sha(read(evidence.manifest.path)), '59ff7e4a8382fbf2bf13dda260251362211f8c53ff5f275d83faad8d421fe964');
});

sourceTest('source: three permitted originals match frozen size and hash', () => {
  for (const source of evidence.sources) {
    const bytes = read(source.path);
    assert.equal(bytes.length, source.bytes);
    assert.equal(sha(bytes), source.sha256);
  }
});

for (const [name, document] of [['ordinary', evidence], ['UI', ui]]) {
  sourceTest(`source: ${name} evidence has exact byte and UTF16 spans`, () => {
    assert.ok(document.fragments.length > 20);
    const cache = new Map(document.sources.map(source => [source.path, read(source.path)]));
    for (const f of document.fragments) {
      const bytes = cache.get(f.source);
      assert.equal(sha(bytes), f.sourceSha256);
      assert.equal(bytes.subarray(f.byteStart, f.byteEnd).toString('utf8'), f.text, f.id);
      assert.equal(bytes.toString('utf8').slice(f.utf16Start, f.utf16End), f.text, f.id);
    }
  });
}

for (const model of ['TD006', 'Akitsu_M_3950']) {
  sourceTest(`source: ${model} has only its declared identities and limits`, () => {
    const source = evidence.records.find(record => record.UIFolder === model);
    const built = AKITSU_MODELS[model];
    assert.equal(built.vid, parseInt(source.VIDWired, 16));
    assert.equal(built.wiredPid, parseInt(source.PIDWired, 16));
    assert.equal(built.wirelessPid, parseInt(source.PIDWireless, 16));
    assert.equal(built.dpiMax, Number(source.DPIMax));
    assert.equal(built.maxStages, Number(source.DPIMaxStageNum));
    assert.deepEqual(built.lod, source.LOD.split(';').map(Number));
    assert.equal(built.independentXY, false);
    assert.equal(source.DPIXYEnable, '0');
    assert.equal(built.tracking20k, source._20KFPS === '1');
    assert.equal(built.physicalButtons.length, source.ExtraBtnKeyBinding === '1' ? 7 : 5);
    assert.equal(declaredAkitsuCandidate(built.vid, built.wiredPid).hardwareValidated, false);
  });
}

sourceTest('source: 64-byte report zero and source ambiguity are retained', () => {
  const fragment = name => evidence.fragments.find(f => f.id === name).text;
  assert.match(fragment('setReport'), /sendFeatureReport\(0,t\)/);
  assert.match(fragment('getReport'), /receiveFeatureReport\(0\)/);
  assert.match(fragment('retrySetGet'), /r\[1-n.hidIndex\]==2/);
  assert.match(ui.fragments.find(f => f.id === 'ui.smallProtocolOverride').text, /c>=90/);
  assert.equal(codec.AKITSU_FEATURE_REPORT_ID, 0);
});

function runVector(vector) {
  const context = { ...SMALL, ...vector.context };
  switch (vector.operation) {
    case 'scalarRead': return codec.encodeAkitsuScalarRead(context, vector.field);
    case 'scalarWrite': return codec.encodeAkitsuScalarWrite(context, vector.field, vector.value);
    case 'dpiRead': return codec.encodeAkitsuDpiRead(context);
    case 'activeRead': return codec.encodeAkitsuActiveStageRead(context);
    case 'activeWrite': return codec.encodeAkitsuActiveStageWrite(context, vector.stage, vector.count);
    case 'colorsRead': return codec.encodeAkitsuDpiColorsRead(context);
    case 'profileRead': return codec.encodeAkitsuProfileRead();
    case 'identityRead': return codec.encodeAkitsuIdentityRead();
    case 'buttonRead': return codec.encodeAkitsuButtonRead(context, vector.button);
    case 'buttonWrite': return codec.encodeAkitsuButtonWrite(context, vector.button, vector.action, buttonBaseline(context.model));
    default: throw Error('Unknown fixture operation');
  }
}

sourceTest('source: committed vectors reference the frozen transport source', () => {
  assert.equal(vectors.mainSourceSha256, evidence.sources[0].sha256);
});

for (const vector of vectors.vectors) {
  test(`source: golden ${vector.name}`, () => {
    assert.equal(vectors.mainSourceSha256, '8165b52f3092e2e11f4b5f0cfba32416a5735d24eb38f04b70efbbd31228ad2d');
    assert.deepEqual(runVector(vector), expectedPacket(vector.prefix), vector.source);
  });
}

test('source: DPI reply uses count plus big-endian XY slots', () => {
  const raw = dpiReply();
  const decoded = codec.decodeAkitsuDpiReply(SMALL, raw, LAYOUT);
  assert.equal(decoded.count, 5);
  assert.deepEqual(decoded.stages, [400, 800, 1600, 3200, 6400].map(value => ({ x: value, y: value })));
  assert.deepEqual([...decoded.sixSlotImage.slice(20)], [48, 12, 48, 12]);
  assert.equal(decoded.raw[63], 173);
});

test('source: DPI edit has independently derived 1250/1250 bytes', () => {
  const template = codec.makeAkitsuDpiWriteTemplate(SMALL, dpiReply(), LAYOUT);
  const patched = codec.patchAkitsuDpiWriteTemplate(SMALL, template.bytes, 2, 1250);
  assert.deepEqual([...patched.slice(0, 32)], [0,0,2,26,1,1,1,5,1,144,1,144,4,226,4,226,6,64,6,64,12,128,12,128,25,0,25,0,48,12,48,12]);
  assert.equal(template.sourceReply[63], 173);
  assert.equal(template.unmappedReplyFields, 'retained-in-sourceReply-only');
});

test('source: scalar response aliases and units use independent offsets', () => {
  assert.equal(codec.decodeAkitsuScalarReply(SMALL, 'pollingHz', reply([[8, 16]]), LAYOUT).value, 1000);
  assert.equal(codec.decodeAkitsuScalarReply(SMALL, 'sleepMinutes', reply([[8, 7], [9, 8]]), LAYOUT).value, 30);
  const legacy = { ...SMALL, protocol: 'legacy' };
  assert.equal(codec.decodeAkitsuScalarReply(legacy, 'sleepMinutes', reply([[7, 0], [8, 60]]), LAYOUT).value, 1);
});

test('source: identity words are BE and remain declaration-only', () => {
  const parsed = codec.decodeAkitsuIdentityReply(reply([[9,55],[10,62],[11,0],[12,103]]), LAYOUT);
  assert.equal(parsed.vid, 0x373e);
  assert.equal(parsed.pid, 0x0067);
  assert.equal(parsed.candidate.model, 'Akitsu_M_3950');
  assert.equal(parsed.deviceAdmission, false);
});

test('source: color slots use UI RGB offsets without lighting admission', () => {
  const raw = reply([[8,11],[9,22],[10,33],[23,44],[24,55],[25,66]]);
  const parsed = codec.decodeAkitsuDpiColorsReply(SMALL, raw, LAYOUT);
  assert.deepEqual([...parsed.colors[0]], [11,22,33]);
  assert.deepEqual([...parsed.colors[5]], [44,55,66]);
  assert.equal(parsed.hardwareLightingSupport, 'unproven');
});
