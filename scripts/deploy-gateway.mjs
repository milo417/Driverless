// Publishes the Cloudflare Worker (worker/edge.ts) and its client assets for
// the release the VPS runs. `npm run deploy:website` calls it right after
// scripts/deploy-website.mjs; on its own it is `npm run deploy:gateway`.
//   node scripts/deploy-gateway.mjs      (MOUSELAB_SSH_HOST defaults to CX23)
// It uploads nothing unless this checkout is the release's commit with a clean
// working tree, dist-website/client is the build the release recorded, and the
// VPS runs that same commit. The Worker version is tagged with the commit, so
// `wrangler versions list` shows which release each gateway belongs to.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { directoryDigest, sourceRevision } from './build-website-release.mjs';
import { PRODUCTION_PATHS, assertDeployable, readLatestManifest, sshHost } from './deploy-website.mjs';

const projectRoot = resolve(import.meta.dirname, '..');
const shortCommit = commit => commit?.slice(0, 12) ?? 'unknown';

/** The Worker is bundled from this checkout: it must be the release's clean build. */
export function assertLocalBuildMatches(manifest, { current, clientAssets }) {
  assertDeployable(manifest, current);
  if (clientAssets !== manifest.clientAssets) {
    throw new Error(
      `dist-website/client is not the build recorded in ${manifest.release}. Rebuild and deploy the release again.`
    );
  }
}

/** The client assets must be the ones the pages rendered on the VPS reference. */
export function assertLiveReleaseMatches(manifest, live) {
  if (live.commit !== manifest.commit) {
    throw new Error(
      `The VPS runs ${live.release ?? 'an unknown release'} (${shortCommit(live.commit)}), not ${shortCommit(manifest.commit)}. ` +
        'Deploy this release to the VPS first (npm run deploy:website).'
    );
  }
}

/** Wrangler arguments. The version tag and message record the release. */
export function gatewayDeployArgs(manifest) {
  return [
    'deploy',
    '--config',
    'wrangler.jsonc',
    '--experimental-provision=false',
    '--tag',
    shortCommit(manifest.commit),
    '--message',
    `${manifest.release} ${manifest.commit}`
  ];
}

/** Reads release.json of the release /opt/mouselab/current points to. */
export function readLiveRelease(host) {
  const result = spawnSync(
    'ssh',
    ['-o', 'BatchMode=yes', host, `cat ${PRODUCTION_PATHS.root}/current/release.json`],
    { encoding: 'utf8' }
  );
  if (result.error || result.status !== 0) {
    throw new Error(
      `Could not read the live release from ${host}: ${result.error?.message ?? result.stderr.trim()}`
    );
  }
  return JSON.parse(result.stdout);
}

async function main() {
  const manifest = await readLatestManifest();
  const clientAssets = await directoryDigest(resolve(projectRoot, 'dist-website/client'));
  assertLocalBuildMatches(manifest, { current: sourceRevision(), clientAssets });
  assertLiveReleaseMatches(manifest, readLiveRelease(sshHost()));
  console.log(`Publishing the gateway for ${manifest.release} (commit ${manifest.commit})`);
  const wrangler = resolve(projectRoot, 'node_modules/wrangler/bin/wrangler.js');
  const result = spawnSync(process.execPath, [wrangler, ...gatewayDeployArgs(manifest)], {
    cwd: projectRoot,
    stdio: 'inherit'
  });
  if (result.error || result.status !== 0) {
    throw new Error(
      `wrangler deploy failed. The VPS already runs ${manifest.release}; fix the cause and run npm run deploy:gateway again (DEPLOY.md, section 4).`
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
