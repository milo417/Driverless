#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, writeFile, mkdir, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STAGES = ['discovery', 'web', 'native'];
const PAYLOAD_KINDS = new Set([
  'web-script',
  'web-wasm',
  'device-manifest',
  'desktop-installer',
  'desktop-archive'
]);
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const sha = value => createHash('sha256').update(value).digest('hex');
export const brandKey = value => String(value).normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');

export async function verifyArtifact(stageRoot, artifact) {
  if (!['downloaded', 'generated', 'failed', 'deferred'].includes(artifact.status))
    throw new Error(`Unknown artifact status: ${artifact.status}`);
  if (!['downloaded', 'generated'].includes(artifact.status)) return null;
  if (typeof artifact.path !== 'string' || !artifact.path || path.isAbsolute(artifact.path))
    throw new Error('Downloaded artifact requires a relative path');
  const root = await realpath(stageRoot),
    filename = path.resolve(root, artifact.path);
  if (!filename.startsWith(`${root}${path.sep}`))
    throw new Error(`Artifact path escapes stage: ${artifact.path}`);
  const stat = await lstat(filename);
  if (!stat.isFile() || (await realpath(filename)) !== filename)
    throw new Error(`Artifact is not a regular, contained file: ${artifact.path}`);
  if (!Number.isSafeInteger(artifact.bytes) || artifact.bytes < 1 || stat.size !== artifact.bytes)
    throw new Error(`Artifact size mismatch: ${artifact.path}`);
  if (!/^[a-f0-9]{64}$/.test(artifact.sha256 ?? ''))
    throw new Error(`Artifact SHA-256 missing: ${artifact.path}`);
  if (!artifact.url || !/^https?:\/\//.test(artifact.url) || !Number.isFinite(Date.parse(artifact.fetchedAt)))
    throw new Error(`Artifact provenance missing: ${artifact.path}`);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filename)) hash.update(chunk);
  if (hash.digest('hex') !== artifact.sha256) throw new Error(`Artifact SHA-256 mismatch: ${artifact.path}`);
  return { ...artifact };
}

export function assessRuntimeHash(relative, baselineSha256, currentSha256, preserved = []) {
  if (baselineSha256 === currentSha256) return null;
  const exception = preserved.find(
    item =>
      item.path === relative &&
      item.baselineSha256 === baselineSha256 &&
      item.preservedSha256 === currentSha256 &&
      item.reason
  );
  if (!exception) throw new Error(`Runtime source changed without a reviewed hash record: ${relative}`);
  return { ...exception };
}

