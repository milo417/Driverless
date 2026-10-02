import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { directoryDigest } from '../scripts/build-website-release.mjs';
import { assertLiveReleaseMatches, assertLocalBuildMatches } from '../scripts/deploy-gateway.mjs';

// The gateway step's refusals, without Wrangler or a server: ssh is a stand-in.

const root = fileURLToPath(new URL('..', import.meta.url));
const release = 'release-20260923T120000000Z';
const commit = 'a'.repeat(40);
const clientAssets = 'c'.repeat(64);
const manifest = {
  release,
  file: join(root, 'outputs', `${release}.tgz`),
  commit,
  dirty: false,
  clientAssets
};
const cleanCheckout = { current: { commit, dirty: false }, clientAssets };
let workspace;

before(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'driverless-gateway-'));
});
after(() => rm(workspace, { recursive: true, force: true }));

test('the gateway uploads only from a clean checkout of the release with its recorded client assets', () => {
  assert.doesNotThrow(() => assertLocalBuildMatches(manifest, cleanCheckout));
  // An edit made after the build would be bundled into the Worker.
  assert.throws(
    () => assertLocalBuildMatches(manifest, { ...cleanCheckout, current: { commit, dirty: true } }),
    /working tree has uncommitted changes/
  );
  assert.throws(
    () =>
      assertLocalBuildMatches(manifest, {
        ...cleanCheckout,
        current: { commit: 'b'.repeat(40), dirty: false }
      }),
    /HEAD is bbbbbbbbbbbb/
  );
  // dist-website/client rebuilt after the release, or a release built before digests existed.
  assert.throws(
    () => assertLocalBuildMatches(manifest, { ...cleanCheckout, clientAssets: 'd'.repeat(64) }),
    /not the build recorded in release-20260923T120000000Z/
  );
  assert.throws(
    () => assertLocalBuildMatches({ ...manifest, clientAssets: undefined }, cleanCheckout),
    /not the build recorded/
  );
});

test('the gateway refuses when the VPS runs another commit', () => {
  assert.doesNotThrow(() => assertLiveReleaseMatches(manifest, { release, commit }));
  // A rebuild of the live commit may publish its gateway; the release name may differ.
  assert.doesNotThrow(() =>
    assertLiveReleaseMatches(manifest, { release: 'release-20260922T120000000Z', commit })
  );
  assert.throws(
    () =>
      assertLiveReleaseMatches(manifest, { release: 'release-20260924T120000000Z', commit: 'e'.repeat(40) }),
    /VPS runs release-20260924T120000000Z \(eeeeeeeeeeee\), not aaaaaaaaaaaa/
  );
});

test('the client asset digest changes with any file content or name', async () => {
  const assets = join(workspace, 'client');
  await mkdir(join(assets, 'assets'), { recursive: true });
  await writeFile(join(assets, 'assets/app-1234.js'), 'console.log(1);\n');
  await writeFile(join(assets, 'favicon.svg'), '<svg/>\n');
  const original = await directoryDigest(assets);
  assert.match(original, /^[0-9a-f]{64}$/);
  assert.equal(await directoryDigest(assets), original);
  await writeFile(join(assets, 'favicon.svg'), '<svg />\n');
  const edited = await directoryDigest(assets);
  assert.notEqual(edited, original);
  await rename(join(assets, 'assets/app-1234.js'), join(assets, 'assets/app-5678.js'));
  assert.notEqual(await directoryDigest(assets), edited);
});
