import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compareTest, diffTraces, readAllowList, registeredFamilies, splitEvents } from '../scripts/io-trace-diff.mjs';
import { familyOfFile, injectTraceCalls } from './helpers/io-trace-transform.mjs';

const call = (m, extra = {}) => ({ k: 'call', f: 'incott', d: 0, m, ...extra });
const timer = (ms, d = 0) => ({ k: 'timer', d, ms, src: 'incott-session.ts' });
const create = { k: 'create', f: 'incott', d: 0 };
const entry = (events, test = 'reads', file = 'tests/hid-incott-session.test.mjs') => ({ file, test, events });
const traces = entries => new Map(entries.map(item => [`${item.file}\u0000${item.test}`, item]));

const BASE = [create, timer(25), call('open'), call('sendFeatureReport', { id: 9, x: '8f00' }), timer(30), timer(25), call('receiveFeatureReport', { id: 9 }), timer(80)];

test('timers are grouped between device events and compared as a multiset', () => {
  const { device, gaps } = splitEvents(BASE);
  assert.equal(device.length, 4);
  assert.deepEqual(gaps, [[], [25], [], [25, 30], [80]]);
  const reordered = [create, timer(25), call('open'), call('sendFeatureReport', { id: 9, x: '8f00' }), timer(25), timer(30), call('receiveFeatureReport', { id: 9 }), timer(80)];
  assert.deepEqual(compareTest(entry(BASE), entry(reordered)), []);
});

test('one changed byte, one changed delay and one moved delay are each reported', () => {
  const byte = BASE.map(event => event.x === '8f00' ? { ...event, x: '8f01' } : event);
  assert.deepEqual(compareTest(entry(BASE), entry(byte)).map(difference => difference.kind), ['calls']);
  assert.match(compareTest(entry(BASE), entry(byte))[0].detail, /8f00[\s\S]*8f01/);

  const delay = BASE.map(event => event.ms === 30 ? timer(31) : event);
  const [changed] = compareTest(entry(BASE), entry(delay));
  assert.equal(changed.kind, 'timers');
  assert.match(changed.detail, /device 0: timer ms after device event 2 .*base \[25,30\], head \[25,31\]/);

  const moved = [create, timer(25), call('open'), timer(30), call('sendFeatureReport', { id: 9, x: '8f00' }), timer(25), call('receiveFeatureReport', { id: 9 }), timer(80)];
  assert.deepEqual(compareTest(entry(BASE), entry(moved)).map(difference => difference.kind), ['timers', 'timers']);
});

test('devices are compared one by one, so a different interleaving of two devices is not a difference', () => {
  const second = (m, extra = {}) => ({ k: 'call', f: 'incott', d: 1, m, ...extra });
  const run1 = [create, { ...create, d: 1 }, call('open'), timer(25), second('open'), timer(25, 1), call('close'), second('close')];
  const run2 = [create, { ...create, d: 1 }, second('open'), timer(25, 1), call('open'), timer(25), second('close'), call('close')];
  assert.deepEqual(compareTest(entry(run1), entry(run2)), []);
  const slower = run2.map(event => event.k === 'timer' && event.d === 1 ? timer(26, 1) : event);
  const [difference] = compareTest(entry(run1), entry(slower));
  assert.match(difference.detail, /^device 1: timer ms after device event 1 /);
  const timerOutsideDevices = [...run1, { k: 'timer', ms: 5, src: 'hid-close.ts' }];
  assert.match(compareTest(entry(run1), entry(timerOutsideDevices))[0].detail, /^outside any device: /);
});

test('a missing or extra device call is reported at its position', () => {
  const extra = [...BASE, call('close')];
  const [difference] = compareTest(entry(BASE), entry(extra));
  assert.equal(difference.kind, 'calls');
  assert.match(difference.detail, /device 0: device event 4 differs[\s\S]*base: \(nothing\)[\s\S]*head: incott device 0 close/);
});

test('a test that lost all of its device calls is a harness failure that no entry can allow', () => {
  const [lost] = compareTest(entry(BASE), entry([create, timer(25)]));
  assert.equal(lost.kind, 'lost-io');
  assert.equal(lost.fatal, true);
  const allow = [{ file: 'tests/hid-incott-session.test.mjs', test: 'reads', reason: 'test' }];
  const report = diffTraces({ base: traces([entry(BASE)]), head: traces([entry([create])]), families: ['incott'], allow });
  assert.equal(report.differences.find(difference => difference.kind === 'lost-io').allowedBy, undefined);
});

test('a registered family without device calls on either side fails the run', () => {
  const report = diffTraces({ base: traces([entry(BASE)]), head: traces([entry(BASE)]), families: ['incott', 'razer'], allow: [] });
  assert.deepEqual(report.coverage, [{ family: 'incott', base: 3, head: 3 }, { family: 'razer', base: 0, head: 0 }]);
  const failure = report.differences.find(difference => difference.kind === 'no-coverage');
  assert.equal(failure.test, 'family razer');
  assert.equal(failure.fatal, true);
});

