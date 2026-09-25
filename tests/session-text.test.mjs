import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { classify, errorMessages, labelOf, slotOf, textOverrides } from '../scripts/session-text.mjs';

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { sessionText } = await vite.ssrLoadModule('/lib/protocols/core/session.ts');

test('infrastructure messages from the pilot families land in their slots', () => {
  const expected = [
    ['Explicit confirmation is required for Pulsar experimental reads.', 'consentRead'],
    ['Explicit confirmation is required for SteelSeries writes.', 'consentWrite'],
    ['Every Pulsar write requires explicit confirmation.', 'consentWrite'],
    ['Pulsar HID identity or descriptor changed.', 'identityChanged'],
    ['SteelSeries ownership changed.', 'ownershipChanged'],
    ['Incott device is already open.', 'busy'],
    ['Connect the Pulsar device first.', 'notConnected'],
    ['Pulsar open timed out.', 'openTimeout'],
    ['Incott transport timed out. Reconnect to inspect the result.', 'timeout'],
    ['Concurrent Pulsar command blocked.', 'concurrent'],
    ['Unexpected SteelSeries input report.', 'unexpectedInput'],
    ['Incott session disconnected.', 'closed'],
    ['Incott device disconnected.', 'disconnected'],
    ['Pulsar session cancelled. Reconnect to retry.', 'cancelled'],
  ];
  for (const [message, slot] of expected) assert.equal(slotOf(message), slot, message);
});

test('family messages stay out of the slots', () => {
  for (const message of [
    'Invalid Incott timeout.', 'Incott session is already connected.', 'Pulsar mouse stayed busy. Reconnect to retry.',
    'Refresh Incott settings before editing.', 'SteelSeries live readback mismatch.', 'Unsupported Incott configuration interface.',
  ]) assert.equal(slotOf(message), undefined, message);
});

test('error messages carry their line, and dynamic and fallback messages are marked', () => {
  const source = [
    "throw new Error('Incott device is already open.');",
    'throw new Error(`Pulsar is read-only: ${issues}`);',
    "reject(this.failure??new Error('Incott session cancelled.'));",
    "throw new Error(\"double quoted\");",
  ].join('\n');
  assert.deepEqual(errorMessages(source), [
    { line: 1, message: 'Incott device is already open.', dynamic: false, fallback: false },
    { line: 2, message: 'Pulsar is read-only: ${issues}', dynamic: true, fallback: false },
    { line: 3, message: 'Incott session cancelled.', dynamic: false, fallback: true },
    { line: 4, message: 'double quoted', dynamic: false, fallback: false },
  ]);
});

test('a fallback loses to the primary message; two primary messages are a conflict', () => {
  const settled = classify([
    { line: 1, message: 'SteelSeries session cancelled.', dynamic: false, fallback: false },
    { line: 2, message: 'SteelSeries cancelled.', dynamic: false, fallback: true },
  ]);
  assert.deepEqual(settled.slots, { cancelled: 'SteelSeries session cancelled.' });
  assert.deepEqual(settled.conflicts, {});
  const split = classify([
    { line: 1, message: 'Nape open timed out.', dynamic: false, fallback: false },
    { line: 2, message: 'Nape write timed out.', dynamic: false, fallback: false },
    { line: 3, message: 'Nape communication timed out.', dynamic: false, fallback: false },
  ]);
  assert.deepEqual(split.slots, { openTimeout: 'Nape open timed out.' });
  assert.deepEqual(split.conflicts, { timeout: ['Nape write timed out.', 'Nape communication timed out.'] });
});

test('the label comes from createHidCloser', () => {
  assert.equal(labelOf("createHidCloser({device:this.device,timeoutMs:this.timeout,label:'Pulsar cMouse'});"), 'Pulsar cMouse');
  assert.equal(labelOf('no closer here'), undefined);
});

test('overrides are the smallest set that reproduces every slot', () => {
  const incott = {
    timeout: 'Incott transport timed out. Reconnect to inspect the result.',
    busy: 'Incott device is already open.',
    identityChanged: 'Incott identity or descriptor changed.',
    closed: 'Incott session disconnected.',
    cancelled: 'Incott session cancelled.',
    notConnected: 'Connect the Incott device first.',
  };
  const overrides = textOverrides('Incott', incott, sessionText);
  assert.deepEqual(overrides, {
    timeout: incott.timeout, busy: incott.busy, identityChanged: incott.identityChanged, closed: incott.closed,
  });
  const text = sessionText('Incott', overrides);
  for (const [slot, message] of Object.entries(incott)) assert.equal(text[slot], message, slot);
  // Derived slots follow their base slot, so they need no override of their own.
  assert.equal(text.openTimeout, incott.timeout);
  assert.equal(text.busyOpening, incott.busy);
});
