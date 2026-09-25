import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import { copyDependencyClosure } from './lib/runtime-dependency-closure.mjs';

const projectRoot = resolve(import.meta.dirname, '..');
const stamp = new Date().toISOString().replace(/[-:.]/g, '');
const release = `website-${stamp}`;
const releaseRoot = resolve(projectRoot, 'outputs', release);
const archive = `${releaseRoot}.tgz`;

run(process.execPath, [resolve(projectRoot, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.ssr.config.ts'], projectRoot);

await mkdir(join(releaseRoot, 'server'), { recursive: true });
await cp(resolve(projectRoot, 'server/website.mjs'), join(releaseRoot, 'server/website.mjs'));
await cp(resolve(projectRoot, 'dist-website'), join(releaseRoot, 'dist-website'), {
  recursive: true,
  filter: runtimeFileFilter(resolve(projectRoot, 'dist-website')),
});

const externals = JSON.parse(await readFile(resolve(projectRoot, 'dist-website/server/vinext-externals.json'), 'utf8'));
await copyDependencyClosure(externals, releaseRoot, projectRoot);
await writeFile(join(releaseRoot, 'package.json'), `${JSON.stringify({
  name: 'mouselab-website-runtime',
  version: '0.1.0',
  private: true,
  type: 'module',
  engines: { node: '>=22.13.0' },
}, null, 2)}\n`);

run(process.execPath, [resolve(projectRoot, 'scripts/smoke-website-release.mjs'), releaseRoot], projectRoot);
run('tar', [
  ...(process.platform === 'darwin' ? ['--no-xattrs', '--no-mac-metadata'] : []),
  '-czf', archive, '-C', releaseRoot, '.',
], projectRoot);

await writeFile(resolve(projectRoot, 'outputs/latest-website-release.json'), `${JSON.stringify({ file: archive, release }, null, 2)}\n`);
console.log(archive);

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, env: { ...process.env, NODE_ENV: 'production' }, stdio: 'inherit', timeout: 300_000, killSignal: 'SIGKILL' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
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
