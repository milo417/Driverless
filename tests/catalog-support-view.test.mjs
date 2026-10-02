import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { getCatalogOptionStatus, getCatalogSupportCounts, getCatalogFeatureCoverage } =
  await vite.ssrLoadModule('/lib/catalog-support-view.ts');
const { buildCatalogView, groupCatalogEntries } = await vite.ssrLoadModule('/lib/catalog-view.ts');

function match(
  features,
  {
    readOnlyFeatures = [],
    conditionalFeatures = [],
    productId = 1,
    connection = 'wired',
    adapterId = 'fixture'
  } = {}
) {
  return {
    vendorId: 0xffff,
    productId,
    connection,
    adapterId,
    features,
    readOnlyFeatures,
    conditionalFeatures
  };
}
function option(status, matches = [], { productId = 1, connection = 'wired' } = {}) {
  return {
    key: `${connection}:${productId}`,
    identifier: { vendorId: 0xffff, productId },
    connection,
    status,
    matches,
    entries: []
  };
}
function group(key, options) {
  return { key, name: key, brand: 'Fixture', brandKey: 'fixture', entries: [], options };
}

test('a setting is adjustable only when every matched endpoint guarantees write access', () => {
  const writable = option('supported', [match(['dpi', 'polling'])]);
  const readonly = option('read-only', [match(['dpi'], { readOnlyFeatures: ['dpi'] })]);
  const conditional = option('experimental-support', [match([], { conditionalFeatures: ['dpi'] })]);
  assert.equal(getCatalogFeatureCoverage([writable], 'dpi'), 'adjustable');
  assert.equal(getCatalogFeatureCoverage([readonly], 'dpi'), 'read-only');
  assert.equal(getCatalogFeatureCoverage([conditional], 'dpi'), 'conditional');
  assert.equal(getCatalogFeatureCoverage([writable], 'macros'), 'none');
  for (const other of [readonly, conditional, option('not-adapted')]) {
    assert.equal(getCatalogFeatureCoverage([writable, other], 'dpi'), 'conditional');
    assert.equal(getCatalogFeatureCoverage([other, writable], 'dpi'), 'conditional');
  }
});

test('model and connection differences do not make a supported product experimental', () => {
  const writable = option('supported', [match(['dpi'])]);
  const fixedRate = option('supported', [match(['dpi', 'polling'], { readOnlyFeatures: ['polling'] })]);
  const conditional = option('supported', [match([], { conditionalFeatures: ['lod'] })]);
  for (const options of [[writable, fixedRate], [writable, option('not-adapted')], [conditional]]) {
    assert.equal(getCatalogOptionStatus(options), 'supported');
    assert.equal(getCatalogOptionStatus(options.toReversed()), 'supported');
  }
  assert.equal(getCatalogFeatureCoverage([conditional], 'lod'), 'conditional');
  const issue = option('experimental-support', [match(['dpi'])]);
  assert.equal(getCatalogOptionStatus([writable, issue]), 'experimental-support');
  assert.equal(getCatalogOptionStatus([issue, writable]), 'experimental-support');
  assert.equal(
    getCatalogOptionStatus([option('read-only', [match(['dpi'], { readOnlyFeatures: ['dpi'] })])]),
    'read-only'
  );
  assert.equal(getCatalogOptionStatus([]), 'not-adapted');
});

test('support counts classify each product once without mutating source evidence', () => {
  const groups = [
    group('supported', [option('supported', [match(['dpi'])])]),
    group('experimental', [option('experimental-support', [match(['dpi'])]), option('not-adapted')]),
    group('readonly', [option('read-only', [match(['dpi'], { readOnlyFeatures: ['dpi'] })])]),
    group('unadapted', [option('not-adapted')])
  ];
  const before = structuredClone(groups);
  assert.deepEqual(getCatalogSupportCounts(groups), {
    total: 4,
    adjustable: 1,
    experimental: 1,
    readonly: 1,
    unadapted: 1,
    supported: 3
  });
  assert.deepEqual(groups, before);
});

test('different feature scopes for the same USB ID cannot produce a guaranteed check', () => {
  const options = [option('supported', [match(['dpi']), match([], { conditionalFeatures: ['dpi'] })])];
  assert.equal(getCatalogFeatureCoverage(options, 'dpi'), 'conditional');
  assert.equal(getCatalogOptionStatus(options), 'supported');
});

test('empty and unmatched options never claim a feature', () => {
  for (const options of [[], [option('not-adapted')], [option('supported', [match([])])]]) {
    assert.equal(getCatalogFeatureCoverage(options, 'dpi'), 'none');
  }
});

test('upstream capabilities cannot fabricate a locally unsupported setting', () => {
  const records = [
    {
      id: 'source-only',
      brand: 'Fixture',
      model: 'Unknown',
      protocol: 'unknown',
      identifiers: [{ vendorId: 65535, productId: 65535 }],
      identityKind: 'usb-product',
      sourceUrl: 'https://example.com',
      upstreamVerified: true,
      capabilities: { dpi: true, macros: true }
    }
  ];
  const groups = groupCatalogEntries(buildCatalogView(records, false));
  assert.equal(getCatalogOptionStatus(groups[0].options), 'not-adapted');
  assert.equal(getCatalogFeatureCoverage(groups[0].options, 'dpi'), 'none');
});
