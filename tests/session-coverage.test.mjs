import assert from 'node:assert/strict';
import test from 'node:test';
import { mapSpans, mergeUnrun, unrunCharacters, unrunSpans } from '../scripts/session-coverage.mjs';

const range = (startOffset, endOffset, count) => ({ startOffset, endOffset, count });

test('a nested range overrides the range around it', () => {
  const record = { source: '0123456789', functions: [
    { ranges: [range(0, 10, 1), range(2, 8, 0)] },
    { ranges: [range(4, 6, 3)] },
  ] };
  assert.deepEqual([...unrunCharacters(record)], [0, 0, 1, 1, 0, 0, 1, 1, 0, 0]);
});

test('code counts as unrun only when no test process ran it', () => {
  const source = 'abcdef';
  const first = { file: 'x.ts', source, functions: [{ ranges: [range(0, 6, 1), range(1, 5, 0)] }] };
  const second = { file: 'x.ts', source, functions: [{ ranges: [range(0, 6, 1), range(3, 6, 0)] }] };
  assert.deepEqual([...mergeUnrun([first, second])], [0, 0, 0, 1, 1, 0]);
  assert.throws(() => mergeUnrun([first, { ...second, source: 'abcdeX' }]), /transformed differently/);
});

test('spans of braces, semicolons and whitespace are not reported', () => {
  const source = 'a(); }\n  b();';
  const unrun = Uint8Array.from(source, () => 1);
  unrun.fill(0, 0, 3);
  unrun.fill(0, 7, 9);
  assert.deepEqual(unrunSpans(source, unrun), [{ start: 9, end: 13 }]);
  const noise = Uint8Array.from(source, () => 0);
  noise.fill(1, 3, 7);
  assert.deepEqual(unrunSpans(source, noise), []);
});

test('spans map back to the original line through the inline source map', () => {
  const original = ['function f(x) {', '  if (x) return 1;', '  throw new Error(x);', '}'].join('\n');
  // An identity map: generated line n is original line n, from column 0.
  const map = { version: 3, sources: ['f.ts'], names: [], mappings: 'AAAA;AACA;AACA;AACA' };
  const source = `${original}\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(map)).toString('base64')}`;
  const start = source.indexOf('throw');
  const spans = mapSpans({ source }, [{ start, end: start + 'throw new Error(x);'.length }], original);
  assert.deepEqual(spans, [{ line: 3, column: 1, endLine: 3, code: 'throw new Error(x);' }]);
});
