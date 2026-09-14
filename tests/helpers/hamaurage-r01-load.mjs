import { readFileSync } from 'node:fs';
import ts from 'typescript';

const cache = new Map();
const allowed = new Set(['ini', 'reaper430-defaults', 'reaper10k-defaults']);

function moduleUrl(name) {
  if (!allowed.has(name)) throw new Error('Outside this lane');
  if (cache.has(name)) return cache.get(name);
  const filename = `hamaurage-r01-${name}`;
  const source = readFileSync(new URL(`../../lib/protocols/${filename}.ts`, import.meta.url), 'utf8');
  let output = ts.transpileModule(source, {
    fileName: `${filename}.ts`,
    compilerOptions: { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.ESNext },
  }).outputText;
  output = output.replace(/from (["'])\.\/hamaurage-r01-([a-z0-9-]+)\1/g,
    (_, quote, dependency) => `from ${JSON.stringify(moduleUrl(dependency))}`);
  const url = `data:text/javascript;base64,${Buffer.from(output).toString('base64')}`;
  cache.set(name, url);
  return url;
}

export function loadHamaModule(name) {
  return import(moduleUrl(name));
}
