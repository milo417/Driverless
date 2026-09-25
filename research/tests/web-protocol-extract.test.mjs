import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extract, scanJavaScript, resolveReviewedEvidence, sha256 } from '../../scripts/research/web-protocol-extract.mjs';

test('AST scanner ignores HID-looking comments and strings and never executes source', () => {
  const source = Buffer.from('globalThis.__shouldNeverRun = true; /* dev.sendReport(9,x) */ const text="dev.sendFeatureReport(7,x)"; async function send(){ await dev.sendReport(4, bytes); }');
  const scan = scanJavaScript(source);
  assert.equal(globalThis.__shouldNeverRun, undefined);
  assert.equal(scan.status, 'parsed');
  assert.equal(scan.transportCalls.length, 1);
  assert.equal(scan.transportCalls[0].reportIdLiteral, 4);
  assert.equal(scan.transportCalls[0].enclosingFunction, 'send');
  assert.equal(scan.transportCalls[0].evidenceLevel, 'syntax-only-call-target-unresolved');
});

test('byte spans are exact with multibyte characters and supplementary Unicode', () => {
  const source = Buffer.from('const name="鼠标😀"; dev.sendReport(4, payload);');
  const call = scanJavaScript(source).transportCalls[0];
  assert.equal(source.subarray(call.byteOffset, call.byteOffset + call.byteLength).toString(), 'dev.sendReport(4, payload)');
  assert.equal(call.segmentSha256, sha256(Buffer.from('dev.sendReport(4, payload)')));
});

test('dynamic report IDs are never guessed, literal bracket method syntax is indexed', () => {
  const calls = scanJavaScript(Buffer.from('dev["sendFeatureReport"](profile.reportId, bytes); dev.sendReport(0xB3, bytes); dev[sendReport](9, bytes);')).transportCalls;
  assert.equal(calls.length, 2);
  assert.equal(calls[0].reportIdLiteral, null);
  assert.equal(calls[1].reportIdLiteral, 179);
});

test('independent VID/PID objects are never combined into a device identity', () => {
  const scan = scanJavaScript(Buffer.from('const a={vendorId:42}; const b={productId:16}; const c={vendorId:0x1234,productId:4,usagePage:0xff00,usage:1};'));
  assert.deepEqual(scan.deviceFilters.map(({ vendorId, productId }) => [vendorId, productId]), [[42, null], [null, 16], [4660, 4]]);
  assert.equal(scan.deviceFilters[2].usagePage, 65280);
  assert.equal(scan.deviceFilters[2].evidenceLevel, 'literal-object-not-device-compatibility');
});

test('helper-defined class methods remain candidates, including no-op macro stubs', () => {
  const scan = scanJavaScript(Buffer.from('class Driver { constructor(){ define(this,"SetMacro",async()=>undefined); } setDpi(value){ return encode(value); } }'));
  assert.deepEqual(scan.operationCandidates.map((c) => c.name), ['SetMacro', 'setDpi']);
  assert.ok(scan.operationCandidates.every((c) => c.evidenceLevel === 'name-only-candidate'));
});

test('parse errors and non-UTF8 bytes are explicit failures rather than missing evidence', () => {
  assert.equal(scanJavaScript(Buffer.from('function {')).status, 'parse-failed');
  assert.match(scanJavaScript(Buffer.from([0xff, 0xfe, 0x20])).error, /UTF-8/);
});

