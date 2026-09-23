import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import ts from 'typescript';

const root = new URL('../../../', import.meta.url);
const out = new URL('output/reviews/brand-parallel-20260912/pro/inzone-r01/', root);
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const tested = JSON.parse(await fs.readFile(new URL('validation/tests-01.json', out), 'utf8'));
assert.equal(tested.exit_code, 0);
assert.equal(tested.counts.pass, 50);
const records = [];
for (const file of ['inzone-r01-codec', 'inzone-r01-profile', 'inzone-r01-session']) {
  const relative = `research/protocols/${file}.ts`;
  const current = await fs.readFile(new URL(relative, root), 'utf8');
  const original = file.endsWith('-session') ? current.replace('this.exchange<NameImage>(request, input => {',
    'this.exchange(request, input => {') : current;
  assert.equal(sha(original), tested.inputs_before[relative].sha256);
  const compile = source => ts.transpileModule(source, { fileName: `${file}.ts`, reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
  const oldJs = compile(original);
  const newJs = compile(current);
  assert.equal(oldJs, newJs);
  const testedJs = await fs.readFile(new URL(`compiled/${file}.js`, out), 'utf8');
  assert.equal(testedJs, newJs);
  records.push({ path: relative, tested_source_sha256: sha(original), current_source_sha256: sha(current),
    tested_compiled_sha256: sha(testedJs), current_compiled_sha256: sha(newJs), identical_runtime: true });
}
const result = { at: new Date().toISOString(), command: [process.execPath, 'research/tests/helpers/inzone-r01-type-equivalence.mjs'],
  compiler_version: ts.version, test_record: 'validation/tests-01.json', unchanged_runtime_tests_repeated: false,
  change: 'Explicit NameImage generic annotation only; all three emitted runtime modules are byte-identical.', records };
await fs.writeFile(new URL('validation/TYPE_ONLY_EQUIVALENCE.json', out), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
