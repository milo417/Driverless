import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const modes = {
  'image-test': ['--experimental-strip-types', '--test', '--test-concurrency=1', 'research/tests/hid-bloody-esports-image.test.mjs'],
  'image-types': ['research/tests/helpers/bloody-check-types.mjs'],
};
const [mode, label] = process.argv.slice(2);
if (!Object.hasOwn(modes, mode) || !/^[a-z0-9-]+$/.test(label ?? '')) {
  throw new Error('Expected image-test or image-types and a unique evidence label');
}
const out = path.join(root, 'output/reviews/brand-parallel-20260912/pro/bloody/validation', label);
if (fs.existsSync(out)) throw new Error('Evidence already exists; do not repeat unchanged checks');
const files = [
  'research/protocols/bloody-esports-image.ts',
  'research/tests/hid-bloody-esports-image.test.mjs',
  'research/tests/fixtures/bloody-esports-image.mjs',
  'research/tests/helpers/bloody-validation-runner.mjs',
  ...(mode === 'image-types' ? ['research/tests/helpers/bloody-check-types.mjs'] : []),
];
const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
const inventory = () => files.map((file) => ({ path: file, sha256: hash(fs.readFileSync(path.join(root, file))) }));
const before = inventory();
fs.mkdirSync(out, { recursive: true });
const started = new Date().toISOString();
const result = spawnSync(process.execPath, modes[mode], {
  cwd: root,
  encoding: 'utf8',
  timeout: 60000,
  maxBuffer: 4 * 1024 * 1024,
});
const stdout = result.stdout ?? '';
const stderr = result.stderr ?? '';
fs.writeFileSync(path.join(out, 'stdout.txt'), stdout);
fs.writeFileSync(path.join(out, 'stderr.txt'), stderr);
const after = inventory();
const unchanged = JSON.stringify(before) === JSON.stringify(after);
const record = {
  started,
  finished: new Date().toISOString(),
  argv: [process.execPath, ...modes[mode]],
  runnerArgv: process.argv,
  cwd: root,
  nodeVersion: process.version,
  exitCode: result.status,
  signal: result.signal,
  error: result.error?.message ?? null,
  stdoutSha256: hash(stdout),
  stderrSha256: hash(stderr),
  before,
  after,
  inputsUnchanged: unchanged,
  hardwareInteraction: false,
};
fs.writeFileSync(path.join(out, 'RESULT.json'), `${JSON.stringify(record, null, 2)}\n`);
process.stdout.write(stdout);
process.stderr.write(stderr);
process.stdout.write(`\nEVIDENCE ${path.relative(root, out)} exit=${result.status} unchanged=${unchanged}\n`);
process.exitCode = unchanged && !result.error && result.status === 0 ? 0 : 1;