test('reviewed anchors reject ambiguity, stale SHA and out-of-range spans', () => {
  const bytes = Buffer.from('same same');
  assert.throws(() => resolveReviewedEvidence(bytes, { path: 'x', anchor: 'same', byteLength: 4 }), /exactly once/);
  assert.throws(() => resolveReviewedEvidence(bytes, { path: 'x', anchor: 'same', byteOffset: 0, byteLength: 4 }), /source SHA/);
  assert.throws(() => resolveReviewedEvidence(bytes, { path: 'x', anchor: 'same', sha256: '0'.repeat(64), byteLength: 4 }), /SHA mismatch/);
  assert.throws(() => resolveReviewedEvidence(bytes, { path: 'x', anchor: 'same', sha256: sha256(bytes), byteOffset: 5, byteLength: 20 }), /Invalid reviewed/);
  assert.equal(resolveReviewedEvidence(bytes, { path: 'x', anchor: 'same', sha256: sha256(bytes), byteOffset: 5, byteLength: 4 }).byteOffset, 5);
});

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-protocol-extract-'));
  const webRoot = path.join(dir, 'web'), outputRoot = path.join(dir, 'out');
  fs.mkdirSync(webRoot);
  const files = [
    { path: 'driver.js', kind: 'web-script', brandId: 'mouse', bytes: Buffer.from('function setDpi(n){ return dev.sendReport(4, n); }') },
    { path: 'driver.wasm', kind: 'web-wasm', brandId: 'binary', bytes: Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]) },
    { path: 'manifest-data.json', kind: 'device-manifest', brandId: 'binary', bytes: Buffer.from('{"vendorId": 1}') },
  ];
  const artifacts = files.map(({ bytes, ...f }) => { fs.writeFileSync(path.join(webRoot, f.path), bytes); return { ...f, status: 'downloaded', sha256: sha256(bytes), bytes: bytes.length, url: `https://vendor.invalid/${f.path}` }; });
  fs.writeFileSync(path.join(webRoot, 'manifest.json'), JSON.stringify({ brands: [{ brandId: 'mouse', brand: 'Mouse', webUrls: [] }, { brandId: 'binary', brand: 'Binary', webUrls: [] }, { brandId: 'empty', brand: 'Empty', webUrls: [] }], artifacts }));
  const recipesPath = path.join(dir, 'recipes.json');
  fs.writeFileSync(recipesPath, JSON.stringify({ evidence: { call: { path: 'driver.js', anchor: 'dev.sendReport(4, n)', byteLength: 20 } }, facts: [{ id: 'source-only', brands: ['mouse'], operation: 'dpi.write', evidence: ['call'] }], routes: {} }));
  return { dir, webRoot, outputRoot, recipesPath };
}

test('extraction covers every route, hashes WASM/config, and keeps source facts disabled', () => {
  const f = fixture();
  try {
    const result = extract(f);
    assert.equal(result.routes, 3); assert.equal(result.assets, 3); assert.equal(result.wasm, 1); assert.equal(result.config, 1);
    const coverage = JSON.parse(fs.readFileSync(path.join(f.outputRoot, 'coverage.json')));
    assert.equal(coverage.routes.find((r) => r.brandId === 'empty').assets, 0);
    const commands = JSON.parse(fs.readFileSync(path.join(f.outputRoot, 'commands.json')));
    assert.equal(commands.facts[0].hardwareVerified, false);
    assert.equal(commands.facts[0].runtimeEnabled, false);
    const before = fs.readFileSync(path.join(f.outputRoot, 'commands.json'));
    extract(f);
    assert.deepEqual(fs.readFileSync(path.join(f.outputRoot, 'commands.json')), before);
  } finally { fs.rmSync(f.dir, { recursive: true }); }
});

test('changed acquisition bytes fail closed before any facts are written', () => {
  const f = fixture();
  try {
    fs.appendFileSync(path.join(f.webRoot, 'driver.js'), '\n');
    assert.throws(() => extract(f), /integrity mismatch/);
    assert.equal(fs.existsSync(path.join(f.outputRoot, 'commands.json')), false);
  } finally { fs.rmSync(f.dir, { recursive: true }); }
});

test('unresolved evidence references fail closed', () => {
  const f = fixture();
  try {
    const recipes = JSON.parse(fs.readFileSync(f.recipesPath));
    recipes.facts[0].evidence = ['unknown'];
    fs.writeFileSync(f.recipesPath, JSON.stringify(recipes));
    assert.throws(() => extract(f), /Unknown evidence/);
  } finally { fs.rmSync(f.dir, { recursive: true }); }
});
