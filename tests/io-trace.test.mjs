import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  compareTest,
  diffTraces,
  readAllowList,
  readManifest,
  registeredFamilies,
  registeredSessionModules,
  renumberedDevices,
  splitEvents,
  traceableFamilies,
  traceableSessionModules,
  passes
} from '../scripts/io-trace-diff.mjs';
import { selectTests, writeManifest } from '../scripts/io-trace-record.mjs';

const call = (m, extra = {}) => ({ k: 'call', f: 'incott', d: 0, m, ...extra });
const timer = (ms, d = 0) => ({ k: 'timer', d, ms, src: 'incott-session.ts' });
const create = { k: 'create', f: 'incott', d: 0 };
const entry = (events, test = 'reads', file = 'tests/hid-incott-session.test.mjs') => ({
  file,
  test,
  events
});
const traces = entries => new Map(entries.map(item => [`${item.file}\u0000${item.test}`, item]));

const BASE = [
  create,
  timer(25),
  call('open'),
  call('sendFeatureReport', { id: 9, x: '8f00' }),
  timer(30),
  timer(25),
  call('receiveFeatureReport', { id: 9 }),
  timer(80)
];

test('timers are grouped between device events and compared as a multiset', () => {
  const { device, gaps } = splitEvents(BASE);
  assert.equal(device.length, 4);
  assert.deepEqual(gaps, [[], [25], [], [25, 30], [80]]);
  const reordered = [
    create,
    timer(25),
    call('open'),
    call('sendFeatureReport', { id: 9, x: '8f00' }),
    timer(25),
    timer(30),
    call('receiveFeatureReport', { id: 9 }),
    timer(80)
  ];
  assert.deepEqual(compareTest(entry(BASE), entry(reordered)), []);
});

test('one changed byte, one changed delay and one moved delay are each reported', () => {
  const byte = BASE.map(event => (event.x === '8f00' ? { ...event, x: '8f01' } : event));
  assert.deepEqual(
    compareTest(entry(BASE), entry(byte)).map(difference => difference.kind),
    ['calls']
  );
  assert.match(compareTest(entry(BASE), entry(byte))[0].detail, /8f00[\s\S]*8f01/);

  const delay = BASE.map(event => (event.ms === 30 ? timer(31) : event));
  const [changed] = compareTest(entry(BASE), entry(delay));
  assert.equal(changed.kind, 'timers');
  assert.match(changed.detail, /device 0: timer ms after device event 2 .*base \[25,30\], head \[25,31\]/);

  const moved = [
    create,
    timer(25),
    call('open'),
    timer(30),
    call('sendFeatureReport', { id: 9, x: '8f00' }),
    timer(25),
    call('receiveFeatureReport', { id: 9 }),
    timer(80)
  ];
  assert.deepEqual(
    compareTest(entry(BASE), entry(moved)).map(difference => difference.kind),
    ['timers', 'timers']
  );
});

test('devices are compared one by one, so a different interleaving of two devices is not a difference', () => {
  const second = (m, extra = {}) => ({ k: 'call', f: 'incott', d: 1, m, ...extra });
  const run1 = [
    create,
    { ...create, d: 1 },
    call('open'),
    timer(25),
    second('open'),
    timer(25, 1),
    call('close'),
    second('close')
  ];
  const run2 = [
    create,
    { ...create, d: 1 },
    second('open'),
    timer(25, 1),
    call('open'),
    timer(25),
    second('close'),
    call('close')
  ];
  assert.deepEqual(compareTest(entry(run1), entry(run2)), []);
  const slower = run2.map(event => (event.k === 'timer' && event.d === 1 ? timer(26, 1) : event));
  const [difference] = compareTest(entry(run1), entry(slower));
  assert.match(difference.detail, /^device 1: timer ms after device event 1 /);
  const timerOutsideDevices = [...run1, { k: 'timer', ms: 5, src: 'hid-close.ts' }];
  assert.match(compareTest(entry(run1), entry(timerOutsideDevices))[0].detail, /^outside any device: /);
});

