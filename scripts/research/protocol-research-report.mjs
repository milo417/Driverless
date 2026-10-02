#!/usr/bin/env node
// Summarize independently verified research dimensions; never promote adapters.
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const inputPaths = {
  webCoverage: 'research/protocol-extraction/web/coverage.json',
  webCommands: 'research/protocol-extraction/web/commands.json',
  native: 'research/protocol-extraction/native/index.json',
  mainstream: 'research/protocol-extraction/sources/mainstream-acquisition-matrix.json',
  mainstreamFacts: 'research/protocol-extraction/sources/reviewed-operation-facts.json',
  openmouseCatalog: 'data/upstream/openmouse-catalog.json',
  openmouseComparison: 'research/protocol-extraction/openmouse/comparison.json',
  openmouseFacts: 'research/protocol-extraction/openmouse/reviewed-facts.json',
  openmouseReviewMigration: 'research/protocol-extraction/openmouse/review-migration.json'
};
const inputs = {},
  lineage = {};
for (const [key, relative] of Object.entries(inputPaths)) {
  const bytes = await fs.readFile(path.join(root, relative));
  inputs[key] = JSON.parse(bytes);
  lineage[key] = {
    path: relative,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    bytes: bytes.length
  };
}
const {
  webCoverage,
  webCommands,
  native,
  mainstream,
  mainstreamFacts,
  openmouseCatalog,
  openmouseComparison,
  openmouseFacts,
  openmouseReviewMigration
} = inputs;
if (!webCommands.facts.length || webCoverage.counts.reviewedFacts !== webCommands.facts.length)
  throw new Error('Web manual review is incomplete or counts disagree');
if (native.summary.reviewedFacts !== native.facts.length) throw new Error('Native fact count mismatch');
if (
  [...webCommands.facts, ...native.facts, ...mainstreamFacts.facts].some(
    f => f.hardwareVerified !== false || f.runtimeEnabled === true || f.writeEnabled === true
  )
)
  throw new Error('Static evidence cannot claim hardware verification or enable writes');
if (
  openmouseComparison.currentCommit !== openmouseCatalog.commit ||
  openmouseFacts.commit !== openmouseCatalog.commit ||
  openmouseReviewMigration.currentCommit !== openmouseCatalog.commit
)
  throw new Error('OpenMouse source lineage commit mismatch');
if (
  openmouseComparison.currentCounts.records !== openmouseCatalog.records.length ||
  openmouseCatalog.counts.records !== openmouseCatalog.records.length
)
  throw new Error('OpenMouse source record count mismatch');
if (
  openmouseComparison.families.reduce((n, f) => n + f.registryEntries.length, 0) !==
  openmouseCatalog.counts.driverRegistryEntries
)
  throw new Error('OpenMouse registry mapping incomplete');
if (
  openmouseFacts.facts.some(f => f.hardwareVerifiedByDriverless !== false || f.runtimeEnabled !== false) ||
  openmouseReviewMigration.hardwarePromotion !== false
)
  throw new Error('OpenMouse static import cannot claim hardware or runtime promotion');
const report = {
  schemaVersion: 1,
  observedAt: '2026-09-08',
  scope:
    'Static research only: frozen acquired web/native corpus, six selected missing official-source brands, and the pinned OpenMouse source comparison. This is not every EloShapes model or every mainstream driver; zero new hardware/runtime counts describe this static research, not separately performed KO-ONE live validation or runtime changes.',
  allMainstreamDriversReversed: false,
  newRuntimeAdapters: 0,
  newHardwareVerifiedModels: 0,
  countsAre:
    'Separate dimensions, not additive supported-device totals. Facts may concern transport, blocked implementations or prior evidence.',
  lineage,
  web: {
    ...webCoverage.counts,
    reviewedFacts: webCommands.facts.length,
    routes: webCoverage.routes.map(r => ({
      brandId: r.brandId,
      brand: r.brand,
      status: r.status,
      assets: r.assets,
      reviewedFacts: r.reviewedFacts.length,
      gaps: r.gaps
    }))
  },
  native: {
    ...native.summary,
    packages: native.packages.map(p => ({
      id: p.id,
      brand: p.brand,
      status: p.status,
      reviewedFacts: p.factIds.length,
      remaining: p.remaining
    }))
  },
  sourceRefresh: {
    selectedBrands: mainstream.selectedBrands.length,
    validSavedFiles: mainstream.selectedBrands.reduce((n, b) => n + b.newDownloadedFiles, 0),
    reviewedFacts: mainstreamFacts.facts.length,
    unsearchedBrands: mainstream.otherUnacquiredBrandsNotSearchedThisPass.length,
    brands: mainstream.selectedBrands.map(b => ({
      brand: b.brand,
      validSavedFiles: b.newDownloadedFiles,
      outcome: b.outcome
    }))
  },
  openmouse: {
    scope:
      'This pinned static import and comparison only; source records are not working devices or unique commercial models.',
    commit: openmouseCatalog.commit,
    previousCommit: openmouseComparison.oldCommit,
    sourceCatalogRecords: openmouseCatalog.records.length,
    protocolFamilies: openmouseComparison.families.length,
    registryEntries: openmouseCatalog.counts.driverRegistryEntries,
    discoveryFilters: openmouseCatalog.counts.discoveryFilters,
    reviewedFacts: openmouseFacts.facts.length,
    indexedMethods: openmouseComparison.methods.length,
    indexedSourceFiles: openmouseComparison.sourceManifest.length,
    reviewPointersMigrated: openmouseReviewMigration.mappings.length,
    preservedReviewModels: openmouseReviewMigration.totalReviewModels,
    newHardwareVerifiedModels: 0,
    newRuntimeAdapters: 0,
    licenseStatus: openmouseCatalog.license.status,
    comparisonReport: 'docs/reverse-engineering/openmouse-comparison.md'
  },
  capture: {
    source: 'lib/protocol-capture.mjs',
    standalone: 'public/research/driverless-capture.js',
    guide: 'docs/reverse-engineering/protocol-capture.md',
    inputReports: 'Off by default; explicit exclusive vendor IDs only',
    automaticHardwareCommands: false,
    automaticUpload: false,
    ingestion: '/api/v1/protocol-captures',
    productionDeployment: 'Not performed by this research task'
  }
};
const target = path.join(root, 'research/protocol-extraction/index.json');
const serialized = JSON.stringify(report, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if ((await fs.readFile(target, 'utf8')) !== serialized)
    throw new Error('Protocol research summary is stale; regenerate it');
  console.log('Protocol research summary matches all source indexes');
} else {
  await fs.writeFile(target, serialized);
  console.log(
    JSON.stringify(
      {
        web: webCoverage.counts,
        native: native.summary,
        sourceRefresh: {
          brands: report.sourceRefresh.selectedBrands,
          files: report.sourceRefresh.validSavedFiles,
          facts: report.sourceRefresh.reviewedFacts,
          unsearched: report.sourceRefresh.unsearchedBrands
        },
        openmouse: report.openmouse
      },
      null,
      2
    )
  );
}
