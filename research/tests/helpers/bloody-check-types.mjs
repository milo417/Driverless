import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const roots = [path.join(root, 'research/protocols/bloody-esports-image.ts')];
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
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const compiler = path.join(root, 'node_modules/typescript/lib/typescript.js');
const inputs = [compiler, ...program.getSourceFiles().map((file) => file.fileName)]
  .map((file) => ({ path: file, sha256: hash(file) }));
const result = {
  roots,
  options,
  compilerVersion: ts.version,
  inputs,
  diagnostics: diagnostics.map((entry) => ({
    path: entry.file?.fileName,
    start: entry.start,
    code: entry.code,
    message: ts.flattenDiagnosticMessageText(entry.messageText, '\n'),
  })),
};
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
process.exitCode = diagnostics.length ? 1 : 0;
