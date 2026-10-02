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
const codec = await vite.ssrLoadModule('/lib/protocols/endgame-codec.ts');
const { ENDGAME_CANDIDATES } = await vite.ssrLoadModule('/lib/protocols/endgame-candidates.ts');
const oracle = JSON.parse(
  await readFile(new URL('./fixtures/endgame-op1-native-packer.json', import.meta.url), 'utf8')
);
const candidate = ENDGAME_CANDIDATES[0];
for (const [index, vector] of oracle.vectors.entries())
  test(`Endgame native byte-copy oracle ${index + 1}: ${vector.operation}`, () => {
    const payload = new Uint8Array(1040);
    payload[0] = 1;
    payload.set(Buffer.from(oracle.baselineHex, 'hex'), 15);
    const config = codec.readEndgameConfig(payload, candidate);
    assert.deepEqual(config.issues, []);
    let actual;
    if (vector.operation === 'dpi')
      actual = codec.encodeEndgameDpiStage(config, candidate, vector.stage, vector.value);
    else if (vector.operation === 'lod')
      actual = codec.encodeEndgameLiftOffDistance(config, candidate, vector.value);
    else if (vector.operation === 'motion-sync')
      actual = codec.encodeEndgameMotionSync(config, candidate, !!vector.value);
    else {
      const hz = 8000 / vector.value;
      if (!candidate.pollingRates.includes(hz)) {
        assert.throws(() => codec.encodeEndgamePolling(config, candidate, hz));
        return;
      }
      actual = codec.encodeEndgamePolling(config, candidate, hz);
    }
    assert.equal(Buffer.from(actual.expected).toString('hex'), vector.expectedHex);
    assert.deepEqual(actual.frame.slice(15, 1039), actual.expected);
    assert.equal(actual.frame[0], 17);
    assert.ok(actual.frame.slice(1, 15).every(byte => byte === 0));
    assert.equal(actual.frame[1039], 0);
  });
