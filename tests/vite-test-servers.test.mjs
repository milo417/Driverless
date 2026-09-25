import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

// A vite dev server started with dependency discovery on begins a background
// scan. If the test closes the server while that scan is still running, Node
// can crash at exit (V8 "Check failed: node->IsInUse()"), which fails a test
// file whose tests all passed. Tests only load modules through ssrLoadModule,
// so they never need the scan.
const testsDir = new URL('./', import.meta.url);

test('every test that starts a vite server turns off dependency discovery', () => {
  const offenders = readdirSync(testsDir)
    .filter(name => name.endsWith('.test.mjs'))
    .filter(name => {
      const source = readFileSync(new URL(name, testsDir), 'utf8');
      return source.includes('createServer({') && /from ['"]vite['"]/.test(source) && !/noDiscovery\s*:\s*true/.test(source);
    });
  assert.deepEqual(offenders, [], `add optimizeDeps: { noDiscovery: true, include: [] } to: ${offenders.join(', ')}`);
});
