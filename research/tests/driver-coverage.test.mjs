import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ADAPTER_INPUTS, assertCoverageOutput, buildCoverage, coverageMarkdown, DEFAULT_REVIEW_PATH, INPUT_PATHS, LOCAL_ADAPTERS, validateReviews } from '../../scripts/research/driver-coverage.mjs';
import { sha256, stableJson } from '../../scripts/research/core.mjs';

const commit = 'a'.repeat(40);
const sourceUrl = `https://github.com/OpenMouse-Project/mouse-protocol/blob/${commit}/src/example.ts`;
function fixture() {
  return {
    live:{schemaVersion:1, sourceUrl:'https://openmouse.app/supported', observedAt:'2026-09-07T00:00:00Z', rows:[
      {brand:'Test', model:'X2+', upstreamStatus:'Supported', displayedVotes:8},
      {brand:'Test', model:'X2', upstreamStatus:'Requested', displayedVotes:1},
      {brand:'Firefox browser please', model:'support', upstreamStatus:'Requested', displayedVotes:1},
    ]},
    supported:{schemaVersion:1, id:'openmouse-supported-list', commit, sourceUrl, records:[
      {brand:'Test', model:'X2+', upstreamStatus:'supported', pids:[0xc084], line:10},
      {brand:'Test', model:'X2+ V2', upstreamStatus:'driver', pids:[], line:20},
    ]},
    catalog:{schemaVersion:1, id:'openmouse-mouse-protocol', commit, records:[
      {id:'wired', brand:'Test', model:'X2+', upstreamStatus:'verified', identifiers:[{vendorId:0x046d, productId:0xc084}], capabilities:{receiver:false}, protocol:'hidpp', sourceUrl},
      {id:'receiver', brand:'Test', model:'X2+', upstreamStatus:'unverified', identifiers:[{vendorId:0x373e, productId:0x1d}], capabilities:{receiver:true}, protocol:'compx', sourceUrl},
      {id:'multiple', brand:'Test', model:'Other', upstreamStatus:'not-stated', identifiers:[{vendorId:0x046d, productId:0xc084}, {vendorId:0x046d, productId:0xc092}], sourceUrl},
      {id:'wireless-cap', brand:'Test', model:'X2+', upstreamStatus:'not-stated', capabilities:{wireless:true}, sourceUrl},
      {id:'keyboard', brand:'Other', model:'Keyboard', upstreamStatus:'verified', identityKind:'keyboard', sourceUrl},
      {id:'typo', brand:'razor', model:'Viper', upstreamStatus:'not-stated', sourceUrl},
    ]},
    vendor:{schemaVersion:1, records:[
      {id:'good', brand:'Test', model:'X2+', sourceUrl:'https://www.lamzu.net/Config/env-models.json', source:{panelUrl:'https://www.lamzu.net/'}, declaredConnection:'wired', identifiers:[{vendorId:1, productId:2}]},
      {id:'excluded', brand:'Test', model:'X2+', sourceUrl:'https://hub.vgnlab.com.cn/models.json', identifiers:[{vendorId:1, productId:2}]},
    ]},
  };
}

test('coverage retains every source row, duplicate and connection variant without expanding multi-ID rows', () => {
  const report = buildCoverage(fixture());
  assert.equal(report.rows.length, 11);
  assert.equal(report.counts.omittedSourceRows, 0);
  assert.equal(new Set(report.rows.map(row => row.id)).size, 11);
  const matching = report.rows.filter(row => row.model === 'X2+');
  assert.equal(matching.length, 5);
  assert.ok(matching.some(row => row.connection === 'wired'));
  assert.ok(matching.some(row => row.connection === 'receiver'));
  assert.equal(report.rows.find(row => row.source.recordId === 'multiple').identifiers.length, 2);
  assert.equal(report.rows.find(row => row.source.recordId === 'wireless-cap').connection, 'unknown');
  assert.equal(report.counts.nonMouseSourceRows, 1);
});

