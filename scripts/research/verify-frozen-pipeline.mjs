#!/usr/bin/env node
// Offline historical verification. Never updates the acquisition run or its runtime guard.
import { createHash } from 'node:crypto';
import { readFile, writeFile, realpath, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildSummary, verifyArtifact } from '../driver-pipeline.mjs';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STAGES = ['discovery', 'web', 'native'];
const HISTORY = 'project:research/artifacts/brand-driver-sources.json';
const OUTPUTS = ['pipeline-summary.json', 'brand-queue.json', 'model-queue.json', 'REPORT.md'];
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

async function containedFile(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative))
    throw new Error('Expected relative file path');
  const resolvedRoot = await realpath(root),
    filename = path.resolve(resolvedRoot, relative);
  if (!filename.startsWith(`${resolvedRoot}${path.sep}`)) throw new Error(`Path escapes root: ${relative}`);
  if (!(await lstat(filename)).isFile() || (await realpath(filename)) !== filename)
    throw new Error(`Not a regular contained file: ${relative}`);
  return readFile(filename);
}

export async function verifyFrozenPipeline({ project = PROJECT, run, priorReport = null }) {
  if (!run) throw new Error('Explicit run directory required');
  const runRoot = path.resolve(project, run);
  const outputBytes = new Map(
    await Promise.all(OUTPUTS.map(async name => [name, await containedFile(runRoot, name)]))
  );
  const summary = JSON.parse(outputBytes.get('pipeline-summary.json'));
  const expectedInputs = [
    'pipeline.json',
    'discovery/catalog.json',
    ...STAGES.map(stage => `${stage}/manifest.json`),
    ...(summary.deviceFacts ? ['analysis/vendor-device-facts.json'] : []),
    'runtime-baseline.json',
    HISTORY
  ];
  if (
    !Array.isArray(summary.inputHashes) ||
    json(summary.inputHashes.map(item => item.path)) !== json(expectedInputs)
  ) {
    throw new Error('Frozen input list is missing, reordered or unexpected');
  }
  const inputs = new Map(),
    frozenFiles = [];
  for (const item of summary.inputHashes) {
    if (!validHash(item.sha256)) throw new Error(`Invalid frozen input hash: ${item.path}`);
    const bytes = await containedFile(
      item.path === HISTORY ? project : runRoot,
      item.path === HISTORY ? item.path.slice(8) : item.path
    );
    const actual = sha(bytes);
    if (actual !== item.sha256) throw new Error(`Frozen input SHA-256 mismatch: ${item.path}`);
    inputs.set(item.path, JSON.parse(bytes));
    frozenFiles.push({ path: item.path, sha256: actual, bytes: bytes.length });
  }
  for (const [name, bytes] of outputBytes)
    frozenFiles.push({ path: name, sha256: sha(bytes), bytes: bytes.length });
  // This also anchors REPORT.md, whose renderer is intentionally not exported by the pipeline.
  if (priorReport && json(priorReport.frozenFiles) !== json(frozenFiles))
    throw new Error('Frozen file hashes differ from the reviewed report; refusing to rebaseline');

  const config = inputs.get('pipeline.json'),
    baseline = inputs.get('runtime-baseline.json');
  if (!baseline.files || !Object.keys(baseline.files).length)
    throw new Error('Missing frozen runtime baseline');
  const historicalDifferences = config.preservedRuntimeDifferences ?? [];
  const seen = new Set();
  for (const item of historicalDifferences) {
    if (
      seen.has(item.path) ||
      baseline.files[item.path] !== item.baselineSha256 ||
      !validHash(item.preservedSha256) ||
      !item.reason
    ) {
      throw new Error(`Invalid historical runtime difference: ${item.path}`);
    }
    seen.add(item.path);
  }
  const stages = STAGES.map(name => ({ name, manifest: inputs.get(`${name}/manifest.json`) }));
  let artifactEntries = 0,
    verifiedArtifacts = 0;
  const stageArtifacts = [];
  for (const stage of stages) {
    if (!Array.isArray(stage.manifest.artifacts)) throw new Error(`Missing artifacts: ${stage.name}`);
    let verified = 0;
    for (const artifact of stage.manifest.artifacts) {
      artifactEntries++;
      if (await verifyArtifact(path.join(runRoot, stage.name), artifact)) {
        verifiedArtifacts++;
        verified++;
      }
    }
    stageArtifacts.push({
      stage: stage.name,
      entries: stage.manifest.artifacts.length,
      verifiedDownloadedOrGenerated: verified
    });
  }
  const rebuilt = buildSummary({
    config,
    catalog: inputs.get('discovery/catalog.json'),
    stages,
    historicalBrands: inputs.get(HISTORY).brands,
    inputHashes: summary.inputHashes,
    runtimeVerified: historicalDifferences.length === 0,
    runtimeDifferences: historicalDifferences,
    deviceFacts: inputs.get('analysis/vendor-device-facts.json') ?? null
  });
  for (const [name, value] of [
    ['pipeline-summary.json', rebuilt.summary],
    ['brand-queue.json', rebuilt.brandQueue],
    ['model-queue.json', rebuilt.modelQueue]
  ]) {
    if (outputBytes.get(name).toString('utf8') !== json(value))
      throw new Error(`Frozen output reconstruction mismatch: ${name}`);
  }
  const expectedChanges = [];
  for (const [relative, baselineHash] of Object.entries(baseline.files)) {
    if (!validHash(baselineHash)) throw new Error(`Invalid runtime baseline hash: ${relative}`);
    const recordedHash =
      historicalDifferences.find(item => item.path === relative)?.preservedSha256 ?? baselineHash;
    let currentHash;
    try {
      currentHash = sha(await containedFile(project, relative));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      currentHash = null;
    }
    if (recordedHash !== currentHash)
      expectedChanges.push({ path: relative, baselineHash, recordedHash, currentHash });
  }
  return {
    schemaVersion: 1,
    verifier: 'scripts/research/verify-frozen-pipeline.mjs',
    run: path.relative(project, runRoot),
    pipelineId: summary.id,
    scope:
      'Historical acquisition snapshot only. No network, extraction, HID access or modification of the frozen run. This does not replace driver-pipeline --check.',
    frozenSnapshotInternallyConsistent: true,
    frozenFiles,
    inputCount: expectedInputs.length,
    artifactEntries,
    verifiedArtifacts,
    stageArtifacts,
    reconstructedOutputs: ['pipeline-summary.json', 'brand-queue.json', 'model-queue.json'],
    markdownVerification:
      'REPORT.md SHA-256 is recorded and checked against this report on subsequent --check runs; its content is not independently regenerated.',
    historicalCounts: rebuilt.summary.counts,
    runtimeComparison:
      'Current files are compared to the frozen acquisition state, including its already-recorded concurrent differences. expectedChanges describes observed drift, not reviewed or approved replacement hashes.',
    runtimeBaselineFileCount: Object.keys(baseline.files).length,
    historicalRecordedConcurrentDifferences: historicalDifferences.length,
    currentRuntimeMatchesFrozenState: expectedChanges.length === 0,
    expectedChanges,
    currentRuntimeHashesApproved: false,
    limitations: [
      'Snapshot hashes establish internal consistency, not independent authenticity of the original acquisition.',
      'Only paths present in the original runtime baseline are compared; newly added runtime files are not covered.',
      'Historical hardware and adapter counts belong to the acquisition snapshot, not the current application.'
    ]
  };
}

