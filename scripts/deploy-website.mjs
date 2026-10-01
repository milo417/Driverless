// Deploys the release from `npm run build:website` to the VPS: the API and the
// website come from one archive built from one commit, and switch together.
//   node scripts/deploy-website.mjs      (MOUSELAB_SSH_HOST defaults to CX23)
// On the server, in order: take the deploy lock, unpack, migrate the database
// (logged; a failure stops the deploy before anything is switched), import the
// public catalogs, install the units from the release, switch
// /opt/mouselab/current, restart both services, run the release check, and
// roll back the switch if the check fails. scripts/deploy-gateway.mjs then
// publishes the matching Cloudflare Worker.
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sourceRevision } from './build-website-release.mjs';

const projectRoot = resolve(import.meta.dirname, '..');
const RELEASE_NAME = /^release-\d{8}T\d{9}Z$/;
const COMMIT = /^[0-9a-f]{40}$/;

export const PRODUCTION_PATHS = {
  root: '/opt/mouselab',
  systemd: '/etc/systemd/system',
  config: '/etc/mouselab',
  logs: '/var/log/mouselab',
  archives: '/tmp',
  lock: '/var/lock/mouselab-deploy',
};

export const sshHost = () => process.env.MOUSELAB_SSH_HOST || 'CX23';
const shortCommit = commit => commit?.slice(0, 12) ?? 'unknown';

/**
 * Refuses anything but a clean build of the commit that is checked out now, in
 * a clean working tree: the gateway step bundles worker/edge.ts and uploads
 * client assets from this checkout, so it must still be that commit.
 */
export function assertDeployable(manifest, current) {
  if (manifest.dirty) {
    throw new Error(`${manifest.release} was built from uncommitted changes. Commit them, rebuild and deploy again.`);
  }
  if (manifest.commit !== current.commit) {
    throw new Error(`${manifest.release} was built from ${shortCommit(manifest.commit)} but HEAD is ${shortCommit(current.commit)}. Rebuild before deploying.`);
  }
  if (current.dirty) {
    throw new Error('The working tree has uncommitted changes or untracked files. Commit or move them before deploying.');
  }
}

export async function readLatestManifest(root = projectRoot) {
  return JSON.parse(await readFile(resolve(root, 'outputs/latest-release.json'), 'utf8'));
}

