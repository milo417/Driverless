// `npm run test:e2e`: empties outputs/e2e, then runs every tests/e2e/*.test.mjs
// file with node --test, one file at a time.
//
// Arguments pick tests by name: `npm run test:e2e -- unplugging` runs only the
// tests whose name matches "unplugging". An argument starting with `--` goes
// to node --test as it is, for example `--test-reporter=spec`.
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

// Failure screenshots from an earlier run would look like this run's.
rmSync(fileURLToPath(new URL('../../outputs/e2e', import.meta.url)), { recursive: true, force: true });

const files = readdirSync(here)
  .filter(name => name.endsWith('.test.mjs'))
  .sort()
  .map(name => join(here, name));
const options = process.argv.slice(2).map(arg => (arg.startsWith('--') ? arg : `--test-name-pattern=${arg}`));
// node --test only reads its options before the file names.
const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...options, ...files], {
  stdio: 'inherit'
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
