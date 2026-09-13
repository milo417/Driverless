import { readFile } from 'node:fs/promises';
import ts from 'typescript';

export async function loadEvidenceModule(path) {
  const code = await readFile(new URL(path, import.meta.url), 'utf8');
  const output = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  });
  return import(`data:text/javascript;base64,${Buffer.from(output.outputText).toString('base64')}`);
}
