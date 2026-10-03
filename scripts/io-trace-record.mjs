#!/usr/bin/env node
// Record the real I/O fixtures for registered mouse sessions and VIA/Vial keyboards.
//
//   node scripts/io-trace-record.mjs <out-dir> [--root <checkout>] [--family <name>] [--list]
//
// --root   runs the tests of another checkout (for example an extracted copy of
//          the base commit) with this checkout's preload, so both sides of a
//          comparison are recorded by the same harness.
// --family only the test files that load that family's session module. HID++
//          has none of its own: its tests create it through lib/hid.ts, so for
//          hidpp these are the files that load lib/hid.ts or the registry.
//          VIA and Vial share via-session.ts and the `via` trace family.
// --list   print the selected test files and exit.
//
// The out directory must not exist yet, or be empty: stale trace files from an
// earlier run would otherwise be compared as if they were part of this one.
// Besides the traces, it gets io-trace-manifest.json: the family and the test
// files this run selected. The diff reads it to tell a file the run never
// selected from a selected file that left no trace (a crash, or lost calls).
// Compare two recordings with scripts/io-trace-diff.mjs.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MANIFEST_NAME,
  familyOfModule,
  traceableFamilies,
  traceableSessionModules
} from './io-trace-diff.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const preload = join(repoRoot, 'tests/helpers/io-trace.mjs');

function usage(message) {
  console.error(message);
  console.error(
    'usage: node scripts/io-trace-record.mjs <out-dir> [--root <checkout>] [--family <name>] [--list]'
  );
  process.exit(2);
}

function parseArgs(argv) {
  const options = { root: repoRoot, list: false };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--root') options.root = resolve(argv[++i] ?? '');
    else if (argv[i] === '--family') options.family = argv[++i];
    else if (argv[i] === '--list') options.list = true;
    else positional.push(argv[i]);
  }
  if (!options.list && positional.length !== 1) usage('expected one output directory');
  options.out = positional[0] && resolve(positional[0]);
  return options;
}

/** The files through which a test creates any registered session. */
const ENTRY_POINTS = ['/lib/protocols/registry.ts', '/lib/hid.ts'];

/**
 * The paths a test names to reach one family's session. The HID++ session
 * lives in hidpp-session.ts, which the HID++ tests never name: they create it
 * through createMouseSession in lib/hid.ts.
 */
function familyNeedles(module) {
  if (familyOfModule(module) === 'hidpp') return [`/lib/protocols/${module}.ts`, ...ENTRY_POINTS];
  return [`/lib/protocols/${module}.ts`];
}

/** Select direct session fixtures, plus the mouse registry entry points. */
export function selectTests(root, family) {
  const modules = traceableSessionModules(
    readFileSync(join(root, 'lib/protocols/registry.ts'), 'utf8')
  ).filter(module => !family || familyOfModule(module) === family);
  const needles = modules.flatMap(familyNeedles);
  if (!family) needles.push(...ENTRY_POINTS);
  return readdirSync(join(root, 'tests'))
    .filter(name => name.endsWith('.test.mjs'))
    .sort()
    .map(name => `tests/${name}`)
    .filter(file => {
      const source = readFileSync(join(root, file), 'utf8');
      return needles.some(needle => source.includes(needle));
    });
}

/** Records what this run selected, so the diff knows which files the head was meant to cover. */
export function writeManifest(out, family, files) {
  mkdirSync(out, { recursive: true });
  const manifest = { family: family ?? null, files };
  writeFileSync(join(out, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.family) {
    const families = traceableFamilies(readFileSync(join(repoRoot, 'lib/protocols/registry.ts'), 'utf8'));
    if (!families.includes(options.family)) {
      usage(`unknown family ${options.family}; traceable: ${families.join(', ')}`);
    }
  }
  const files = selectTests(options.root, options.family);
  if (options.list) {
    console.log(files.join('\n'));
    return;
  }
  if (existsSync(options.out) && readdirSync(options.out).length) {
    usage(`${options.out} is not empty; record into a new directory`);
  }
  writeManifest(options.out, options.family, files);
  console.log(`io-trace-record: ${files.length} test files from ${options.root} into ${options.out}`);
  const run = spawnSync(process.execPath, ['--import', preload, '--test', ...files], {
    cwd: options.root,
    env: { ...process.env, IO_TRACE_DIR: options.out },
    stdio: 'inherit'
  });
  process.exit(run.status ?? 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
