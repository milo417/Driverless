// Write frames leave a session only inside sending().
//
// Replays family tests with the recorder from tests/helpers/write-frames.mjs
// preloaded. Every frame a registered family's rule classifies as a write must
// be sent inside a sending() window while the last write phase is 'sending',
// and every this.sending( call in a registered session file must send at
// least one write frame in the replay, so no write path goes unchecked. The
// rules themselves are checked against the codec lines they quote.
//
// What is replayed. The 77 test files that load a family session take about
// 11 minutes of the CI runner (2 vCPUs) together, and scripts/verify.mjs gives
// this file 5. So the replay is, chosen on 2026-09-24 by replaying all 77 with
// the recorder and noting which write paths each test reaches (a write path:
// the SettingKey, and the sending() call it goes through):
//   - hid-core-gate-registry.test.mjs, which drives every offered setter of
//     every registered driver through sending();
//   - FAMILY_FILES: for each family, its test file that reaches the most of
//     its write paths (for CompX, one per dialect: classic and GW_056), plus
//     the files that reach the sending() calls it misses (Darmoshark profile
//     and lighting, Pwnage power);
//   - of those, the files verify gives a longer deadline replay only the
//     tests in SLOW_TESTS: the phase sequences the design pins, and the
//     fewest tests (by CI time) that reach every write path the file reaches.
// Most of their time is vendor delays, not CPU, so they run in parallel
// processes: one per slow file, and one for the files replayed whole.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registeredFamilies, registeredSessionModules } from '../scripts/io-trace-diff.mjs';
import { FILE_TIMEOUT_MS, testTimeoutMs } from '../scripts/verify.mjs';
import { sendingSites, WRITE_FRAMES } from './helpers/write-frames.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const registry = readFileSync(join(root, 'lib/protocols/registry.ts'), 'utf8');
const families = registeredFamilies(registry);

/** Every this.sending( call in a registered session file, as 'lib/protocols/<file>:line:column'. */
const SENDING_SITES = registeredSessionModules(registry).flatMap(module => {
  const file = `lib/protocols/${module}.ts`;
  return sendingSites(readFileSync(join(root, file), 'utf8'), file);
});

const GATE_TEST = 'tests/hid-core-gate-registry.test.mjs';

/** Each family's test files that, with the gate test, reach every sending() call of its session. */
const FAMILY_FILES = {
  asus: ['tests/hid-asus.test.mjs'],
  aula: ['tests/hid-aula-session.test.mjs'],
  compx: ['tests/hid-compx.test.mjs', 'tests/hid-gwolves-new.test.mjs'],
  corsair: ['tests/hid-corsair.test.mjs'],
  darmoshark: ['tests/hid-darmoshark.test.mjs', 'tests/hid-darmoshark-light-batch.test.mjs'],
  eeprom16: ['tests/hid-eeprom16.test.mjs'],
  endgame: ['tests/hid-endgame.test.mjs'],
  'endgame-profile': ['tests/hid-endgame-profile.test.mjs'],
  finalmouse: ['tests/hid-finalmouse.test.mjs'],
  glorious: ['tests/hid-glorious.test.mjs'],
  gwolves: ['tests/hid-gwolves.test.mjs'],
  'gwolves-htm': ['tests/hid-gwolves-htm.test.mjs'],
  hidpp: ['tests/hid-runtime.test.mjs'],
  incott: ['tests/hid-incott-session.test.mjs'],
  keychron: ['tests/hid-keychron.test.mjs'],
  koone: ['tests/hid-koone.test.mjs'],
  ksnake: ['tests/hid-ksnake.test.mjs'],
  mchose: ['tests/hid-mchose.test.mjs'],
  nape: ['tests/hid-nape.test.mjs'],
  ninjutso: ['tests/hid-ninjutso.test.mjs'],
  'pulsar-cmouse': ['tests/hid-pulsar-cmouse.test.mjs'],
  'pulsar-vmouse': ['tests/hid-pulsar.test.mjs'],
  pwnage: ['tests/hid-pwnage-family.test.mjs', 'tests/hid-pwnage-power.test.mjs'],
  rapoo: ['tests/hid-rapoo.test.mjs'],
  razer: ['tests/hid-razer.test.mjs'],
  roccat: ['tests/hid-roccat.test.mjs'],
  scyrox: ['tests/hid-scyrox.test.mjs'],
  steelseries: ['tests/hid-steelseries.test.mjs'],
  'steelseries-aerox': ['tests/hid-steelseries-aerox.test.mjs'],
  valkyrie: ['tests/hid-valkyrie.test.mjs'],
  zaunkoenig: ['tests/hid-zaunkoenig.test.mjs'],
};

