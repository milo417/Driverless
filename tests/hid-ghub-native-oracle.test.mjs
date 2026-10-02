import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/hidpp-extended-codec.ts');
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/ghub-2202-native-oracle.json', import.meta.url), 'utf8')
);

test('G HUB native oracle retains its raw-container and machine-code provenance', () => {
  assert.equal(oracle.sourceSha256, '7a3813b91c52fffd746f98081a8dae7f230b3855342e4d11c712cc6d31768ae2');
  assert.equal(
    oracle.sourceContainerSha256,
    '9005c3f8e5f04e2f9d5de7bd97cbc1d986c506b7a3ff5fb5778704c5b9cabe3f'
  );
  assert.equal(
    oracle.functions.set.sha256,
    'b0cd54b3e9b5d22704b91d4a461a0c06626dc4ec48a7fbd27b8c1e47bfd4badf'
  );
  assert.equal(oracle.nativeInstructionsEmulated, true);
  assert.equal(oracle.vendorProcessExecuted, false);
  assert.equal(oracle.hardwareVerified, false);
});

for (const flags of Array.from({ length: 16 }, (_, index) => index))
  test(`G HUB native SET masks capabilities and packs BE axes: flags ${flags}`, () => {
    const capabilities = codec.decodeExtendedCapabilities(Uint8Array.of(0, 3, flags));
    const vectors = oracle.writeVectors.filter(vector => vector.flags === flags);
    assert.equal(vectors.length, 48);
    for (const vector of vectors) {
      assert.deepEqual(codec.encodeExtendedParameters(vector, capabilities), vector.nativeRequest);
    }
  });

test('G HUB native GET independently decodes current/default axes and retains raw zero', () => {
  assert.equal(oracle.readVectors.length, 3);
  for (const vector of oracle.readVectors) {
    const [x, defaultX, y, defaultY, lod] = vector.values;
    assert.deepEqual(codec.decodeExtendedParameters(Uint8Array.from(vector.reply)), {
      x,
      defaultX,
      y,
      defaultY,
      lod
    });
  }
});