test('name relationships preserve +, revisions, misspellings and request noise', () => {
  const report = buildCoverage(fixture());
  const plus = report.rows[0];
  assert.ok(plus.relatedSourceRows.every(peer => report.rows.find(row => row.id === peer.id).model === 'X2+'));
  assert.equal(report.rows[1].relatedSourceRows.length, 0);
  assert.equal(report.rows[2].brand, 'Firefox browser please');
  assert.ok(report.rows[2].identityReview.includes('possible-feature-request-needs-manual-classification'));
  assert.equal(report.rows.at(-1).brand, 'razor');
  assert.ok(report.rows.at(-1).identityReview.includes('unconfirmed-brand-spelling-do-not-autocorrect'));
});

test('row identity includes snapshot revision so an older review cannot silently attach to a newer snapshot', () => {
  const input = fixture();
  const original = buildCoverage(input);
  input.supported.commit = 'b'.repeat(40);
  input.live.observedAt = '2026-09-08T00:00:00Z';
  const newer = buildCoverage(input);
  assert.notEqual(original.rows[0].id, newer.rows[0].id);
  assert.notEqual(original.rows[3].id, newer.rows[3].id);
  const {document, artifacts} = reviewFixture(original.rows[0]);
  assert.throws(() => validateReviews(document, newer.rows, artifacts), /exactly identify/);
});

test('a PID alone and matching names never produce an exact adapter match', () => {
  const report = buildCoverage(fixture());
  assert.equal(report.rows[0].localAdapterCandidates.length, 0);
  assert.equal(report.rows[3].knownProductIds[0], 0xc084);
  assert.equal(report.rows[3].localAdapterCandidates.length, 0);
  const wired = report.rows.find(row => row.source.recordId === 'wired');
  assert.equal(wired.localAdapterCandidates[0].adapterId, 'logitech-hidpp20-wired');
  assert.equal(wired.localAdapterCandidates[0].descriptorValidated, false);
  assert.ok(wired.missingEvidence.includes('shared-usb-identity-needs-model-disambiguation'));
  assert.ok(report.rows.every(row => row.hardwareVerified === false && row.runtimeEnabledByCoverage === false));
  assert.equal(report.counts.directlyUsableGuarantees, 0);
});

test('source policy exclusions do not drop OpenMouse rows or import prohibited vendor URLs', () => {
  const report = buildCoverage(fixture());
  assert.equal(report.counts.excludedVendorPolicyRows, 1);
  assert.equal(report.rows[0].vendorSources.length, 1);
  assert.equal(report.rows[0].vendorSources[0].relationship, 'equal-label-only');
  assert.equal(report.rows[1].vendorSources.length, 0);
  assert.equal(report.rows[1].brandSourceLeads[0].scope, 'brand-only-not-model-checked');
  assert.ok(!JSON.stringify(report).includes('vgnlab.com.cn'));
});

function reviewFixture(row, bytes = Buffer.from('model and protocol facts')) {
  const localPath = 'research/artifacts/example.txt';
  return {
    document:{schemaVersion:1, kind:'driver-coverage-review', reviews:[{id:'example-review', stage:'artifact-inspected', outcome:'candidate', source:{kind:'upstream-protocol', url:sourceUrl, language:'en', sha256:sha256(bytes), localPath}, models:[{sourceRowId:row.id, brand:row.brand, model:row.model, locator:'lines 1-2; exact model declaration'}], observedAt:'2026-09-07T00:00:00Z', notes:'Static model declaration inspected. No hardware result.'}]},
    artifacts:new Map([[localPath, bytes]]),
  };
}

test('reviewed artifact bytes must match SHA256 and source rows must match exact original labels', () => {
  const rows = buildCoverage(fixture()).rows;
  const {document, artifacts} = reviewFixture(rows[0]);
  assert.equal(validateReviews(document, rows, artifacts).length, 1);
  assert.throws(() => validateReviews(document, rows, new Map()), /unavailable/);
  const corrupt = new Map([...artifacts].map(([key]) => [key, Buffer.from('different artifact')]));
  assert.throws(() => validateReviews(document, rows, corrupt), /hash differs/);
  document.reviews[0].models[0].model = 'X2';
  assert.throws(() => validateReviews(document, rows, artifacts), /exactly identify/);
});

