import { readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const mode = process.argv[2];
if (!['test', 'types'].includes(mode)) throw new Error('Expected test or types');
const root = new URL('../../../', import.meta.url);
const output = new URL('output/reviews/brand-parallel-20260912/pro/ozone-r01/validation/', root);
mkdirSync(output, { recursive: true });
const path = (name) => new URL(`${mode}.${name}`, output);
const command = [process.execPath, ...process.execArgv, ...process.argv.slice(1)];
const startedAt = new Date().toISOString();
const inputs = [
  'research/protocols/ozone-r01-offline.ts', 'research/tests/hid-ozone-r01-offline.test.mjs',
  'research/tests/fixtures/ozone-r01-source.json', 'research/tests/helpers/ozone-r01-validate.mjs',
  'tsconfig.json', 'package.json', 'node_modules/typescript/package.json',
  'output/reviews/brand-parallel-20260912/pro/ozone-r01/tsconfig.directed.json',
].map((name) => {
  const data = readFileSync(new URL(name, root));
  return { path: name, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') };
});
const captured = { stdout: '', stderr: '' };
for (const stream of ['stdout', 'stderr']) {
  writeFileSync(path(`${stream}.log`), '', { flag: 'wx' });
  const original = process[stream].write.bind(process[stream]);
  process[stream].write = (chunk, encoding, callback) => {
    const data = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString(typeof encoding === 'string' ? encoding : 'utf8');
    captured[stream] += data;
    appendFileSync(path(`${stream}.log`), data);
    return original(chunk, encoding, callback);
  };
}
let effectiveCompilerCommand = null;
process.on('exit', (exitCode) => {
  const count = (key) => {
    const match = new RegExp(`^# ${key} (\\d+)`, 'm').exec(captured.stdout);
    return match ? Number(match[1]) : null;
  };
  const result = {
    session: 'wc_sess_70d5a2218a284390b4a3292403f6a3ab', mode, command,
    effectiveCompilerCommand, cwd: fileURLToPath(root), node: process.version,
    startedAt, finishedAt: new Date().toISOString(), exitCode, inputs,
    tests: mode === 'test' ? { total: count('tests'), pass: count('pass'), fail: count('fail'), skipped: count('skipped'), cancelled: count('cancelled') } : null,
    sourceTestsPassed: mode === 'test' ? (captured.stdout.match(/^ok \d+ - source:/gm) ?? []).length : null,
    syntheticTestsPassed: mode === 'test' ? (captured.stdout.match(/^ok \d+ - synthetic:/gm) ?? []).length : null,
    hardwareTests: 0,
    streams: Object.fromEntries(Object.entries(captured).map(([key, value]) => [key, { bytes: Buffer.byteLength(value), sha256: createHash('sha256').update(value).digest('hex'), file: `${mode}.${key}.log` }])),
  };
  writeFileSync(path('json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
});
if (mode === 'test') {
  await import(new URL('../hid-ozone-r01-offline.test.mjs', import.meta.url));
} else {
  const compiler = new URL('node_modules/typescript/lib/tsc.js', root);
  effectiveCompilerCommand = [process.execPath, fileURLToPath(compiler), '--project', fileURLToPath(new URL('output/reviews/brand-parallel-20260912/pro/ozone-r01/tsconfig.directed.json', root))];
  process.argv = effectiveCompilerCommand;
  await import(compiler);
}
