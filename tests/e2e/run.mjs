// npm run test:e2e
//
// 1. Builds the website the same way a release does (vite.ssr.config.ts).
// 2. Starts the production page renderer, server/website.mjs, on a free
//    loopback port. It serves the real /mouse page (app/mouse/page.tsx) and
//    needs no database or API: the device tab only calls the API after the
//    user opts into a lookup or a report.
// 3. Runs every tests/e2e/*.test.mjs file (or the files given on the command
//    line) with node --test, then stops the server. A failed test leaves a
//    screenshot in outputs/e2e/.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const here = fileURLToPath(new URL('./', import.meta.url));
const started = Date.now();
const seconds = () => ((Date.now() - started) / 1000).toFixed(1);
rmSync(join(root, 'outputs/e2e'), { recursive: true, force: true });

const build = spawnSync(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'vite.ssr.config.ts', '--logLevel', 'warn'], {
  cwd: root, encoding: 'utf8', timeout: 120_000,
});
if (build.status !== 0) {
  process.stderr.write(build.stdout + build.stderr);
  throw new Error(`Website build failed (${build.error?.message ?? build.signal ?? `exit ${build.status}`}).`);
}
console.log(`e2e: built the website in ${seconds()} s`);

// Production puts the Cloudflare Worker in front of this server and it adds
// this header to every request. The tests send it themselves.
const originToken = randomBytes(32).toString('hex');
const server = spawn(process.execPath, ['server/website.mjs'], {
  cwd: root,
  env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: '0', PUBLIC_ORIGIN: 'http://127.0.0.1', ORIGIN_SHARED_SECRET: originToken },
  stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
});

let testRun;
async function stopServer() {
  if (server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, 'exit');
  server.kill('SIGTERM');
  const timer = setTimeout(() => server.kill('SIGKILL'), 3000);
  await exited;
  clearTimeout(timer);
}
// node --test runs in its own process group, so this also stops the test
// file processes. Their Chrome instances exit when Playwright's pipe closes.
function stopTests() {
  try { process.kill(-testRun.pid, 'SIGKILL'); } catch { /* already gone */ }
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { if (testRun) stopTests(); server.kill('SIGKILL'); process.exit(130); });
}

const port = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('The website server did not start within 10 s.')), 10_000);
  server.once('error', reject);
  server.once('exit', code => reject(new Error(`The website server exited early (code ${code}).`)));
  server.once('message', message => {
    clearTimeout(timer);
    if (message?.type === 'ready') resolve(message.port);
    else reject(new Error('Unexpected message from the website server.'));
  });
}).catch(async error => { await stopServer(); throw error; });
const baseUrl = `http://127.0.0.1:${port}`;
console.log(`e2e: serving ${baseUrl}/mouse (${seconds()} s)`);

// Files run one at a time: the virtual device answers on timers, and five
// Chrome instances competing for the CPU made single tests three times slower.
// Arguments starting with -- go to node --test after this default, so
// --test-concurrency=4 or --test-name-pattern=unplug override or narrow it.
const flags = ['--test-concurrency=1', ...process.argv.slice(2).filter(arg => arg.startsWith('--'))];
const requested = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
const files = requested.length ? requested
  : readdirSync(here).filter(name => name.endsWith('.test.mjs')).sort().map(name => relative(root, join(here, name)));

// Each test has a 15 s limit, but a browser left open keeps a test process
// alive after its tests end. Stop the run rather than wait for the CI job limit.
const runLimitSeconds = 120;
const exitCode = await new Promise(resolve => {
  testRun = spawn(process.execPath, ['--test', '--test-reporter=spec', ...flags, ...files], {
    cwd: root,
    env: { ...process.env, E2E_BASE_URL: baseUrl, E2E_ORIGIN_TOKEN: originToken },
    stdio: 'inherit',
    detached: true,
  });
  const watchdog = setTimeout(() => {
    console.error(`e2e: the tests did not finish within ${runLimitSeconds} s; stopping them.`);
    stopTests();
  }, runLimitSeconds * 1000);
  testRun.once('exit', (code, signal) => { clearTimeout(watchdog); resolve(code ?? (signal ? 1 : 0)); });
});

await stopServer();
console.log(`e2e: finished in ${seconds()} s`);
process.exit(exitCode);
