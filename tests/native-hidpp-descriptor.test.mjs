import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSync } from 'esbuild';
import {
  isNativeSelection,
  isNativeState,
  isWriteFrame,
  isDeviceError,
  MAX_STATE_BYTES,
  MAX_STREAM_LINE_BYTES
} from '../shared/native-bridge-protocol.mjs';
const bundled = buildSync({
  entryPoints: ['native/hidpp-descriptor.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node'
});
const { admitNativeHidppDescriptor: admit } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
);
// Synthetic short HID items; no complete captured c092 descriptor has been found.
const owner = usage => [6, 0, 255, 9, usage, 161, 1];
const item = (id, size, count, direction, flags = 2) => [133, id, 117, size, 149, count, direction, flags];
const long = [...owner(2), ...item(17, 8, 19, 129), ...item(17, 8, 19, 145), 192];
const short = (...directions) => [
  ...owner(1),
  ...directions.flatMap(direction => item(16, 8, 6, direction)),
  192
];
const parse = (...parts) => admit(Uint8Array.from(parts.flat()));
test('actual synthetic long and independent short directions determine arm masks', () => {
  assert.deepEqual([parse(long).inputMask, parse(long).outputMask], [2, 2]);
  assert.deepEqual([parse(long, short(129)).inputMask, parse(long, short(129)).outputMask], [3, 2]);
  assert.deepEqual([parse(long, short(145)).inputMask, parse(long, short(145)).outputMask], [2, 3]);
  assert.deepEqual([parse(long, short(129, 145)).inputMask, parse(long, short(129, 145)).outputMask], [3, 3]);
  assert.equal(parse(long).collections[0].inputReports[0].items[0].reportCount, 19);
});
for (const [name, descriptor] of [
  ['wrong length', [...owner(2), ...item(17, 8, 18, 129), ...item(17, 8, 19, 145), 192]],
  ['Constant padding', [...owner(2), ...item(17, 8, 19, 129, 3), ...item(17, 8, 19, 145), 192]],
  [
    'long split owners',
    [...owner(2), ...item(17, 8, 19, 129), 192, ...owner(2), ...item(17, 8, 19, 145), 192]
  ],
  ['short split owners', [...long, ...short(129), ...short(145)]],
  ['Feature ID reuse', [...long.slice(0, -1), ...item(17, 8, 19, 177), 192]],
  ['keyboard ancestor', [5, 1, 9, 6, 161, 1, ...long, 192]],
  ['mouse ancestor', [5, 1, 9, 2, 161, 1, ...long, 192]],
  ['pointer ancestor', [5, 1, 9, 1, 161, 1, ...long, 192]],
  ['truncated item', [...long, 117]],
  ['missing output', [...owner(2), ...item(17, 8, 19, 129), 192]],
  ['long item', [...long, 254, 0, 0]],
  ['ambiguous owner', [6, 0, 255, 9, 1, 9, 2, 161, 1, ...item(17, 8, 19, 129), 192]]
])
  test(`HID++ admission refuses ${name}`, () => assert.throws(() => parse(descriptor)));

test('unrelated protected collection is preserved without borrowing its reports', () => {
  const keyboard = [5, 1, 9, 6, 161, 1, ...item(1, 8, 8, 129), 192];
  const result = parse(keyboard, long);
  assert.equal(result.collections.length, 2);
  assert.equal(result.collections[0].usage, 6);
});

test('4096 high-value DPI options survive state + duplicated transition under bounded wire budgets', () => {
  const values = Array.from({ length: 4096 }, (_, i) => 61440 + i);
  const label = { en: 'DPI', zh: 'DPI' };
  const state = {
    adapterId: 'logitech-hidpp20-wired',
    model: 'Logitech G102 / G203 LIGHTSYNC',
    protocolVersion: '4.2',
    connection: 'wired',
    hardwareVerified: false,
    writeMode: 'experimental-volatile',
    dpi: { current: 65000, min: 61440, max: 65535, step: 1, default: 65000, values, axes: 'x' },
    telemetry: { dpiX: 65000, dpiY: 65000 },
    settingGroups: [
      {
        id: 'hidpp-2202-dpi',
        label,
        description: label,
        section: 'performance',
        fields: ['x', 'y'].map(key => ({
          key,
          label,
          kind: 'number',
          current: 65000,
          min: 61440,
          max: 65535,
          step: 1,
          options: values
        }))
      }
    ],
    liftOffDistance: { current: 1, options: [1, 2, 3], levels: { 1: 'low', 2: 'medium', 3: 'high' } }
  };
  assert.equal(isNativeState(state), true);
  const stateBytes = Buffer.byteLength(JSON.stringify(state));
  assert.ok(stateBytes > 32768 && stateBytes < MAX_STATE_BYTES);
  const op = '1'.repeat(32);
  const result = {
    state,
    transition: {
      intent: { kind: 'scalar', setting: 'dpi', value: 65000 },
      before: state,
      fromTarget: 'before',
      toTarget: 'after'
    }
  };
  const frame = {
    protocol: 3,
    source: 'mock',
    generation: op,
    operationId: op,
    type: 'result',
    result,
    observedRevision: op,
    expiresAt: new Date().toISOString()
  };
  assert.equal(isWriteFrame(frame, 'mock', op, op), true);
  assert.ok(Buffer.byteLength(JSON.stringify(frame)) + 1 < MAX_STREAM_LINE_BYTES);
  assert.equal(isNativeState({ ...state, dpi: { ...state.dpi, values: [...values, 65535] } }), false);
  assert.equal(isNativeState({ ...state, dpiControl: {} }), false);
  assert.equal(
    isDeviceError({
      code: 'invalid-value',
      category: 'request',
      message: 'LOD',
      setting: 'liftOffDistance',
      mayHaveChanged: false,
      terminal: false
    }),
    true
  );
});

test('complete synthetic unrelated report with65 Main items survives snapshot wire without truncation', async () => {
  const built = buildSync({
    entryPoints: ['native/runtime.ts'],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node'
  });
  const { inspectNativeSelection } = await import(
    `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
  );
  const descriptor = Uint8Array.from([
    ...long,
    5,
    1,
    9,
    6,
    161,
    1,
    133,
    1,
    117,
    8,
    149,
    1,
    ...Array(65).fill([129, 2]).flat(),
    192
  ]);
  const admitted = inspectNativeSelection({
    candidate: {
      id: 'a'.repeat(32),
      vendorId: 0x046d,
      productId: 0xc092,
      usagePage: 0xff00,
      usage: 2,
      interfaceNumber: 1,
      releaseNumber: 0x5200,
      busType: 1
    },
    descriptorHex: Buffer.from(descriptor).toString('hex'),
    byteLength: descriptor.length,
    possiblyTruncated: false
  });
  const selection = JSON.parse(JSON.stringify({ selectionId: 'b'.repeat(32), ...admitted }));
  assert.equal(selection.snapshot.collections[1].input[0].items.length, 65);
  assert.equal(isNativeSelection(selection), true);
  const bad = structuredClone(selection);
  bad.snapshot.collections[1].input[0].items = Array(2049).fill({ size: 8, count: 1 });
  assert.equal(isNativeSelection(bad), false);
});

test('oversized error and future intent shapes cannot pass an envelope budget', () => {
  assert.equal(
    isDeviceError({
      code: 'invalid-value',
      category: 'request',
      message: 'x',
      mayHaveChanged: false,
      terminal: false,
      params: Object.fromEntries(Array.from({ length: 64 }, (_, i) => [String(i), '\u0001'.repeat(2048)]))
    }),
    false
  );
});
