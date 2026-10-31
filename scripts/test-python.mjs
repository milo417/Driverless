import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = readdirSync(new URL('../tests/', import.meta.url))
  .filter(name => name.endsWith('.test.py')).sort();
if (files.length === 0) {
  console.error('No offline Python test files found.');
  process.exit(1);
}
// unittest discovery skips our dotted/hyphenated filenames. Run each existing
// test module directly; these modules replace hardware access with test doubles.
for (const file of files) {
  console.log(`[test:python] ${file}`);
  const result = spawnSync('python3', [`tests/${file}`], {
    cwd: root, stdio: 'inherit', timeout: 300000,
  });
  if (result.error || result.status !== 0) {
    console.error(`[test:python] Failed: ${file}`, result.error?.message || '');
    process.exit(result.status || 1);
  }
}
