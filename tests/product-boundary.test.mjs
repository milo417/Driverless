import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

// Research code may import the product. The product must never import research
// code: research/ holds protocol work that is not registered, reviewed or shipped.
const root = resolve(import.meta.dirname, '..');
const RESEARCH = join(root, 'research');
const PRODUCT_DIRECTORIES = ['app', 'components', 'hooks', 'server', 'worker', 'vps', 'shared', 'db', 'types', 'lib'];
const SOURCE_FILE = /\.(?:ts|tsx|mts|mjs|js|jsx)$/;
const TEST_FILE = /\.test\.[a-z]+$/;

function sourceFiles(directory) {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.isFile() && SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name) ? [path] : [];
  });
}

function productFiles() {
  return PRODUCT_DIRECTORIES.flatMap(directory => sourceFiles(join(root, directory)));
}

// Static, type-only, re-export, side-effect, dynamic and require imports.
// Comments and string contents are not imports.
function importSpecifiers(text) {
  return ts.preProcessFile(text, true, true).importedFiles.map(file => file.fileName);
}

function resolveSpecifier(file, specifier) {
  if (specifier.startsWith('@/')) return join(root, specifier.slice(2));
  if (specifier.startsWith('/')) return join(root, specifier); // Vite resolves root-absolute imports
  if (specifier.startsWith('.')) return resolve(dirname(file), specifier);
  return null; // package import
}

function isInsideResearch(path) {
  const inside = relative(RESEARCH, path);
  return inside === '' || (!inside.startsWith('..') && !isAbsolute(inside));
}

function researchImports(file, text) {
  return importSpecifiers(text).filter(specifier => {
    const target = resolveSpecifier(file, specifier);
    return target !== null && isInsideResearch(target);
  });
}

test('no product file imports research code', () => {
  const violations = productFiles().flatMap(file => researchImports(file, readFileSync(file, 'utf8'))
    .map(specifier => `${relative(root, file)} imports ${specifier}`));
  assert.deepEqual(violations, []);
});

test('the boundary scan covers every product root, including protocol runtimes', () => {
  const files = productFiles().map(file => relative(root, file));
  const scanned = new Set(files.map(file => file.split('/')[0]));
  for (const directory of PRODUCT_DIRECTORIES) assert.ok(scanned.has(directory), directory);
  assert.ok(files.includes('lib/protocols/registry.ts'));
  assert.ok(files.includes('lib/hid.ts'));
  assert.ok(!files.some(file => TEST_FILE.test(file)));
});

test('every import form that reaches research/ is reported', () => {
  const file = join(root, 'lib/protocols/example.ts');
  const source = [
    "import a from '../../research/protocols/a.ts';",
    "import type { B } from '../../research/protocols/b.ts';",
    "export * from '../../research/protocols/c.ts';",
    "import '../../research/tests/helpers/d.mjs';",
    "const e = await import('@/research/protocols/e.ts');",
    "const f = require('/research/protocols/f.ts');",
    "import g from '../../research';",
  ].join('\n');
  assert.deepEqual(researchImports(file, source), [
    '../../research/protocols/a.ts', '../../research/protocols/b.ts', '../../research/protocols/c.ts',
    '../../research/tests/helpers/d.mjs', '@/research/protocols/e.ts', '/research/protocols/f.ts', '../../research',
  ]);
});

test('product imports, packages, similar names, comments and strings are not reported', () => {
  const file = join(root, 'components/example.tsx');
  const source = [
    "import { MOUSE_DRIVERS } from '@/lib/protocols/registry';",
    "import registry from '../lib/protocols/registry.ts';",
    "import researchPackage from 'research';",
    "import notes from '../researcher/notes.ts';",
    "// import hidden from '../research/protocols/hidden.ts';",
    "const url = '../research/protocols/not-an-import.ts';",
  ].join('\n');
  assert.deepEqual(researchImports(file, source), []);
});
