import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import test from 'node:test';
import ts from 'typescript';

// Research code may import the product. The product must never import research
// code: research/ holds unshipped protocol work; scripts/research/ holds its tooling.
const root = resolve(import.meta.dirname, '..');
const RESEARCH_DIRECTORIES = [join(root, 'research'), join(root, 'scripts/research')];
const RESEARCH_ENTRIES = new Set([
  ...[
    'research-core',
    'research-run',
    'research-collect',
    'research-tests',
    'research-harness',
    'driver-coverage',
    'driver-inspect',
    'driver-pipeline',
    'import-openmouse-catalog',
    'import-vendor-catalog'
  ].map(name => join(root, `scripts/${name}.mjs`)),
  ...[
    'check-glorious-protocol-evidence.py',
    'check-gwolves-native-evidence.py',
    'extract-glorious-core.py'
  ].map(name => join(root, 'scripts', name))
]);
const PRODUCT_DIRECTORIES = ['app', 'components', 'server', 'worker', 'shared', 'types', 'lib'];
const SOURCE_FILE = /\.(?:ts|tsx|mts|mjs|js|jsx)$/;
const TEST_FILE = /\.test\.[a-z]+$/;

function sourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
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
  // Compatibility entry points lead to the same research implementations.
  if (RESEARCH_ENTRIES.has(path) || RESEARCH_ENTRIES.has(`${path}.mjs`)) return true;
  return RESEARCH_DIRECTORIES.some(directory => {
    const inside = relative(directory, path);
    return inside === '' || (!inside.startsWith('..') && !isAbsolute(inside));
  });
}

function researchImports(file, text) {
  return importSpecifiers(text).filter(specifier => {
    const target = resolveSpecifier(file, specifier);
    return target !== null && isInsideResearch(target);
  });
}

test('no product file imports research code', () => {
  const violations = productFiles().flatMap(file =>
    researchImports(file, readFileSync(file, 'utf8')).map(
      specifier => `${relative(root, file)} imports ${specifier}`
    )
  );
  assert.deepEqual(violations, []);
});

test('Python research tools and their exact compatibility entries stay outside the product', () => {
  const file = join(root, 'app/research-import-fixture.ts');
  for (const name of [
    'check-glorious-protocol-evidence.py',
    'check-gwolves-native-evidence.py',
    'extract-glorious-core.py'
  ]) {
    for (const directory of ['scripts', 'scripts/research']) {
      const specifier = `../${directory}/${name}`;
      assert.deepEqual(researchImports(file, `import '${specifier}';`), [specifier]);
    }
  }
  assert.deepEqual(
    researchImports(file, "import '../scripts/check-glorious-protocol-evidence-other.py';"),
    []
  );
});

test('catalog import tools and their exact compatibility entries stay outside the product', () => {
  const file = join(root, 'app/research-import-fixture.ts');
  for (const name of ['import-openmouse-catalog', 'import-vendor-catalog']) {
    for (const directory of ['scripts', 'scripts/research']) {
      const specifier = `../${directory}/${name}.mjs`;
      assert.deepEqual(researchImports(file, `import '${specifier}';`), [specifier]);
    }
    assert.deepEqual(researchImports(file, `import '../scripts/${name}-other.mjs';`), []);
  }
});

test('the local mouse demo model bundles only pure product code and its modeled facts', async () => {
  const { build } = await import('esbuild');
  const bundled = await build({
    absWorkingDir: root,
    entryPoints: ['lib/demo/scyrox.ts'],
    bundle: true,
    write: false,
    metafile: true,
    platform: 'browser',
    format: 'esm'
  });
  const forbidden = Object.keys(bundled.metafile.inputs).filter(path =>
    /(?:^|\/)(?:research|scripts|server|worker|vps)\/|(?:^|\/)hid\.ts$|(?:^|\/)core\/|session\.tsx?$/.test(
      path
    )
  );
  assert.deepEqual(forbidden, [], 'simulation must not construct a real HID/session or import research');
  assert.doesNotMatch(bundled.outputFiles[0].text, /\bnavigator\b|\bfetch\s*\(/);
});
