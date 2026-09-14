import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  abkoR01EncodeRead, abkoR01EncodeWrite, abkoR01EncodeConfigImport,
  abkoR01ConfigReadPlan, abkoR01DecodeReadResponse, abkoR01EncodeDpiRecord,
  abkoR01DecodeDpiRecord, abkoR01EncodeButtonRecord, abkoR01PatchConfig,
  abkoR01ParseConfig, abkoR01CopyBytes, abkoR01PacketChecksum,
} from '../lib/protocols/abko-r01-codec.ts';
import {
  abkoR01ParseProfile, abkoR01SerializeProfile, abkoR01CreateRawProfile,
  abkoR01ParseProfileConfig,
} from '../lib/protocols/abko-r01-profile.ts';

const vectors = JSON.parse(fs.readFileSync(new URL('./fixtures/abko-r01-vectors.json', import.meta.url), 'utf8'));
const bytes = values => Uint8Array.from(values);
const throwsCode = (fn, code) => assert.throws(fn, error => error.code === code);

function image() {
  const data = new Uint8Array(256).fill(0xa5);
  for (const [address, value] of [[0,1],[2,8],[4,0],[10,0],[76,1],[78,128],[80,3],[82,1],[169,4],[171,1],[173,6],[175,0],[177,0],[185,1]]) {
    data[address] = value;
    data[address + 1] = (85 - value + 256) % 256;
  }
  for (let stage = 0; stage < 8; stage++) {
    data.set([15,15,0,55], 12 + stage * 4);
    data.set([255,0,0,86], 44 + stage * 4);
  }
  for (let index = 0; index < 6; index++) data.set([0,0,0,85], 96 + index * 4);
  return data;
}

for (const vector of vectors.readPackets) test(`source read vector ${vector.address}/${vector.length}`, () => {
  assert.deepEqual(Array.from(abkoR01EncodeRead(vector.address, vector.length)), vector.bytes);
});
for (const vector of vectors.writePackets) test(`source write vector: ${vector.name}`, () => {
  assert.deepEqual(Array.from(abkoR01EncodeWrite(vector.address, bytes(vector.data))), vector.bytes);
});
for (const vector of vectors.dpiRecords) test(`source DPI vector ${vector.dpi}`, () => {
  assert.deepEqual(Array.from(abkoR01EncodeDpiRecord(vector.dpi)), vector.bytes);
  assert.equal(abkoR01DecodeDpiRecord(bytes(vector.bytes)).canonicalDpi, vector.dpi);
});
for (const [hz, code, checksum] of vectors.rates) test(`source report-rate pair ${hz}`, () => {
  const actual = abkoR01PatchConfig(image(), { reportRate: hz });
  assert.deepEqual(Array.from(actual.slice(0, 2)), [code, checksum]);
  assert.equal(abkoR01ParseConfig(actual).settings.reportRate.hz, hz);
});
for (const [action, expected] of Object.entries(vectors.buttons)) test(`source button action ${action}`, () => {
  assert.deepEqual(Array.from(abkoR01EncodeButtonRecord(action)), expected);
});