/** The tests replayed from the files verify gives a longer deadline. */
const SLOW_TESTS = {
  'tests/hid-compx.test.mjs': [
    'stage edits and selection require independent readback and preserve all other settings',
    'writes require consent and valid model/transport values before any refresh or write',
    'classic axes and table validate complete immutable input before any I/O',
    'queued writes cannot reuse consent for a configuration changed by the preceding write',
    'status-only A1 cannot turn an ignored classic SET into success',
    'classic button writes fail closed for ignored SET, malformed body and unrelated state drift',
    'all 49 endpoints apply six shared advanced controls with full independent preservation checks',
    'classic main-button actions all reach independent mutable storage and preserve every unrelated field',
    'every classic endpoint exposes its own parameter capabilities and applies DPI lock plus keyboard modifiers',
  ],
  'tests/hid-gwolves-new.test.mjs': [
    // Pins the 26 CompX phase positions (design section 2).
    'write progress follows CompX scalar and structured writes through independent readback',
    'color and mapping ACKs cannot hide ignored writes, receiver swaps or unrelated changes',
    'GW macro failures stop after ignored allocation/chunks, stale references, unrelated mutation or receiver changes',
    'G-Wolves wired and receiver read truthful settings index and apply reviewed controls',
    'receiver lighting retains mouse identity between its two writes and rejects a wrong transport selector',
    'finite actions obey stale snapshot and post-ACK preservation even for known variable-length types',
    'GW queued keyboard edits capture parameters and reject stale, ignored or corrupt readback',
    'structured groups preserve all other fields; signed angle and seconds cover both boundaries',
    'GW firmware-gated macros create, replace, bind and delete with all fourteen references preserved or repaired',
  ],
  'tests/hid-koone.test.mjs': [
    // Pins the 15 KO-ONE phase positions (design section 2).
    'write progress follows KO-ONE preflight, SET acknowledgement and full readback without claiming success',
    'KO-ONE references to empty, opaque or unread macros remain visible and can be explicitly unbound',
    'wired mode cannot accept the receiver-only polling notification as a write ACK',
    'receiver source-backed controls use real replies for buttons, performance and power',
    'receiver queued slot edits retain their invocation snapshot and never overwrite the first verified change',
    'KO-ONE DPI Lock failure and queue guards never publish or resend an unverified binding',
    'every queued edit retains its invocation snapshot and only the first SET can run',
    'FIX-06 sensor 2 capabilities on 6a',
    'receiver queued stage selection and value editing never overwrite a newer verified state',
    'KO-ONE macro event inputs are captured and a queued second edit cannot follow a changed snapshot',
    'extended settings replay all eight real write ACKs and preserve the complete baseline',
    'KO-ONE macro upload crosses 51-byte chunks, independently reads every chunk, binds and deletes',
  ],
  'tests/hid-razer.test.mjs': [
    'an unusable optional table reply cannot suppress independently readable current DPI and polling',
    'queued family stage controls cannot reuse an older displayed snapshot',
    'extended polling second-write failure never publishes success or repeats either mutation',
    'V4 optional field loss after SET cannot publish success',
    'smart height validation and caller snapshot prevent extra fields, blind mode changes and queued stale writes',
    'family write readback rejects changes to settings that the requested operation must preserve',
    'V4 optional availability changes require refresh before SET and recover on a normal read',
    'V4 independent axes and stage count preserve active stage and all power/calibration settings',
  ],
};

/** Families whose replay can carry no write frame, with the reason. */
const NO_WRITES = {
  'gwolves-htm': 'read-only adapter: its setters reject before any I/O and its codec has no write encoder',
};

/** Files replayed whole; they run this many at a time. */
const WHOLE_FILES = [...new Set([GATE_TEST, ...Object.values(FAMILY_FILES).flat()])].filter(file => !SLOW_TESTS[file]);
const WHOLE_FILE_CONCURRENCY = 4;

const isSlow = file => testTimeoutMs(file) > FILE_TIMEOUT_MS;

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

