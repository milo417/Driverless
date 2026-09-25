import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { allowedEvidenceUrl, buildResearch, candidateIdentity, normalizeCatalog, normalizeLiveObservation, renderReport, stableJson, validateQueue } from '../../scripts/research-core.mjs';
import { allowedRemoteUrl, collectSupported, fetchPublicText, parseSupportedFacts, publicAddress } from '../../scripts/research-collect.mjs';

const commit = 'a'.repeat(40);
const sourceUrl = `https://github.com/example/mice/blob/${commit}/devices.json`;
const row = (overrides = {}) => ({ id: 'one', brand: 'Example', model: 'Model A', protocol: 'example', sourceUrl, identifiers: [{ vendorId: 1234, productId: 5678 }], upstreamStatus: 'verified', ...overrides });
const catalog = records => ({ schemaVersion: 1, id: 'test-catalog', commit, records });
const supported = { schemaVersion: 1, id: 'openmouse-supported-list', commit, sourceUrl, records: [] };
const build = (records, extra = {}) => buildResearch({ catalogs: [catalog(records)], supported, ...extra });
const fingerprint = 'b'.repeat(64);
const queue = (overrides = {}) => ({ schemaVersion: 1, privacy: { privateContextIncluded: false }, devices: [{ fingerprint, vendorId: 1234, productId: 5678, reportsCount: 3, descriptor: { vendorId: 1234, productId: 5678, collections: [{ usagePage: 65280, usage: 1 }] } }], ...overrides });