export function buildSummary({
  config,
  catalog,
  stages,
  historicalBrands = [],
  inputHashes,
  runtimeVerified,
  deviceFacts = null,
  runtimeDifferences = []
}) {
  if (!Array.isArray(catalog.records) || !catalog.records.length)
    throw new Error('Discovery catalog has no records');
  const coverage = catalog.coverage;
  if (
    !coverage?.complete ||
    coverage.expectedCount !== catalog.records.length ||
    coverage.receivedCount !== catalog.records.length ||
    coverage.uniqueIds !== catalog.records.length ||
    coverage.uniqueSlugs !== catalog.records.length ||
    catalog.recordCount !== catalog.records.length
  )
    throw new Error('Discovery coverage is incomplete or inconsistent');
  if (STAGES.some(stage => config.stageCompletion?.[stage] !== 'complete'))
    throw new Error('All acquisition stages must be explicitly finalized in pipeline.json');
  const ids = new Set();
  for (const record of catalog.records) {
    if (
      typeof record.brand !== 'string' ||
      !record.brand.trim() ||
      typeof record.model !== 'string' ||
      !record.model.trim()
    )
      throw new Error('Discovery record requires a real brand and model');
    if (record.brand === 'Brand name' || record.model === 'Model name Variant')
      throw new Error('Discovery contains loading placeholders');
    const key = record.slug || record.sourceUrl;
    if (!key || ids.has(key)) throw new Error(`Missing or duplicate discovery identity: ${key}`);
    ids.add(key);
  }
  const artifacts = stages.flatMap(stage =>
    stage.manifest.artifacts.map(item => ({ ...item, stage: stage.name }))
  );
  const downloaded = artifacts.filter(item => item.status === 'downloaded');
  const payloads = downloaded.filter(item => PAYLOAD_KINDS.has(item.kind));
  const unique = new Map(downloaded.map(item => [item.sha256, item.bytes]));
  const routes = stages
    .filter(stage => stage.name !== 'discovery')
    .flatMap(stage => (stage.manifest.brands ?? []).map(route => ({ ...route, stage: stage.name })));
  const brandGroups = new Map();
  for (const record of catalog.records) {
    const key = brandKey(record.brand);
    if (!brandGroups.has(key)) brandGroups.set(key, { brand: record.brand, count: 0 });
    brandGroups.get(key).count++;
  }
  const brandQueue = [...brandGroups.values()]
    .map(group => {
      const key = brandKey(group.brand);
      const matching = routes.filter(route =>
        [route.brand, ...(route.aliases ?? [])].filter(Boolean).some(name => brandKey(name) === key)
      );
      const matchingNames = new Set(
        matching
          .flatMap(route => [route.brand, ...(route.aliases ?? [])])
          .filter(Boolean)
          .map(brandKey)
      );
      matchingNames.add(key);
      const brandAssets = artifacts.filter(item => item.brand && matchingNames.has(brandKey(item.brand)));
      const acquired = brandAssets.filter(
        item => item.status === 'downloaded' && PAYLOAD_KINDS.has(item.kind)
      );
      const investigated =
        acquired.length > 0 ||
        matching.some(
          route =>
            !/failed|pending|unresolved|not-found/i.test(route.status ?? '') &&
            (route.sourceUrls ?? []).some(url =>
              brandAssets.some(
                item =>
                  item.status === 'downloaded' &&
                  ['source-page', 'web-entry'].includes(item.kind) &&
                  [item.url, item.finalUrl].includes(url)
              )
            )
        );
      const discoveryLinkCandidates = [
        ...new Set(
          catalog.records
            .filter(record => brandKey(record.brand) === key)
            .flatMap(record => (record.sourceAffiliateLinks ?? []).map(link => link.url))
        )
      ].sort();
      const history = historicalBrands.filter(route =>
        [route.brand, ...(route.aliases ?? [])].filter(Boolean).some(name => brandKey(name) === key)
      );
      return {
        brand: group.brand,
        modelCount: group.count,
        stage: acquired.length
          ? 'brand-artifacts-acquired-model-review-pending'
          : investigated
            ? 'official-route-investigated'
            : history.length
              ? 'historical-route-needs-refresh'
              : 'official-driver-search-pending',
        driverArtifactCount: acquired.length,
        investigated,
        discoveryLinkCandidates,
        discoveryLinkMeaning:
          'EloShapes affiliate links are unverified vendor or retailer leads, not confirmed official driver sources.',
        sourceUrls: [...new Set(matching.flatMap(route => route.sourceUrls ?? []))].sort(),
        routes: matching,
        historicalSourceUrls: [
          ...new Set(history.flatMap(route => (route.primarySources ?? []).map(source => source.url)))
        ].sort(),
        artifactRefs: acquired.map(item => `${item.stage}/${item.path}`),
        acquisitionIssues: brandAssets
          .filter(item => ['failed', 'deferred'].includes(item.status))
          .map(item => ({
            stage: item.stage,
            url: item.url,
            status: item.status,
            reason: item.reason ?? item.error ?? item.note ?? 'See stage manifest'
          })),
        hardwareVerified: false,
        writeEnabled: false
      };
    })
    .sort((a, b) => b.modelCount - a.modelCount || a.brand.localeCompare(b.brand, 'en'));
  const byBrand = new Map(brandQueue.map(item => [brandKey(item.brand), item]));
  const modelQueue = catalog.records.map(record => ({
    ...record,
    driverResearch: {
      brandStage: byBrand.get(brandKey(record.brand)).stage,
      brandArtifactRefs: byBrand.get(brandKey(record.brand)).artifactRefs,
      modelArtifactMapping: 'pending-exact-model-and-transport-review',
      evidenceMeaning:
        'Brand association provides a source route only; no package compatibility or USB identity is inferred.',
      hardwareVerified: false,
      writeEnabled: false
    }
  }));
  const counts = {
    discoveryRecords: catalog.records.length,
    discoveryPrimaryBrandNames: brandQueue.length,
    discoveryBrandNames: new Set(
      catalog.records
        .flatMap(record => (record.brands?.length ? record.brands : [record.brand]))
        .map(brandKey)
    ).size,
    brandNamesWithAcquiredDriverArtifacts: brandQueue.filter(item => item.driverArtifactCount).length,
    brandNamesWithInvestigatedRoutes: brandQueue.filter(item => item.investigated).length,
    brandNamesAwaitingOfficialSearch: brandQueue.filter(
      item => item.stage === 'official-driver-search-pending'
    ).length,
    downloadedFiles: downloaded.length,
    uniqueFileHashes: unique.size,
    downloadedBytes: downloaded.reduce((sum, item) => sum + item.bytes, 0),
    uniqueBytes: [...unique.values()].reduce((sum, value) => sum + value, 0),
    driverPayloadFiles: payloads.length,
    webPayloadFiles: payloads.filter(item => item.stage === 'web').length,
    desktopPackages: payloads.filter(
      item => item.stage === 'native' && ['desktop-installer', 'desktop-archive'].includes(item.kind)
    ).length,
    failedDownloads: artifacts.filter(item => item.status === 'failed').length,
    deferredDownloads: artifacts.filter(item => item.status === 'deferred').length,
    vendorDeviceDeclarations: deviceFacts?.records?.length ?? 0,
    hardwareVerifications: 0,
    newlyEnabledAdapters: 0
  };
  return {
    summary: {
      schemaVersion: 1,
      id: config.id,
      scope: config.scope,
      discoveryUrl: config.discoveryUrl,
      completion: payloads.length
        ? 'discovery-and-first-acquisition-wave-complete; remaining brands and exact model associations are queued'
        : 'discovery-complete; acquisition-returned-no-driver-payloads',
      counts,
      inputHashes,
      runtimeSourceUnchanged: runtimeVerified,
      preservedConcurrentRuntimeDifferences: runtimeDifferences,
      protocolSourceUnchanged: !runtimeDifferences.some(item => item.path.startsWith('lib/')),
      deviceFacts: deviceFacts
        ? {
            path: 'analysis/vendor-device-facts.json',
            counts: deviceFacts.counts ?? deviceFacts.summary,
            meaning: 'Vendor-declared model and transport identities; not hardware validation.'
          }
        : null,
      stages: stages.map(stage => ({
        name: stage.name,
        manifest: `${stage.name}/manifest.json`,
        ...stage.manifest.counts
      })),
      constraints: [
        'No installer executed or hardware connected by this pipeline.',
        'Static strings and brand matches never grant model compatibility or HID permissions.',
        'Downloaded vendor bytes remain in the ignored local run; redistribution rights are not inferred.',
        'Failed downloads remain acquisition failures, not evidence that a driver does not exist.'
      ]
    },
    brandQueue: { schemaVersion: 1, brands: brandQueue },
    modelQueue: { schemaVersion: 1, records: modelQueue }
  };
}

