#!/usr/bin/env node
// Compare two I/O traces written by tests/helpers/io-trace.mjs.
//
//   node scripts/io-trace-diff.mjs <base-dir> <head-dir> [--family <name>]
//
// For every test recorded on both sides, device by device:
// - the device events (session created, with the device's vendorId:productId,
//   then open, close, every report sent or received, with its report id and
//   bytes) must be identical and in order;
// - the ms of the timers scheduled by lib/protocols/ code for that device are
//   compared as a multiset between its consecutive device events, so moving a
//   delay from a family file into the shared core is fine, changing its value
//   or moving it past a device call is not.
// Devices are compared one by one because a test that drives several devices
// at once interleaves them differently from run to run. They are numbered in
// the order the test creates their first session, so a test that creates
// sessions from two loops running at once can also give the same streams other
// numbers. When a test differs device by device, it still passes if every base
// device pairs with a head device whose stream is identical (ids, events,
// bytes, order and timers); the report prints the pairing. A changed byte,
// call or timer on any device leaves no such pairing, and neither does a
// stream that moved to a device with other ids.
//
// Both sides must come from the same recorder: a base recorded before the
// create event carried the device's ids cannot be compared with a head that
// has them (record the base again).
//
// It also fails, and no allow entry can excuse it (lost-io, no-coverage), when:
// - a test recorded device calls on the base and none on the head
//   (the trace hook stopped attaching, so the comparison proves nothing);
// - a base test with device calls comes from a test file that left no trace
//   at all on the head (the file crashed, or every call in it was lost);
// - a registered family recorded no device calls on either side.
//
// Any other difference must match an entry in scripts/io-trace-allow.json,
// and an entry allows that one difference only:
//   {"file": "tests/x.test.mjs", "test": "test name", "kind": "timers",
//    "detail": "device 0: timer ms after device event 4 (incott device 0 close): base [], head [100]",
//    "reason": "why this is expected"}
// "kind" is one of: calls, timers, missing-in-head. "detail" is the
// difference's text as the report prints it under the test name, without the
// two spaces in front of each line (a calls detail has four lines, joined
// with \n). The report prints every difference, allowed or not, so each
// detail can be copied from it.
// - timers: the ms in one gap on one device; every other gap that changed is a
//   difference of its own.
// - calls: one device whose device events differ. The events after the first
//   difference no longer line up, so the detail names that first event and
//   ends with a digest of the device's whole base and head stream (events,
//   bytes and timers). The entry allows those two streams only: any other
//   change on that device changes the digest.
// - missing-in-head: a test that did not run on the head while the rest of
//   its file did, for example a renamed test.
// A second change in the same test therefore still fails.
// An entry that allows nothing is stale and fails the run: remove it once its
// difference is gone. With --family, only entries for the tests that run
// compared can be stale.
//
// --family limits the comparison to tests in which that family recorded an
// event, and the coverage check to that family. A head recorded with
// `io-trace-record.mjs --family` runs only the test files that load that
// family's module, and its io-trace-manifest.json lists them. A base test from
// a file outside that list is counted and skipped. A base test from a listed
// file is compared, and a listed file with no trace is fatal as above. A head
// without a manifest skips nothing.
//
// Exit code: 0 when every difference is allowed and no entry is stale, 1 otherwise.

import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const ALLOW_FILE = join(repoRoot, 'scripts/io-trace-allow.json');
const ALLOW_FIELDS = ['file', 'test', 'kind', 'detail', 'reason'];
const ALLOW_KINDS = new Set(['calls', 'timers', 'missing-in-head']);
/** Written next to the traces by io-trace-record.mjs: {family, files}. */
export const MANIFEST_NAME = 'io-trace-manifest.json';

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
  if (modules.length !== drivers) {
    throw new Error(`registry.ts lists ${drivers} drivers but ${modules.length} session imports were found`);
  }
  return modules;
}

/** The registered families, named as the trace names them. */
export function registeredFamilies(registrySource) {
  return registeredSessionModules(registrySource).map(familyOfModule);
}

// ----- reading a trace -----

/** Tests are keyed by file and name, in a trace and in the allow list. */
const testKey = ({ file, test }) => `${file}\u0000${test}`;

