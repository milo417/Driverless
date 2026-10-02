#!/usr/bin/env node
/** Normalize a public vendor research snapshot without fetching or executing vendor code. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const options = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i];
  if (!['--input', '--out'].includes(key) || !process.argv[i + 1])
    throw new Error(`Unknown/missing argument: ${key}`);
  options[key.slice(2)] = process.argv[i + 1];
}
const input = path.resolve(options.input ?? path.join(project, 'data/vendor-device-candidates.json'));
const bytes = await readFile(input);
const snapshot = JSON.parse(bytes);
assert.equal(snapshot.schemaVersion, 1, 'Unsupported source schema');
assert(Array.isArray(snapshot.sources) && Array.isArray(snapshot.candidates));
const revision = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
const fetchedAt = new Date(snapshot.observedAt).toISOString();
const sources = new Map(snapshot.sources.map(source => [source.id, source]));
// Each alias is the research snapshot's artifact key, not a guessed vendor URL.
const artifactUrls = {
  gwolves_catalog: 'https://www.mouse.fit/Config/env-models.json',
  lamzu_catalog: 'https://www.lamzu.net/Config/env-models.json',
  vgn_driver: 'https://hub.vgnlab.com.cn/assets/index-BKhMPvyo.js',
  ninjutso_common: 'https://www.ninjaforce.co/_nuxt/DnKJfvde.js',
  ksnake: 'https://x1a11.yjx2012.com/_next/static/chunks/app/page-8b304dfc1e30859a.js',
  zaunkoenig: 'https://zaunkoenig.co/zaunkoenfigurator'
};
const canonicalBrands = { LAMZU: 'Lamzu', KSnake: 'K-snake' };
const records = snapshot.candidates
  .map(candidate => {
    assert.equal(typeof candidate.id, 'string');
    assert.equal(typeof candidate.brand, 'string');
    assert.equal(typeof candidate.model, 'string');
    const origin = sources.get(candidate.sourceId);
    assert(origin, `Unknown source ${candidate.sourceId}`);
    const alias = candidate.sourceLocator.split('#')[0];
    const sourceUrl = artifactUrls[alias];
    assert(sourceUrl, `No audited artifact URL for ${alias}; review this new source before importing`);
    const artifact = origin.artifacts.find(item => item.url === sourceUrl);
    assert(
      artifact && artifact.status === 200 && artifact.partial === false,
      `Missing complete artifact evidence: ${sourceUrl}`
    );
    assert(/^[a-f0-9]{64}$/.test(artifact.sha256), 'Artifact must have a SHA-256');
    const identifier = { vendorId: candidate.vendorId, productId: candidate.productId };
    for (const key of ['usagePage', 'usage'])
      if (candidate[key] !== undefined) identifier[key] = candidate[key];
    for (const [key, value] of Object.entries(identifier))
      assert(Number.isInteger(value) && value >= 0 && value <= 65535, `Invalid ${key}: ${candidate.id}`);
    identifier.vendorIdHex = `0x${candidate.vendorId.toString(16).padStart(4, '0')}`;
    identifier.productIdHex = `0x${candidate.productId.toString(16).padStart(4, '0')}`;
    assert.equal(candidate.usbId, `${identifier.vendorIdHex.slice(2)}:${identifier.productIdHex.slice(2)}`);
    const evidence = [
      {
        kind: 'vendor-public-artifact',
        url: sourceUrl,
        sha256: artifact.sha256,
        locator: candidate.sourceLocator
      }
    ];
    if (candidate.upstreamEvidence)
      evidence.push({ kind: 'upstream-model-label', url: candidate.upstreamEvidence });
    const ambiguity = snapshot.ambiguousIdentities.find(item => item.usbId === candidate.usbId) ?? null;
    assert.equal(Boolean(ambiguity), candidate.ambiguousIdentity);
    return {
      id: `vendor-${candidate.id}`,
      brand: canonicalBrands[candidate.brand] ?? candidate.brand,
      model: candidate.model,
      // A controller class name/new-protocol flag is not a reviewed wire protocol identifier.
      protocol: 'not-declared',
      identifiers: [identifier],
      identityKind: 'vendor-declared-transport',
      declaredConnection: candidate.declaredConnection,
      identifierRelationship: ambiguity ? 'ambiguous-vendor-declaration' : 'vendor-declaration',
      ambiguousIdentity: Boolean(ambiguity),
      ...(ambiguity ? { matchingAmbiguity: ambiguity } : {}),
      sourceUrl,
      source: {
        kind: 'vendor-public-artifact',
        sourceId: candidate.sourceId,
        panelUrl: origin.panelUrl,
        locator: candidate.sourceLocator,
        artifactSha256: artifact.sha256,
        declaredBrand: candidate.brand,
        modelEvidence: candidate.modelEvidence,
        observedAt: fetchedAt
      },
      upstreamStatus: 'not-stated',
      upstreamVerified: null,
      upstreamVerifiedField: null,
      verificationBasis: 'vendor-declaration-is-not-hardware-validation',
      mouseLabStatus: 'catalog-only',
      capabilities: {
        declaredConnection: candidate.declaredConnection,
        vendorDeclaration: candidate.vendorDeclaration
      },
      evidence,
      note: 'Vendor-declared research candidate. No Driverless driver or hardware validation; a USB identity match alone is not sufficient for setting writes.'
    };
  })
  .sort(
    (a, b) =>
      a.brand.localeCompare(b.brand, 'en') ||
      a.model.localeCompare(b.model, 'en') ||
      a.id.localeCompare(b.id, 'en')
  );
assert.equal(new Set(records.map(record => record.id)).size, records.length, 'Duplicate source record ID');
assert.equal(records.length, snapshot.statistics.candidateCount, 'Candidate count changed');
assert(records.every(record => record.upstreamVerified === null && record.mouseLabStatus === 'catalog-only'));
const uniqueUsbIds = new Set(
  records.flatMap(record => record.identifiers.map(id => `${id.vendorId}:${id.productId}`))
);
assert.equal(uniqueUsbIds.size, snapshot.statistics.uniqueUsbIdentities);
const output = {
  schemaVersion: 1,
  id: 'vendor-public-catalog',
  name: '厂商公开目录',
  sourceKind: 'vendor-public-snapshot',
  repository: null,
  commit: null,
  revision,
  sourceUrls: snapshot.sources.map(source => source.panelUrl),
  fetchedAt,
  license: {
    status: 'not-assessed',
    note: 'Public vendor identifiers and declarations only. Public availability is not a license for the vendor driver implementation; no vendor bundle or packet implementation is redistributed by this export.'
  },
  counts: {
    records: records.length,
    distinctBrandNames: new Set(records.map(record => record.brand)).size,
    distinctModelLabels: new Set(records.map(record => `${record.brand}:${record.model}`)).size,
    uniqueUsbIdentities: uniqueUsbIds.size,
    ambiguousUsbIdentities: snapshot.ambiguousIdentities.length,
    upstreamVerified: 0,
    upstreamUnverified: 0,
    upstreamVerificationNotStated: records.length
  },
  input: {
    path: path.relative(project, input),
    sha256: revision.slice('sha256:'.length),
    sourceSchemaVersion: snapshot.schemaVersion
  },
  artifacts: snapshot.sources.map(source => ({
    id: source.id,
    panelUrl: source.panelUrl,
    artifacts: source.artifacts.map(({ url, finalUrl, sha256, decodedBytes, partial, status }) => ({
      url,
      finalUrl,
      sha256,
      decodedBytes,
      partial,
      status
    }))
  })),
  ambiguitySummary: snapshot.ambiguousIdentities,
  excludedDeclarations: snapshot.excludedDeclarations,
  findings: snapshot.findings,
  records
};
const out = path.resolve(options.out ?? path.join(project, 'data/upstream/vendor-catalog.json'));
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, JSON.stringify(output, null, 2) + '\n');
console.log(JSON.stringify({ output: out, revision, counts: output.counts }, null, 2));