function markdown({ summary, brandQueue }) {
  const c = summary.counts;
  const escape = value =>
    String(value)
      .replace(/\|/g, '\\|')
      .replace(/[\r\n]+/g, ' ');
  return (
    `# Official driver acquisition · ${summary.id}\n\n` +
    `EloShapes is the discovery index. Official vendor pages establish driver provenance. Run state: ${summary.completion}. The queue explicitly retains remaining work.\n\n` +
    `- Mouse records: **${c.discoveryRecords}**; primary brands: **${c.discoveryPrimaryBrandNames}**; all brand names: **${c.discoveryBrandNames}** including collaboration partners. The queue groups by primary brand.\n` +
    `- Brand names with downloaded driver payloads: **${c.brandNamesWithAcquiredDriverArtifacts}**; investigated routes: **${c.brandNamesWithInvestigatedRoutes}**.\n` +
    `- Downloaded files: **${c.downloadedFiles}**, unique hashes: **${c.uniqueFileHashes}**, unique bytes: **${c.uniqueBytes.toLocaleString('en-US')}**.\n` +
    `- Web payload files: **${c.webPayloadFiles}**; desktop packages: **${c.desktopPackages}**. These are assets, not supported mouse counts.\n` +
    `- Failed attempts: **${c.failedDownloads}**; explicitly deferred downloads: **${c.deferredDownloads}**.\n` +
    `- Extracted vendor model/transport declarations: **${c.vendorDeviceDeclarations}**; see [device facts](analysis/vendor-device-facts.json).\n` +
    `- New hardware verification / enabled adapters: **0 / 0**. Protocol source unchanged: **${summary.protocolSourceUnchanged}**. Preserved concurrent UI differences: **${summary.preservedConcurrentRuntimeDifferences.length}** (exact old/new hashes in pipeline-summary.json).\n\n` +
    `## Continue this pipeline\n\n` +
    `1. Read [brand-queue.json](brand-queue.json) for official URLs, acquired artifacts, errors, and unsearched brands. [model-queue.json](model-queue.json) preserves all discovery rows.\n` +
    `2. Read each stage's manifest and README for the exact acquisition commands. All successful bytes have a retrieval time, URL, byte count and SHA-256.\n` +
    `3. Inspect archive members or WebHID calls, then map exact model, wired/receiver identity, collection, report ID, size and firmware version. Current brand joins are discovery aids only.\n` +
    `4. Rebuild: \`node scripts/driver-pipeline.mjs --run .mouselab-local/pipelines/${summary.id}\`. Verify offline: add \`--check\`.\n\n` +
    `## Brand queue\n\n| Brand | Models | Driver assets | Research stage |\n| --- | ---: | ---: | --- |\n` +
    brandQueue.brands
      .map(
        item => `| ${escape(item.brand)} | ${item.modelCount} | ${item.driverArtifactCount} | ${item.stage} |`
      )
      .join('\n') +
    '\n'
  );
}

