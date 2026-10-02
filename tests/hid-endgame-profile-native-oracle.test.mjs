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
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/endgame-profile-codec.ts');
const { ENDGAME_PROFILE_CANDIDATES } = await vite.ssrLoadModule(
  '/lib/protocols/endgame-profile-candidates.ts'
);
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/endgame-profile-native-oracle-v2.json', import.meta.url), 'utf8')
);
const pages = record =>
  Object.fromEntries(
    Object.entries(record).map(([page, hex]) => [page, Uint8Array.from(Buffer.from(hex, 'hex'))])
  );
const candidate = ENDGAME_PROFILE_CANDIDATES.find(item => item.productId === 0x1905);

for (const [index, vector] of oracle.vectors.entries()) {
  test(`Endgame profile shipped packer vector ${index + 1}: ${vector.change.kind}`, () => {
    const snapshot = codec.decodeEndgameProfilePages(pages(oracle.baseline.pages), candidate);
    const changed = codec.changeEndgameProfile(snapshot, candidate, vector.change);
    assert.deepEqual(changed, pages(vector.pages));
    assert.deepEqual(
      codec.encodeEndgameProfileSave(changed).map(frame => Buffer.from(frame).toString('hex')),
      vector.frames
    );
    assert.deepEqual(snapshot.pages, pages(oracle.baseline.pages));
  });
}