test('packet checksum uses 0x4d for the first fifteen bytes', () => {
  assert.equal(abkoR01PacketChecksum(new Uint8Array(15)), 77);
  assert.equal(abkoR01PacketChecksum(new Uint8Array(15).fill(255)), 92);
  throwsCode(() => abkoR01PacketChecksum(new Uint8Array(16)), 'length');
});
for (const [address, length] of [[-1,1],[256,1],[255,2],[0,0],[0,11],[1.5,2],[0,NaN]]) test(`read bounds ${address}/${length}`, () => {
  throwsCode(() => abkoR01EncodeRead(address, length), 'range');
});
test('write length and address limits never wrap', () => {
  throwsCode(() => abkoR01EncodeWrite(0, new Uint8Array(0)), 'range');
  throwsCode(() => abkoR01EncodeWrite(0, new Uint8Array(11)), 'range');
  throwsCode(() => abkoR01EncodeWrite(250, new Uint8Array(7)), 'range');
  assert.equal(abkoR01EncodeWrite(246, new Uint8Array(10)).length, 16);
});
test('source import and read plans cover exactly 256 bytes in 26 pages', () => {
  const raw = image(), before = raw.slice();
  const imports = abkoR01EncodeConfigImport(raw), plan = abkoR01ConfigReadPlan();
  assert.equal(imports.length, 26);
  assert.equal(plan.length, 26);
  assert.deepEqual(Array.from(plan[25].packet), vectors.readPackets[2].bytes);
  const coverage = new Array(256).fill(0);
  for (let i = 0; i < plan.length; i++) {
    const { address, length } = plan[i];
    assert.equal(address, i * 10);
    assert.equal(length, i === 25 ? 6 : 10);
    assert.deepEqual(imports[i].slice(5, 5 + length), raw.slice(address, address + length));
    for (let n = address; n < address + length; n++) coverage[n]++;
  }
  assert.ok(coverage.every(n => n === 1));
  assert.deepEqual(raw, before);
  throwsCode(() => abkoR01EncodeConfigImport(new Uint8Array(255)), 'length');
});
test('read response copies a DataView window and preserves unverified trailing bytes', () => {
  const backing = new Uint8Array(24).fill(0xff);
  backing.set(vectors.readResponse, 3);
  const result = abkoR01DecodeReadResponse(new DataView(backing.buffer, 3, 16), 12, 4);
  assert.deepEqual(Array.from(result.data), [15,15,0,55]);
  assert.deepEqual(Array.from(result.trailing), [170,187,204,221,238,255,17]);
  assert.equal(result.checksumVerified, false);
  backing.fill(0);
  assert.equal(result.raw[0], 8);
});
for (const [offset, value, code] of [[0,7,'command'],[1,2,'device-status'],[3,13,'address'],[4,5,'count']]) test(`response rejects ${code}`, () => {
  const raw = bytes(vectors.readResponse);
  raw[offset] = value;
  throwsCode(() => abkoR01DecodeReadResponse(raw, 12, 4), code);
});
test('response rejects truncation and an embedded report-ID prefix', () => {
  throwsCode(() => abkoR01DecodeReadResponse(new Uint8Array(15), 12, 4), 'length');
  throwsCode(() => abkoR01DecodeReadResponse(new Uint8Array(17), 12, 4), 'length');
});
test('Buffer slices and typed subarrays cannot alias returned images', () => {
  const buffer = Buffer.from([10,20,30,40]);
  const copy = abkoR01CopyBytes(buffer.subarray(1,3));
  buffer.fill(0);
  assert.deepEqual(Array.from(copy), [20,30]);
  throwsCode(() => abkoR01CopyBytes([1,2]), 'type');
});
test('DPI source exporter and source store disagree on the literal 800-DPI record', () => {
  const result = abkoR01DecodeDpiRecord(bytes([15,15,0,55]));
  assert.equal(result.sourceStoreDpi, 800);
  assert.equal(result.sourceExporterDpi, 192800);
});
for (const value of [0,50,399,401,10050,20050,26100,32000,NaN,Infinity,800.5]) test(`DPI setter rejects lossy or unsupported ${value}`, () => {
  assert.throws(() => abkoR01EncodeDpiRecord(value));
});
test('bad checksum and asymmetric DPI bytes remain unclaimed', () => {
  const corrupt = abkoR01DecodeDpiRecord(bytes([15,15,0,54]));
  assert.equal(corrupt.checksumValid, false);
  assert.equal(corrupt.canonicalDpi, null);
  const asymmetric = abkoR01DecodeDpiRecord(bytes([15,16,0,54]));
  assert.equal(asymmetric.checksumValid, true);
  assert.equal(asymmetric.canonicalDpi, null);
});
test('noncanonical 20100-DPI record remains raw without throwing', () => {
  const vector = vectors.noncanonicalDpi;
  const result = abkoR01DecodeDpiRecord(bytes(vector.bytes));
  assert.equal(result.checksumValid, true);
  assert.equal(result.sourceStoreDpi, vector.sourceStoreDpi);
  assert.equal(result.sourceExporterDpi, 5140100);
  assert.equal(result.canonicalDpi, null);
  assert.deepEqual(Array.from(result.raw), vector.bytes);
});
test('noncanonical DPI at the lower scale transition remains unclaimed', () => {
  const raw = bytes([200,200,0,197]);
  const result = abkoR01DecodeDpiRecord(raw);
  assert.equal(result.checksumValid, true);
  assert.equal(result.sourceStoreDpi, 10050);
  assert.equal(result.sourceExporterDpi, 2570050);
  assert.equal(result.canonicalDpi, null);
  assert.deepEqual(result.raw, raw);
});
test('canonical reads retain their 50-DPI floor independently of the write floor', () => {
  assert.equal(abkoR01DecodeDpiRecord(bytes([0,0,0,85])).canonicalDpi, 50);
  throwsCode(() => abkoR01EncodeDpiRecord(50), 'range');
});
test('DPI writes still reject noncanonical 20100 without changing the image', () => {
  throwsCode(() => abkoR01EncodeDpiRecord(20100), 'quantization');
  const raw = image(), before = raw.slice();
  throwsCode(() => abkoR01PatchConfig(raw, { dpi: [{ stage: 0, value: 20100 }] }), 'quantization');
  assert.deepEqual(raw, before);
});
test('a noncanonical DPI record does not interrupt the rest of a profile', () => {
  const raw = image();
  raw.set(vectors.noncanonicalDpi.bytes, 12);
  const document = { rawData: Array.from(raw), unknown: { keep: true } };
  const { profile, config } = abkoR01ParseProfileConfig(JSON.stringify(document));
  assert.deepEqual(profile.image, raw);
  assert.deepEqual(profile.envelope, document);
  assert.deepEqual(config.raw, raw);
  assert.equal(config.dpi[0].checksumValid, true);
  assert.equal(config.dpi[0].canonicalDpi, null);
  assert.equal(config.dpi[0].sourceStoreDpi, 20100);
  assert.equal(config.dpi[0].sourceExporterDpi, 5140100);
  assert.deepEqual(Array.from(config.dpi[0].raw), vectors.noncanonicalDpi.bytes);
  assert.ok(config.dpi.slice(1).every(record => record.canonicalDpi === 800));
  assert.equal(config.settings.reportRate.hz, 1000);
  assert.equal(config.settings.sleep.seconds, 60);
  assert.deepEqual(config.issues, [{ address: 12, code: 'noncanonical-dpi' }]);
  assert.deepEqual(JSON.parse(abkoR01SerializeProfile(profile)), document);
});
test('config parse preserves every byte and exposes checksums and units', () => {
  const raw = image(), parsed = abkoR01ParseConfig(raw);
  assert.deepEqual(parsed.raw, raw);
  assert.equal(parsed.settings.reportRate.hz, 1000);
  assert.equal(parsed.settings.sleep.seconds, 60);
  assert.equal(parsed.dpi.length, 8);
  assert.equal(parsed.buttons.length, 6);
  assert.deepEqual(parsed.issues, []);
  assert.equal(parsed.hardwareVerified, false);
  assert.deepEqual(Array.from(parsed.lightingRaw), new Array(9).fill(0xa5));
  raw.fill(0);
  assert.equal(parsed.raw[255], 0xa5);
});
test('unknown enum and button records do not become default values', () => {
  const raw = image();
  raw.set([7,78], 0);
  raw.set([250,1,2,88], 96);
  const parsed = abkoR01ParseConfig(raw);
  assert.equal(parsed.settings.reportRate.hz, null);
  assert.equal(parsed.buttons[0].type, 250);
  assert.equal(parsed.buttons[0].basicAction, null);
  assert.ok(parsed.issues.some(i => i.address === 0 && i.code === 'unknown-enum'));
  assert.ok(parsed.issues.some(i => i.address === 96 && i.code === 'unknown-button-type'));
  assert.deepEqual(parsed.raw, raw);
});
test('config parser rejects wrong sizes', () => {
  for (const size of [0,255,257]) throwsCode(() => abkoR01ParseConfig(new Uint8Array(size)), 'length');
});
test('ordinary edits preserve unrelated bytes and the input image', () => {
  const raw = image(), before = raw.slice();
  const edited = abkoR01PatchConfig(raw, { sleepSeconds: 300, buttons: [{ button: 'forward', action: 'back' }], dpi: [{ stage: 7, color: [255,0,0] }] });
  assert.deepEqual(Array.from(edited.slice(173,175)), [30,55]);
  assert.deepEqual(Array.from(edited.slice(112,116)), [1,8,0,76]);
  assert.deepEqual(Array.from(edited.slice(72,76)), [255,0,0,86]);
  for (let i = 0; i < 256; i++) if (!(i >= 173 && i < 175) && !(i >= 112 && i < 116) && !(i >= 72 && i < 76)) assert.equal(edited[i], before[i]);
  assert.deepEqual(raw, before);
});
test('physical back and forward indices follow the writer, not the reversed exporter labels', () => {
  const edited = abkoR01PatchConfig(image(), { buttons: [{ button: 'back', action: 'left' }, { button: 'forward', action: 'right' }] });
  assert.deepEqual(Array.from(edited.slice(108,112)), [1,1,0,83]);
  assert.deepEqual(Array.from(edited.slice(112,116)), [1,2,0,82]);
  const parsed = abkoR01ParseConfig(edited);
  assert.equal(parsed.buttons[3].button, 'back');
  assert.equal(parsed.buttons[4].button, 'forward');
});
test('stage count and current stage must be changed coherently', () => {
  const edited = abkoR01PatchConfig(image(), { stageCount: 3, currentStage: 2 });
  assert.deepEqual(Array.from(edited.slice(2,6)), [3,82,2,83]);
  throwsCode(() => abkoR01PatchConfig(edited, { stageCount: 2 }), 'stage-state');
  throwsCode(() => abkoR01PatchConfig(new Uint8Array(256), { currentStage: 0 }), 'stage-state');
});
test('source brightness mapping includes the nonlinear midpoint and endpoints', () => {
  for (const [level, expected] of [[1,16],[5,128],[9,230],[10,255]]) {
    const edited = abkoR01PatchConfig(image(), { dpiLightBrightness: level });
    assert.deepEqual(Array.from(edited.slice(78,80)), [expected, (85 - expected + 256) % 256]);
  }
});
test('sleep uses exact 10-second units and keeps zero meaningful', () => {
  for (const [seconds, value, checksum] of [[0,0,85],[2550,255,86]]) {
    const edited = abkoR01PatchConfig(image(), { sleepSeconds: seconds });
    assert.deepEqual(Array.from(edited.slice(173,175)), [value,checksum]);
  }
  throwsCode(() => abkoR01PatchConfig(image(), { sleepSeconds: 61 }), 'quantization');
});
for (const patch of [
  { reportRate: 333 }, { reportRate: '1000' }, { stageCount: 0 }, { currentStage: 8 },
  { lod: 2 }, { sensorMode: 2 }, { motionSync: 1 }, { angle: -1 }, { ripple: 256 },
  { dpiLightMode: 0 }, { dpiLightState: 2 }, { dpiLightBrightness: 0 }, { dpiLightSpeed: 6 },
  { sleepSeconds: 2551 }, { dpi: [{stage:0}] }, { dpi: [{stage:8,value:800}] },
  { dpi: [{stage:0,color:[0,0]}] }, { dpi: [{stage:0,color:[256,0,0]}] },
  { dpi: [{stage:0,value:800},{stage:0,value:1200}] },
  { buttons: [{button:'unknown',action:'left'}] }, { buttons: [{button:'left',action:'macro'}] },
  { buttons: [{button:'left',action:'left'},{button:'left',action:'right'}] }, { arbitrary: 1 },
]) test(`reject invalid patch ${JSON.stringify(patch)}`, () => {
  const raw = image(), before = raw.slice();
  assert.throws(() => abkoR01PatchConfig(raw, patch));
  assert.deepEqual(raw, before);
});