async function main(args) {
  let run,
    report = 'research/protocol-extraction/frozen-pipeline-verification.json',
    check = false,
    write = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check') check = true;
    else if (args[i] === '--write-report') write = true;
    else if (['--run', '--report'].includes(args[i]) && args[i + 1]) {
      const key = args[i++];
      if (key === '--run') run = args[i];
      else report = args[i];
    } else
      throw new Error(
        'Usage: verify-frozen-pipeline.mjs --run RUN [--report FILE] (--check | --write-report)'
      );
  }
  if (!run || check === write) throw new Error('Specify --run and exactly one of --check or --write-report');
  const reportPath = path.resolve(PROJECT, report),
    runRoot = await realpath(path.resolve(PROJECT, run));
  const reportParent = await realpath(path.dirname(reportPath));
  if (reportParent === runRoot || reportParent.startsWith(`${runRoot}${path.sep}`))
    throw new Error('Report must remain outside the frozen acquisition run');
  const existing = check ? await readFile(reportPath, 'utf8') : null;
  const result = await verifyFrozenPipeline({ run, priorReport: existing ? JSON.parse(existing) : null });
  if (check) {
    if (existing !== json(result))
      throw new Error('Verification report is stale; no report or frozen baseline was changed');
  } else {
    // Exclusive create: rerunning cannot silently adopt changed inputs or current hashes.
    await writeFile(reportPath, json(result), { flag: 'wx' });
  }
  console.log(
    json({
      check,
      pipelineId: result.pipelineId,
      inputs: result.inputCount,
      verifiedArtifacts: result.verifiedArtifacts,
      reconstructedOutputs: result.reconstructedOutputs.length,
      currentRuntimeDrift: result.expectedChanges.length,
      currentRuntimeHashesApproved: false
    })
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
