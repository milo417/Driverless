import { readFile } from 'node:fs/promises';
import ts from 'typescript';

export async function loadEgSyncImage() {
  const source = await readFile(new URL('../../lib/protocols/elecom-r01-eg-sync-image.ts', import.meta.url), 'utf8');
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`);
}
