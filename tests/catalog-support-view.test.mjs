import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile: false, appType: 'custom', optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false, ws: false}});
after(() => vite.close());
const {getCatalogOptionStatus, getCatalogSupportCounts, getCatalogFeatureCoverage} = await vite.ssrLoadModule('/lib/catalog-support-view.ts');
const {buildCatalogView, groupCatalogEntries} = await vite.ssrLoadModule('/lib/catalog-view.ts');

function match(features, {productId = 1, connection = 'wired', adapterId = 'fixture'} = {}) {
  return {vendorId: 0xffff, productId, connection, adapterId, features};
}
function option(status, matches = [], {productId = 1, connection = 'wired'} = {}) {
  return {key: `${connection}:${productId}`, identifier: {vendorId: 0xffff, productId}, connection, status, matches, entries: []};
}
function group(key, options) {
  return {key, name: key, brand: 'Fixture', brandKey: 'fixture', entries: [], options};
}

test('group status preserves the existing priority regardless of option order', () => {
  const priorities = ['experimental-controls', 'supported', 'experimental-readonly', 'not-adapted'];
  for (let i = 0; i < priorities.length; i++) {
    const options = priorities.slice(i).map(status => option(status));
    assert.equal(getCatalogOptionStatus(options), priorities[i]);
    assert.equal(getCatalogOptionStatus(options.toReversed()), priorities[i]);
  }
  assert.equal(getCatalogOptionStatus([]), 'not-adapted');
});

test('support counts classify each product once even when its USB options have several statuses', () => {
  const groups = [
    group('adjustable mixed', [option('supported'), option('experimental-readonly'), option('experimental-controls'), option('not-adapted')]),
    group('verified mixed', [option('experimental-readonly'), option('supported'), option('not-adapted')]),
    group('readonly mixed', [option('not-adapted'), option('experimental-readonly')]),
    group('unadapted', [option('not-adapted'), option('not-adapted')]),
    group('no options', []),
  ];
  const before = structuredClone(groups);
  const counts = getCatalogSupportCounts(groups);
  assert.deepEqual(counts, {total: 5, adjustable: 1, readonly: 1, unadapted: 2, verified: 1});
  assert.equal(counts.adjustable + counts.readonly + counts.unadapted + counts.verified, counts.total);
  assert.deepEqual(groups, before);
  assert.deepEqual(getCatalogSupportCounts([]), {total: 0, adjustable: 0, readonly: 0, unadapted: 0, verified: 0});
});

test('mixed USB connections show partial coverage rather than combining their features', () => {
  const wired = option('experimental-controls', [match(['read-dpi', 'write-dpi'])]);
  const receiverIdentity = {productId: 2, connection: 'receiver'};
  const receiver = option('experimental-readonly', [match(['read-dpi', 'read-battery'], receiverIdentity)], receiverIdentity);
  assert.equal(getCatalogFeatureCoverage([wired, receiver], 'read-dpi'), 'available');
  assert.equal(getCatalogFeatureCoverage([wired, receiver], 'write-dpi'), 'partial');
  assert.equal(getCatalogFeatureCoverage([wired, receiver], 'read-battery'), 'partial');
  assert.equal(getCatalogFeatureCoverage([wired, receiver], 'write-polling'), 'unavailable');
  assert.equal(getCatalogFeatureCoverage([wired], 'write-dpi'), 'available');
  assert.equal(getCatalogFeatureCoverage([receiver], 'write-dpi'), 'unavailable');
});

test('every candidate for the same USB option must support a feature for full coverage', () => {
  const candidates = [
    match(['read-dpi', 'write-dpi'], {adapterId: 'candidate-a'}),
    match(['read-dpi', 'read-battery'], {adapterId: 'candidate-b'}),
  ];
  const options = [option('experimental-controls', candidates)];
  const before = structuredClone(options);
  assert.equal(getCatalogFeatureCoverage(options, 'read-dpi'), 'available');
  assert.equal(getCatalogFeatureCoverage(options, 'write-dpi'), 'partial');
  assert.equal(getCatalogFeatureCoverage(options, 'read-battery'), 'partial');
  assert.equal(getCatalogFeatureCoverage(options, 'read-polling'), 'unavailable');
  assert.deepEqual(options, before);
});

test('unmatched options and empty inputs cannot receive full feature coverage', () => {
  const adjustable = option('experimental-controls', [match(['write-dpi'])]);
  const unmatched = option('not-adapted', [], {productId: 2, connection: 'receiver'});
  assert.equal(getCatalogFeatureCoverage([adjustable, unmatched], 'write-dpi'), 'partial');
  assert.equal(getCatalogFeatureCoverage([unmatched, adjustable], 'write-dpi'), 'partial');
  assert.equal(getCatalogFeatureCoverage([unmatched], 'write-dpi'), 'unavailable');
  assert.equal(getCatalogFeatureCoverage([option('supported')], 'write-dpi'), 'unavailable');
  assert.equal(getCatalogFeatureCoverage([option('experimental-controls', [match([])])], 'write-dpi'), 'unavailable');
  assert.equal(getCatalogFeatureCoverage([], 'write-dpi'), 'unavailable');
});

test('verified source evidence cannot promote runtime support or imply missing features', () => {
  const record = (id, vendorId, productId) => ({
    id, sourceId: 'verified-source', brand: 'Fixture', model: id, protocol: 'fixture',
    identifiers: [{vendorId, productId}], identityKind: 'usb-product', sourceUrl: 'https://example.com',
    upstreamStatus: 'verified', upstreamVerified: true, mouseLabStatus: 'catalog-only',
    capabilities: {'write-dpi': true, 'read-battery': true},
  });
  const groups = groupCatalogEntries(buildCatalogView([
    record('source-only', 0xffff, 0xffff),
    record('local-candidate', 0x046d, 0xc084),
  ], false));
  const unsupported = groups.find(item => item.name === 'source-only');
  const local = groups.find(item => item.name === 'local-candidate');
  assert.equal(getCatalogOptionStatus(unsupported.options), 'not-adapted');
  assert.equal(getCatalogFeatureCoverage(unsupported.options, 'write-dpi'), 'unavailable');
  assert.equal(getCatalogOptionStatus(local.options), 'experimental-controls');
  assert.equal(getCatalogFeatureCoverage(local.options, 'read-battery'), 'unavailable');
  assert.deepEqual(getCatalogSupportCounts(groups), {total: 2, adjustable: 1, readonly: 0, unadapted: 1, verified: 0});
});
