import { spawn } from 'node:child_process';
import {
  closeSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readSync,
  writeFileSync
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
export const FILE_TIMEOUT_MS = 300_000;
export const TEST_CONCURRENCY = 2;

// Measured slow files only; protocol timing stays unchanged.
const FILE_TIMEOUTS = new Map([['tests/hid-razer.test.mjs', 900_000]]);
export function testTimeoutMs(file) {
  return FILE_TIMEOUTS.get(file) ?? FILE_TIMEOUT_MS;
}

export function discoverTestFiles(cwd = root) {
  return ['server', 'tests']
    .flatMap(directory =>
      readdirSync(join(cwd, directory), { withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.test.mjs'))
        .map(entry => `${directory}/${entry.name}`)
    )
    .sort();
}

export function selectShard(files, shard = '1/1') {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(shard);
  if (!match) throw new Error('Shard must be INDEX/COUNT, with 1 <= INDEX <= COUNT.');
  const [, index, count] = match.map(Number);
  if (index > count) throw new Error('Invalid shard range.');
  return files.filter((_, offset) => offset % count === index - 1);
}

// A file deadline includes module loading and teardown. A passing last subtest
// is not enough: the child must exit normally. Descendants share a process group
// so Vite/esbuild, HTTP servers and leaked test children cannot escape cleanup.
export function runBounded(
  command,
  args,
  {
    cwd = root,
    env = process.env,
    timeoutMs = FILE_TIMEOUT_MS,
    graceMs = 1_000,
    stdio = 'inherit',
    signal
  } = {}
) {
  const started = performance.now();
  if (signal?.aborted)
    return Promise.resolve({
      status: 'cancelled',
      exitCode: 130,
      childExitCode: null,
      signal: null,
      durationMs: 0
    });
  return new Promise(resolveResult => {
    const child = spawn(command, args, { cwd, env, stdio, detached: true });
    let timedOut = false,
      cancelled = false,
      error = null,
      killTimer;
    const send = value => {
      if (!child.pid) return;
      try {
        process.kill(-child.pid, value);
      } catch (cause) {
        if (cause.code !== 'ESRCH') error ??= cause.message;
      }
    };
    const terminate = () => {
      if (killTimer) return;
      send('SIGTERM');
      killTimer = setTimeout(() => send('SIGKILL'), graceMs);
    };
    const onAbort = () => {
      cancelled = true;
      terminate();
    };
    const deadline = setTimeout(() => {
      timedOut = true;
      terminate();
    }, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.once('error', cause => {
      error = cause.message;
    });
    child.once('close', (code, childSignal) => {
      // A leader may exit on TERM while its descendants ignore TERM. Clean the
      // group even on ordinary exit; these are scoped verification processes.
      send('SIGKILL');
      clearTimeout(deadline);
      clearTimeout(killTimer);
      signal?.removeEventListener('abort', onAbort);
      const status = timedOut
        ? 'timed-out'
        : cancelled
          ? 'cancelled'
          : error
            ? 'spawn-error'
            : code === 0 && !childSignal
              ? 'passed'
              : 'failed';
      resolveResult({
        status,
        exitCode: timedOut ? 124 : cancelled ? 130 : code === 0 && status === 'passed' ? 0 : code || 1,
        childExitCode: code,
        signal: childSignal,
        error,
        durationMs: Math.round(performance.now() - started)
      });
    });
  });
}

function logTail(file) {
  const fd = openSync(file, 'r');
  try {
    const size = fstatSync(fd).size;
    const bytes = Buffer.alloc(Math.min(size, 65_536));
    readSync(fd, bytes, 0, bytes.length, Math.max(0, size - bytes.length));
    return bytes.toString('utf8');
  } finally {
    closeSync(fd);
  }
}

export async function runTests(files, { cwd = root, logDir, signal, env = process.env } = {}) {
  const rows = files.map(file => ({ file, status: 'queued', timeoutMs: testTimeoutMs(file) }));
  if (!logDir) {
    const parent = join(cwd, 'outputs/verify-tests');
    mkdirSync(parent, { recursive: true });
    logDir = mkdtempSync(join(parent, 'run-'));
  }
  mkdirSync(logDir, { recursive: true });
  // Fresh CLI runners must not inherit node:test worker context.
  const childEnv = { ...env };
  delete childEnv.NODE_TEST_CONTEXT;
  const summary = () =>
    writeFileSync(
      join(logDir, 'summary.json'),
      JSON.stringify(
        { concurrency: TEST_CONCURRENCY, defaultTimeoutMs: FILE_TIMEOUT_MS, files: rows },
        null,
        2
      ) + '\n'
    );
  summary();
  let next = 0;
  async function worker() {
    while (next < rows.length && !signal?.aborted) {
      const row = rows[next++];
      row.status = 'running';
      row.startedAt = new Date().toISOString();
      row.log = row.file.replaceAll('/', '__') + '.tap';
      summary();
      console.log(`[verify] START ${row.file} (timeout=${row.timeoutMs}ms)`);
      const fd = openSync(join(logDir, row.log), 'w');
      try {
        Object.assign(
          row,
          await runBounded(
            process.execPath,
            ['--test', '--test-reporter=tap', '--test-concurrency=1', row.file],
            { cwd, env: childEnv, timeoutMs: row.timeoutMs, signal, stdio: ['ignore', fd, fd] }
          )
        );
      } finally {
        closeSync(fd);
      }
      const tail = logTail(join(logDir, row.log));
      const count = /^# tests (\d+)$/m.exec(tail);
      row.tests = count ? Number(count[1]) : null;
      if (row.status === 'passed' && !row.tests) {
        row.status = 'missing-test-summary';
        row.exitCode = 1;
      }
      row.completedAt = new Date().toISOString();
      summary();
      console.log(
        `[verify] ${row.status.toUpperCase()} ${row.file} (${row.durationMs}ms, timeout=${row.timeoutMs}ms, tests=${row.tests ?? 'unfinished'})`
      );
      if (row.exitCode !== 0) console.error(tail.slice(-8_192));
    }
  }
  await Promise.all(Array.from({ length: Math.min(TEST_CONCURRENCY, rows.length) }, worker));
  summary();
  console.log(`[verify] Test logs and file outcomes: ${logDir}`);
  return {
    rows,
    logDir,
    exitCode: rows.every(row => row.status === 'passed') ? 0 : signal?.aborted ? 130 : 1
  };
}

async function main(args) {
  let testsOnly = false,
    shard = '1/1';
  for (const arg of args) {
    if (arg === '--tests-only') testsOnly = true;
    else if (arg.startsWith('--shard=')) shard = arg.slice('--shard='.length);
    else throw new Error(`Unknown argument: ${arg}`);
  }
  const all = discoverTestFiles();
  const files = selectShard(all, shard);
  if (!files.length) throw new Error('The selected test shard is empty.');
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false' };
  const step = async (label, ...command) => {
    console.log(`\n[verify] ${label}`);
    const result = await runBounded(process.execPath, command, { env, signal: controller.signal });
    if (result.exitCode !== 0)
      throw Object.assign(new Error(`[verify] ${label}: ${JSON.stringify(result)}`), {
        exitCode: result.exitCode
      });
  };
  try {
    if (!testsOnly) {
      // Research snapshots and research/tests run in the Protocol research workflow.
      await step('TypeScript', 'node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false');
      await step(
        'Server JavaScript',
        'node_modules/typescript/bin/tsc',
        '-p',
        'tsconfig.server.json',
        '--incremental',
        'false'
      );
      await step('VPS client', 'node_modules/vite/bin/vite.js', 'build', '--config', 'vite.vps.config.ts');
      await step('VPS SSR runtime', 'scripts/build-website-release.mjs');
    }
    console.log(
      `[verify] ${files.length}/${all.length} files; shard ${shard}; at most ${TEST_CONCURRENCY} file processes.`
    );
    console.log(
      `[verify] Database tests use ${process.env.TEST_DATABASE_URL ? 'TEST_DATABASE_URL' : 'a throwaway local PostgreSQL (embedded-postgres)'}.`
    );
    const result = await runTests(files, { env, signal: controller.signal });
    if (result.exitCode) {
      process.exitCode = result.exitCode;
      return;
    }
    if (!testsOnly)
      await step(
        'Cloudflare gateway upload',
        'node_modules/wrangler/bin/wrangler.js',
        'deploy',
        '--config',
        'wrangler.jsonc',
        '--dry-run',
        '--experimental-provision=false'
      );
    console.log(
      `[verify] ${testsOnly ? 'Test' : 'Verification'} shard ${shard} complete. Physical-device testing is still required.`
    );
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = error.exitCode || 1;
  });
}
