#!/usr/bin/env node
// Compare two I/O traces written by tests/helpers/io-trace.mjs.
//
//   node scripts/io-trace-diff.mjs <base-dir> <head-dir> [--family <name>]
//
// For every test recorded on both sides, device by device:
// - the device events (session created, open, close, every report sent or
//   received, with its report id and bytes) must be identical and in order;
// - the ms of the timers scheduled by lib/protocols/ code for that device are
//   compared as a multiset between its consecutive device events, so moving a
//   delay from a family file into the shared core is fine, changing its value
//   or moving it past a device call is not.
// Devices are compared one by one because a test that drives several devices
// at once interleaves them differently from run to run.
//
// It also fails, and no allow entry can excuse it, when:
// - a test recorded device calls on the base and none on the head
//   (the trace hook stopped attaching, so the comparison proves nothing);
// - a registered family recorded no device calls on either side.
//
// Any other difference must match an entry in scripts/io-trace-allow.json:
//   {"file": "tests/x.test.mjs", "test": "test name", "kind": "timers", "reason": "why this is expected"}
// "kind" is optional and is one of: calls, timers, missing-in-head.
//
// --family limits the comparison to tests in which that family recorded an
// event, and the coverage check to that family. A head recorded with
// `io-trace-record.mjs --family` holds only that family's test files, so a
// base test from a file the head did not record is counted and skipped, not
// reported as missing. The full run still compares every file.
//
// Exit code: 0 when every difference is allowed, 1 otherwise.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const ALLOW_FILE = join(repoRoot, 'scripts/io-trace-allow.json');
const ALLOW_KINDS = new Set(['calls', 'timers', 'missing-in-head']);
const SHOWN_GAPS_PER_TEST = 3;

function usage(message) {
  console.error(message);
  console.error('usage: node scripts/io-trace-diff.mjs <base-dir> <head-dir> [--family <name>]');
  process.exit(2);
}

function parseArgs(argv) {
  const positional = [];
  let family;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--family') family = argv[++i];
    else positional.push(argv[i]);
  }
  if (positional.length !== 2) usage('expected a base directory and a head directory');
  if (argv.includes('--family') && !family) usage('--family needs a name');
  return { base: positional[0], head: positional[1], family };
}

// ----- registered families -----

export function familyOfModule(module) {
  return module === 'runtime' ? 'hidpp' : module.replace(/-session$/, '');
}

