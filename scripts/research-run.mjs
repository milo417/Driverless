#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildResearch, renderReport, sha256, stableJson } from './research-core.mjs';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2),
  options = {};
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--check') {
    options.check = true;
    continue;
  }
  if (!['--out', '--supported', '--queue'].includes(args[i]) || !args[i + 1])
    throw new Error(`Invalid argument: ${args[i]}`);
  options[args[i].slice(2)] = args[++i];
}
const inputs = [];
async function input(name, customPath) {
  const file = customPath ? path.resolve(customPath) : path.join(project, name);
  const data = await readFile(file);
  if (data.length > 20 * 1024 * 1024) throw new Error(`Input exceeds 20 MiB: ${name}`);
  inputs.push({ path: name, sha256: sha256(data) });
  return JSON.parse(data.toString('utf8'));
}
const catalogs = await Promise.all(
  ['data/upstream/openmouse-catalog.json', 'data/upstream/vendor-catalog.json'].map(name => input(name))
);
const supported = await input('research/sources/openmouse-supported.json', options.supported);
const references = await input('research/sources/references.json');
let live = null;
try {
  live = await input('research/openmouse-live-observation.json');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const queue = options.queue ? await input('private-queue-export', options.queue) : null;
const result = buildResearch({ catalogs, supported, queue, inputs, references, live });
const output = path.resolve(project, options.out ?? 'research/generated');
const artifacts = { 'candidates.json': stableJson(result), 'REPORT.md': renderReport(result) };
if (options.check) {
  for (const [name, content] of Object.entries(artifacts)) {
    if ((await readFile(path.join(output, name), 'utf8')) !== content)
      throw new Error(`Generated artifact is stale: ${name}. Run node scripts/research-run.mjs`);
  }
  console.log(`Research artifacts are deterministic and current: ${result.counts.candidates} candidates`);
} else {
  await mkdir(output, { recursive: true });
  for (const [name, content] of Object.entries(artifacts)) await writeFile(path.join(output, name), content);
  console.log(JSON.stringify({ output, ...result.counts }, null, 2));
}
