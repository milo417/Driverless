// scripts/io-trace-diff.mjs: a test whose devices come back under other
// numbers passes only when every device stream is identical.
//
// The recorder numbers devices in the order the test creates their first
// session. hid-compx's classic performance test runs a lamzu loop and a
// wlmouse loop at once, so on some runs its devices 13 and 14 swap numbers
// with the same streams. These cases pin that such a run passes, and that any
// changed byte, call or timer still fails, whatever the numbering. So does a
// stream that moved to a device with other vendor and product ids.
import assert from 'node:assert/strict';
import test from 'node:test';
import { diffTraces, renumberedDevices } from '../scripts/io-trace-diff.mjs';

const FILE = 'tests/hid-compx.test.mjs';
const TEST = 'classic performance mode applies every pair in official order';

const create = d => ({ k: 'create', f: 'compx', d });
const send = (d, x) => ({ k: 'call', f: 'compx', d, m: 'sendFeatureReport', id: 0, x });
const receive = d => ({ k: 'call', f: 'compx', d, m: 'receiveFeatureReport', id: 0 });
const timer = (d, ms) => ({ k: 'timer', d, ms, src: 'compx-session.ts' });
const entry = events => ({ file: FILE, test: TEST, events });
const traces = events => new Map([[`${FILE}\u0000${TEST}`, entry(events)]]);

/** One device's session: a SET frame, a vendor wait and the reply. */
const session = (d, frame, ms = 15) => [create(d), send(d, frame), timer(d, ms), receive(d)];

const LAMZU = '00000202010b01010000';
const WLMOUSE = '00000202010b01010100';
const BASE = [...session(0, LAMZU), ...session(1, WLMOUSE)];
const SWAPPED = [...session(0, WLMOUSE), ...session(1, LAMZU)];

// The receivers that test drives: LAMZU Maya X and WLMOUSE BEAST MIAO.
const LAMZU_IDS = '373e:001e';
const WLMOUSE_IDS = '36a7:a866';
/** The same session, from a recorder that writes the device's vendorId:productId into its create event. */
const sessionOf = (hid, d, frame) => session(d, frame).map(event => event.k === 'create' ? { ...event, hid } : event);
const BASE_WITH_IDS = [...sessionOf(LAMZU_IDS, 0, LAMZU), ...sessionOf(WLMOUSE_IDS, 1, WLMOUSE)];

function diff(base, head) {
  return diffTraces({ base: traces(base), head: traces(head), families: ['compx'], allow: [] });
}

test('devices that swap numbers with identical streams pass, and the pairing is reported', () => {
  const report = diff(BASE, SWAPPED);
  assert.deepEqual(report.differences, []);
  assert.deepEqual(report.renumbered, [
    { file: FILE, test: TEST, moved: [{ base: 0, head: 1 }, { base: 1, head: 0 }] },
  ]);
});

test('a run with the same numbers is not reported as renumbered', () => {
  const report = diff(BASE, BASE);
  assert.deepEqual(report.differences, []);
  assert.deepEqual(report.renumbered, []);
});

test('a changed byte fails even when the numbers also swapped', () => {
  // The reviewer's probe: one flipped byte in a Hyper-enable SET frame.
  const flipped = [...session(0, WLMOUSE), ...session(1, '00000202010b01010001')];
  const report = diff(BASE, flipped);
  assert.deepEqual(report.renumbered, []);
  assert.deepEqual(report.differences.map(difference => difference.kind), ['calls', 'calls']);
});

test('a changed timer fails even when the numbers also swapped', () => {
  const slower = [...session(0, WLMOUSE), ...session(1, LAMZU, 16)];
  assert.equal(renumberedDevices(entry(BASE), entry(slower)), undefined);
  assert.deepEqual(diff(BASE, slower).differences.map(difference => difference.kind), ['calls', 'calls']);
});

test('an extra or missing device call fails even when the numbers also swapped', () => {
  const extra = [...session(0, WLMOUSE), ...session(1, LAMZU), receive(1)];
  assert.equal(renumberedDevices(entry(BASE), entry(extra)), undefined);
  const missing = [...session(0, WLMOUSE), create(1), send(1, LAMZU), timer(1, 15)];
  assert.equal(renumberedDevices(entry(BASE), entry(missing)), undefined);
});

test('an extra device on the head fails', () => {
  const third = [...SWAPPED, ...session(2, LAMZU)];
  assert.equal(renumberedDevices(entry(BASE), entry(third)), undefined);
  assert.equal(diff(BASE, third).differences.length, 3);
});

test('a timer outside any device must match as recorded', () => {
  const closeDeadline = { k: 'timer', ms: 100, src: 'hid-close.ts' };
  assert.equal(renumberedDevices(entry(BASE), entry([...SWAPPED, closeDeadline])), undefined);
  const report = diff(BASE, [...SWAPPED, closeDeadline]);
  assert.match(report.differences.at(-1).detail, /^outside any device: timer ms/);
});

test('devices with identical streams keep their numbers', () => {
  const twins = [...session(0, LAMZU), ...session(1, WLMOUSE), ...session(2, LAMZU)];
  const moved = [...session(0, LAMZU), ...session(1, LAMZU), ...session(2, WLMOUSE)];
  assert.deepEqual(renumberedDevices(entry(twins), entry(moved)), [{ base: 1, head: 2 }, { base: 2, head: 1 }]);
});

test('devices whose ids moved with their streams to other numbers still pass', () => {
  const swapped = [...sessionOf(WLMOUSE_IDS, 0, WLMOUSE), ...sessionOf(LAMZU_IDS, 1, LAMZU)];
  const report = diff(BASE_WITH_IDS, swapped);
  assert.deepEqual(report.differences, []);
  assert.deepEqual(report.renumbered[0].moved, [{ base: 0, head: 1 }, { base: 1, head: 0 }]);
});

test('two devices that swap streams fail, although every stream still has a match', () => {
  // The LAMZU mouse now gets the WLMOUSE frame and the reverse. Without ids,
  // base device 0 would pair with head device 1 and the run would pass.
  const crossed = [...sessionOf(LAMZU_IDS, 0, WLMOUSE), ...sessionOf(WLMOUSE_IDS, 1, LAMZU)];
  assert.equal(renumberedDevices(entry(BASE_WITH_IDS), entry(crossed)), undefined);
  const report = diff(BASE_WITH_IDS, crossed);
  assert.deepEqual(report.renumbered, []);
  assert.deepEqual(report.differences.map(difference => difference.kind), ['calls', 'calls']);
  assert.match(report.differences[0].detail, /device event 1 differs/);
});

test('a device created with other ids fails even when its bytes are the same', () => {
  const other = [...sessionOf('373e:001f', 0, LAMZU), ...sessionOf(WLMOUSE_IDS, 1, WLMOUSE)];
  const [difference] = diff(BASE_WITH_IDS, other).differences;
  assert.equal(difference.kind, 'calls');
  assert.match(difference.detail, /base: create compx device 0 \(373e:001e\)\n {2}head: create compx device 0 \(373e:001f\)/);
});

test('a base recorded without ids is refused against a head with them, and the reverse', () => {
  assert.throws(() => diff(BASE, BASE_WITH_IDS), /the base trace has no device ids in its create events; record it again/);
  assert.throws(() => diff(BASE_WITH_IDS, BASE), /the head trace has no device ids/);
});
