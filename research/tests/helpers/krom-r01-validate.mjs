import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const out = `${root}output/reviews/brand-parallel-20260912/pro/krom-r01/`;
const mode = process.argv[2];
if (mode !== 'test' && mode !== 'types') throw new Error('Use test or types.');
const paths = [
  'research/protocols/krom-r01-korps-source.ts',
  'research/tests/hid-krom-r01-source.test.mjs',
  'research/tests/fixtures/krom-r01-korps-setup.ini',
  'research/tests/helpers/krom-r01-validate.mjs',
  'tsconfig.json',
  'node_modules/typescript/package.json',
];
function snapshot() {
  return paths.map((path) => {
    const bytes = readFileSync(root + path);
    return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  });
}
const inputsBefore = snapshot();
const args = mode === 'test'
  ? ['--test', '--test-reporter=tap', '--test-concurrency=1', 'research/tests/hid-krom-r01-source.test.mjs']
  : ['node_modules/typescript/bin/tsc', '--noEmit', '--incremental', 'false', '--target', 'ES2017',
    '--module', 'esnext', '--moduleResolution', 'bundler', '--strict', '--skipLibCheck',
    '--lib', 'dom,dom.iterable,esnext', '--isolatedModules', '--esModuleInterop', '--resolveJsonModule',
    'research/protocols/krom-r01-korps-source.ts'];
const startedAt = new Date().toISOString();
const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 60000, maxBuffer: 1024 * 1024 });
const stdout = result.stdout ?? '';
const stderr = result.stderr ?? '';
const inputsAfter = snapshot();
writeFileSync(`${out}${mode}.stdout.log`, stdout);
writeFileSync(`${out}${mode}.stderr.log`, stderr);
const counts = mode === 'test' ? {
  tests: Number(/^# tests (\d+)$/m.exec(stdout)?.[1] ?? 0),
  pass: Number(/^# pass (\d+)$/m.exec(stdout)?.[1] ?? 0),
  fail: Number(/^# fail (\d+)$/m.exec(stdout)?.[1] ?? 0),
  sourcePass: (stdout.match(/^ok \d+ - source:/gm) ?? []).length,
  syntheticPass: (stdout.match(/^ok \d+ - synthetic:/gm) ?? []).length,
  hardwarePass: 0,
  hardwareStatus: 'not-verified',
} : null;
const record = {
  mode, startedAt, completedAt: new Date().toISOString(), executable: process.execPath, args,
  nodeVersion: process.version, cwd: root, exitCode: result.status, signal: result.signal,
  error: result.error?.message ?? null, inputsBefore, inputsAfter,
  inputsUnchanged: JSON.stringify(inputsBefore) === JSON.stringify(inputsAfter), counts,
  stdoutPath: `${mode}.stdout.log`, stderrPath: `${mode}.stderr.log`,
};
writeFileSync(`${out}${mode}.validation.json`, JSON.stringify(record, null, 2) + '\n');
process.stdout.write(stdout);
process.stderr.write(stderr);
console.log(JSON.stringify({ mode, exitCode: result.status, inputsUnchanged: record.inputsUnchanged, counts }));
process.exitCode = result.status === 0 && record.inputsUnchanged ? 0 : (result.status || 1);
