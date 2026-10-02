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
const { ADAPTER_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');

test('setting metadata keeps read-only features among the declared ones', () => {
  assert.ok(ADAPTER_CANDIDATES.length > 0);
  for (const adapter of ADAPTER_CANDIDATES) {
    const label = `${adapter.adapterId} ${adapter.vendorId.toString(16)}:${adapter.productId.toString(16)}`;
    for (const bucket of ['features', 'conditionalFeatures', 'readOnlyFeatures']) {
      assert.ok(Array.isArray(adapter[bucket]), `${label} missing ${bucket}`);
      assert.equal(new Set(adapter[bucket]).size, adapter[bucket].length, `${label} duplicates ${bucket}`);
    }
    assert.equal(
      adapter.features.filter(feature => adapter.conditionalFeatures.includes(feature)).length,
      0,
      `${label} overlaps evidence buckets`
    );
    const declared = new Set([...adapter.features, ...adapter.conditionalFeatures]);
    assert.ok(declared.size > 0, `${label} has no declared setting capability`);
    for (const feature of adapter.readOnlyFeatures)
      assert.ok(declared.has(feature), `${label} marks undeclared ${feature} read-only`);
    for (const feature of ['battery', 'firmware'])
      if (declared.has(feature))
        assert.ok(
          adapter.readOnlyFeatures.includes(feature),
          `${label} ${feature} telemetry must be read-only`
        );
    if (adapter.writeMode === 'read-only')
      assert.deepEqual(
        new Set(adapter.readOnlyFeatures),
        declared,
        `${label} exposes writable settings in read-only mode`
      );
  }
});
