import assert from 'node:assert/strict';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {FILE_TIMEOUT_MS, runTests, testTimeoutMs} from '../scripts/verify.mjs';

const slow = 'tests/hid-koone.test.mjs';
const additionalSlow = ['tests/hid-razer.test.mjs', 'tests/hid-gwolves-new.test.mjs', 'tests/hid-compx.test.mjs'];
const env = {...process.env, DATABASE_URL: '', TEST_DATABASE_URL: '', NODE_OPTIONS: '', NODE_TEST_CONTEXT: 'child-v8'};
const pass = "import test from 'node:test';test('tiny fixture',()=>{});\n";

async function fixtures(t, files) {
  const cwd = await mkdtemp(join(tmpdir(), 'driverless-deadlines-'));
  const controller = new AbortController();
  t.after(() => controller.abort());
  t.after(() => rm(cwd, {recursive: true, force: true}));
  await mkdir(join(cwd, 'tests'));
  for (const [file, source] of Object.entries(files)) await writeFile(join(cwd, file), source);
  return {cwd, env, signal: controller.signal, logDir: join(cwd, 'logs'), concurrency: 1};
}

async function summary(result) {
  const saved = JSON.parse(await readFile(join(result.logDir, 'summary.json'), 'utf8'));
  assert.deepEqual(saved.files, result.rows);
  return saved;
}

test('delivery deadlines: exact slow-file selection and explicit override precedence', () => {
  assert.equal(FILE_TIMEOUT_MS, 300_000);
  assert.equal(testTimeoutMs(slow), 900_000);
  for (const file of additionalSlow) {
    assert.equal(testTimeoutMs(file), 900_000);
    for (const near of [file.replace('.test.', '-extra.test.'), file.replace('tests/', 'server/'), file.slice(6)]) assert.equal(testTimeoutMs(near), 300_000);
  }
  for (const file of ['tests/ordinary.test.mjs', 'tests/hid-other.test.mjs', 'tests/hid-koone-extra.test.mjs', 'server/hid-koone.test.mjs', 'hid-koone.test.mjs', 'toString']) {
    assert.equal(testTimeoutMs(file), 300_000, file);
  }
  for (const value of [1, 1000, 300_000, 1_200_000]) {
    assert.equal(testTimeoutMs(slow, value), value);
    for (const file of additionalSlow) assert.equal(testTimeoutMs(file, value), value);
    assert.equal(testTimeoutMs('tests/ordinary.test.mjs', value), value);
  }
  for (const invalid of [0, -1, 1.5, NaN, Infinity, 2_147_483_648, null, '900000']) {
    assert.throws(() => testTimeoutMs(slow, invalid), /deadline/);
    for (const file of additionalSlow) assert.throws(() => testTimeoutMs(file, invalid), /deadline/);
  }
});

test('delivery deadlines: small fixtures record default and dedicated budgets per file', {timeout: 15_000}, async t => {
  // This path contains a tiny temporary fixture, never the protocol suite.
  const files = [slow, ...additionalSlow, 'tests/ordinary.test.mjs'];
  const options = await fixtures(t, Object.fromEntries(files.map(file => [file, pass])));
  const result = await runTests(files, options);
  assert.equal(result.exitCode, 0);
  assert.deepEqual(result.rows.map(row => row.status), ['passed', 'passed', 'passed', 'passed', 'passed']);
  assert.deepEqual(result.rows.map(row => row.timeoutMs), [900_000, 900_000, 900_000, 900_000, 300_000]);
  assert.ok(result.rows.every(row => row.tests === 1 && row.childExitCode === 0));
  const saved = await summary(result);
  assert.equal(saved.timeoutMs, null);
  assert.equal(saved.defaultTimeoutMs, 300_000);
});

test('delivery deadlines: explicit short budget still fails and times out without masking later results', {timeout: 15_000}, async t => {
  const options = await fixtures(t, {
    'tests/fail.test.mjs': "import test from 'node:test';test('negative fixture',()=>{throw Error('fixture failure')});\n",
    [slow]: "import test from 'node:test';process.on('SIGTERM',()=>{});test('unfinished fixture',()=>{setInterval(()=>{},1000)});\n",
    'tests/last.test.mjs': pass,
  });
  const result = await runTests(['tests/fail.test.mjs', slow, 'tests/last.test.mjs'], {...options, timeoutMs: 1000});
  assert.equal(result.exitCode, 1);
  assert.deepEqual(result.rows.map(row => row.status), ['failed', 'timed-out', 'passed']);
  assert.deepEqual(result.rows.map(row => row.timeoutMs), [1000, 1000, 1000]);
  assert.notEqual(result.rows[0].exitCode, 0);
  assert.equal(result.rows[1].exitCode, 124);
  assert.equal(result.rows[2].exitCode, 0);
  assert.equal((await summary(result)).timeoutMs, 1000);
});

test('delivery deadlines: invalid override fails before launch and cancellation is nonzero', {timeout: 5000}, async t => {
  const options = await fixtures(t, {[slow]: pass});
  await assert.rejects(runTests([slow], {...options, timeoutMs: 0}), /deadline/);
  await assert.rejects(readFile(join(options.logDir, 'summary.json')), {code: 'ENOENT'});
  const result = await runTests([slow], {...options, signal: AbortSignal.abort()});
  assert.equal(result.exitCode, 130);
  assert.equal(result.rows[0].status, 'queued');
  assert.equal(result.rows[0].timeoutMs, 900_000);
  assert.equal(result.rows[0].startedAt, undefined);
  await summary(result);
});
