// Write frames leave a session only inside sending().
//
// Replays the family tests (the files the I/O trace records) with the
// recorder from tests/helpers/write-frames.mjs preloaded. Every frame a
// registered family's rule classifies as a write must be sent inside a
// sending() window while the last write phase is 'sending'. The rules
// themselves are checked against the codec lines they quote.
//
// The files scripts/verify.mjs gives a longer deadline run for minutes on real
// CompX, KO-ONE and Razer vendor delays, longer than verify allows this file.
// They are replayed only with WRITE_PHASES_SLOW=1. Their families still have
// every setter driven to sending() in hid-core-gate-registry, which is replayed
// here with the rest.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registeredFamilies } from '../scripts/io-trace-diff.mjs';
import { selectTests } from '../scripts/io-trace-record.mjs';
import { FILE_TIMEOUT_MS, testTimeoutMs } from '../scripts/verify.mjs';
import { WRITE_FRAMES } from './helpers/write-frames.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const families = registeredFamilies(readFileSync(join(root, 'lib/protocols/registry.ts'), 'utf8'));

/** Families whose replay can carry no write frame, with the reason. */
const NO_WRITES = {
  'gwolves-htm': 'read-only adapter: its setters reject before any I/O and its codec has no write encoder',
};

const replayed = selectTests(root).filter(file => file !== 'tests/hid-core-write-phases.test.mjs');
const isSlow = file => testTimeoutMs(file) > FILE_TIMEOUT_MS;
const fastFiles = replayed.filter(file => !isSlow(file));
const slowFiles = replayed.filter(isSlow);

test('every registered family has a write-frame rule, and each quoted codec line is still there', () => {
  assert.deepEqual(Object.keys(WRITE_FRAMES).sort(), [...families].sort());
  for (const [family, rule] of Object.entries(WRITE_FRAMES)) {
    assert.ok(rule.evidence.length, `${family} quotes no codec line`);
    for (const [file, text] of rule.evidence) {
      const lines = readFileSync(join(root, file), 'utf8').split('\n').filter(line => line.includes(text));
      assert.equal(lines.length, 1, `${family}: ${file} must contain exactly one line with ${JSON.stringify(text)}; update the rule in tests/helpers/write-frames.mjs`);
    }
  }
});

/**
 * Runs the files under the recorder. Returns one report per test file process,
 * and the run's exit status and output: a write frame outside sending() is
 * reported first, even when it also made a replayed test fail.
 */
function replay(files) {
  const out = mkdtempSync(join(tmpdir(), 'write-phases-'));
  try {
    const recorder = pathToFileURL(join(root, 'tests/helpers/write-frames.mjs')).href;
    const preload = `data:text/javascript,import{recordWritePhases}from${JSON.stringify(recorder)};recordWritePhases(${JSON.stringify(out)});`;
    // This runner sets NODE_TEST_CONTEXT; without it the child is its own test run.
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const run = spawnSync(process.execPath, ['--import', preload, '--test', '--test-reporter=dot', ...files], { cwd: root, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const reports = readdirSync(out).map(name => JSON.parse(readFileSync(join(out, name), 'utf8')));
    return { reports, status: run.status, output: `${run.stdout.slice(-4000)}\n${run.stderr.slice(-4000)}` };
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** Write frames and violations of one family across the reports. */
function familyTotals(reports, family) {
  const rows = reports.flatMap(report => report.families[family] ? [{ file: report.file, ...report.families[family] }] : []);
  return {
    writes: rows.reduce((sum, row) => sum + row.writes, 0),
    violations: rows.flatMap(row => row.violations.map(violation => ({ file: row.file, ...violation }))),
  };
}

const describe = violation => `${violation.file}: ${violation.method}(${violation.reportId}) ${violation.bytes} `
  + `${violation.inWindow ? 'inside' : 'outside'} sending(), last phase ${violation.phase}\n    ${violation.stack.join('\n    ')}`;

function assertInsideSending(reports) {
  for (const family of families) {
    assert.deepEqual(familyTotals(reports, family).violations.map(describe), [], `${family}: write frames outside sending()`);
  }
}

test('every write frame of every registered family is sent inside sending()', () => {
  const { reports, status, output } = replay(fastFiles);
  assertInsideSending(reports);
  for (const family of families) {
    const { writes } = familyTotals(reports, family);
    if (NO_WRITES[family]) assert.equal(writes, 0, `${family}: ${NO_WRITES[family]}, yet ${writes} write frames were recorded`);
    else assert.ok(writes > 0, `${family}: the replay sent no write frame, so it proves nothing for this family`);
  }
  assert.equal(status, 0, `the replayed tests must pass under the recorder:\n${output}`);
});

const slowSkip = !process.env.WRITE_PHASES_SLOW && `set WRITE_PHASES_SLOW=1 to replay ${slowFiles.join(', ')}`;

test('the slow family tests send every write frame inside sending() too', { skip: slowSkip }, () => {
  const { reports, status, output } = replay(slowFiles);
  assertInsideSending(reports);
  assert.equal(status, 0, `the replayed tests must pass under the recorder:\n${output}`);
});
