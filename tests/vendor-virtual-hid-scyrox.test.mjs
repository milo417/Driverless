import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const capture = JSON.parse(
  await readFile(
    new URL('../research/artifacts/vendor-virtual-hid-scyrox-20260909.json', import.meta.url),
    'utf8'
  )
);
const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/scyrox-codec.ts');
const { SCYROX_MODELS } = await vite.ssrLoadModule('/lib/protocols/scyrox-candidates.ts');
const model = SCYROX_MODELS.find(row => row.mids.includes(1));
const scalar = value => Uint8Array.of(value, (85 - value) & 255);

test('Driverless reproduces seven SET frames emitted by the actual official Scyrox UI', () => {
  // Frozen official-client outbound bytes. The HID replies were simulated.
  const expected = [
    ['Set DPI 1200', [[16, codec.encodeScyroxDpi(1200, 1200, model)]]],
    ['Set polling 500 Hz', [[0, scalar(2)]]],
    ['Set LOD 2mm', [[10, scalar(2)]]],
    ['Set debounce 6ms', [[169, scalar(6)]]],
    [
      'Set sleep 5 minutes',
      [
        [173, scalar(30)],
        [183, scalar(30)]
      ]
    ],
    ['Enable angle snapping', [[175, scalar(1)]]]
  ];
  assert.equal(capture.hardwareVerified, false);
  assert.equal(capture.initial.settingsWrites, 0);
  assert.deepEqual(capture.final.errors, []);
  assert.equal(capture.actions.length, expected.length);
  for (const [name, writes] of expected) {
    const action = capture.actions.find(row => row.name === name);
    assert.ok(action, name);
    assert.deepEqual(
      action.writes,
      writes.map(([address, bytes]) => [...codec.encodeScyroxWrite(address, bytes)]),
      name
    );
  }
  assert.equal(capture.actions.flatMap(action => action.writes).length, 7);
});

test('official Scyrox edits decode consistently and preserve unrelated virtual memory', () => {
  const initial = Uint8Array.from(Buffer.from(capture.initial.configHex, 'hex'));
  const final = Uint8Array.from(Buffer.from(capture.final.configHex, 'hex'));
  const before = codec.decodeScyroxSnapshot(initial, new Uint8Array(), 2, model);
  const after = codec.decodeScyroxSnapshot(final, new Uint8Array(), 2, model);
  assert.deepEqual(before.stages[1], { x: 800, y: 1000 });
  assert.deepEqual(after.stages[1], { x: 1200, y: 1200 });
  assert.equal(after.rate, 500);
  const expected = initial.slice();
  for (const frame of capture.actions.flatMap(action => action.writes)) {
    const address = frame[2] * 256 + frame[3];
    expected.set(frame.slice(5, 5 + frame[4]), address);
  }
  assert.deepEqual(final, expected);
  assert.equal(codec.scyroxScalar(after, 169), 6);
  assert.equal(codec.scyroxScalar(after, 173), 30);
  assert.equal(codec.scyroxScalar(after, 183), 30);
});
