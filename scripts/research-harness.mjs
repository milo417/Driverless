#!/usr/bin/env node
import { mkdir, open, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runComponents, summarizeChecks } from './research/harness-core.mjs';
import {
  createResearchComponents,
  digest,
  readProjectFile,
  runCodecChecks
} from './research/harness-components.mjs';
import { CASES, loadResearchCase } from './research/harness-cases.mjs';
import { FAMILIES } from './research/harness-families.mjs';
import { loadHarnessInventory } from './research/harness-inventory.mjs';
import { allResearchMarkdown, buildAllResearchReport } from './research/harness-report.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
let selected = 'all',
  selectedFamily,
  out;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--list') {
    console.log('Shared mouse components:\n' + FAMILIES.map(item => `${item.id}\t${item.label}`).join('\n'));
    console.log('\nDetailed evidence cases:\n' + CASES.map(item => `${item.id}\t${item.model}`).join('\n'));
    process.exit(0);
  }
  if (args[i] === '--case' && args[i + 1]) selected = args[++i];
  else if (args[i] === '--family' && args[i + 1]) selectedFamily = args[++i];
  else if (args[i] === '--out' && args[i + 1]) out = args[++i];
  else
    throw new Error(
      'Usage: node scripts/research-harness.mjs [--list] [--case ID|all | --family ID] [--out DIRECTORY]'
    );
}
if (selected !== 'all' && (!CASES.some(item => item.id === selected) || selectedFamily))
  throw new Error('Expected one known case or family');
if (selectedFamily && !FAMILIES.some(item => item.id === selectedFamily))
  throw new Error(`Unknown protocol family: ${selectedFamily}`);
const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
const directory = path.resolve(root, out ?? `.mouselab-local/harness/${runId}`);
await mkdir(directory, { recursive: true });
// Exclusive creation keeps every prior run and its event stream intact.
const events = await open(path.join(directory, 'events.jsonl'), 'wx');
const emit = event => events.writeFile(JSON.stringify(event) + '\n');

async function runResearchCase(definition) {
  let researchCase;
  try {
    researchCase = await loadResearchCase(root, definition.id);
  } catch (error) {
    const failure = {
      id: definition.id,
      model: definition.model,
      checksPassed: false,
      error: error.message,
      runtimeEnabled: false,
      hardwareVerified: false
    };
    await emit({ type: 'case/failed', ...failure });
    return failure;
  }
  await emit({ type: 'case/start', case: definition.id, evidence: researchCase.evidence });
  const components = await runComponents(createResearchComponents(root, researchCase), {
    onEvent: event => emit({ case: definition.id, ...event })
  });
  const checks = summarizeChecks(components);
  console.log(`${definition.id}: codec ${components.codec.status}; hardware verification pending`);
  return {
    id: definition.id,
    model: definition.model,
    evidence: researchCase.evidence,
    components,
    ...checks,
    stage: checks.hasFailures
      ? 'check-failed'
      : components.codec.status === 'passed'
        ? 'codec-exercised'
        : 'source-only',
    runtimeEnabled: false,
    hardwareVerified: false,
    blockers: researchCase.blockers,
    next: definition.next
  };
}

function caseMarkdown(results) {
  return (
    '# Mouse research evidence\n\nOffline source and synthetic checks; hardware verification remains separate.\n\n' +
    results
      .map(item =>
        item.error
          ? `## ${item.model}\n\nCase could not be checked: ${item.error}\n`
          : `## ${item.model}\n\n- Source checks: ${item.components.sources.status}\n- Unique source spans: ${item.components.spans.value?.count ?? item.components.spans.status}\n- Codec checks: ${item.components.codec.status}\n- Hardware verification: pending\n- Runtime enabled by this case: no\n\nRemaining evidence:\n\n${item.blockers.map(blocker => `- ${blocker}`).join('\n')}\n\nNext: ${item.next}\n`
      )
      .join('\n')
  );
}