test('unvalidated review fields, runtime promotion and unknown sources are rejected', () => {
  const rows = buildCoverage(fixture()).rows;
  const {document, artifacts} = reviewFixture(rows[0]);
  const extra = structuredClone(document); extra.reviews[0].hardwareVerified = true;
  assert.throws(() => validateReviews(extra, rows, artifacts), /fields/);
  const promotion = structuredClone(document); promotion.reviews[0].outcome = 'fully-supported';
  assert.throws(() => validateReviews(promotion, rows, artifacts), /outcome/);
  const url = structuredClone(document); url.reviews[0].source.url = 'https://unknown.example/driver.exe';
  assert.throws(() => validateReviews(url, rows, artifacts), /policy/);
  const path = structuredClone(document); path.reviews[0].source.localPath = 'research/artifacts/../../private';
  assert.throws(() => validateReviews(path, rows, artifacts), /local artifact/);
});

test('source discovery is separate from artifact inspection and never makes hardware verified', () => {
  const initial = buildCoverage(fixture());
  const {document, artifacts} = reviewFixture(initial.rows[0]);
  const inspected = buildCoverage({...fixture(), reviewDocument:document, artifactBytes:artifacts});
  assert.equal(inspected.counts.reviewedSourceRows, 1);
  assert.equal(inspected.counts.inspectedArtifactSourceRows, 1);
  assert.equal(inspected.rows[0].hardwareVerified, false);
  assert.equal(inspected.rows[0].runtimeEnabledByCoverage, false);
  assert.ok(!inspected.rows[0].missingEvidence.includes('per-model-download-and-inspection-not-recorded'));
  assert.ok(inspected.rows[0].missingEvidence.includes('independent-readback-not-hardware-verified'));
  document.reviews[0].stage = 'source-located';
  document.reviews[0].source.sha256 = null; document.reviews[0].source.localPath = null;
  const found = buildCoverage({...fixture(), reviewDocument:document});
  assert.equal(found.counts.reviewedSourceRows, 1);
  assert.equal(found.counts.inspectedArtifactSourceRows, 0);
});

test('markdown covers every retained source row and escapes untrusted model text', () => {
  const input = fixture(); input.live.rows[0].model = 'X|<b>Y</b>';
  const report = buildCoverage(input); const markdown = coverageMarkdown(report);
  for (const row of report.rows) assert.ok(markdown.includes(`[${row.id}]`));
  assert.ok(markdown.includes('X\\|&lt;b&gt;Y&lt;/b&gt;'));
  assert.ok(markdown.includes('未逐型号下载核验'));
});

test('invalid source statuses and out-of-range USB declarations fail closed', () => {
  const status = fixture(); status.live.rows[0].upstreamStatus = 'fully-working';
  assert.throws(() => buildCoverage(status), /status/);
  const usb = fixture(); usb.catalog.records[0].identifiers[0].productId = 65536;
  assert.throws(() => buildCoverage(usb), /16-bit/);
});

// Populations are counted from the snapshot files themselves, so a data refresh
// changes the expected numbers together with the inputs.
function sourcePopulation(live, supported, catalog) {
  const perSource = [live.rows.length, supported.records.length, catalog.records.length];
  return {perSource, total: perSource.reduce((sum, count) => sum + count, 0)};
}

// Review counts come from the review document. Each model entry names one source
// row, and a row named by two reviews is still one reviewed row.
function reviewPopulation(reviewDocument) {
  const sourceRowIds = reviewDocument.reviews.flatMap(review => review.models.map(model => model.sourceRowId));
  return {entries: reviewDocument.reviews.length, sourceRows: new Set(sourceRowIds).size};
}

