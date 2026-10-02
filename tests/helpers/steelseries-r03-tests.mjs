import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const [run, ...tests] = process.argv.slice(2);
if (
  !/^[a-z0-9-]+$/.test(run ?? '') ||
  !tests.length ||
  tests.some(path => !/^tests\/hid-steelseries[\w-]*\.test\.mjs$/.test(path))
)
  throw new Error('Use an unused run name and explicit SteelSeries test files.');
const out = 'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/steelseries/r03';
if (existsSync(`${out}/${run}.json`) || existsSync(`${out}/${run}.log`))
  throw new Error('Run output already exists.');
const paths = [
  'tests/helpers/steelseries-r03-tests.mjs',
  'lib/protocols/steelseries-aerox-reactive.ts',
  'tests/fixtures/steelseries-aerox-reactive.json',
  'lib/protocols/steelseries-aerox-buttons.ts',
  'tests/fixtures/steelseries-aerox-buttons.json',
  'lib/protocols/steelseries-candidates.ts',
  'lib/protocols/steelseries-codec.ts',
  'lib/protocols/steelseries-session.ts',
  'lib/protocols/registry.ts',
  'lib/protocols/steelseries-aerox-codec.ts',
  'lib/protocols/steelseries-aerox-session.ts',
  'tests/helpers/steelseries-aerox-device.mjs',
  ...tests
];
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const inputs = [...new Set(paths)].map(path => ({ path, sha256: hash(path) }));
const args = ['--test', '--test-concurrency=1', ...tests];
const start = new Date().toISOString();
const result = spawnSync(process.execPath, args, {
  encoding: 'utf8',
  timeout: 210000,
  maxBuffer: 4 * 1024 * 1024
});
const stdout = result.stdout ?? '';
const counts = Object.fromEntries(
  ['tests', 'pass', 'fail', 'cancelled', 'skipped'].map(key => [
    key,
    Number(stdout.match(new RegExp(`^# ${key} (\\d+)$`, 'm'))?.[1] ?? NaN)
  ])
);
const report = {
  command: [process.execPath, ...args],
  recordingCommand: [process.execPath, ...process.execArgv, ...process.argv.slice(1)],
  start,
  end: new Date().toISOString(),
  inputs,
  inputsUnchanged: inputs.every(row => hash(row.path) === row.sha256),
  exit_code: result.status,
  signal: result.signal,
  error: result.error?.message ?? null,
  counts,
  scope:
    'Explicit SteelSeries tests, one child test execution at a time; no physical HID, browser or full-project tests.'
};
writeFileSync(`${out}/${run}.log`, stdout + '\nSTDERR\n' + (result.stderr ?? ''), { flag: 'wx' });
writeFileSync(`${out}/${run}.json`, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
console.log(stdout.slice(-7000));
console.error(result.stderr ?? '');
console.log(
  JSON.stringify({
    run,
    counts,
    exit_code: result.status,
    inputsUnchanged: report.inputsUnchanged,
    record: `${out}/${run}.json`
  })
);
process.exitCode = result.status ?? 1;
