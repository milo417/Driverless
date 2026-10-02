import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { buildSummary, verifyArtifact, assessRuntimeHash } from '../../scripts/research/driver-pipeline.mjs';

function inputs() {
  return {
    config: { id: 'fixture', discoveryUrl: 'https://example.com/mice', scope: 'test', stageCompletion: { discovery: 'complete', web: 'complete', native: 'complete' } },
    catalog: { recordCount: 3, coverage: { complete: true, expectedCount: 3, receivedCount: 3, uniqueIds: 3, uniqueSlugs: 3 }, records: [
      { brand: 'Acme', brands: ['Acme', 'Artist'], model: 'Mouse Pro', slug: 'acme-mouse-pro' },
      { brand: 'Acme', model: 'Mouse Pro 8K', slug: 'acme-mouse-pro-8k' },
      { brand: 'Other', model: 'Mouse', slug: 'other-mouse' },
    ] },
    stages: [
      { name: 'discovery', manifest: { artifacts: [{ status: 'downloaded', kind: 'catalog', sha256: 'a', bytes: 12 }] } },
      { name: 'web', manifest: { brands: [{ brand: 'ACME', sourceUrls: ['https://example.com/acme'] }], artifacts: [
        { brand: 'ACME', status: 'downloaded', kind: 'source-page', url: 'https://example.com/acme', path: 'index.html', sha256: 'b', bytes: 10 },
        { brand: 'ACME', status: 'downloaded', kind: 'web-script', path: 'driver.js', sha256: 'c', bytes: 20 },
      ] } },
      { name: 'native', manifest: { brands: [], artifacts: [{ brand: 'Other', status: 'failed', kind: 'desktop-installer', url: 'https://example.com/missing.exe', reason: 'HTTP 404' }] } },
    ], historicalBrands: [], inputHashes: [], runtimeVerified: true,
  };
}

test('full discovery, co-brands and payload counts keep distinct meanings', () => {
  const result = buildSummary(inputs());
  assert.equal(result.summary.counts.discoveryRecords, 3);
  assert.equal(result.summary.counts.discoveryPrimaryBrandNames, 2);
  assert.equal(result.summary.counts.discoveryBrandNames, 3);
  assert.equal(result.summary.counts.downloadedFiles, 3);
  assert.equal(result.summary.counts.driverPayloadFiles, 1);
  assert.equal(result.summary.counts.brandNamesWithAcquiredDriverArtifacts, 1);
  assert.equal(result.summary.counts.failedDownloads, 1);
  assert.equal(result.modelQueue.records[0].driverResearch.modelArtifactMapping, 'pending-exact-model-and-transport-review');
  assert.equal(result.modelQueue.records[0].driverResearch.hardwareVerified, false);
  assert.equal(result.modelQueue.records[2].driverResearch.brandArtifactRefs.length, 0);
});

test('source pages and historical routes do not become downloaded drivers', () => {
  const input = inputs();
  input.stages[1].manifest.artifacts.pop();
  input.historicalBrands = [{ brand: 'Other', primarySources: [{ url: 'https://example.com/historical' }] }];
  const result = buildSummary(input);
  assert.equal(result.summary.counts.driverPayloadFiles, 0);
  assert.equal(result.brandQueue.brands.find(b => b.brand === 'Acme').stage, 'official-route-investigated');
  assert.equal(result.brandQueue.brands.find(b => b.brand === 'Other').stage, 'historical-route-needs-refresh');
});

test('duplicate assets count downloads separately from unique content', () => {
  const input = inputs();
  input.stages[1].manifest.artifacts.push({ ...input.stages[1].manifest.artifacts[1], path: 'duplicate.js' });
  const result = buildSummary(input);
  assert.equal(result.summary.counts.downloadedFiles, 4);
  assert.equal(result.summary.counts.uniqueFileHashes, 3);
  assert.equal(result.summary.counts.downloadedBytes, 62);
  assert.equal(result.summary.counts.uniqueBytes, 42);
});