export async function runPipeline({ run, check = false }) {
  const runRoot = path.resolve(PROJECT, run),
    inputHashes = [];
  async function input(relative) {
    const buffer = await readFile(path.join(runRoot, relative));
    inputHashes.push({ path: relative, sha256: sha(buffer) });
    return JSON.parse(buffer);
  }
  const config = await input('pipeline.json');
  const catalog = await input('discovery/catalog.json');
  const stages = [];
  for (const name of STAGES) {
    const manifest = await input(`${name}/manifest.json`);
    if (!Array.isArray(manifest.artifacts))
      throw new Error(`Missing artifacts array in ${name}/manifest.json`);
    for (const item of manifest.artifacts) await verifyArtifact(path.join(runRoot, name), item);
    stages.push({ name, manifest });
  }
  let deviceFacts = null;
  try {
    deviceFacts = await input('analysis/vendor-device-facts.json');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const baseline = await input('runtime-baseline.json');
  const runtimeDifferences = [];
  for (const [relative, hash] of Object.entries(baseline.files)) {
    const difference = assessRuntimeHash(
      relative,
      hash,
      sha(await readFile(path.join(PROJECT, relative))),
      config.preservedRuntimeDifferences
    );
    if (difference) runtimeDifferences.push(difference);
  }
  const historicalBuffer = await readFile(path.join(PROJECT, 'research/artifacts/brand-driver-sources.json'));
  inputHashes.push({
    path: 'project:research/artifacts/brand-driver-sources.json',
    sha256: sha(historicalBuffer)
  });
  const result = buildSummary({
    config,
    catalog,
    stages,
    historicalBrands: JSON.parse(historicalBuffer).brands,
    inputHashes,
    runtimeVerified: runtimeDifferences.length === 0,
    deviceFacts,
    runtimeDifferences
  });
  const outputs = {
    'pipeline-summary.json': json(result.summary),
    'brand-queue.json': json(result.brandQueue),
    'model-queue.json': json(result.modelQueue),
    'REPORT.md': markdown(result)
  };
  if (!check) await mkdir(runRoot, { recursive: true });
  for (const [name, content] of Object.entries(outputs)) {
    const filename = path.join(runRoot, name);
    if (check) {
      if ((await readFile(filename, 'utf8')) !== content) throw new Error(`Pipeline output stale: ${name}`);
    } else await writeFile(filename, content);
  }
  return result.summary;
}

async function main(args) {
  let run,
    check = false;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--check') check = true;
    else if (args[index] === '--run' && args[index + 1]) run = args[++index];
    else throw new Error('Usage: node scripts/driver-pipeline.mjs --run RUN_DIRECTORY [--check]');
  }
  if (!run)
    throw new Error('Explicit --run directory is required; no network or collector executes implicitly.');
  const summary = await runPipeline({ run, check });
  console.log(json({ id: summary.id, check, ...summary.counts }));
}

if (
  process.argv[1] &&
  [import.meta.url, new URL('../driver-pipeline.mjs', import.meta.url).href].includes(
    pathToFileURL(path.resolve(process.argv[1])).href
  )
) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