test('devices a test creates in another order pair up only when every device stream has an identical match', () => {
  const device = (d, byte) => [
    { ...create, d },
    call('open', { d }),
    timer(10, d),
    call('sendFeatureReport', { d, id: 0, x: byte })
  ];
  const run1 = [...device(0, '01'), ...device(1, '02')];
  const run2 = [...device(0, '02'), ...device(1, '01')];
  // compareTest reports the swap; renumberedDevices is what lets diffTraces accept it and print the pairing.
  assert.notDeepEqual(compareTest(entry(run1), entry(run2)), []);
  assert.deepEqual(renumberedDevices(entry(run1), entry(run2)), [
    { base: 0, head: 1 },
    { base: 1, head: 0 }
  ]);
  const changed = [...device(0, '02'), ...device(1, '03')];
  assert.equal(renumberedDevices(entry(run1), entry(changed)), undefined);
  const slower = run2.map(event => (event.k === 'timer' && event.d === 1 ? timer(11, 1) : event));
  assert.equal(renumberedDevices(entry(run1), entry(slower)), undefined);
  const timerOutsideDevices = [...run2, { k: 'timer', ms: 5, src: 'hid-close.ts' }];
  assert.equal(renumberedDevices(entry(run1), entry(timerOutsideDevices)), undefined);
});

test('a missing or extra device call is reported at its position', () => {
  const extra = [...BASE, call('close')];
  const [difference] = compareTest(entry(BASE), entry(extra));
  assert.equal(difference.kind, 'calls');
  assert.match(
    difference.detail,
    /device 0: device event 4 differs[\s\S]*base: \(nothing\)[\s\S]*head: incott device 0 close/
  );
});

test('a test that lost all of its device calls is a harness failure that no entry can allow', () => {
  const [lost] = compareTest(entry(BASE), entry([create, timer(25)]));
  assert.equal(lost.kind, 'lost-io');
  assert.equal(lost.fatal, true);
  const allow = [
    {
      file: 'tests/hid-incott-session.test.mjs',
      test: 'reads',
      kind: 'lost-io',
      detail: lost.detail,
      reason: 'test'
    }
  ];
  const report = diffTraces({
    base: traces([entry(BASE)]),
    head: traces([entry([create])]),
    families: ['incott'],
    allow
  });
  assert.equal(report.differences.find(difference => difference.kind === 'lost-io').allowedBy, undefined);
});

test('a registered family without device calls on either side fails the run', () => {
  const report = diffTraces({
    base: traces([entry(BASE)]),
    head: traces([entry(BASE)]),
    families: ['incott', 'razer'],
    allow: []
  });
  assert.deepEqual(report.coverage, [
    { family: 'incott', base: 3, head: 3 },
    { family: 'razer', base: 0, head: 0 }
  ]);
  const failure = report.differences.find(difference => difference.kind === 'no-coverage');
  assert.equal(failure.test, 'family razer');
  assert.equal(failure.fatal, true);
});

test('allow entries match by file, test, kind and detail; a test only on the head is counted, not compared', () => {
  const delay = BASE.map(event => (event.ms === 80 ? timer(81) : event));
  const base = traces([entry(BASE), entry(BASE, 'gone')]);
  const head = traces([entry(delay), entry(BASE, 'new')]);
  const gap =
    'device 0: timer ms after device event 3 (incott device 0 receiveFeatureReport report 9): base [80], head [81]';
  const wrongKind = [
    {
      file: 'tests/hid-incott-session.test.mjs',
      test: 'reads',
      kind: 'calls',
      detail: gap,
      reason: 'unrelated'
    }
  ];
  const report = diffTraces({ base, head, families: ['incott'], allow: wrongKind });
  assert.deepEqual(
    report.differences.map(difference => [difference.kind, difference.test, !!difference.allowedBy]),
    [
      ['timers', 'reads', false],
      ['missing-in-head', 'gone', false]
    ]
  );
  assert.equal(report.newInHead, 1);
  const allowed = diffTraces({
    base,
    head,
    families: ['incott'],
    allow: [
      {
        file: 'tests/hid-incott-session.test.mjs',
        test: 'reads',
        kind: 'timers',
        detail: gap,
        reason: 'Pwnage 10 ms wait becomes sleep(10)'
      },
      {
        file: 'tests/hid-incott-session.test.mjs',
        test: 'gone',
        kind: 'missing-in-head',
        detail: 'the test did not run on the head',
        reason: 'test removed on purpose'
      }
    ]
  });
  assert.ok(allowed.differences.every(difference => difference.allowedBy));
  assert.deepEqual(allowed.stale, []);
});

