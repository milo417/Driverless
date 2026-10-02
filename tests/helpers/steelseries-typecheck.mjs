import ts from 'typescript';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const run = process.argv[2] ?? '01';
if (!/^\d{2}$/.test(run)) throw new Error('Use a two-digit run id.');
const out = 'output/reviews/pro-library-handoff-20260911/config-change-pro/parallel-pro/steelseries';
const entries = [
  'lib/protocols/steelseries-aerox-codec.ts',
  'lib/protocols/steelseries-aerox-session.ts',
  'tests/fixtures/steelseries-aerox-ui.tsx'
];
const inputs = [...entries, 'tests/helpers/steelseries-aerox-device.mjs', 'tsconfig.json'].map(path => ({
  path,
  sha256: createHash('sha256').update(readFileSync(path)).digest('hex')
}));
const start = new Date().toISOString();
const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const converted = ts.convertCompilerOptionsFromJson(
  { ...config.config.compilerOptions, noEmit: true, incremental: false },
  '.'
);
const host = ts.createCompilerHost(converted.options);
host.writeFile = () => {
  throw new Error('This check must not emit files.');
};
const program = ts.createProgram(entries, converted.options, host);
const diagnostics = [
  ...converted.errors,
  ...program.getOptionsDiagnostics(),
  ...program.getGlobalDiagnostics()
];
for (const path of entries) {
  const file = program.getSourceFile(path);
  if (!file) throw new Error(`Entry was not loaded: ${path}`);
  diagnostics.push(...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file));
}
const result = {
  command: [process.execPath, ...process.argv.slice(1)],
  start,
  end: new Date().toISOString(),
  compiler: ts.version,
  scope:
    'Only three explicit new entry files are diagnosed against real, unmodified shared dependencies. No dependency stubs, include-glob scan, emit, incremental cache or full-project success claim.',
  inputs,
  loaded_source_file_count: program.getSourceFiles().length,
  diagnostics: diagnostics.map(item => {
    const location =
      item.file && item.start !== undefined ? item.file.getLineAndCharacterOfPosition(item.start) : undefined;
    return {
      code: item.code,
      category: ts.DiagnosticCategory[item.category],
      path: item.file?.fileName ?? null,
      line: location ? location.line + 1 : null,
      column: location ? location.character + 1 : null,
      message: ts.flattenDiagnosticMessageText(item.messageText, '\n')
    };
  }),
  exit_code: diagnostics.some(item => item.category === ts.DiagnosticCategory.Error) ? 1 : 0
};
writeFileSync(`${out}/TYPECHECK_RUN${run}.json`, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.exit_code;