export function readTrace(dir) {
  const tests = new Map();
  for (const name of readdirSync(dir).filter(name => name.endsWith('.jsonl')).sort()) {
    for (const line of readFileSync(join(dir, name), 'utf8').split('\n')) {
      if (!line) continue;
      const entry = JSON.parse(line);
      tests.set(testKey(entry), entry);
    }
  }
  if (!tests.size) throw new Error(`no trace files in ${dir}`);
  return tests;
}

/** The recorder's manifest, or undefined for a trace recorded without io-trace-record.mjs. */
export function readManifest(dir) {
  const file = join(dir, MANIFEST_NAME);
  if (!existsSync(file)) return undefined;
  return JSON.parse(readFileSync(file, 'utf8'));
}

const isDeviceEvent = event => event.k !== 'timer';
const isCall = event => event.k === 'call';

function describeEvent(event) {
  if (!event) return '(nothing)';
  if (event.k === 'create') {
    const ids = event.hid === undefined ? '' : ` (${event.hid})`;
    return `create ${event.f} device ${event.d}${ids}`;
  }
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

/**
 * Whether the recorder that wrote this trace put the device's ids in its create
 * events: true or false, or undefined when the trace created no device.
 */
function recordsDeviceIds(tests) {
  for (const entry of tests.values()) {
    const create = entry.events.find(event => event.k === 'create');
    if (create) return create.hid !== undefined;
  }
  return undefined;
}

/** Every create event would differ, so the diff refuses to compare such traces at all. */
function requireSameRecorder(base, head) {
  const baseIds = recordsDeviceIds(base);
  const headIds = recordsDeviceIds(head);
  if (baseIds === undefined || headIds === undefined || baseIds === headIds) return;
  const older = baseIds ? 'head' : 'base';
  throw new Error(`the ${older} trace has no device ids in its create events; record it again with this checkout's recorder`);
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

/** One device's events, in the form compareDevice() compares, with the device number left out. */
function streamWithoutNumber(events) {
  const { device, gaps } = splitEvents(events);
  const unnumbered = device.map(event => describeEvent({ ...event, d: '#' }));
  return JSON.stringify({ unnumbered, gaps });
}

/** A short hash of everything compareDevice() compares on one device; the label carries its number. */
function streamDigest(events) {
  return createHash('sha256').update(streamWithoutNumber(events)).digest('hex').slice(0, 12);
}

function compareDevice(label, baseEvents, headEvents) {
  const before = splitEvents(baseEvents);
  const after = splitEvents(headEvents);
  const index = firstDeviceDifference(before.device, after.device);
  if (index >= 0) {
    // Past this index the events no longer line up, so the digests cover every event and timer on the device.
    return [{ kind: 'calls', detail: [
      `${label}: device event ${index} differs (base ${before.device.length} events, head ${after.device.length})`,
      `  base: ${describeEvent(before.device[index])}`,
      `  head: ${describeEvent(after.device[index])}`,
      `  whole stream digest: base ${streamDigest(baseEvents)}, head ${streamDigest(headEvents)}`,
    ].join('\n') }];
  }
  const differences = [];
  for (let gap = 0; gap < before.gaps.length; gap++) {
    const a = before.gaps[gap].join(',');
    const b = after.gaps[gap].join(',');
    if (a === b) continue;
    const detail = `${label}: timer ms ${gapLabel(gap, before.device)}: base [${a}], head [${b}]`;
    differences.push({ kind: 'timers', detail });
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

// ----- device numbering -----

/** Head device numbers by stream, in the order the head numbered them. */
function headDevicesByStream(after) {
  const byStream = new Map();
  for (const [device, events] of after) {
    if (device === NO_DEVICE) continue;
    const stream = streamWithoutNumber(events);
    if (!byStream.has(stream)) byStream.set(stream, []);
    byStream.get(stream).push(device);
  }
  return byStream;
}

/**
 * Pairs every base device with a head device whose stream is identical, ids
 * included, and returns the pairs whose numbers differ: [{base, head}].
 * Returns undefined when no pairing makes every stream identical, or when the
 * timers outside any device differ. Devices with identical streams pair in
 * number order, so they keep their numbers.
 */
export function renumberedDevices(base, head) {
  const before = eventsByDevice(base.events);
  const after = eventsByDevice(head.events);
  if (compareDevice('outside any device', before.get(NO_DEVICE) ?? [], after.get(NO_DEVICE) ?? []).length) {
    return undefined;
  }
  const unpaired = headDevicesByStream(after);
  const moved = [];
  for (const [device, events] of before) {
    if (device === NO_DEVICE) continue;
    const match = unpaired.get(streamWithoutNumber(events))?.shift();
    if (match === undefined) return undefined;
    if (match !== device) moved.push({ base: device, head: match });
  }
  const headLeftOver = [...unpaired.values()].some(devices => devices.length > 0);
  return headLeftOver ? undefined : moved;
}

function describeRenumbering(moved) {
  return moved.map(pair => `base device ${pair.base} is head device ${pair.head}`).join(', ');
}

// ----- allow list -----

export function readAllowList(source) {
  const parsed = JSON.parse(source);
  if (!Array.isArray(parsed.allow)) throw new Error('io-trace-allow.json needs an "allow" array');
  for (const entry of parsed.allow) {
    const complete = ALLOW_FIELDS.every(key => typeof entry[key] === 'string' && entry[key].trim());
    if (!complete) throw new Error(`allow entry needs ${ALLOW_FIELDS.join(', ')}: ${JSON.stringify(entry)}`);
    if (!ALLOW_KINDS.has(entry.kind)) throw new Error(`unknown allow kind: ${entry.kind}`);
  }
  return parsed.allow;
}

/** The entry that names exactly this difference: same test, kind and detail. */
function allowedBy(allow, difference) {
  if (difference.fatal) return undefined;
  return allow.find(entry => testKey(entry) === testKey(difference)
    && entry.kind === difference.kind
    && entry.detail === difference.detail);
}

/**
 * Entries that allowed no difference. With --family, only an entry for a test
 * the run examined can be stale; the other entries belong to other families.
 */
function staleEntries(allow, differences, examined, family) {
  const used = new Set(differences.map(difference => difference.allowedBy));
  return allow.filter(entry => !used.has(entry) && (!family || examined.has(testKey(entry))));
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

/**
 * A --family recording ran only the files that load that family's module, so
 * a base test from any other file was never recorded.
 */
function outsideHeadSelection(file, headManifest) {
  return Boolean(headManifest?.family) && !headManifest.files.includes(file);
}

/** A base test the head did not record. When its whole file left no trace, the file crashed or lost every call. */
function missingInHead(baseEntry, headFiles) {
  const calls = baseEntry.events.filter(isCall).length;
  if (calls > 0 && !headFiles.has(baseEntry.file)) {
    const detail = `${calls} device calls on the base; the head recorded nothing for this test file`;
    return { kind: 'lost-io', fatal: true, detail };
  }
  return { kind: 'missing-in-head', detail: 'the test did not run on the head' };
}

function emptyReport() {
  return {
    compared: 0, withCalls: 0, newInHead: 0, notRecorded: 0,
    baseEvents: 0, headEvents: 0, differences: [], renumbered: [], coverage: [], stale: [],
  };
}

/**
 * Compares two recordings. headManifest is the head's io-trace-manifest.json,
 * or undefined when the head was recorded without io-trace-record.mjs.
 */
export function diffTraces({ base, head, headManifest, family, families, allow }) {
  const recordedFamily = headManifest?.family;
  if (recordedFamily && recordedFamily !== family) {
    throw new Error(`the head was recorded with --family ${recordedFamily}; diff it with --family ${recordedFamily}`);
  }
  requireSameRecorder(base, head);
  const selected = entry => !family || familiesIn(entry).has(family);
  const headFiles = new Set([...head.values()].map(entry => entry.file));
  const report = emptyReport();
  /** Base tests compared with the head, or reported missing from it. */
  const examined = new Set();

  for (const [key, baseEntry] of base) {
    if (!selected(baseEntry)) continue;
    const { file, test } = baseEntry;
    const headEntry = head.get(key);
    if (!headEntry && outsideHeadSelection(file, headManifest)) {
      report.notRecorded++;
      continue;
    }
    examined.add(key);
    if (!headEntry) {
      report.differences.push({ file, test, ...missingInHead(baseEntry, headFiles) });
      continue;
    }
    report.compared++;
    report.baseEvents += baseEntry.events.length;
    report.headEvents += headEntry.events.length;
    if (baseEntry.events.some(isCall)) report.withCalls++;
    const differences = compareTest(baseEntry, headEntry);
    const moved = differences.length ? renumberedDevices(baseEntry, headEntry) : undefined;
    if (moved) report.renumbered.push({ file, test, moved });
    else for (const difference of differences) report.differences.push({ file, test, ...difference });
  }
  for (const [key, headEntry] of head) if (!base.has(key) && selected(headEntry)) report.newInHead++;

  const baseCalls = callsPerFamily(base);
  const headCalls = callsPerFamily(head);
  for (const name of family ? [family] : families) {
    const counts = { family: name, base: baseCalls.get(name) ?? 0, head: headCalls.get(name) ?? 0 };
    report.coverage.push(counts);
    if (!counts.base || !counts.head) {
      const detail = `recorded ${counts.base} device calls on the base and ${counts.head} on the head`;
      report.differences.push({ file: '(all)', test: `family ${name}`, kind: 'no-coverage', fatal: true, detail });
    }
  }
  for (const difference of report.differences) difference.allowedBy = allowedBy(allow, difference);
  report.stale = staleEntries(allow, report.differences, examined, family);
  return report;
}

/** A run passes when every difference is allowed and every allow entry was used. */
export function passes(report) {
  return report.differences.every(difference => difference.allowedBy) && report.stale.length === 0;
}

function statusOf(difference) {
  if (difference.allowedBy) return `ALLOWED (${difference.allowedBy.reason})`;
  return difference.fatal ? 'HARNESS FAILURE' : 'NOT ALLOWED';
}

/** The lines that print a difference or a stale entry; each line of its detail gets two spaces in front. */
function describeItem(heading, { file, test, detail }) {
  return ['', heading, `  ${file} :: ${test}`, `  ${detail.replaceAll('\n', '\n  ')}`];
}

/** The text main() prints: the counts, then every difference and every stale entry, none left out. */
export function formatReport(report, options) {
  const covered = report.coverage.filter(counts => counts.base && counts.head).length;
  const allowed = report.differences.filter(difference => difference.allowedBy).length;
  const failing = report.differences.length - allowed;
  const lines = [
    `io-trace-diff: base ${options.base}, head ${options.head}, family ${options.family ?? 'all'}`,
    `families: ${report.coverage.length} checked, ${covered} with device calls on both sides`,
    `tests compared: ${report.compared} (${report.withCalls} with device calls)`,
    `new on head only: ${report.newInHead}`,
  ];
  if (report.notRecorded) {
    lines.push(`skipped: ${report.notRecorded} base tests from files outside the head's --family selection`);
  }
  lines.push(
    `events compared: base ${report.baseEvents}, head ${report.headEvents}`,
    `renumbered: ${report.renumbered.length} tests with identical device streams under other numbers`,
  );
  for (const { file, test, moved } of report.renumbered) {
    lines.push(`  ${file} :: ${test}`, `    ${describeRenumbering(moved)}`);
  }
  lines.push(
    `differences: ${report.differences.length} (${allowed} allowed, ${failing} not allowed)`,
    `stale allow entries: ${report.stale.length}`,
  );
  for (const difference of report.differences) {
    lines.push(...describeItem(`[${difference.kind}] ${statusOf(difference)}`, difference));
  }
  for (const entry of report.stale) {
    lines.push(...describeItem(`[${entry.kind}] STALE: this allow entry matches no difference`, entry));
  }
  return lines.join('\n');
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const families = registeredFamilies(readFileSync(join(repoRoot, 'lib/protocols/registry.ts'), 'utf8'));
  if (options.family && !families.includes(options.family)) {
    usage(`unknown family ${options.family}; registered: ${families.join(', ')}`);
  }
  const report = diffTraces({
    base: readTrace(options.base),
    head: readTrace(options.head),
    headManifest: readManifest(options.head),
    family: options.family,
    families,
    allow: readAllowList(readFileSync(ALLOW_FILE, 'utf8')),
  });
  console.log(formatReport(report, options));
  process.exit(passes(report) ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