test('every registered family has replay files, and the slow ones are replayed by test', () => {
  for (const family of families) assert.ok(FAMILY_FILES[family], `${family}: list its test files in FAMILY_FILES`);
  assert.deepEqual(Object.keys(FAMILY_FILES).sort(), [...families].sort());
  for (const file of [GATE_TEST, ...Object.values(FAMILY_FILES).flat()]) {
    assert.ok(existsSync(join(root, file)), `${file} does not exist`);
    assert.equal(!!SLOW_TESTS[file], isSlow(file), `${file}: list its tests in SLOW_TESTS exactly when verify gives it a longer deadline`);
  }
});

// ----- the replay -----

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** Runs node --test on `files` with the recorder writing into `out`; resolves with the exit status and output. */
function run(out, files, args) {
  const recorder = pathToFileURL(join(root, 'tests/helpers/write-frames.mjs')).href;
  const preload = `data:text/javascript,import{recordWritePhases}from${JSON.stringify(recorder)};recordWritePhases(${JSON.stringify(out)});`;
  // This runner sets NODE_TEST_CONTEXT; without it the child is its own test run.
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', preload, '--test', ...args, ...files], { cwd: root, env });
    let output = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { output += chunk; });
    child.on('error', reject);
    child.on('close', status => resolve({ files, status, output, seconds: Math.round((performance.now() - started) / 1000) }));
  });
}

/** One process per slow file, replaying its SLOW_TESTS; one process for the files replayed whole. */
async function replay() {
  const out = mkdtempSync(join(tmpdir(), 'write-phases-'));
  try {
    const slow = Object.entries(SLOW_TESTS).map(([file, names]) => run(out, [file], [
      '--test-reporter=tap', ...names.map(name => `--test-name-pattern=^${escapeRegExp(name)}$`),
    ]).then(result => ({ ...result, names })));
    const whole = run(out, WHOLE_FILES, ['--test-reporter=dot', `--test-concurrency=${WHOLE_FILE_CONCURRENCY}`]);
    const runs = await Promise.all([...slow, whole]);
    const reports = readdirSync(out).map(name => JSON.parse(readFileSync(join(out, name), 'utf8')));
    return { runs, reports };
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

/** The sending() call sites through which the replay sent a write frame. */
function reachedSites(reports) {
  return new Set(reports.flatMap(report => Object.values(report.families).flatMap(totals => Object.keys(totals.sites))));
}

const describe = violation => `${violation.file}: ${violation.method}(${violation.reportId}) ${violation.bytes} `
  + `${violation.inWindow ? 'inside' : 'outside'} sending(), last phase ${violation.phase}\n    ${violation.stack.join('\n    ')}`;

/** The SLOW_TESTS names that did not run as a top-level test of their file. */
function missingTests({ names, output }) {
  const ran = new Set([...output.matchAll(/^(?:not )?ok \d+ - (.*)$/gm)].map(match => match[1]));
  return names.filter(name => !ran.has(name));
}

test('every write frame of every registered family is sent inside sending(), and every sending() call sends one', async t => {
  const { runs, reports } = await replay();
  for (const result of runs) t.diagnostic(`${result.seconds} s: ${result.files.join(', ')}`);
  // A write frame outside sending() is reported first, even when it also made a replayed test fail.
  for (const family of families) {
    assert.deepEqual(familyTotals(reports, family).violations.map(describe), [], `${family}: write frames outside sending()`);
  }
  for (const family of families) {
    if (NO_WRITES[family]) {
      const { writes } = familyTotals(reports, family);
      assert.equal(writes, 0, `${family}: ${NO_WRITES[family]}, yet ${writes} write frames were recorded`);
      continue;
    }
    for (const file of FAMILY_FILES[family]) {
      const { writes } = familyTotals(reports.filter(report => report.file === file), family);
      assert.ok(writes > 0, `${family}: ${file} sent no write frame of this family, so its replay proves nothing`);
    }
  }
  const reached = reachedSites(reports);
  const unreached = SENDING_SITES.filter(site => !reached.has(site));
  t.diagnostic(`${SENDING_SITES.length - unreached.length} of ${SENDING_SITES.length} sending() calls sent a write frame`);
  assert.deepEqual(unreached, [], `these sending() calls sent no write frame in the replay; add a test file that reaches them to FAMILY_FILES:\n  ${unreached.join('\n  ')}`);
  for (const result of runs) {
    const tail = result.output.slice(-8000);
    assert.equal(result.status, 0, `the replayed tests must pass under the recorder (${result.files.join(', ')}):\n${tail}`);
    if (result.names) assert.deepEqual(missingTests(result), [], `${result.files[0]}: these SLOW_TESTS names match no test; update SLOW_TESTS`);
  }
});
