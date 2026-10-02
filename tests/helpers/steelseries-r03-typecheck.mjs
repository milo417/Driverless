import ts from 'typescript';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

const run = process.argv[2];
const out = 'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/steelseries/r03';
if (!/^[a-z0-9-]+$/.test(run ?? '') || existsSync(`${out}/typecheck-${run}.json`))
  throw new Error('Use an unused run name.');
const entries = [
  'lib/protocols/steelseries-aerox-reactive.ts',
  'lib/protocols/steelseries-aerox-buttons.ts',
  'lib/protocols/steelseries-aerox-codec.ts',
  'lib/protocols/steelseries-aerox-session.ts',
  'tests/fixtures/steelseries-r03-ui.tsx'
];
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const inputs = [
  ...entries,
  'tests/helpers/steelseries-r03-typecheck.mjs',
  'tests/helpers/steelseries-aerox-device.mjs',
  'tests/fixtures/steelseries-aerox-reactive.json',
  'tests/fixtures/steelseries-aerox-buttons.json',
  'tsconfig.json',
  'lib/protocols/registry.ts'
].map(path => ({ path, sha256: hash(path) }));
const start = new Date().toISOString();
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const converted = ts.convertCompilerOptionsFromJson(
  { ...config.config.compilerOptions, noEmit: true, incremental: false },
  '.'
);
const host = ts.createCompilerHost(converted.options);
host.writeFile = () => {
  throw new Error('No compiler emit allowed.');
};
const program = ts.createProgram(entries, converted.options, host);
const diagnostics = [
  ...converted.errors,
  ...program.getOptionsDiagnostics(),
  ...program.getGlobalDiagnostics()
];
for (const path of entries) {
  const file = program.getSourceFile(path);
  if (!file) throw new Error(`Missing explicit entry ${path}`);
  diagnostics.push(...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file));
}
const result = {
  command: [process.execPath, ...process.execArgv, ...process.argv.slice(1)],
  start,
  end: new Date().toISOString(),
  compiler: ts.version,
  inputs,
  entries,
  inputsUnchanged: inputs.every(row => hash(row.path) === row.sha256),
  scope:
    'Five explicit R03 entries checked against actual shared dependencies; no stubs, include-glob scan, emit, incremental cache or whole-project diagnostics claim.',
  diagnostics: diagnostics.map(item => {
    const location =
      item.file && item.start !== undefined ? item.file.getLineAndCharacterOfPosition(item.start) : null;
    return {
      code: item.code,
      category: ts.DiagnosticCategory[item.category],
      file: item.file?.fileName ?? null,
      line: location ? location.line + 1 : null,
      message: ts.flattenDiagnosticMessageText(item.messageText, '\n')
    };
  }),
  exit_code: diagnostics.some(item => item.category === ts.DiagnosticCategory.Error) ? 1 : 0
};
writeFileSync(`${out}/typecheck-${run}.json`, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.exit_code;