test('loading placeholders and duplicate discovery identities are rejected', () => {
  const duplicate = inputs(); duplicate.catalog.records[1].slug = duplicate.catalog.records[0].slug;
  assert.throws(() => buildSummary(duplicate), /duplicate discovery identity/);
  const placeholder = inputs(); placeholder.catalog.records[0].brand = 'Brand name';
  assert.throws(() => buildSummary(placeholder), /loading placeholders/);
});

test('byte verification detects mutation and missing provenance', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'driver-pipeline-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'sample.bin'), 'abc');
  const artifact = { status: 'downloaded', path: 'sample.bin', bytes: 3, sha256: createHash('sha256').update('abc').digest('hex'), url: 'https://example.com/sample.bin', fetchedAt: '2026-09-07T12:00:00Z' };
  assert.deepEqual(await verifyArtifact(root, artifact), artifact);
  await assert.rejects(verifyArtifact(root, { ...artifact, fetchedAt: null }), /provenance missing/);
  await writeFile(path.join(root, 'sample.bin'), 'xyz');
  await assert.rejects(verifyArtifact(root, artifact), /SHA-256 mismatch/);
  assert.equal(await verifyArtifact(root, { status: 'failed' }), null);
});

test('stage traversal and symlinks cannot stand in for archived vendor bytes', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'driver-pipeline-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await assert.rejects(verifyArtifact(root, { status: 'downloaded', path: '../outside.bin' }), /escapes stage/);
  await writeFile(path.join(root, 'sample.bin'), 'abc');
  await symlink('sample.bin', path.join(root, 'link.bin'));
  await assert.rejects(verifyArtifact(root, { status: 'downloaded', path: 'link.bin' }), /regular, contained/);
});


test('incomplete source pages and unfinished stages cannot be called complete', () => {
  const input = inputs(); input.catalog.coverage.complete = false;
  assert.throws(() => buildSummary(input), /coverage is incomplete/);
  const unfinished = inputs(); unfinished.config.stageCompletion.web = 'running';
  assert.throws(() => buildSummary(unfinished), /explicitly finalized/);
  const failed = inputs();
  failed.stages[1].manifest.artifacts = [];
  failed.stages[1].manifest.brands = [{ brand: 'Acme', status: 'failed', sourceUrls: [] }];
  const result = buildSummary(failed);
  assert.equal(result.summary.counts.brandNamesWithInvestigatedRoutes, 0);
  assert.equal(result.summary.counts.brandNamesAwaitingOfficialSearch, 2);
  assert.equal(result.summary.completion, 'discovery-complete; acquisition-returned-no-driver-payloads');
});


test('derived files are verified but excluded from network download counts', () => {
  const input = inputs();
  input.stages[2].manifest.artifacts.push({ brand: 'Other', status: 'generated', kind: 'extracted-file', path: 'derived.json', sha256: 'd', bytes: 9999 });
  const result = buildSummary(input);
  assert.equal(result.summary.counts.downloadedFiles, 3);
  assert.equal(result.summary.counts.downloadedBytes, 42);
  assert.equal(result.summary.counts.uniqueBytes, 42);
  assert.equal(result.summary.counts.driverPayloadFiles, 1);
});


test('concurrent changes require explicit matching old and new hashes', () => {
  const record = { path: 'components/site/site.css', baselineSha256: 'old', preservedSha256: 'new', reason: 'Preserve concurrent UI work' };
  assert.equal(assessRuntimeHash(record.path, 'old', 'old', []), null);
  assert.deepEqual(assessRuntimeHash(record.path, 'old', 'new', [record]), record);
  assert.throws(() => assessRuntimeHash(record.path, 'old', 'another', [record]), /without a reviewed hash/);
  assert.throws(() => assessRuntimeHash('lib/protocols/runtime.ts', 'old', 'new', [record]), /without a reviewed hash/);
});