test('committed snapshots preserve the full source population', async () => {
  const historicalPaths=INPUT_PATHS.map(file=>file==='data/upstream/openmouse-catalog.json'?'research/protocol-extraction/openmouse/locked-catalog/openmouse-catalog.json':file);
  const bytes = await Promise.all(historicalPaths.map(file => readFile(new URL(`../../${file}`, import.meta.url))));
  const [live, supported, catalog, vendor] = bytes.map(bytes => JSON.parse(bytes));
  const inputs = historicalPaths.map((path, i) => ({path, sha256:sha256(bytes[i])}));
  const historicalReviewPath='research/artifacts/verified-driver-reviews.json';
  const reviewBytes = await readFile(new URL(`../../${historicalReviewPath}`, import.meta.url));
  const reviewDocument = JSON.parse(reviewBytes);
  inputs.push({path:historicalReviewPath, sha256:sha256(reviewBytes)});
  const report = buildCoverage({live, supported, catalog, vendor, inputs, reviewDocument});
  const population = sourcePopulation(live, supported, catalog);
  const reviewed = reviewPopulation(reviewDocument);
  assert.equal(report.counts.sourceRows, population.total);
  assert.deepEqual(Object.values(report.counts.sources), population.perSource);
  assert.equal(report.counts.sourceRows, report.counts.mappedSourceRows);
  assert.equal(report.counts.reviewEntries, reviewed.entries);
  assert.equal(report.counts.reviewedSourceRows, reviewed.sourceRows);
  assert.equal(report.counts.inspectedArtifactSourceRows, 0);
  assert.equal(report.counts.hardwareVerifiedSourceRows, 0);
  assert.ok(report.reviews.every(review => review.stage === 'source-located' && review.source.localPath === null && review.source.sha256 === null));
  assert.equal(report.counts.unresolvedMouseSourceRows + report.counts.nonMouseSourceRows, population.total);
});

test('current derived ledger accounts for every protocol record and preserves review scope',async()=>{
  const bytes=await Promise.all(INPUT_PATHS.map(file=>readFile(new URL(`../../${file}`,import.meta.url))));
  const [live,supported,catalog,vendor]=bytes.map(value=>JSON.parse(value));
  const reviewBytes=await readFile(new URL(`../../${DEFAULT_REVIEW_PATH}`,import.meta.url));
  const inputs=[...INPUT_PATHS.map((path,i)=>({path,sha256:sha256(bytes[i])})),...ADAPTER_INPUTS,{path:DEFAULT_REVIEW_PATH,sha256:sha256(reviewBytes)}];
  const reviewDocument=JSON.parse(reviewBytes);
  const report=buildCoverage({live,supported,catalog,vendor,inputs,reviewDocument});
  const population=sourcePopulation(live,supported,catalog);
  const reviewed=reviewPopulation(reviewDocument);
  assert.equal(report.rows.filter(row=>row.source.kind==='protocol-catalog').length,catalog.records.length);
  assert.deepEqual(Object.values(report.counts.sources),population.perSource);
  assert.equal(report.counts.sourceRows,population.total);
  assert.equal(report.counts.mappedSourceRows,population.total);
  assert.equal(report.counts.omittedSourceRows,0);
  assert.equal(report.counts.reviewEntries,reviewed.entries);
  assert.equal(report.counts.reviewedSourceRows,reviewed.sourceRows);
  assert.equal(report.counts.hardwareVerifiedSourceRows,0);
  assert.equal(report.counts.unresolvedMouseSourceRows+report.counts.nonMouseSourceRows,population.total);
  assert.ok(report.rows.filter(row=>row.source.kind==='protocol-catalog').every(row=>row.source.commit===catalog.commit));
  assertCoverageOutput(await readFile(new URL('../generated/driver-coverage.json',import.meta.url),'utf8'),stableJson(report));
});

test('local candidate manifest contains reviewed descriptor scope and never claims hardware verification', () => {
  assert.ok(LOCAL_ADAPTERS.length > 19);
  for (const candidate of LOCAL_ADAPTERS) {
    assert.match(candidate.sourcePath, /^lib\/protocols\/.+\.ts$/);
    assert.ok(candidate.requiredDescriptor.length > 30);
    assert.ok(['experimental-device','experimental-volatile','read-only'].includes(candidate.mode));
  }
  assert.equal(new Set(LOCAL_ADAPTERS.map(candidate => `${candidate.vendorId}:${candidate.productId}`)).size, LOCAL_ADAPTERS.length);
  assert.ok(ADAPTER_INPUTS.some(input=>input.path==='lib/protocols/adapter-metadata.ts'));
  assert.ok(ADAPTER_INPUTS.every(input=>/^[a-f0-9]{64}$/.test(input.sha256)));
});
