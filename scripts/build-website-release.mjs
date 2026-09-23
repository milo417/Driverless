// Builds the single VPS release: the SSR website and the API, from one commit,
// in one directory that the deploy switches as a whole.
//   node scripts/build-website-release.mjs   ->  outputs/release-<stamp>.tgz
import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { copyDependencyClosure } from './lib/runtime-dependency-closure.mjs';

const projectRoot = resolve(import.meta.dirname, '..');

// Files the API needs at runtime, besides server/ and its npm packages.
export const API_RUNTIME_FILES = [
  'shared',
  'lib/protocol-capture.mjs',
  'data/upstream/openmouse-catalog.json',
  'data/upstream/vendor-catalog.json',
  'deployment/mouselab-api.service',
  'deployment/mouselab-website.service',
];
export const API_PACKAGES = ['pg', 'zod'];
// Every module the deploy starts or runs from the release must import cleanly.
const RELEASE_ENTRY_MODULES = ['server/api.mjs', 'server/postgres.mjs', 'server/compatibility.mjs', 'server/website-proxy.mjs', 'server/release-check.mjs'];

// A null status means signal/spawn failure, never successful packaging.
export function checkedProcess(command, args, { cwd, timeout = 60000, stdio = 'inherit', env = process.env } = {}) {
  const result = spawnSync(command, args, { cwd, env, stdio, timeout, killSignal: 'SIGKILL' });
  if (result.error || result.signal || result.status !== 0) {
    throw new Error(`${command} failed: ${result.error?.message || result.signal || `exit ${result.status}`}`);
  }
  return result;
}

// The commit a release is built from. Uncommitted or untracked files make it
// "dirty": such a build is fine for verification but is never deployed.
export function sourceRevision(cwd = projectRoot) {
  const git = args => spawnSync('git', args, { cwd, encoding: 'utf8' });
  const head = git(['rev-parse', 'HEAD']);
  const status = git(['status', '--porcelain']);
  if (head.status !== 0 || status.status !== 0) return { commit: null, dirty: true };
  return { commit: head.stdout.trim(), dirty: status.stdout.trim() !== '' };
}

async function copyWebsiteRuntime(releaseRoot) {
  const distRoot = resolve(projectRoot, 'dist-website');
  await cp(distRoot, join(releaseRoot, 'dist-website'), { recursive: true, filter: runtimeFileFilter(distRoot) });
}

export async function copyApiRuntime(releaseRoot) {
  // server/ holds both entry points: vps.mjs (API) and website.mjs (SSR).
  // Tests, notes and dotfiles (such as a stray .env) never enter a release.
  await cp(resolve(projectRoot, 'server'), join(releaseRoot, 'server'), {
    recursive: true,
    filter: source => !basename(source).startsWith('.') && !source.endsWith('.test.mjs') && !source.endsWith('.md'),
  });
  for (const path of API_RUNTIME_FILES) {
    await mkdir(dirname(join(releaseRoot, path)), { recursive: true });
    await cp(resolve(projectRoot, path), join(releaseRoot, path), { recursive: true });
  }
}

async function copyRuntimePackages(releaseRoot) {
  const externals = JSON.parse(await readFile(resolve(projectRoot, 'dist-website/server/vinext-externals.json'), 'utf8'));
  await copyDependencyClosure([...new Set([...externals, ...API_PACKAGES])], releaseRoot, projectRoot);
  await writeFile(join(releaseRoot, 'package.json'), `${JSON.stringify({
    name: 'mouselab-release',
    version: '0.1.0',
    private: true,
    type: 'module',
    engines: { node: '>=22.13.0' },
  }, null, 2)}\n`);
}

// Resolve the real import graph inside the standalone release, so a missing
// relative file or package fails the build instead of the deploy.
function checkReleaseImports(releaseRoot) {
  const imports = RELEASE_ENTRY_MODULES.map(path => `await import('./${path}');`).join(' ');
  checkedProcess(process.execPath, ['--input-type=module', '-e', imports], { cwd: releaseRoot, env: { PATH: process.env.PATH } });
}

function runtimeFileFilter(root) {
  return (source) => {
    const path = relative(root, source);
    if (!path) return true;
    const segments = path.split(sep);
    if (segments.includes('research')) return false;
    if (segments.some((segment) => segment.startsWith('.'))) return false;
    const name = basename(source);
    return !name.endsWith('.map') && !name.endsWith('.dot');
  };
}

async function main() {
  const revision = sourceRevision();
  const stamp = new Date().toISOString().replace(/[-:.]/g, '');
  const release = `release-${stamp}`;
  const releaseRoot = resolve(projectRoot, 'outputs', release);
  const archive = `${releaseRoot}.tgz`;
  const production = { ...process.env, NODE_ENV: 'production' };

  checkedProcess(process.execPath, [resolve(projectRoot, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.ssr.config.ts'],
    { cwd: projectRoot, env: production, timeout: 300_000 });
  await mkdir(releaseRoot, { recursive: true });
  await copyWebsiteRuntime(releaseRoot);
  await copyApiRuntime(releaseRoot);
  await copyRuntimePackages(releaseRoot);
  const manifest = { release, ...revision, builtAt: new Date().toISOString() };
  await writeFile(join(releaseRoot, 'release.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  checkReleaseImports(releaseRoot);

  checkedProcess(process.execPath, [resolve(projectRoot, 'scripts/smoke-website-release.mjs'), releaseRoot], { cwd: projectRoot, env: production, timeout: 300_000 });
  checkedProcess(process.execPath, [resolve(projectRoot, 'scripts/smoke-release.mjs'), releaseRoot], { cwd: projectRoot, timeout: 300_000 });
  checkedProcess('tar', [
    ...(process.platform === 'darwin' ? ['--no-xattrs', '--no-mac-metadata'] : []),
    '-czf', archive, '-C', releaseRoot, '.',
  ], { cwd: projectRoot, timeout: 300_000 });

  await writeFile(resolve(projectRoot, 'outputs/latest-release.json'), `${JSON.stringify({ file: archive, ...manifest }, null, 2)}\n`);
  console.log(`${archive} (commit ${revision.commit ?? 'unknown'}${revision.dirty ? ', dirty: not deployable' : ''})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
