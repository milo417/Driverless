// scripts/io-trace-diff.mjs: an allow entry names one difference exactly, by
// test, kind and the detail line the report prints, and a run fails when an
// entry allows nothing.
//
// The case every entry in scripts/io-trace-allow.json covers today: a test
// calls disconnect() after the session already ended mid-write, and the head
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

test('an entry allows the gap it names', () => {
  const allow = [entry(CLOSE_GAP)];
  const report = diff(BASE, EXTRA_CLOSE_DEADLINE, allow);
  assert.deepEqual(report.differences.map(difference => [difference.detail, difference.allowedBy]), [[CLOSE_GAP, allow[0]]]);
  assert.deepEqual(report.stale, []);
  assert.equal(passes(report), true);
});

test('a second timer change in the same test is not allowed by that entry', () => {
  const slower = EXTRA_CLOSE_DEADLINE.map(event => event.ms === 10 ? timer(11) : event);
  const report = diff(BASE, slower, [entry(CLOSE_GAP)]);
  assert.deepEqual(report.differences.map(difference => [difference.detail, Boolean(difference.allowedBy)]), [
    ['device 0: timer ms after device event 2 (steelseries device 0 sendReport report 0 0e02): base [10], head [11]', false],
    [CLOSE_GAP, true],
  ]);
  assert.equal(passes(report), false);
});

test('an entry that allows nothing is reported as stale and fails the run', () => {
  const allow = [entry(CLOSE_GAP)];
  const report = diff(BASE, BASE, allow);
  assert.deepEqual(report.differences, []);
  assert.deepEqual(report.stale, allow);
  assert.equal(passes(report), false);

  // Same gap, other ms: the entry no longer names the difference, so both are reported.
  const longer = [...BASE, timer(150, 'hid-close.ts')];
  const changed = diff(BASE, longer, allow);
  assert.equal(changed.differences[0].allowedBy, undefined);
  assert.deepEqual(changed.stale, allow);
});

test('with --family, only entries for the compared tests can be stale', () => {
  const otherFamily = entry(CLOSE_GAP, 'a Razer test this run did not compare');
  const report = diff(BASE, BASE, [entry(CLOSE_GAP), otherFamily], 'steelseries');
  assert.deepEqual(report.stale.map(stale => stale.test), [TEST]);
  // A full run compares every test, so an entry for a test it never saw is stale too.
  assert.deepEqual(diff(BASE, BASE, [otherFamily]).stale, [otherFamily]);
});
