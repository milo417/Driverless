import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildUniversalDpiReadCandidate,
  decodeUniversalDpiCommand,
  patchUniversalDpiResolutionCandidate,
} from '../lib/protocols/hyperx-universal-dpi-candidate.ts';

// Synthetic serialized command, never a device response.
function template() {
  const result = Uint8Array.from({ length: 64 }, (_, i) => (i * 13 + 17) & 255);
  result.set([0x32, 0x81, 0x05, 0x80, 0xa5, 0x1f, 0xfe]);
  for (let stage = 0; stage < 5; stage++) {
    result.set([stage * 8 + 7, 0, stage + 1, stage + 2, stage + 3], 7 + stage * 5);
  }
  return result;
}

test('Universal profile mask, current index and DPI stages occupy distinct fields', () => {
  const command = decodeUniversalDpiCommand(template());
  assert.equal(command.applyProfileMask, 0x8005);
  assert.equal(command.routeBits, 2);
  assert.equal(command.pollingCodeRaw, 0xa5);
  assert.equal(command.enabledStageMask, 31);
  assert.equal(command.currentStageIndexRaw, 0xfe);
  assert.deepEqual(command.stages.map((stage) => stage.encodedResolution), [400, 800, 1200, 1600, 2000]);
  assert.deepEqual(command.stages[2].color, [3, 4, 5]);
  assert.equal('dpiY' in command || 'confirmed' in command, false);
});

test('Universal resolution uses the original 50-unit minus-one encoding', () => {
  for (const [dpi, lo, hi] of [[50, 0, 0], [800, 15, 0], [1600, 31, 0], [32000, 127, 2], [3276800, 255, 255]]) {
    const original = template();
    const changed = patchUniversalDpiResolutionCandidate(original, 2, dpi);
    assert.deepEqual([...changed.slice(17, 19)], [lo, hi]);
    assert.equal(decodeUniversalDpiCommand(changed).stages[2].encodedResolution, dpi);
    assert.deepEqual(original, template());
  }
});

test('Universal candidate preserves every non-target byte, including unknown header and tail', () => {
  const original = template();
  for (let stage = 0; stage < 5; stage++) {
    const changed = patchUniversalDpiResolutionCandidate(original, stage, 1600);
    for (let i = 0; i < 64; i++) if (i !== 7 + stage * 5 && i !== 8 + stage * 5) assert.equal(changed[i], original[i]);
  }
});

test('invalid stage and nonrepresentable resolution do not get rounded, clamped or wrapped', () => {
  for (const stage of [-1, 5, 1.5, NaN, Infinity]) assert.throws(() => patchUniversalDpiResolutionCandidate(template(), stage, 800));
  for (const dpi of [0, 49, 51, 801, 3276850, 800.1, NaN, Infinity]) {
    assert.throws(() => patchUniversalDpiResolutionCandidate(template(), 0, dpi));
  }
});

test('only masks actually emitted by the original sequential-stage serializer are decoded', () => {
  for (let count = 1; count <= 8; count++) {
    const input = template();
    input[5] = (1 << count) - 1;
    assert.equal(decodeUniversalDpiCommand(input).stages.length, count);
  }
  for (const mask of [0, 2, 5, 0x80, 0xfe]) {
    const input = template();
    input[5] = mask;
    assert.throws(() => decodeUniversalDpiCommand(input));
  }
});

test('complete packet size and family are required; no wireless or ACK buffer is accepted', () => {
  const input = template();
  for (let size = 0; size < 64; size++) assert.throws(() => decodeUniversalDpiCommand(input.slice(0, size)));
  assert.throws(() => decodeUniversalDpiCommand(new Uint8Array(65)));
  for (const [command, subcommand] of [[0xd3, 2], [0xff, 1], [0x32, 2], [0x32, 0x40]]) {
    const invalid = template();
    invalid.set([command, subcommand]);
    assert.throws(() => decodeUniversalDpiCommand(invalid));
  }
});

test('candidate read applies only explicitly supplied route bits', () => {
  for (let route = 0; route < 4; route++) {
    const command = buildUniversalDpiReadCandidate(route);
    assert.equal(command.length, 64);
    assert.deepEqual([...command.slice(0, 2)], [0x32, 2 | (route << 6)]);
    assert.equal(command.slice(2).every((value) => value === 0), true);
    assert.throws(() => decodeUniversalDpiCommand(command));
  }
  for (const route of [-1, 4, 0.5, NaN]) assert.throws(() => buildUniversalDpiReadCandidate(route));
});

test('decoder copies nonzero-offset views without changing caller data', () => {
  const storage = new Uint8Array(80);
  storage.set(template(), 9);
  const view = storage.subarray(9, 73);
  const decoded = decodeUniversalDpiCommand(view);
  view.fill(0);
  assert.deepEqual(decoded.raw, template());
});
