// scripts/io-trace-diff.mjs: an allow entry names one difference exactly, by
// test, kind and the detail the report prints, and a run fails when an entry
// allows nothing. The report prints every difference, so each detail can be
// copied from it. A calls detail ends with a digest of the device's whole
// stream, so a calls entry does not allow a second change on that device.
//
// The case every entry in scripts/io-trace-allow.json covers today: a test
// calls disconnect() after the session already ended (mid-write, or in
// connect() for AULA), and the head
// schedules one extra close deadline after the close. An entry for that gap
// must not also excuse another timer change in the same test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { diffTraces, passes } from '../scripts/io-trace-diff.mjs';

const FILE = 'tests/hid-steelseries-table.test.mjs';
const TEST = 'Rival 3 table cancel does not publish success or repeat a setting write';

const create = { k: 'create', f: 'steelseries', d: 0, hid: '1038:1824' };
const call = (m, extra = {}) => ({ k: 'call', f: 'steelseries', d: 0, m, ...extra });
const timer = (ms, src = 'steelseries-session.ts') => ({ k: 'timer', d: 0, ms, src });
const traces = (events, test = TEST) => new Map([[`${FILE}\u0000${test}`, { file: FILE, test, events }]]);

/** Open, one SET with a vendor wait, then close. */
const BASE = [create, timer(100, 'session.ts'), call('open'), call('sendReport', { id: 0, x: '0e02' }), timer(10), call('close')];
const EXTRA_CLOSE_DEADLINE = [...BASE, timer(100, 'hid-close.ts')];
const CLOSE_GAP = 'device 0: timer ms after device event 3 (steelseries device 0 close): base [], head [100]';

const entry = (detail, test = TEST) => ({ file: FILE, test, kind: 'timers', detail, reason: 'one extra close deadline' });

function diff(base, head, allow, family) {
  return diffTraces({ base: traces(base), head: traces(head), family, families: ['steelseries'], allow });
}

test('a second timer change in the same test is not allowed by that entry', () => {
  const slower = EXTRA_CLOSE_DEADLINE.map(event => event.ms === 10 ? timer(11) : event);
  const report = diff(BASE, slower, [entry(CLOSE_GAP)]);
  assert.deepEqual(report.differences.map(difference => [difference.detail, Boolean(difference.allowedBy)]), [
    ['device 0: timer ms after device event 2 (steelseries device 0 sendReport report 0 0e02): base [10], head [11]', false],
    [CLOSE_GAP, true],
  ]);
  assert.equal(passes(report), false);
});

/** Open, five SETs each followed by a vendor wait of `ms`, then close. */
const fiveWrites = ms => [
  create, call('open'),
  ...[0, 1, 2, 3, 4].flatMap(i => [call('sendReport', { id: 0, x: `0${i}` }), timer(ms)]),
  call('close'),
];

test('a calls entry does not allow another byte or delay change on the same device', () => {
  const setByte = (events, from, to) => events.map(event => event.x === from ? { ...event, x: to } : event);
  const setDelay = (events, from, to) => events.map(event => event.ms === from ? { ...event, ms: to } : event);
  // The first write (device event 2) changes, and an entry allows that difference.
  const base = fiveWrites(10);
  const head = setByte(base, '00', '10');
  const [allowed] = diff(base, head, []).differences;
  const allow = [{ ...entry(allowed.detail), kind: 'calls' }];
  assert.equal(passes(diff(base, head, allow)), true);

  const secondChange = {
    'a later byte': setByte(head, '03', '13'),
    'a later delay': setDelay(head, 10, 5),
    'a delay before the first difference': [create, timer(100, 'session.ts'), ...head.slice(1)],
  };
  for (const [name, changed] of Object.entries(secondChange)) {
    const report = diff(base, changed, allow);
    assert.equal(report.differences.length, 1, name);
    assert.equal(report.differences[0].kind, 'calls', name);
    assert.equal(report.differences[0].allowedBy, undefined, name);
    assert.deepEqual(report.stale, allow, name);
    assert.equal(passes(report), false, name);
  }
});
