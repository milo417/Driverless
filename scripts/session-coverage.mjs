#!/usr/bin/env node
// List the code in a family session file that none of its tests run.
//
//   node scripts/session-coverage.mjs <family> [--keep <dir>]
//
// Runs every test file that loads the family's session module (the same
// selection as io-trace-record.mjs --family) with tests/helpers/session-coverage.mjs
// preloaded, merges the V8 block coverage of all test processes, and prints
// each span no test reached, mapped back to the .ts file through vite's
// source map. Before a family moves onto the shared core, the write paths in
// this list are the ones the I/O trace cannot vouch for.
//
// `node --test --experimental-test-coverage` reports nothing for these files:
// vite evaluates them from strings, and node only covers files it loaded.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { familyOfModule, registeredSessionModules } from './io-trace-diff.mjs';
import { selectTests } from './io-trace-record.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const preload = join(repoRoot, 'tests/helpers/session-coverage.mjs');
const SNIPPET_LENGTH = 110;

/** 1 for every character of the script that this process never ran. */
export function unrunCharacters(record) {
  const unrun = new Uint8Array(record.source.length);
  // Parents before children: a nested range overrides the one around it.
  const ranges = record.functions
    .flatMap(fn => fn.ranges)
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset);
  for (const range of ranges) unrun.fill(range.count === 0 ? 1 : 0, range.startOffset, range.endOffset);
  return unrun;
}

/** A character counts as unrun only when no test process ran it. */
export function mergeUnrun(records) {
  const merged = unrunCharacters(records[0]);
  for (const record of records.slice(1)) {
    if (record.source !== records[0].source)
      throw new Error(`${record.file} was transformed differently in two test processes`);
    const unrun = unrunCharacters(record);
    for (let i = 0; i < merged.length; i++) merged[i] &= unrun[i];
  }
  return merged;
}

/** Runs of unrun characters that hold code, not only braces, semicolons or whitespace. */
export function unrunSpans(source, unrun) {
  const spans = [];
  let start = -1;
  for (let i = 0; i <= unrun.length; i++) {
    if (i < unrun.length && unrun[i]) {
      if (start < 0) start = i;
      continue;
    }
    if (start >= 0 && /[^\s;{}()[\],]/.test(source.slice(start, i))) spans.push({ start, end: i });
    start = -1;
  }
  return spans;
}

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

function position(starts, offset) {
  let line = 0;
  while (line + 1 < starts.length && starts[line + 1] <= offset) line++;
  return { line, column: offset - starts[line] };
}

function inlineSourceMap(source) {
  const matches = [
    ...source.matchAll(
      /\/\/# sourceMappingURL=data:application\/json;(?:charset=utf-8;)?base64,([A-Za-z0-9+/=]+)/g
    )
  ];
  if (!matches.length) throw new Error('the module has no inline source map');
  return new SourceMap(JSON.parse(Buffer.from(matches.at(-1)[1], 'base64').toString('utf8')));
}

/** Where each span starts and ends in the .ts file (1-based lines), with the code it starts at. */
export function mapSpans(record, spans, originalText) {
  const map = inlineSourceMap(record.source);
  const starts = lineStarts(record.source);
  const originalLines = originalText.split('\n');
  const mapped = [];
  for (const span of spans) {
    const from = position(starts, span.start);
    const to = position(starts, span.end - 1);
    const first = map.findEntry(from.line, from.column);
    const last = map.findEntry(to.line, to.column);
    if (first.originalLine === undefined) continue;
    const line = first.originalLine + 1;
    const endLine = (last.originalLine ?? first.originalLine) + 1;
    const code = originalLines[first.originalLine].slice(first.originalColumn).trim();
    mapped.push({ line, column: first.originalColumn + 1, endLine, code });
  }
  const seen = new Set();
  return mapped
    .sort((a, b) => a.line - b.line || a.column - b.column)
    .filter(span => {
      const key = `${span.line}:${span.column}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function snippet(code) {
  return code.length > SNIPPET_LENGTH ? `${code.slice(0, SNIPPET_LENGTH)}...` : code;
}

function parseArgs(argv) {
  const options = { positional: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--keep') options.keep = resolve(argv[++i] ?? '');
    else options.positional.push(argv[i]);
  }
  if (options.positional.length !== 1) {
    console.error('usage: node scripts/session-coverage.mjs <family> [--keep <dir>]');
    process.exit(2);
  }
  return { family: options.positional[0], keep: options.keep };
}

function sessionFileOf(family) {
  const modules = registeredSessionModules(readFileSync(join(repoRoot, 'lib/protocols/registry.ts'), 'utf8'));
  const sessionModule = modules.find(name => familyOfModule(name) === family);
  if (!sessionModule) {
    console.error(`unknown family ${family}; registered: ${modules.map(familyOfModule).join(', ')}`);
    process.exit(2);
  }
  return `lib/protocols/${sessionModule}.ts`;
}

function main() {
  const { family, keep } = parseArgs(process.argv.slice(2));
  const file = sessionFileOf(family);
  const tests = selectTests(repoRoot, family);
  const outDir = keep ?? mkdtempSync(join(tmpdir(), 'session-coverage-'));
  const run = spawnSync(process.execPath, ['--import', preload, '--test', ...tests], {
    cwd: repoRoot,
    env: { ...process.env, SESSION_COVERAGE_DIR: outDir, SESSION_COVERAGE_FILES: file },
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024
  });
  const summary = (run.stdout.match(/^# (tests|pass|fail) \d+$/gm) ?? [])
    .map(line => line.slice(2))
    .join(', ');
  const records = readdirSync(outDir)
    .filter(name => name.endsWith('.json'))
    .map(name => JSON.parse(readFileSync(join(outDir, name), 'utf8')));
  if (!keep) rmSync(outDir, { recursive: true, force: true });
  if (run.status !== 0) {
    console.error(run.stdout.slice(-4000), run.stderr.slice(-4000));
    console.error(
      `session-coverage: the tests failed (${summary}); coverage of a failing run is not reported`
    );
    process.exit(1);
  }
  if (!records.length) {
    console.error(`session-coverage: no test process loaded ${file}`);
    process.exit(1);
  }
  const unrun = mergeUnrun(records);
  const spans = mapSpans(
    records[0],
    unrunSpans(records[0].source, unrun),
    readFileSync(join(repoRoot, file), 'utf8')
  );
  console.log(`${file}: ${tests.length} test files (${summary}), ${records.length} processes loaded it`);
  console.log(`never run: ${spans.length} spans`);
  for (const span of spans) {
    const lines = span.endLine > span.line ? `L${span.line}-${span.endLine}` : `L${span.line}`;
    console.log(`  ${`${lines}:${span.column}`.padEnd(12)} ${snippet(span.code)}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
