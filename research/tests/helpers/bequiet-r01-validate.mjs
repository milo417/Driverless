import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = path.join(root, 'output/reviews/brand-parallel-20260912/pro/bequiet-r01');
const attempt = process.argv[2];
const mode = process.argv[3] ?? 'both';
if (!/^\d{3}$/.test(attempt ?? '') || !['both', 'tests', 'types', 'profile'].includes(mode)) {
  throw new Error('Usage: node research/tests/helpers/bequiet-r01-validate.mjs NNN [both|tests|types|profile]');
}
const dest = path.join(output, 'validation', `attempt-${attempt}`);
if (existsSync(dest)) throw new Error('Validation attempt already exists');
mkdirSync(dest, { recursive: true });

const sources = (mode === 'profile' ? ['packet', 'profile-parser'] : ['packet', 'mouse-codec', 'bindings-codec', 'experimental-session']).map(name => `research/protocols/bequiet-r01-${name}.ts`);
const tests = mode === 'profile' ? ['research/tests/hid-bequiet-r01-profile.test.mjs'] : ['research/tests/hid-bequiet-r01-codec.test.mjs', 'research/tests/hid-bequiet-r01-session.test.mjs'];
const manifestPath = 'output/reviews/brand-parallel-20260912/two-hour-195816/requests/bequiet/SOURCES.json';
const manifest = JSON.parse(readFileSync(path.join(root, manifestPath), 'utf8'));
const inputs = [...sources, ...tests,
  ...(mode === 'profile' ? ['research/tests/fixtures/bequiet-r01-web-profile.json'] : []),
  'research/tests/fixtures/bequiet-r01-vectors.json', 'research/tests/helpers/bequiet-r01-reference.mjs',
  'research/tests/helpers/bequiet-r01-validate.mjs', 'package.json', 'node_modules/typescript/package.json',
  'node_modules/typescript/lib/_tsc.js', manifestPath,
  ...manifest.artifacts.map(a => a.path),
  path.relative(root, path.join(output, 'build-vectors.py')),
  path.relative(root, path.join(output, 'static-inspect.py')),
  ...readdirSync(path.join(output, 'source-excerpts')).map(name => path.relative(root, path.join(output, 'source-excerpts', name))),
];
const hash = input => {
  const buffer = readFileSync(path.resolve(root, input));
  return { path: input, bytes: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex') };
};
const before = inputs.map(hash);
const manifestHash = before.find(row => row.path === manifestPath).sha256;
if (manifestHash !== '6fa44c319efefb930b07d1b56b73bd1417c6ea235ddd449a048217e3c307e336') throw new Error('Source manifest changed');
for (const source of manifest.artifacts) {
  const observed = before.find(row => row.path === source.path);
  if (observed.sha256 !== source.sha256 || observed.bytes !== source.bytes) throw new Error(`Source changed: ${source.path}`);
}
const commands = [];
if (mode !== 'types') commands.push({ label: 'directed-tests', args: ['--experimental-strip-types', '--test', '--test-reporter=tap', '--test-concurrency=1', ...tests] });
if (mode !== 'tests') commands.push({ label: 'scoped-typescript', args: ['node_modules/typescript/bin/tsc', '--noEmit', '--strict', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--allowImportingTsExtensions', '--skipLibCheck', '--lib', 'ES2022,DOM', '--types', 'node', ...sources] });

const results = [];
for (const command of commands) {
  const start = new Date().toISOString();
  const result = spawnSync(process.execPath, command.args, { cwd: root, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024 });
  const stdout = result.stdout ?? ''; const stderr = result.stderr ?? '';
  writeFileSync(path.join(dest, `${command.label}.stdout.log`), stdout);
  writeFileSync(path.join(dest, `${command.label}.stderr.log`), stderr);
  const row = {
    label: command.label, command: [process.execPath, ...command.args], cwd: root, startedAt: start,
    finishedAt: new Date().toISOString(), exitCode: result.status, signal: result.signal,
    error: result.error?.message ?? null,
    tests: Number(stdout.match(/^# tests (\d+)$/m)?.[1] ?? 0),
    passed: Number(stdout.match(/^# pass (\d+)$/m)?.[1] ?? 0),
    failed: Number(stdout.match(/^# fail (\d+)$/m)?.[1] ?? 0),
    stdoutPath: path.relative(root, path.join(dest, `${command.label}.stdout.log`)),
    stderrPath: path.relative(root, path.join(dest, `${command.label}.stderr.log`)),
  };
  results.push(row);
  console.log(JSON.stringify(row));
}
const after = inputs.map(hash);
const inputsUnchanged = JSON.stringify(before) === JSON.stringify(after);
const record = { attempt, mode, nodeVersion: process.version, platform: process.platform, arch: process.arch,
  compilerVersion: JSON.parse(readFileSync(path.join(root, 'node_modules/typescript/package.json'), 'utf8')).version,
  sourceManifestSha256: manifestHash, inputsBefore: before, inputsAfter: after, inputsUnchanged, results,
  hardwareVerified: false, vendorCodeExecuted: false,
};
writeFileSync(path.join(dest, 'RESULT.json'), JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify({ inputsUnchanged, frozenInputs: inputs.length, nodeVersion: process.version, resultPath: path.relative(root, path.join(dest, 'RESULT.json')) }));
process.exitCode = inputsUnchanged && results.every(row => row.exitCode === 0 && (row.label !== 'directed-tests' || row.tests > 0)) ? 0 : 1;
