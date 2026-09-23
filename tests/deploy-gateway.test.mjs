import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { directoryDigest } from '../scripts/build-website-release.mjs';
import { assertLiveReleaseMatches, assertLocalBuildMatches, gatewayDeployArgs, readLiveRelease } from '../scripts/deploy-gateway.mjs';

// The gateway step's refusals, without Wrangler or a server: ssh is a stand-in.

const root = fileURLToPath(new URL('..', import.meta.url));
const release = 'release-20260923T120000000Z';
const commit = 'a'.repeat(40);
const clientAssets = 'c'.repeat(64);
const manifest = { release, file: join(root, 'outputs', `${release}.tgz`), commit, dirty: false, clientAssets };
const cleanCheckout = { current: { commit, dirty: false }, clientAssets };
let workspace;

before(async () => { workspace = await mkdtemp(join(tmpdir(), 'driverless-gateway-')); });
after(() => rm(workspace, { recursive: true, force: true }));

test('the gateway uploads only from a clean checkout of the release with its recorded client assets', () => {
  assert.doesNotThrow(() => assertLocalBuildMatches(manifest, cleanCheckout, root));
  // An edit made after the build would be bundled into the Worker.
  assert.throws(() => assertLocalBuildMatches(manifest, { ...cleanCheckout, current: { commit, dirty: true } }, root), /working tree has uncommitted changes/);
  assert.throws(() => assertLocalBuildMatches(manifest, { ...cleanCheckout, current: { commit: 'b'.repeat(40), dirty: false } }, root), /HEAD is bbbbbbbbbbbb/);
  // dist-website/client rebuilt after the release, or a release built before digests existed.
  assert.throws(() => assertLocalBuildMatches(manifest, { ...cleanCheckout, clientAssets: 'd'.repeat(64) }, root), /not the build recorded in release-20260923T120000000Z/);
  assert.throws(() => assertLocalBuildMatches({ ...manifest, clientAssets: undefined }, cleanCheckout, root), /not the build recorded/);
});

test('the gateway refuses when the VPS runs another commit', () => {
  assert.doesNotThrow(() => assertLiveReleaseMatches(manifest, { release, commit }));
  // A rebuild of the live commit may publish its gateway; the release name may differ.
  assert.doesNotThrow(() => assertLiveReleaseMatches(manifest, { release: 'release-20260922T120000000Z', commit }));
  assert.throws(() => assertLiveReleaseMatches(manifest, { release: 'release-20260924T120000000Z', commit: 'e'.repeat(40) }),
    /VPS runs release-20260924T120000000Z \(eeeeeeeeeeee\), not aaaaaaaaaaaa/);
});

test('the Worker version records the release and its commit', () => {
  const args = gatewayDeployArgs(manifest);
  assert.deepEqual(args.slice(0, 4), ['deploy', '--config', 'wrangler.jsonc', '--experimental-provision=false']);
  assert.equal(args[args.indexOf('--tag') + 1], 'aaaaaaaaaaaa');
  assert.equal(args[args.indexOf('--message') + 1], `${release} ${commit}`);
});

test('the live release is read over ssh from /opt/mouselab/current', async () => {
  const bin = join(workspace, 'bin');
  await mkdir(bin, { recursive: true });
  const calls = join(workspace, 'ssh-calls.log');
  // Records its arguments and prints the fixture; the host "unreachable" fails like ssh does.
  await writeFile(join(bin, 'ssh'), [
    '#!/bin/sh',
    `printf '%s\\n' "$*" >> '${calls}'`,
    'if [ "$3" = "unreachable" ]; then echo "ssh: connect to host unreachable: timed out" >&2; exit 255; fi',
    `printf '{"release":"${release}","commit":"${commit}"}'`,
  ].join('\n') + '\n');
  await chmod(join(bin, 'ssh'), 0o755);
  const savedPath = process.env.PATH;
  process.env.PATH = `${bin}:${savedPath}`;
  try {
    assert.deepEqual(readLiveRelease('CX23'), { release, commit });
    assert.throws(() => readLiveRelease('unreachable'), /Could not read the live release from unreachable: ssh: connect to host unreachable/);
  } finally { process.env.PATH = savedPath; }
  assert.equal((await readFile(calls, 'utf8')).split('\n')[0], '-o BatchMode=yes CX23 cat /opt/mouselab/current/release.json');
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
