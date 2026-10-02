import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, openSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { API_RUNTIME_FILES, checkedProcess, copyApiRuntime } from '../scripts/build-website-release.mjs';
import {
  discoverTestFiles,
  FILE_TIMEOUT_MS,
  runBounded,
  runTests,
  selectShard,
  TEST_CONCURRENCY
} from '../scripts/verify.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const isolatedEnv = { ...process.env, DATABASE_URL: '', TEST_DATABASE_URL: '', NODE_OPTIONS: '' };
async function temporary(t) {
  const path = await mkdtemp(join(tmpdir(), 'driverless-delivery-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
async function capture(t, command, args, options = {}) {
  const directory = await temporary(t);
  const log = join(directory, 'process.log');
  const fd = openSync(log, 'w');
  let result;
  try {
    result = await runBounded(command, args, { env: isolatedEnv, stdio: ['ignore', fd, fd], ...options });
  } finally {
    closeSync(fd);
  }
  return { ...result, output: await readFile(log, 'utf8') };
}

test('delivery: deterministic shards cover every discovered test exactly once', () => {
  const all = discoverTestFiles();
  assert.ok(all.length > 100);
  assert.ok(all.includes('server/api.test.mjs') && all.includes('tests/hid-koone.test.mjs'));
  const shards = [1, 2, 3, 4].map(index => selectShard(all, `${index}/4`));
  assert.deepEqual(shards.flat().sort(), all);
  assert.equal(new Set(shards.flat()).size, all.length);
  assert.ok(shards.every(files => files.length > 0));
  assert.equal(TEST_CONCURRENCY, 2);
  assert.equal(FILE_TIMEOUT_MS, 300_000);
  for (const shard of ['0/4', '5/4', '1/0', '1', '-1/4']) assert.throws(() => selectShard(all, shard));
});

test('delivery: packaging rejects signals, spawn errors, nonzero exits and deadlines', () => {
  assert.doesNotThrow(() => checkedProcess(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore' }));
  assert.throws(
    () => checkedProcess(process.execPath, ['-e', 'process.exit(7)'], { stdio: 'ignore' }),
    /exit 7/
  );
  assert.throws(
    () =>
      checkedProcess(process.execPath, ['-e', 'process.kill(process.pid,"SIGTERM")'], { stdio: 'ignore' }),
    /SIGTERM/
  );
  assert.throws(
    () => checkedProcess('driverless-command-that-does-not-exist', [], { stdio: 'ignore' }),
    /ENOENT/
  );
  assert.throws(
    () =>
      checkedProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', timeout: 250 }),
    /ETIMEDOUT/
  );
});

test(
  'delivery: process results distinguish failure, cancellation and timeout',
  { timeout: 10_000 },
  async () => {
    const run = (code, options = {}) =>
      runBounded(process.execPath, ['-e', code], { stdio: 'ignore', env: isolatedEnv, ...options });
    assert.equal((await run('process.exit(0)')).status, 'passed');
    assert.equal((await run('process.exit(7)')).exitCode, 7);
    const signalled = await run('process.kill(process.pid,"SIGTERM")');
    assert.equal(signalled.status, 'failed');
    assert.equal(signalled.childExitCode, null);
    assert.equal(signalled.signal, 'SIGTERM');
    const missing = await runBounded('driverless-command-that-does-not-exist', [], { stdio: 'ignore' });
    assert.equal(missing.status, 'spawn-error');
    assert.notEqual(missing.exitCode, 0);
    const timed = await run('process.on("SIGTERM",()=>{});setInterval(()=>{},1000)', {
      timeoutMs: 1000,
      graceMs: 100
    });
    assert.equal(timed.status, 'timed-out');
    assert.equal(timed.exitCode, 124);
    assert.equal(timed.signal, 'SIGKILL');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 250);
    try {
      assert.equal(
        (await run('setInterval(()=>{},1000)', { signal: controller.signal })).status,
        'cancelled'
      );
      assert.equal((await run('process.exit(0)', { signal: controller.signal })).status, 'cancelled');
    } finally {
      clearTimeout(timer);
    }
  }
);

test(
  'delivery: the queue records a failed file, then runs the remaining files',
  { timeout: 15_000 },
  async t => {
    const directory = await temporary(t);
    await mkdir(join(directory, 'tests'));
    const fixtures = {
      'a.test.mjs': `import test from 'node:test';test('pass',()=>{});`,
      'b.test.mjs': `import test from 'node:test';test('expected negative fixture',()=>{throw Error('fixture failure')});`,
      'c.test.mjs': `import test from 'node:test';test('remaining file',()=>{});`
    };
    for (const [name, source] of Object.entries(fixtures))
      await writeFile(join(directory, 'tests', name), source);
    const files = Object.keys(fixtures).map(name => 'tests/' + name);
    const env = { ...isolatedEnv, NODE_TEST_CONTEXT: 'child-v8' };
    const originalEnv = { ...env };
    const result = await runTests(files, { cwd: directory, logDir: join(directory, 'logs'), env });
    assert.deepEqual(env, originalEnv);
    assert.equal(result.exitCode, 1);
    assert.deepEqual(
      result.rows.map(row => row.status),
      ['passed', 'failed', 'passed']
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(result.logDir, 'summary.json'), 'utf8')).files,
      result.rows
    );
    assert.ok(result.rows.every(row => row.completedAt && row.startedAt));
  }
);

/** The lines of one job in a workflow file: from `  name:` to the next job at the same indent. */
function workflowJob(source, name) {
  const lines = source.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.notEqual(start, -1, `ci.yml has no ${name} job`);
  const end = lines.findIndex((line, index) => index > start && /^ {2}\S/.test(line));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

test('delivery: the required CI check passes only when the build and every test shard pass', async () => {
  const ci = await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(ci, /continue-on-error/);
  // Branch protection requires this check by name.
  const gate = workflowJob(ci, 'verify');
  assert.match(gate, /\n    name: Types, builds and database tests\n/);
  assert.match(gate, /\n    needs: \[build, checks\]\n/);
  assert.match(gate, /\n    if: always\(\)\n/);
  assert.match(gate, /run: test "\$BUILD_RESULT" = success && test "\$CHECKS_RESULT" = success/);
  const build = workflowJob(ci, 'build');
  for (const command of [
    'npm run check:types',
    'npm run build:website',
    'wrangler deploy --config wrangler.jsonc --dry-run'
  ])
    assert.ok(build.includes(command), command);
  const shards = workflowJob(ci, 'checks');
  const list = shards
    .match(/shard: \[([\d, ]+)\]/)[1]
    .split(',')
    .map(Number);
  assert.deepEqual(
    list,
    Array.from({ length: list.length }, (_, i) => i + 1)
  );
  assert.ok(
    shards.includes(`node scripts/verify.mjs --tests-only --shard=\${{ matrix.shard }}/${list.length}`)
  );
});

test(
  'delivery: the release includes the API relative-import closure, with omission as negative control',
  { timeout: 10_000 },
  async t => {
    const directory = await temporary(t);
    await copyApiRuntime(directory);
    // External dependency versions are the existing locked install. Relative
    // imports still resolve only inside this temporary runtime, not the repo.
    await symlink(
      join(root, 'node_modules'),
      join(directory, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    const args = [
      '--input-type=module',
      '-e',
      "await import('./server/api.mjs'); await import('./server/postgres.mjs');"
    ];
    const complete = spawnSync(process.execPath, args, {
      cwd: directory,
      env: isolatedEnv,
      encoding: 'utf8',
      timeout: 3000
    });
    assert.equal(complete.status, 0, complete.stderr);
    assert.ok(
      API_RUNTIME_FILES.includes('lib/protocol-capture.mjs'),
      'The release must copy the API relative dependency'
    );
    await rm(join(directory, 'lib/protocol-capture.mjs'));
    const omitted = spawnSync(process.execPath, args, {
      cwd: directory,
      env: isolatedEnv,
      encoding: 'utf8',
      timeout: 3000
    });
    assert.notEqual(omitted.status, 0);
    assert.match(omitted.stderr, /ERR_MODULE_NOT_FOUND/);
    assert.match(omitted.stderr, /lib\/protocol-capture\.mjs/);
  }
);

test(
  'delivery: early smoke failure clears the readiness timer instead of waiting 15 seconds',
  { timeout: 6000 },
  async t => {
    const directory = await temporary(t);
    await mkdir(join(directory, 'server'));
    await writeFile(join(directory, 'server/website.mjs'), 'process.exit(2);\n');
    const result = await capture(
      t,
      process.execPath,
      [join(root, 'scripts/smoke-website-release.mjs'), directory],
      { timeoutMs: 4000 }
    );
    assert.equal(result.status, 'failed', result.output);
    assert.match(result.output, /exited before ready \(2\)/);
  }
);
