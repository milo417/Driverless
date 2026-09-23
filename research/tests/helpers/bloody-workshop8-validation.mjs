import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const entry = 'research/protocols/bloody-workshop8-image.ts';
const self = 'research/tests/helpers/bloody-workshop8-validation.mjs';
const hash = (data) => crypto.createHash('sha256').update(data).digest('hex');
const [mode, label] = process.argv.slice(2);

if (mode === 'check-types') {
  const { default: ts } = await import('typescript');
  const roots = [path.join(root, entry)];
  const options = {
    noEmit: true,
    strict: true,
    noUncheckedIndexedAccess: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    types: [],
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    skipLibCheck: true,
    incremental: false,
  };
  const program = ts.createProgram(roots, options);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  const inputs = [path.join(root, 'node_modules/typescript/lib/typescript.js'), ...program.getSourceFiles().map((file) => file.fileName)]
    .map((file) => ({ path: file, sha256: hash(fs.readFileSync(file)) }));
  process.stdout.write(`${JSON.stringify({
    roots, options, compilerVersion: ts.version, inputs,
    diagnostics: diagnostics.map((item) => ({ path: item.file?.fileName, start: item.start, code: item.code, message: ts.flattenDiagnosticMessageText(item.messageText, '\n') })),
  }, null, 2)}\n`);
  process.exitCode = diagnostics.length ? 1 : 0;
} else {
  const modes = {
    test: ['--experimental-strip-types', '--test', '--test-concurrency=1', 'research/tests/hid-bloody-workshop8-image.test.mjs'],
    types: [self, 'check-types'],
  };
  if (!Object.hasOwn(modes, mode) || !/^[a-z0-9-]+$/.test(label ?? '')) throw new Error('Expected test/types and a unique evidence label');
  const out = path.join(root, 'output/reviews/brand-parallel-20260912/pro/bloody/validation', label);
  if (fs.existsSync(out)) throw new Error('Evidence exists; do not repeat unchanged checks');
  const files = [entry, self, 'research/tests/hid-bloody-workshop8-image.test.mjs', 'research/tests/fixtures/bloody-workshop8-image.mjs'];
  const inventory = () => files.map((file) => ({ path: file, sha256: hash(fs.readFileSync(path.join(root, file))) }));
  const before = inventory();
  fs.mkdirSync(out, { recursive: true });
  const started = new Date().toISOString();
  const result = spawnSync(process.execPath, modes[mode], { cwd: root, encoding: 'utf8', timeout: 60000, maxBuffer: 4 * 1024 * 1024 });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  fs.writeFileSync(path.join(out, 'stdout.txt'), stdout);
  fs.writeFileSync(path.join(out, 'stderr.txt'), stderr);
  const after = inventory();
  const inputsUnchanged = JSON.stringify(before) === JSON.stringify(after);
  const record = { started, finished: new Date().toISOString(), argv: [process.execPath, ...modes[mode]], runnerArgv: process.argv, cwd: root, nodeVersion: process.version, exitCode: result.status, signal: result.signal, error: result.error?.message ?? null, stdoutSha256: hash(stdout), stderrSha256: hash(stderr), before, after, inputsUnchanged, hardwareInteraction: false };
  fs.writeFileSync(path.join(out, 'RESULT.json'), `${JSON.stringify(record, null, 2)}\n`);
  process.stdout.write(stdout);
  process.stderr.write(stderr);
  process.stdout.write(`\nEVIDENCE ${path.relative(root, out)} exit=${result.status} unchanged=${inputsUnchanged}\n`);
  process.exitCode = inputsUnchanged && !result.error && result.status === 0 ? 0 : 1;
}
