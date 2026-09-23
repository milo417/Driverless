import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = path.join(root, 'output/reviews/brand-parallel-20260912/pro/inzone-r01/compiled');
const files = ['inzone-r01-codec', 'inzone-r01-profile', 'inzone-r01-session'];
await fs.mkdir(output, { recursive: true });
for (const file of files) {
  const source = await fs.readFile(path.join(root, `research/protocols/${file}.ts`), 'utf8');
  const compiled = ts.transpileModule(source, {
    fileName: `${file}.ts`, reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  const errors = compiled.diagnostics?.filter(d => d.category === ts.DiagnosticCategory.Error) ?? [];
  if (errors.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(errors, {
    getCurrentDirectory: () => root, getCanonicalFileName: name => name, getNewLine: () => '\n',
  }));
  await fs.writeFile(path.join(output, `${file}.js`), compiled.outputText);
}
export const codec = await import(pathToFileURL(path.join(output, 'inzone-r01-codec.js')));
export const profile = await import(pathToFileURL(path.join(output, 'inzone-r01-profile.js')));
export const session = await import(pathToFileURL(path.join(output, 'inzone-r01-session.js')));