test('allow entries match by file, test and optional kind; a test only on the head is counted, not compared', () => {
  const delay = BASE.map(event => event.ms === 80 ? timer(81) : event);
  const base = traces([entry(BASE), entry(BASE, 'gone')]);
  const head = traces([entry(delay), entry(BASE, 'new')]);
  const wrongKind = [{ file: 'tests/hid-incott-session.test.mjs', test: 'reads', kind: 'calls', reason: 'unrelated' }];
  const report = diffTraces({ base, head, families: ['incott'], allow: wrongKind });
  assert.deepEqual(report.differences.map(difference => [difference.kind, difference.test, !!difference.allowedBy]), [['timers', 'reads', false], ['missing-in-head', 'gone', false]]);
  assert.equal(report.newInHead, 1);
  const allowed = diffTraces({ base, head, families: ['incott'], allow: [
    { file: 'tests/hid-incott-session.test.mjs', test: 'reads', kind: 'timers', reason: 'Pwnage 10 ms wait becomes sleep(10)' },
    { file: 'tests/hid-incott-session.test.mjs', test: 'gone', reason: 'test removed on purpose' },
  ] });
  assert.ok(allowed.differences.every(difference => difference.allowedBy));
});

test('--family compares only the tests in which that family recorded an event', () => {
  const razer = [{ k: 'create', f: 'razer', d: 0 }, { k: 'call', f: 'razer', d: 0, m: 'open' }];
  const changed = [{ k: 'create', f: 'razer', d: 0 }, { k: 'call', f: 'razer', d: 0, m: 'close' }];
  const base = traces([entry(BASE), entry(razer, 'razer', 'tests/hid-razer.test.mjs')]);
  const head = traces([entry(BASE), entry(changed, 'razer', 'tests/hid-razer.test.mjs')]);
  assert.equal(diffTraces({ base, head, family: 'incott', families: ['incott', 'razer'], allow: [] }).differences.length, 0);
  assert.equal(diffTraces({ base, head, family: 'razer', families: ['incott', 'razer'], allow: [] }).differences.length, 1);
});

test('with --family, a base test from a file the head did not record is skipped; a test gone from a recorded file is missing', () => {
  const other = entry(BASE, 'every model uses its registered driver factory', 'tests/catalog-support.test.mjs');
  const base = traces([entry(BASE), entry(BASE, 'gone'), other]);
  const head = traces([entry(BASE)]);
  const family = diffTraces({ base, head, family: 'incott', families: ['incott'], allow: [] });
  assert.equal(family.notRecorded, 1);
  assert.deepEqual(family.differences.map(difference => [difference.kind, difference.test]), [['missing-in-head', 'gone']]);
  const full = diffTraces({ base, head, families: ['incott'], allow: [] });
  assert.equal(full.notRecorded, 0);
  assert.deepEqual(full.differences.map(difference => difference.test), ['gone', 'every model uses its registered driver factory']);
});

test('the allow list needs a reason for every entry and a known kind', () => {
  assert.ok(Array.isArray(readAllowList(readFileSync(new URL('../scripts/io-trace-allow.json', import.meta.url), 'utf8'))));
  assert.throws(() => readAllowList('{"allow":[{"file":"a","test":"b"}]}'), /reason/);
  assert.throws(() => readAllowList('{"allow":[{"file":"a","test":"b","reason":" "}]}'), /reason/);
  assert.throws(() => readAllowList('{"allow":[{"file":"a","test":"b","reason":"r","kind":"lost-io"}]}'), /unknown allow kind/);
  assert.throws(() => readAllowList('[]'), /"allow" array/);
});

test('the registered families come from the registry, and a registry the parser misreads is refused', () => {
  const registry = readFileSync(new URL('../lib/protocols/registry.ts', import.meta.url), 'utf8');
  const families = registeredFamilies(registry);
  assert.equal(families.length, 31);
  for (const family of ['hidpp', 'incott', 'pulsar-vmouse', 'steelseries-aerox', 'nape', 'keychron']) assert.ok(families.includes(family), family);
  assert.throws(() => registeredFamilies(`${registry}\n  driver('extra', [], matchExtra, createExtra),`), /32 drivers but 31 session imports/);
});

test('the transform calls __ioTrace first in every create*Session and names the family by its file', () => {
  const source = [
    "export function createIncottSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession{",
    '  return new Session(device,options);',
    '}',
    'export function createOther(port:Port){return port;}',
  ].join('\n');
  const traced = injectTraceCalls(source, '/repo/lib/protocols/incott-session.ts');
  assert.equal(traced.split('\n')[0], 'export function createIncottSession(device:HidDevice,options:MouseSessionOptions={}):MouseSession{globalThis.__ioTrace?.(device,"incott");');
  assert.equal(traced.split('\n').length, 4);
  assert.equal(injectTraceCalls('export function matchX(device:HidDevice){}', '/repo/lib/protocols/x-session.ts'), null);
  assert.equal(familyOfFile('/repo/lib/protocols/runtime.ts'), 'hidpp');
  assert.equal(familyOfFile('/repo/lib/protocols/steelseries-aerox-session.ts'), 'steelseries-aerox');
  assert.throws(() => injectTraceCalls('export function createXSession(device:HidDevice):{a:1}{}', '/repo/lib/protocols/x-session.ts'), /cannot find the body/);
});

test('every registered session module has a create function the transform can instrument', () => {
  const registry = readFileSync(new URL('../lib/protocols/registry.ts', import.meta.url), 'utf8');
  for (const [, module] of registry.matchAll(/import\s*\{[^}]*\bcreate\w*Session\b[^}]*\}\s*from\s*'\.\/([\w-]+)'/g)) {
    const file = `/repo/lib/protocols/${module}.ts`;
    const traced = injectTraceCalls(readFileSync(new URL(`../lib/protocols/${module}.ts`, import.meta.url), 'utf8'), file);
    assert.ok(traced?.includes(`globalThis.__ioTrace?.(device,${JSON.stringify(familyOfFile(file))});`), module);
  }
});