try {
  const implementationPaths = [
    'scripts/research-harness.mjs',
    'scripts/research/harness-core.mjs',
    'scripts/research/harness-components.mjs',
    'scripts/research/harness-cases.mjs',
    'scripts/research/harness-families.mjs',
    'scripts/research/harness-inventory.mjs',
    'scripts/research/harness-report.mjs',
    'scripts/research/harness-research-links.mjs',
    'lib/protocols/registry.ts',
    'lib/protocols/adapter-metadata.ts',
    'lib/hid.ts',
    'package-lock.json'
  ];
  const implementation = await Promise.all(
    implementationPaths.map(async relative => ({
      path: relative,
      sha256: digest(await readProjectFile(root, relative))
    }))
  );
  await emit({ type: 'run/start', runId, nodeVersion: process.version, implementation });
  let report, markdown, hasFailures;
  if (selected !== 'all') {
    const results = [await runResearchCase(CASES.find(item => item.id === selected))];
    report = { schemaVersion: 2, mode: 'focused-evidence-case', results };
    markdown = caseMarkdown(results);
    hasFailures = results.some(item => item.error || item.hasFailures);
  } else {
    const inventory = await loadHarnessInventory(root);
    await emit({
      type: 'inventory/complete',
      counts: inventory.counts,
      currentCatalogCounts: inventory.currentCatalogCounts,
      lineage: inventory.lineage
    });
    console.log(
      `Inventory: ${inventory.rows.length} retained source rows; ${inventory.groups.length} current catalog groups`
    );
    const families = FAMILIES.filter(family => !selectedFamily || family.id === selectedFamily);
    const definitions = CASES.filter(
      item => !selectedFamily || families.some(family => family.researchCaseId === item.id)
    );
    const researchResults = [];
    for (const definition of definitions) researchResults.push(await runResearchCase(definition));
    const familyResults = [];
    for (const family of families) {
      let result;
      if (family.researchCaseId) {
        const evidence = researchResults.find(item => item.id === family.researchCaseId);
        result = evidence?.components?.codec ?? {
          status: 'blocked',
          reason: evidence?.error ?? 'Required research evidence was not checked'
        };
        await emit({
          type: 'family/reused-evidence-result',
          family: family.id,
          case: family.researchCaseId,
          status: result.status
        });
      } else {
        const results = await runComponents([{ id: family.id, run: () => runCodecChecks(root, family) }], {
          onEvent: event => emit({ family: family.id, ...event })
        });
        result = results[family.id];
      }
      familyResults.push({ id: family.id, ...result });
      console.log(
        `${family.id}: ${result.status}${result.value?.counts ? ` (${result.value.counts.tests} tests)` : ''}`
      );
    }
    report = {
      ...buildAllResearchReport(inventory, familyResults, researchResults),
      mode: 'all-inventory',
      selectedFamily: selectedFamily ?? null
    };
    markdown = allResearchMarkdown(report);
    hasFailures =
      researchResults.some(item => item.error || item.hasFailures) ||
      familyResults.some(item => item.status !== 'passed');
  }
  report = {
    ...report,
    runId,
    nodeVersion: process.version,
    implementation,
    executionScope:
      'Local metadata, pinned source bytes, offline fixtures and mocked sessions only. No vendor program execution, physical HID, downloads, uploads or runtime promotion.'
  };
  await writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(path.join(directory, 'REPORT.md'), markdown);
  await emit({ type: 'run/end', runId, hasFailures });
  console.log(`Run saved: ${path.relative(root, directory)}`);
  if (hasFailures) process.exitCode = 1;
} catch (error) {
  const failure = { schemaVersion: 2, runId, error: error.message, allInventoryComplete: false };
  await emit({ type: 'run/failed', ...failure });
  await writeFile(path.join(directory, 'report.json'), JSON.stringify(failure, null, 2) + '\n');
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await events.close();
}
