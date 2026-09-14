import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['server', 'tests'].flatMap(directory => readdirSync(new URL(`../${directory}/`, import.meta.url))
  .filter(name => name.endsWith('.test.mjs')).sort().map(name => `${directory}/${name}`));
const steps = [
  ['TypeScript', 'node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false'],
  ['VPS client', 'node_modules/vite/bin/vite.js', 'build', '--config', 'vite.vps.config.ts'],
  ['VPS SSR runtime', 'scripts/build-website-release.mjs'],
  ['Application tests', '--test', '--test-concurrency=1', ...files],
  ['Research snapshot', 'scripts/research-run.mjs', '--check'],
  ['Driver coverage snapshot', 'scripts/driver-coverage.mjs', '--check'],
  ['Cloudflare gateway upload', 'node_modules/wrangler/bin/wrangler.js', 'deploy', '--config', 'wrangler.jsonc', '--dry-run', '--experimental-provision=false'],
];
for (const [label, ...args] of steps) {
  console.log(`\n[verify] ${label}`);
  const result = spawnSync(process.execPath, args, {
    cwd: root, stdio: 'inherit', timeout: 300000,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false' },
  });
  if (result.error || result.status !== 0) {
    console.error(`[verify] Failed: ${label}`, result.error?.message || '');
    process.exit(result.status || 1);
  }
}
console.log('\n[verify] Complete. Physical-device testing is still required.');
if (!process.env.TEST_DATABASE_URL) console.log('[verify] Real PostgreSQL integration was skipped: TEST_DATABASE_URL is not set.');