/** Session modules the registry imports a create*Session function from, e.g. 'incott-session'. */
export function registeredSessionModules(registrySource) {
  const modules = [];
  for (const match of registrySource.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\/([\w-]+)'/g)) {
    if (/\bcreate\w*Session\b/.test(match[1])) modules.push(match[2]);
  }
  const drivers = registrySource.match(/^\s*driver\('/gm)?.length ?? 0;
  if (modules.length !== drivers) throw new Error(`registry.ts lists ${drivers} drivers but ${modules.length} session imports were found`);
  return modules;
}

/** The registered families, named as the trace names them. */
export function registeredFamilies(registrySource) {
  return registeredSessionModules(registrySource).map(familyOfModule);
}

// ----- reading a trace -----

export function readTrace(dir) {
  const tests = new Map();
  for (const name of readdirSync(dir).filter(name => name.endsWith('.jsonl')).sort()) {
    for (const line of readFileSync(join(dir, name), 'utf8').split('\n')) {
      if (!line) continue;
      const entry = JSON.parse(line);
      tests.set(`${entry.file}\u0000${entry.test}`, entry);
    }
  }
  if (!tests.size) throw new Error(`no trace files in ${dir}`);
  return tests;
}

const isDeviceEvent = event => event.k !== 'timer';
const isCall = event => event.k === 'call';

function describeEvent(event) {
  if (!event) return '(nothing)';
  if (event.k === 'create') return `create ${event.f} device ${event.d}`;
  const report = event.id === undefined ? '' : ` report ${event.id}`;
  const bytes = event.x === undefined ? '' : ` ${event.x}`;
  return `${event.f} device ${event.d} ${event.m}${report}${bytes}`;
}

const sameDeviceEvent = (a, b) => describeEvent(a) === describeEvent(b);

/** Device events in order, and the timer ms seen before, between and after them. */
export function splitEvents(events) {
  const device = [];
  const gaps = [[]];
  for (const event of events) {
    if (isDeviceEvent(event)) {
      device.push(event);
      gaps.push([]);
    } else {
      gaps[gaps.length - 1].push(event.ms);
    }
  }
  for (const gap of gaps) gap.sort((a, b) => (a ?? -1) - (b ?? -1));
  return { device, gaps };
}

// ----- comparing one test -----

const NO_DEVICE = 'none';

/** The test's events split by device index; timers made outside any device scope go under 'none'. */
export function eventsByDevice(events) {
  const devices = new Map();
  for (const event of events) {
    const key = event.d ?? NO_DEVICE;
    if (!devices.has(key)) devices.set(key, []);
    devices.get(key).push(event);
  }
  return devices;
}

function firstDeviceDifference(base, head) {
  const length = Math.max(base.length, head.length);
  for (let i = 0; i < length; i++) {
    if (!base[i] || !head[i] || !sameDeviceEvent(base[i], head[i])) return i;
  }
  return -1;
}

function gapLabel(index, device) {
  if (index === 0) return 'before the first device event';
  return `after device event ${index - 1} (${describeEvent(device[index - 1])})`;
}

function compareDevice(label, baseEvents, headEvents) {
  const before = splitEvents(baseEvents);
  const after = splitEvents(headEvents);
  const index = firstDeviceDifference(before.device, after.device);
  if (index >= 0) {
    return [{ kind: 'calls', detail: [
      `${label}: device event ${index} differs (base ${before.device.length} events, head ${after.device.length})`,
      `  base: ${describeEvent(before.device[index])}`,
      `  head: ${describeEvent(after.device[index])}`,
    ].join('\n') }];
  }
  const differences = [];
  for (let gap = 0; gap < before.gaps.length; gap++) {
    const a = before.gaps[gap].join(',');
    const b = after.gaps[gap].join(',');
    if (a !== b) differences.push({ kind: 'timers', detail: `${label}: timer ms ${gapLabel(gap, before.device)}: base [${a}], head [${b}]` });
  }
  return differences;
}

export function compareTest(base, head) {
  const baseCalls = base.events.filter(isCall).length;
  const headCalls = head.events.filter(isCall).length;
  if (baseCalls > 0 && headCalls === 0) {
    return [{ kind: 'lost-io', fatal: true, detail: `${baseCalls} device calls on the base, none on the head` }];
  }
  const before = eventsByDevice(base.events);
  const after = eventsByDevice(head.events);
  const differences = [];
  for (const device of new Set([...before.keys(), ...after.keys()])) {
    const label = device === NO_DEVICE ? 'outside any device' : `device ${device}`;
    differences.push(...compareDevice(label, before.get(device) ?? [], after.get(device) ?? []));
  }
  return differences;
}

// ----- allow list -----

export function readAllowList(source) {
  const parsed = JSON.parse(source);
  if (!Array.isArray(parsed.allow)) throw new Error('io-trace-allow.json needs an "allow" array');
  for (const entry of parsed.allow) {
    const complete = ['file', 'test', 'reason'].every(key => typeof entry[key] === 'string' && entry[key].trim());
    if (!complete) throw new Error(`allow entry needs file, test and reason: ${JSON.stringify(entry)}`);
    if (entry.kind !== undefined && !ALLOW_KINDS.has(entry.kind)) throw new Error(`unknown allow kind: ${entry.kind}`);
  }
  return parsed.allow;
}

function allowedBy(allow, file, test, difference) {
  if (difference.fatal) return undefined;
  return allow.find(entry => entry.file === file && entry.test === test && (entry.kind === undefined || entry.kind === difference.kind));
}

// ----- whole run -----

function familiesIn(entry) {
  return new Set(entry.events.filter(isDeviceEvent).map(event => event.f));
}

function callsPerFamily(tests) {
  const counts = new Map();
  for (const entry of tests.values()) {
    for (const event of entry.events) if (isCall(event)) counts.set(event.f, (counts.get(event.f) ?? 0) + 1);
  }
  return counts;
}

export function diffTraces({ base, head, family, families, allow }) {
  const selected = entry => !family || familiesIn(entry).has(family);
  const headFiles = new Set([...head.values()].map(entry => entry.file));
  const report = { compared: 0, withCalls: 0, newInHead: 0, notRecorded: 0, baseEvents: 0, headEvents: 0, differences: [], coverage: [] };

  for (const [key, baseEntry] of base) {
    if (!selected(baseEntry)) continue;
    const { file, test } = baseEntry;
    const headEntry = head.get(key);
    if (!headEntry && family && !headFiles.has(file)) {
      report.notRecorded++;
      continue;
    }
    if (!headEntry) {
      report.differences.push({ file, test, kind: 'missing-in-head', detail: 'the test did not run on the head' });
      continue;
    }
    report.compared++;
    report.baseEvents += baseEntry.events.length;
    report.headEvents += headEntry.events.length;
    if (baseEntry.events.some(isCall)) report.withCalls++;
    for (const difference of compareTest(baseEntry, headEntry)) report.differences.push({ file, test, ...difference });
  }
  for (const [key, headEntry] of head) if (!base.has(key) && selected(headEntry)) report.newInHead++;

  const baseCalls = callsPerFamily(base);
  const headCalls = callsPerFamily(head);
  for (const name of family ? [family] : families) {
    const counts = { family: name, base: baseCalls.get(name) ?? 0, head: headCalls.get(name) ?? 0 };
    report.coverage.push(counts);
    if (!counts.base || !counts.head) {
      report.differences.push({ file: '(all)', test: `family ${name}`, kind: 'no-coverage', fatal: true,
        detail: `recorded ${counts.base} device calls on the base and ${counts.head} on the head` });
    }
  }
  for (const difference of report.differences) difference.allowedBy = allowedBy(allow, difference.file, difference.test, difference);
  return report;
}

function printReport(report, options) {
  const covered = report.coverage.filter(counts => counts.base && counts.head).length;
  console.log(`io-trace-diff: base ${options.base}, head ${options.head}, family ${options.family ?? 'all'}`);
  console.log(`families: ${report.coverage.length} checked, ${covered} with device calls on both sides`);
  console.log(`tests compared: ${report.compared} (${report.withCalls} with device calls), new on head only: ${report.newInHead}`);
  if (report.notRecorded) console.log(`skipped: ${report.notRecorded} base tests from files the head did not record`);
  console.log(`events compared: base ${report.baseEvents}, head ${report.headEvents}`);
  const allowed = report.differences.filter(difference => difference.allowedBy);
  const failing = report.differences.filter(difference => !difference.allowedBy);
  console.log(`differences: ${report.differences.length} (${allowed.length} allowed, ${failing.length} not allowed)`);
  const shown = new Map();
  for (const difference of report.differences) {
    const key = `${difference.file}\u0000${difference.test}\u0000${difference.kind}`;
    const count = (shown.get(key) ?? 0) + 1;
    shown.set(key, count);
    if (difference.kind === 'timers' && count > SHOWN_GAPS_PER_TEST) continue;
    const status = difference.allowedBy ? `ALLOWED (${difference.allowedBy.reason})` : difference.fatal ? 'HARNESS FAILURE' : 'NOT ALLOWED';
    console.log(`\n[${difference.kind}] ${status}\n  ${difference.file} :: ${difference.test}\n  ${difference.detail.replaceAll('\n', '\n  ')}`);
  }
  return failing.length === 0;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const families = registeredFamilies(readFileSync(join(repoRoot, 'lib/protocols/registry.ts'), 'utf8'));
  if (options.family && !families.includes(options.family)) usage(`unknown family ${options.family}; registered: ${families.join(', ')}`);
  const report = diffTraces({
    base: readTrace(options.base),
    head: readTrace(options.head),
    family: options.family,
    families,
    allow: readAllowList(readFileSync(ALLOW_FILE, 'utf8')),
  });
  process.exit(printReport(report, options) ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
