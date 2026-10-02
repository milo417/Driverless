import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { buildSummary } from '../../scripts/research/driver-pipeline.mjs';
import { verifyFrozenPipeline } from '../../scripts/research/verify-frozen-pipeline.mjs';

const json = value => `${JSON.stringify(value, null, 2)}\n`;
const sha = value => createHash('sha256').update(value).digest('hex');
async function fixture(t) {
  const project = await mkdtemp(path.join(os.tmpdir(), 'frozen-pipeline-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const run = 'run';
  async function put(relative, bytes) { const file = path.join(project, relative); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, bytes); }
  const config = { id: 'fixture', scope: 'test', stageCompletion: { discovery: 'complete', web: 'complete', native: 'complete' } };
  const catalog = { recordCount: 1, coverage: { complete: true, expectedCount: 1, receivedCount: 1, uniqueIds: 1, uniqueSlugs: 1 }, records: [{ brand: 'Acme', model: 'Mouse', slug: 'acme-mouse' }] };
  const stages = ['discovery', 'web', 'native'].map(name => ({ name, manifest: { artifacts: [] } }));
  stages[1].manifest.artifacts.push({ status: 'downloaded', kind: 'web-script', brand: 'Acme', path: 'driver.js', bytes: 3, sha256: sha('abc'), url: 'https://example.com/driver.js', fetchedAt: '2026-09-07T12:00:00Z' });
  await put('run/web/driver.js', 'abc');
  await put('lib/runtime.ts', 'current runtime');
  const entries = [['pipeline.json', config], ['discovery/catalog.json', catalog], ...stages.map(stage => [`${stage.name}/manifest.json`, stage.manifest]), ['runtime-baseline.json', { files: { 'lib/runtime.ts': sha('old runtime') } }], ['project:research/artifacts/brand-driver-sources.json', { brands: [] }]];
  const inputHashes = [];
  for (const [name, value] of entries) { const bytes = json(value); await put(name.startsWith('project:') ? name.slice(8) : `run/${name}`, bytes); inputHashes.push({ path: name, sha256: sha(bytes) }); }
  const rebuilt = buildSummary({ config, catalog, stages, historicalBrands: [], inputHashes, runtimeVerified: true });
  for (const [name, value] of [['pipeline-summary.json', rebuilt.summary], ['brand-queue.json', rebuilt.brandQueue], ['model-queue.json', rebuilt.modelQueue]]) await put(`run/${name}`, json(value));
  await put('run/REPORT.md', '# Historical fixture\n');
  return { project, run, put };
}

test('historical inputs, artifacts and outputs pass while current runtime drift stays unapproved', async t => {
  const f = await fixture(t), result = await verifyFrozenPipeline(f);
  assert.equal(result.inputCount, 7);
  assert.equal(result.verifiedArtifacts, 1);
  assert.deepEqual(result.reconstructedOutputs, ['pipeline-summary.json', 'brand-queue.json', 'model-queue.json']);
  assert.equal(result.currentRuntimeMatchesFrozenState, false);
  assert.equal(result.currentRuntimeHashesApproved, false);
  assert.equal(result.expectedChanges[0].recordedHash, sha('old runtime'));
  assert.equal(result.expectedChanges[0].currentHash, sha('current runtime'));
  assert.deepEqual(await verifyFrozenPipeline({ ...f, priorReport: result }), result);
});

test('mutated original input fails its recorded SHA-256', async t => {
  const f = await fixture(t);
  await f.put('run/discovery/catalog.json', '{}\n');
  await assert.rejects(verifyFrozenPipeline(f), /Frozen input SHA-256 mismatch: discovery\/catalog.json/);
});

test('mutated vendor bytes fail existing artifact verification', async t => {
  const f = await fixture(t);
  await f.put('run/web/driver.js', 'xyz');
  await assert.rejects(verifyFrozenPipeline(f), /Artifact SHA-256 mismatch/);
});

test('output contradictions fail reconstruction even before a report exists', async t => {
  const f = await fixture(t);
  await f.put('run/model-queue.json', '{}\n');
  await assert.rejects(verifyFrozenPipeline(f), /Frozen output reconstruction mismatch: model-queue.json/);
});

test('summary count contradictions fail exact reconstruction', async t => {
  const f = await fixture(t), filename = path.join(f.project, 'run/pipeline-summary.json');
  const summary = JSON.parse(await readFile(filename)); summary.counts.downloadedFiles++;
  await f.put('run/pipeline-summary.json', json(summary));
  await assert.rejects(verifyFrozenPipeline(f), /Frozen output reconstruction mismatch: pipeline-summary.json/);
});

test('reviewed output hash anchor rejects markdown mutation without regeneration', async t => {
  const f = await fixture(t), priorReport = await verifyFrozenPipeline(f);
  await f.put('run/REPORT.md', '# Changed\n');
  await assert.rejects(verifyFrozenPipeline({ ...f, priorReport }), /Frozen file hashes differ/);
});

test('later runtime changes make the report differ without changing the frozen run', async t => {
  const f = await fixture(t), priorReport = await verifyFrozenPipeline(f);
  await f.put('lib/runtime.ts', 'later runtime');
  const current = await verifyFrozenPipeline({ ...f, priorReport });
  assert.deepEqual(current.frozenFiles, priorReport.frozenFiles);
  assert.notDeepEqual(current, priorReport);
  assert.equal(current.currentRuntimeHashesApproved, false);
});
