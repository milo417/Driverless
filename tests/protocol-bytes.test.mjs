import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const { sameBytes } = await vite.ssrLoadModule('/lib/protocols/bytes.ts');
const { sameEndgameConfig } = await vite.ssrLoadModule('/lib/protocols/endgame-codec.ts');
const { sameGWolvesProfile } = await vite.ssrLoadModule('/lib/protocols/gwolves-codec.ts');

test('byte comparison respects view offsets and leaves both inputs untouched', () => {
  const backing = Uint8Array.of(99, 1, 2, 3, 88);
  const view = backing.subarray(1, 4);
  const expected = Object.freeze([1, 2, 3]);
  assert.equal(sameBytes(view, expected), true);
  assert.equal(sameBytes(expected, view), true);
  assert.equal(sameBytes(view, Uint8Array.of(1, 2, 4)), false);
  assert.deepEqual(backing, Uint8Array.of(99, 1, 2, 3, 88));
  assert.deepEqual(expected, [1, 2, 3]);
});

test('left native every retains sparse-array asymmetry and strict number equality', () => {
  const holes = new Array(2);
  const dense = Uint8Array.of(7, 8);
  assert.equal(sameBytes(holes, dense), true);
  assert.equal(sameBytes(dense, holes), false);
  assert.equal(sameBytes([NaN], [NaN]), false);
  assert.equal(sameBytes([-0], [0]), true);
  assert.equal(sameBytes([], new Uint8Array()), true);
  assert.equal(sameBytes(holes, [7]), false);
});

test('length mismatch avoids every and the first mismatch stops later reads', () => {
  const unequalLength = [1];
  Object.defineProperty(unequalLength, 'every', {
    get() {
      throw new Error('Length mismatch must not access every');
    }
  });
  assert.equal(sameBytes(unequalLength, [1, 2]), false);
  const right = [9, 2];
  Object.defineProperty(right, 1, {
    get() {
      throw new Error('The first mismatch must stop comparison');
    }
  });
  assert.equal(sameBytes([1, 2], right), false);
});

test('comparison delegates to the input every method and keeps public codec wrappers', () => {
  const left = [1, 2];
  let observed;
  Object.defineProperty(left, 'every', {
    value(callback) {
      assert.equal(this, left);
      observed = true;
      return Array.prototype.every.call(this, callback);
    }
  });
  assert.equal(sameBytes(left, [1, 2]), true);
  assert.equal(observed, true);
  for (const compare of [sameEndgameConfig, sameGWolvesProfile]) {
    assert.equal(compare(Uint8Array.of(1, 2), Uint8Array.of(1, 2)), true);
    assert.equal(compare(Uint8Array.of(1), Uint8Array.of(1, 2)), false);
  }
  assert.notEqual(sameEndgameConfig, sameBytes);
  assert.notEqual(sameGWolvesProfile, sameBytes);
  assert.notEqual(sameEndgameConfig, sameGWolvesProfile);
});