test('--family compares only the tests in which that family recorded an event', () => {
  const razer = [
    { k: 'create', f: 'razer', d: 0 },
    { k: 'call', f: 'razer', d: 0, m: 'open' }
  ];
  const changed = [
    { k: 'create', f: 'razer', d: 0 },
    { k: 'call', f: 'razer', d: 0, m: 'close' }
  ];
  const base = traces([entry(BASE), entry(razer, 'razer', 'tests/hid-razer.test.mjs')]);
  const head = traces([entry(BASE), entry(changed, 'razer', 'tests/hid-razer.test.mjs')]);
  assert.equal(
    diffTraces({ base, head, family: 'incott', families: ['incott', 'razer'], allow: [] }).differences.length,
    0
  );
  assert.equal(
    diffTraces({ base, head, family: 'razer', families: ['incott', 'razer'], allow: [] }).differences.length,
    1
  );
});

const INCOTT_FILE = 'tests/hid-incott-session.test.mjs';
const kindsAndTests = report => report.differences.map(difference => [difference.kind, difference.test]);

test('with --family, only a base test from a file outside the head selection is skipped', () => {
  const other = entry(
    BASE,
    'every model uses its registered driver factory',
    'tests/catalog-support.test.mjs'
  );
  const base = traces([entry(BASE), entry(BASE, 'gone'), other]);
  const head = traces([entry(BASE)]);
  const headManifest = { family: 'incott', files: [INCOTT_FILE] };
  const family = diffTraces({ base, head, headManifest, family: 'incott', families: ['incott'], allow: [] });
  assert.equal(family.notRecorded, 1);
  assert.deepEqual(kindsAndTests(family), [['missing-in-head', 'gone']]);

  // A head without a manifest skips nothing: the other file counts as lost.
  const unlisted = diffTraces({ base, head, family: 'incott', families: ['incott'], allow: [] });
  assert.equal(unlisted.notRecorded, 0);
  assert.deepEqual(kindsAndTests(unlisted), [
    ['missing-in-head', 'gone'],
    ['lost-io', 'every model uses its registered driver factory']
  ]);
});

test('a selected test file that left no trace on the head is a harness failure, not a skip', () => {
  // The reviewer's case: a --family head recording with two of its selected files missing.
  const macro = entry(BASE, 'macro writes are idempotent', 'tests/hid-incott-macro.test.mjs');
  const quiet = entry([create], 'creates without I/O', 'tests/hid-incott-macro.test.mjs');
  const base = traces([entry(BASE), macro, quiet]);
  const head = traces([entry(BASE)]);
  const headManifest = { family: 'incott', files: [INCOTT_FILE, 'tests/hid-incott-macro.test.mjs'] };
  const allow = [
    {
      file: 'tests/hid-incott-macro.test.mjs',
      test: 'macro writes are idempotent',
      kind: 'lost-io',
      detail: '3 device calls on the base; the head recorded nothing for this test file',
      reason: 'try to hide it'
    }
  ];
  const report = diffTraces({ base, head, headManifest, family: 'incott', families: ['incott'], allow });
  assert.equal(report.notRecorded, 0);
  assert.deepEqual(kindsAndTests(report), [
    ['lost-io', 'macro writes are idempotent'],
    ['missing-in-head', 'creates without I/O']
  ]);
  const [lost] = report.differences;
  assert.equal(lost.fatal, true);
  assert.equal(lost.allowedBy, undefined);
  assert.match(lost.detail, /3 device calls on the base; the head recorded nothing for this test file/);
});

test('a head recorded for one family cannot be compared as another family or as a full run', () => {
  const base = traces([entry(BASE)]);
  const headManifest = { family: 'incott', files: [INCOTT_FILE] };
  for (const family of ['razer', undefined]) {
    assert.throws(
      () => diffTraces({ base, head: base, headManifest, family, families: ['incott', 'razer'], allow: [] }),
      /recorded with --family incott; diff it with --family incott/
    );
  }
  const full = diffTraces({
    base,
    head: base,
    headManifest: { family: null, files: [] },
    families: ['incott'],
    allow: []
  });
  assert.deepEqual(full.differences, []);
});