test('vendor rawData profile preserves unknown metadata without trusting the summary', () => {
  const document = { version:'source-build-not-firmware', timestamp:1, rawData:Array.from(image()), config:{performance:{reportRate:'1 Hz'}}, unknown:{keep:[1,2,3]} };
  const profile = abkoR01ParseProfile(JSON.stringify(document));
  assert.deepEqual(JSON.parse(abkoR01SerializeProfile(profile)), document);
  assert.equal(abkoR01ParseProfileConfig(JSON.stringify(document)).config.settings.reportRate.hz, 1000);
});
test('legacy data field and matching dual fields remain lossless', () => {
  const values = Array.from(image());
  for (const document of [{data:values},{data:values,rawData:values}]) {
    assert.deepEqual(JSON.parse(abkoR01SerializeProfile(abkoR01ParseProfile(JSON.stringify(document)))), document);
  }
});
test('conflicting dual image fields are rejected', () => {
  const rawData = Array.from(image()), data = rawData.slice();
  data[0] = 9;
  throwsCode(() => abkoR01ParseProfile(JSON.stringify({rawData,data})), 'profile-conflict');
});
for (const text of ['{','null','[]','{}','{"rawData":null}',JSON.stringify({rawData:new Array(255).fill(0)}),JSON.stringify({rawData:new Array(256).fill(-1)}),JSON.stringify({rawData:new Array(256).fill(256)}),JSON.stringify({rawData:new Array(256).fill(0.5)}),JSON.stringify({rawData:new Array(256).fill('1')})]) test(`reject malformed profile ${text.slice(0,35)}`, () => {
  assert.throws(() => abkoR01ParseProfile(text));
});
test('oversized profile is rejected before parsing', () => {
  throwsCode(() => abkoR01ParseProfile(' '.repeat(1048577)), 'profile-size');
});
test('edited image cannot be exported with a stale vendor summary', () => {
  const profile = abkoR01ParseProfile(JSON.stringify({rawData:Array.from(image()),config:{dpi:'old'}}));
  profile.image[0] = 8;
  throwsCode(() => abkoR01SerializeProfile(profile), 'profile-stale-summary');
});
test('fresh raw export uses caller metadata without inventing firmware or clock evidence', () => {
  const text = abkoR01CreateRawProfile(image(), 'offline-r01', 123);
  const document = JSON.parse(text);
  assert.equal(document.timestamp, 123);
  assert.equal(document.version, 'offline-r01');
  assert.equal(Object.hasOwn(document, 'config'), false);
  assert.deepEqual(abkoR01ParseProfile(text).image, image());
  throwsCode(() => abkoR01CreateRawProfile(image(), 'x', -1), 'profile-metadata');
});
