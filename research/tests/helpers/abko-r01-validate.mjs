import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const mode = process.argv[2];
if (!['tests', 'types'].includes(mode)) throw Error('Expected tests or types');
const root = process.cwd();
const out = path.join(root, 'output/reviews/brand-parallel-20260912/pro/abko-r01/validation');
const inputs = ['research/protocols/abko-r01-codec.ts', 'research/protocols/abko-r01-profile.ts', 'research/tests/hid-abko-r01.test.mjs', 'research/tests/fixtures/abko-r01-vectors.json', 'research/tests/helpers/abko-r01-validate.mjs'];
const hash = relative => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, relative))).digest('hex');
const before = Object.fromEntries(inputs.map(file => [file, hash(file)]));
const args = mode === 'tests'
  ? ['--experimental-strip-types', '--test', '--test-concurrency=1', 'research/tests/hid-abko-r01.test.mjs']
  : ['node_modules/typescript/bin/tsc', '--noEmit', '--strict', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--allowImportingTsExtensions', '--skipLibCheck', '--lib', 'ES2022,DOM', '--types', 'node', '--incremental', 'false', ...inputs.slice(0, 2)];
fs.mkdirSync(out, { recursive: true });
const prefix = `${mode}-${new Date().toISOString().replaceAll(':', '').replaceAll('.', '')}`;
const startedAt = new Date().toISOString();
const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 120000, maxBuffer: 4194304 });
const after = Object.fromEntries(inputs.map(file => [file, hash(file)]));
const record = {
  session_id: 'wc_sess_bca22e8df20647c9b344819a41505fde',
  project: 'agent:device-d55e0752ba3c4726:driverless-4accce21',
  command: [process.execPath, ...args], cwd: root, node: process.version,
  typescript: JSON.parse(fs.readFileSync('node_modules/typescript/package.json', 'utf8')).version,
  startedAt, finishedAt: new Date().toISOString(), exitCode: result.status,
  signal: result.signal, error: result.error?.message ?? null,
  before, after, inputsUnchanged: inputs.every(file => before[file] === after[file]),
  stdout: `${prefix}.stdout.log`, stderr: `${prefix}.stderr.log`,
  vendorCodeExecuted: false, hardwareAccessed: false,
};
fs.writeFileSync(path.join(out, record.stdout), result.stdout ?? '', { flag: 'wx' });
fs.writeFileSync(path.join(out, record.stderr), result.stderr ?? '', { flag: 'wx' });
fs.writeFileSync(path.join(out, `${prefix}.json`), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(record, null, 2));
console.log((result.stdout ?? '').split('\n').slice(-30).join('\n'));
console.error(result.stderr ?? '');
process.exitCode = result.status ?? 1;
