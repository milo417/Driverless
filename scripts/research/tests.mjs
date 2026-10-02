import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runBounded, runTests } from '../verify.mjs';

// Research tests stay out of product verification. They run here, one file per
// process with the same deadlines as scripts/verify.mjs, and in the Protocol
// research workflow.
const root = fileURLToPath(new URL('../../', import.meta.url));
export const RESEARCH_TEST_DIRECTORY = 'research/tests';

export function discoverResearchTests(extension, cwd = root) {
  return readdirSync(join(cwd, RESEARCH_TEST_DIRECTORY), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith(extension))
    .map(entry => `${RESEARCH_TEST_DIRECTORY}/${entry.name}`)
    .sort();
}

async function runPythonTests(files, { env, signal }) {
  let failures = 0;
  for (const file of files) {
    console.log(`[research-tests] START ${file}`);
    const result = await runBounded('python3', [file], { env, signal });
    console.log(`[research-tests] ${result.status.toUpperCase()} ${file} (${result.durationMs}ms)`);
    if (result.exitCode !== 0) failures++;
  }
  return failures;
}

async function main() {
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  const options = {
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_WRITE_LOGS: 'false' },
    signal: controller.signal
  };
  try {
    const node = await runTests(discoverResearchTests('.test.mjs'), options);
    const pythonFailures = await runPythonTests(discoverResearchTests('.test.py'), options);
    process.exitCode = node.exitCode || (pythonFailures ? 1 : 0);
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', interrupt);
  }
}

const entry = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href;
if (entry === import.meta.url || entry === new URL('../research-tests.mjs', import.meta.url).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
