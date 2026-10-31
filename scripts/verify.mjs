import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['server', 'tests'].flatMap(directory => readdirSync(new URL(`../${directory}/`, import.meta.url))
  .filter(name => name.endsWith('.test.mjs')).sort().map(name => `${directory}/${name}`));
const steps = [
  ['TypeScript', process.execPath, 'node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false'],
  ['VPS client', process.execPath, 'node_modules/vite/bin/vite.js', 'build', '--config', 'vite.vps.config.ts'],
  ['SSR test fixture', process.execPath, 'node_modules/vinext/dist/cli.js', 'build'],
  ['Application tests', process.execPath, '--test', '--test-concurrency=4', ...files],
  ['Offline Python tests', process.execPath, 'scripts/test-python.mjs'],
  ['Research snapshot', process.execPath, 'scripts/research-run.mjs', '--check'],
  ['Driver coverage snapshot', process.execPath, 'scripts/driver-coverage.mjs', '--check'],
  ['Runtime surface snapshot', process.execPath, 'scripts/runtime-surface.mjs', '--check'],
  ['Cloudflare production build', process.execPath, 'node_modules/vite/bin/vite.js', 'build', '--config', 'vite.edge.config.ts'],
];
for (const [label, command, ...args] of steps) {
  console.log(`\n[verify] ${label}`);
  const result = spawnSync(command, args, {
    // Protocol tests retain real transport settling delays; the complete suite
    // needs a larger budget than individual builds and snapshot checks.
    cwd: root, stdio: 'inherit', timeout: label === 'Application tests' ? 1800000 : 300000,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false' },
  });
  if (result.error || result.status !== 0) {
    console.error(`[verify] Failed: ${label}`, result.error?.message || '');
    process.exit(result.status || 1);
  }
}
console.log('\n[verify] Complete. Physical-device testing is still required.');
if (!process.env.TEST_DATABASE_URL) console.log('[verify] Real PostgreSQL integration was skipped: TEST_DATABASE_URL is not set.');