/** The bash script the VPS runs as root. Every path comes from `paths`. */
export function remoteDeployScript({ release, commit }, paths = PRODUCTION_PATHS) {
  if (!RELEASE_NAME.test(release) || !COMMIT.test(commit)) throw new Error('Invalid release manifest.');
  return String.raw`set -euo pipefail
release='${release}'
commit='${commit}'
short_commit='${commit.slice(0, 12)}'
root='${paths.root}'
systemd='${paths.systemd}'
config='${paths.config}'
logs='${paths.logs}'
archive='${paths.archives}/${release}.tgz'
target="$root/releases/$release"
units='mouselab-api mouselab-website'
# Files this deploy replaces; a rollback restores them (or removes new ones).
# None of these paths contains a space.
replaced_files="$systemd/mouselab-api.service $systemd/mouselab-website.service $systemd/mouselab-api.service.d/website.conf $config/website.env"

install -d -m 750 "$logs"
log() { printf '[deploy %s %s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$release" "$*" | tee -a "$logs/deploys.log"; }
# Prefixes every line of a step's output with the release and commit, on screen and in $1.
log_output() { while IFS= read -r line || [ -n "$line" ]; do printf '[%s %s] %s\n' "$release" "$short_commit" "$line"; done | tee -a "$1"; }
as_service_user() { runuser -u mouselab --preserve-environment -- "$@"; }

# One deploy at a time. Another deploy's rollback would otherwise undo this
# one's switch. The kernel releases the lock when this script exits.
exec 9>'${paths.lock}'
if ! flock -n 9; then
  log "FAILED: another deploy holds ${paths.lock}. Nothing was changed."
  exit 1
fi

log "release $release, commit $commit"
install -d "$target"
tar --no-same-owner -xzf "$archive" -C "$target"
chown -R root:mouselab "$target"
chmod -R o-rwx "$target"
cd "$target"
set -a
. "$config/api.env"
set +a

# Database first. The running release keeps serving; a failed migration rolls
# back its own transaction and stops the deploy with nothing switched.
log "migrating the database"
if ! as_service_user node server/migrate.mjs 2>&1 | log_output "$logs/migrations.log"; then
  log "FAILED: database migration. The previous release is still running; nothing was switched."
  exit 1
fi
for catalog in openmouse-catalog.json vendor-catalog.json; do
  log "importing data/upstream/$catalog"
  if ! as_service_user node server/import-compatibility.mjs "data/upstream/$catalog" 2>&1 | log_output "$logs/migrations.log"; then
    log "FAILED: catalog import. The previous release is still running; nothing was switched."
    exit 1
  fi
done

previous=$(readlink "$root/current" || true)
# The backup holds website.env, which contains the origin secret. It is
# removed once the deploy succeeds or has been rolled back.
saved=$(mktemp -d "${paths.archives}/$release-rollback.XXXXXX")
for file in $replaced_files; do
  if [ -f "$file" ]; then mkdir -p "$saved$(dirname "$file")"; cp -p "$file" "$saved$file"; fi
done
rollback() {
  set +e
  log "FAILED: $1. Restoring the previous release: $previous"
  if [ -n "$previous" ]; then ln -sfn "$previous" "$root/current"; else rm -f "$root/current"; fi
  # A unit this deploy created is stopped and disabled before its file goes.
  for unit in $units; do
    if [ ! -f "$saved$systemd/$unit.service" ] && [ -f "$systemd/$unit.service" ]; then systemctl disable --now "$unit"; fi
  done
  for file in $replaced_files; do
    if [ -f "$saved$file" ]; then mkdir -p "$(dirname "$file")"; cp -p "$saved$file" "$file"; else rm -f "$file"; fi
  done
  systemctl daemon-reload
  for unit in $units; do
    if [ -f "$systemd/$unit.service" ]; then systemctl restart "$unit"; fi
  done
  rm -rf "$saved"
}
# Any failure from here on, including the release check, restores the previous release.
trap 'rollback "$BASH_COMMAND"; exit 1' ERR

# The website gets only what it needs, never database or admin credentials.
WEBSITE_ENV_FILE="$config/website.env" node --input-type=module <<'NODE'
import {writeFileSync,chmodSync} from 'node:fs';
const values={PUBLIC_ORIGIN:process.env.PUBLIC_ORIGIN,ORIGIN_SHARED_SECRET:process.env.ORIGIN_SHARED_SECRET,BACKEND_ORIGIN:'http://127.0.0.1:3000',HOST:'127.0.0.1',PORT:'3001'};
if(!values.ORIGIN_SHARED_SECRET||values.ORIGIN_SHARED_SECRET.length<32) throw new Error('Origin credential is missing');
writeFileSync(process.env.WEBSITE_ENV_FILE,Object.entries(values).map(([key,value])=>key+'='+JSON.stringify(value)).join('\n')+'\n',{mode:0o640});
chmodSync(process.env.WEBSITE_ENV_FILE,0o640);
NODE
chown root:mouselab "$config/website.env"
install -m 644 deployment/mouselab-api.service "$systemd/mouselab-api.service"
install -m 644 deployment/mouselab-website.service "$systemd/mouselab-website.service"
# WEBSITE_ORIGIN now lives in the API unit itself.
rm -f "$systemd/mouselab-api.service.d/website.conf"

log "switching $root/current to $release"
ln -sfn "$target" "$root/current"
systemctl daemon-reload
systemctl enable $units
systemctl restart $units
node server/release-check.mjs
trap - ERR
rm -rf "$saved"
rm -f "$archive"
log "release $release is live"
printf '%s\n' "$release"
`;
}

function run(command, args, input) {
  const result = spawnSync(command, args, { stdio: input ? ['pipe', 'inherit', 'inherit'] : 'inherit', ...(input ? { input } : {}) });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed (${result.signal ?? `exit ${result.status}`})`);
}

/**
 * The two commands that ship a release: copy the archive, then run the deploy
 * script as root. Building the script refuses a release name or commit that is
 * unsafe in the server's paths and shell, so a bad manifest stops here, before
 * scp writes anything.
 */
export function deployCommands(manifest, host) {
  const script = remoteDeployScript(manifest);
  return [
    { command: 'scp', args: ['-o', 'BatchMode=yes', '-q', manifest.file, `${host}:${PRODUCTION_PATHS.archives}/${manifest.release}.tgz`] },
    { command: 'ssh', args: ['-o', 'BatchMode=yes', host, 'bash -s'], input: script },
  ];
}

async function main() {
  const manifest = await readLatestManifest();
  assertDeployable(manifest, sourceRevision());
  const host = sshHost();
  const commands = deployCommands(manifest, host);
  console.log(`Deploying ${manifest.release} (commit ${manifest.commit}) to ${host}`);
  for (const { command, args, input } of commands) run(command, args, input);
  console.log('VPS release is live. Publish the matching gateway next: npm run deploy:gateway');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