test('the recorder writes a manifest the diff reads back; a trace without one has none', () => {
  const dir = mkdtempSync(join(tmpdir(), 'io-trace-manifest-'));
  try {
    assert.equal(readManifest(dir), undefined);
    writeManifest(join(dir, 'head'), 'incott', [INCOTT_FILE]);
    assert.deepEqual(readManifest(join(dir, 'head')), { family: 'incott', files: [INCOTT_FILE] });
    writeManifest(join(dir, 'full'), undefined, [INCOTT_FILE]);
    assert.equal(readManifest(join(dir, 'full')).family, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the allow list needs a known kind, a detail and a reason for every entry', () => {
  const complete = { file: 'a', test: 'b', kind: 'timers', detail: 'd', reason: 'r' };
  const source = item => JSON.stringify({ allow: [item] });
  assert.equal(readAllowList(source(complete)).length, 1);
  for (const key of ['file', 'test', 'kind', 'detail', 'reason']) {
    assert.throws(
      () => readAllowList(source({ ...complete, [key]: undefined })),
      /allow entry needs file, test, kind, detail, reason/,
      key
    );
    assert.throws(() => readAllowList(source({ ...complete, [key]: ' ' })), /allow entry needs/, key);
  }
  assert.throws(() => readAllowList(source({ ...complete, kind: 'lost-io' })), /unknown allow kind/);
  assert.throws(() => readAllowList('[]'), /"allow" array/);
});

test('registry coverage counts driver calls across formatter line breaks', () => {
  const imports = "import { createIncottSession } from './incott-session';\n";
  for (const whitespace of ['', ' ', '\n    ']) {
    assert.deepEqual(
      registeredSessionModules(`${imports}  driver(${whitespace}'incott', createIncottSession)`),
      ['incott-session']
    );
  }
  assert.throws(() => registeredSessionModules(imports), /0 drivers but 1 session imports/);
});

test('a family selects the tests that load its module; HID++ selects the ones that load lib/hid.ts or the registry', () => {
  const root = mkdtempSync(join(tmpdir(), 'io-trace-select-'));
  try {
    mkdirSync(join(root, 'lib/protocols'), { recursive: true });
    mkdirSync(join(root, 'tests'));
    writeFileSync(
      join(root, 'lib/protocols/registry.ts'),
      readFileSync(new URL('../lib/protocols/registry.ts', import.meta.url))
    );
    const load = path => `await vite.ssrLoadModule('${path}');\n`;
    writeFileSync(join(root, 'tests/a-hid.test.mjs'), load('/lib/hid.ts'));
    writeFileSync(join(root, 'tests/b-registry.test.mjs'), load('/lib/protocols/registry.ts'));
    writeFileSync(join(root, 'tests/c-incott.test.mjs'), load('/lib/protocols/incott-session.ts'));
    writeFileSync(join(root, 'tests/d-codec.test.mjs'), load('/lib/protocols/hidpp-codec.ts'));
    writeFileSync(join(root, 'tests/e-hidpp.test.mjs'), load('/lib/protocols/hidpp-session.ts'));
    assert.deepEqual(selectTests(root, 'hidpp'), [
      'tests/a-hid.test.mjs',
      'tests/b-registry.test.mjs',
      'tests/e-hidpp.test.mjs'
    ]);
    assert.deepEqual(selectTests(root, 'incott'), ['tests/c-incott.test.mjs']);
    assert.deepEqual(selectTests(root), [
      'tests/a-hid.test.mjs',
      'tests/b-registry.test.mjs',
      'tests/c-incott.test.mjs',
      'tests/e-hidpp.test.mjs'
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('keyboard trace coverage extends the mouse registry without changing its contract', () => {
  const registry = readFileSync(new URL('../lib/protocols/registry.ts', import.meta.url), 'utf8');
  const mouseModules = registeredSessionModules(registry);
  const mouseFamilies = registeredFamilies(registry);
  assert.equal(mouseModules.includes('via-session'), false);
  assert.equal(mouseFamilies.includes('via'), false);
  assert.deepEqual(traceableSessionModules(registry), [...mouseModules, 'via-session']);
  assert.deepEqual(traceableFamilies(registry), [...mouseFamilies, 'via']);

  // An explicit keyboard list must not bypass the registry's driver/import parity check.
  assert.throws(
    () => traceableSessionModules("import { createIncottSession } from './incott-session';"),
    /0 drivers but 1 session imports/
  );
});

test('VIA and Vial select one shared module and the default union deduplicates test files', () => {
  const root = mkdtempSync(join(tmpdir(), 'io-trace-keyboard-select-'));
  try {
    mkdirSync(join(root, 'lib/protocols'), { recursive: true });
    mkdirSync(join(root, 'tests'));
    writeFileSync(
      join(root, 'lib/protocols/registry.ts'),
      "import { createIncottSession } from './incott-session';\n  driver('incott', createIncottSession)"
    );
    const load = path => `await vite.ssrLoadModule('${path}');\n`;
    // Keep the synthetic fixture path out of this file's own recording selection.
    const keyboardPath = '/lib/protocols/' + 'via-session.ts';
    writeFileSync(join(root, 'tests/a-mouse.test.mjs'), load('/lib/protocols/incott-session.ts'));
    writeFileSync(join(root, 'tests/b-via.test.mjs'), load(keyboardPath));
    writeFileSync(join(root, 'tests/c-vial.test.mjs'), load(keyboardPath));
    writeFileSync(
      join(root, 'tests/d-both.test.mjs'),
      load('/lib/protocols/incott-session.ts') + load(keyboardPath)
    );
    writeFileSync(join(root, 'tests/e-codec.test.mjs'), load('/lib/protocols/vial-codec.ts'));
    const keyboard = ['tests/b-via.test.mjs', 'tests/c-vial.test.mjs', 'tests/d-both.test.mjs'];
    assert.deepEqual(selectTests(root, 'via'), keyboard);
    assert.deepEqual(selectTests(root, 'incott'), ['tests/a-mouse.test.mjs', 'tests/d-both.test.mjs']);
    assert.deepEqual(selectTests(root), ['tests/a-mouse.test.mjs', ...keyboard]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

const VIA_FILE = 'tests/hid-via.test.mjs';
const VIAL_FILE = 'tests/hid-vial.test.mjs';
const keyboardEntry = (events, file = VIA_FILE) =>
  entry(
    events.map(event => (event.k === 'timer' ? { ...event, src: 'via-session.ts' } : { ...event, f: 'via' })),
    'reads keyboard',
    file
  );

test('default coverage requires keyboard calls while registered mouse coverage stays unchanged', () => {
  const mouse = traces([entry(BASE)]);
  assert.equal(passes(diffTraces({ base: mouse, head: mouse, families: ['incott'], allow: [] })), true);
  const report = diffTraces({ base: mouse, head: mouse, families: ['incott', 'via'], allow: [] });
  assert.deepEqual(report.coverage, [
    { family: 'incott', base: 3, head: 3 },
    { family: 'via', base: 0, head: 0 }
  ]);
  assert.deepEqual(kindsAndTests(report), [['no-coverage', 'family via']]);
  assert.equal(report.differences[0].fatal, true);
  assert.equal(passes(report), false);
});

test('keyboard selection cannot hide a missing fixture file or a test that lost its I/O', () => {
  const base = traces([keyboardEntry(BASE), keyboardEntry(BASE, VIAL_FILE)]);
  const headManifest = { family: 'via', files: [VIA_FILE, VIAL_FILE] };
  for (const head of [
    traces([keyboardEntry(BASE)]),
    traces([keyboardEntry(BASE), keyboardEntry([create], VIAL_FILE)])
  ]) {
    const report = diffTraces({ base, head, headManifest, family: 'via', families: ['via'], allow: [] });
    assert.equal(report.notRecorded, 0);
    assert.deepEqual(kindsAndTests(report), [['lost-io', 'reads keyboard']]);
    assert.equal(report.differences[0].file, VIAL_FILE);
    assert.equal(report.differences[0].fatal, true);
    assert.equal(passes(report), false);
  }
  const empty = traces([keyboardEntry([])]);
  const report = diffTraces({ base: empty, head: empty, family: 'via', families: ['via'], allow: [] });
  assert.deepEqual(kindsAndTests(report), [['no-coverage', 'family via']]);
  assert.equal(passes(report), false);
});

test('the recorder selects the real VIA/Vial fixtures and both CLIs reject unknown families', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  assert.deepEqual(selectTests(root, 'via'), [VIA_FILE, VIAL_FILE]);
  for (const family of ['vial', 'unknown']) {
    for (const [script, args] of [
      ['io-trace-record.mjs', ['--list']],
      ['io-trace-diff.mjs', ['/nonexistent/base', '/nonexistent/head']]
    ]) {
      const run = spawnSync(process.execPath, [join(root, 'scripts', script), ...args, '--family', family], {
        encoding: 'utf8'
      });
      assert.equal(run.status, 2);
      assert.match(run.stderr, new RegExp(`unknown family ${family}; traceable: .*via`));
    }
  }
});