test('upstream verified state never becomes working local support or hardware writes', () => {
  const result = build([row()]);
  assert.equal(result.candidates[0].supportStatus, 'research-only');
  assert.equal(result.candidates[0].hardwareVerified, false);
  assert.equal(result.candidates[0].writeEnabled, false);
  assert.equal(result.safety.pairingCommands, false);
});
test('exact duplicates merge evidence without losing provenance', () => {
  const result = build([row(), row({ id: 'two', sourceUrl: `${sourceUrl}#L20` })]);
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].originRecords.length, 2);
  assert.equal(result.candidates[0].evidence.length, 2);
});
test('shared receiver IDs retain multiple models and mark ambiguity', () => {
  const result = build([row(), row({ id: 'two', model: 'Model B' })]);
  assert.equal(result.candidates.length, 2);
  assert.equal(result.counts.ambiguousUsbCandidates, 2);
  assert.ok(result.candidates.every(c => c.warnings.includes('shared-usb-identity-multiple-models')));
});
test('connection, collection and internal identity each distinguish candidates', () => {
  const variants = [row(), row({ declaredConnection: 'wired' }), row({ declaredConnection: 'receiver' }), row({ capabilities: { usagePage: 65280, usage: 1 } }), row({ capabilities: { cidMid: '2,32' } }), row({ capabilities: { cidMid: '2,11' } })];
  assert.equal(build(variants).candidates.length, 6);
});
test('model punctuation is preserved to avoid unsafe fuzzy matching', () => {
  assert.equal(build([row({ model: 'Ultra' }), row({ model: 'Ultra+' })]).candidates.length, 2);
});
test('wireless capability does not identify the active transport', () => {
  const result = build([row({ model: 'Wireless Mouse (wired mode)', capabilities: { wireless: true } })]);
  assert.equal(result.candidates[0].connection, 'unknown');
  assert.ok(result.candidates[0].warnings.includes('wireless-capability-does-not-establish-connection'));
});
test('source exclusions are explicit and do not access excluded sites', () => {
  const result = build([row({ sourceUrl: 'https://hub.vgnlab.com.cn/data.json' }), row({ id: 'two', sourceUrl: 'https://x1a11.yjx2012.com/' })]);
  assert.equal(result.candidates.length, 0);
  assert.equal(result.excluded.length, 2);
  assert.equal(allowedEvidenceUrl('https://github.com.evil.example/repo'), false);
  assert.equal(allowedEvidenceUrl('https://username:password@github.com/repo'), false);
  assert.equal(allowedEvidenceUrl('https://github.com:444/repo'), false);
  assert.equal(allowedEvidenceUrl('https://support.logi.com/hc/zh-cn/article'), false);
});
test('invalid USB values and malformed input are rejected', () => {
  for (const value of [-1, 65536, 1.5, '1234', NaN]) assert.throws(() => normalizeCatalog(catalog([row({ identifiers: [{ vendorId: value, productId: 1 }] })])));
  assert.throws(() => normalizeCatalog({ schemaVersion: 2, records: [] }));
  assert.throws(() => build([row({ model: 'Bad\nModel' })]));
  assert.throws(() => build([row({ upstreamStatus: 'guaranteed' })]));
});
test('deterministic output independent of input record order', () => {
  const rows = [row(), row({ id: 'two', model: 'Model B' }), row({ id: 'three', sourceUrl: `${sourceUrl}#L30` })];
  assert.equal(stableJson(build(rows)), stableJson(build([...rows].reverse())));
  const a = normalizeCatalog(catalog([row()])).candidates[0];
  assert.equal(candidateIdentity(a), candidateIdentity({ ...a, brand: ' EXAMPLE ', model: ' model a ' }));
});
test('static baseline votes never change priority', () => {
  const snapshot = count => ({ ...supported, records: [{ brand: 'Example', model: 'A', upstreamStatus: 'likely', pids: [], historicalBaselineRequests: count, line: 1 }] });
  assert.equal(stableJson(build([], { supported: snapshot(0) })), stableJson(build([], { supported: snapshot(100000) })));
});
test('live page votes are observations, not Driverless reports or compatibility', () => {
  const live = { schemaVersion: 1, sourceUrl: 'https://openmouse.app/supported', observedAt: '2026-09-07T18:00:00Z', rows: [{ brand: 'Example', model: 'A', upstreamStatus: 'Supported', displayedVotes: 20 }] };
  const result = build([], { live });
  assert.equal(result.liveObservation.rows, 1);
  assert.equal(result.candidates[0].actualReportCount, 0);
  assert.equal(result.candidates[0].supportStatus, 'research-only');
  assert.equal(result.liveObservation.votesUsedInPriority, false);
  assert.throws(() => normalizeLiveObservation({ ...live, sourceUrl: 'https://evil.example/' }));
});
test('queue aggregates match USB cautiously and retain unknown devices', () => {
  const result = build([row(), row({ id: 'two', model: 'Model B' })], { queue: queue() });
  assert.ok(result.candidates.every(c => c.actualReportCount === 3));
  assert.ok(result.candidates.every(c => c.warnings.includes('community-usb-match-does-not-identify-model')));
  assert.equal(build([], { queue: queue() }).unmatchedDevices.length, 1);
});
test('private queue exports and inconsistent descriptors are rejected', () => {
  assert.throws(() => validateQueue(queue({ privacy: { privateContextIncluded: true } })));
  const invalid = queue(); invalid.devices[0].descriptor.vendorId = 0;
  assert.throws(() => validateQueue(invalid));
  const negative = queue(); negative.devices[0].reportsCount = -1;
  assert.throws(() => validateQueue(negative));
});
test('public model text cannot inject a Markdown image in the report', () => {
  const report = renderReport(build([row({ model: '![tracking](https://bad.example/pixel)' })]));
  assert.equal(report.includes('![tracking]'), false);
  assert.ok(report.includes('\\!\\[tracking\\]'));
});
test('remote allowlist forbids arbitrary URLs, credentials and redirects', () => {
  assert.equal(allowedRemoteUrl('https://api.github.com/repos/OpenMouse-Project/openmouse/commits/control-panel'), true);
  assert.equal(allowedRemoteUrl(`https://raw.githubusercontent.com/OpenMouse-Project/openmouse/${commit}/src/supported-mice.ts`), true);
  for (const url of ['http://127.0.0.1/', 'https://api.github.com/user', 'https://api.github.com/repos/OpenMouse-Project/openmouse/commits/control-panel?token=x', 'https://user:pass@api.github.com/repos/OpenMouse-Project/openmouse/commits/control-panel', `https://raw.githubusercontent.com/OpenMouse-Project/openmouse/${commit}/package.json`]) assert.equal(allowedRemoteUrl(url), false);
});
test('DNS rejects private, mapped and link-local addresses', () => {
  for (const address of ['127.0.0.1', '10.0.0.1', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', '::ffff:127.0.0.1', 'fc00::1', 'fe80::1', '2001:db8::1']) assert.equal(publicAddress(address), false, address);
  assert.equal(publicAddress('140.82.112.5'), true);
  assert.equal(publicAddress('2606:50c0:8000::154'), true);
});
const staticSource = 'export const MICE: Mouse[] = [\n{ brand: "Example", model: "A", status: "likely", req: 4, pids: [0x1234], note: "Ignored text" },\n];';
test('collector parses literal facts without running upstream source', () => {
  const facts = parseSupportedFacts(staticSource + '\nthrow new Error("never executed");');
  assert.deepEqual(facts[0].pids, [4660]);
  assert.equal(facts[0].line, 2);
  assert.equal(Object.hasOwn(facts[0], 'note'), false);
  assert.throws(() => parseSupportedFacts(staticSource.replace('0x1234', 'evil()')));
  assert.throws(() => parseSupportedFacts(staticSource.replace('model: "A"', 'model: unknownExpression')));
});
test('collector uses real commit SHA rather than tree SHA', async () => {
  const urls = [];
  const result = await collectSupported(async url => { urls.push(url); return url.includes('api.github.com') ? JSON.stringify({ sha: commit, commit: { committer: { date: '2026-09-07T00:00:00Z' }, tree: { sha: 'b'.repeat(40) } } }) : staticSource; });
  assert.equal(result.commit, commit);
  assert.ok(urls[1].includes(commit));
  assert.equal(result.records.length, 1);
  await assert.rejects(() => collectSupported(async () => JSON.stringify({ sha: commit, commit: { committer: { date: '2026-09-07T00:00:00Z' }, tree: { sha: commit } } })));
});
function requestWith(statusCode, chunks, headers = {}) {
  return (_url, _options, callback) => {
    const req = new EventEmitter();
    req.destroy = error => { req.emit('error', error); req.emit('close'); };
    queueMicrotask(() => {
      const response = new PassThrough(); response.statusCode = statusCode; response.headers = headers;
      callback(response);
      for (const chunk of chunks) response.write(chunk);
      response.end();
      req.emit('close');
    });
    return req;
  };
}
test('collector rejects redirects, HTTP errors, compression and excessive size', async () => {
  const url = 'https://api.github.com/repos/OpenMouse-Project/openmouse/commits/control-panel';
  await assert.rejects(fetchPublicText(url, { request: requestWith(302, []) }), /redirects/);
  await assert.rejects(fetchPublicText(url, { request: requestWith(403, []) }), /403/);
  await assert.rejects(fetchPublicText(url, { request: requestWith(200, [], { 'content-encoding': 'gzip' }) }), /Compressed/);
  await assert.rejects(fetchPublicText(url, { maxBytes: 2, request: requestWith(200, ['abc']) }), /size limit/);
  assert.equal(await fetchPublicText(url, { request: requestWith(200, ['ok']) }), 'ok');
});
