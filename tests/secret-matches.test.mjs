import test from 'node:test';
import assert from 'node:assert/strict';
import { secretMatches } from '../shared/secret-matches.mjs';

test('secret comparison rejects malformed headers and compares complete UTF-8 values', () => {
  const secret = 'private-origin-密钥-00000000000000000000';
  for (const supplied of [undefined, null, [secret], {}, '', secret.slice(0, -1), `${secret}x`]) {
    assert.equal(secretMatches(supplied, secret), false);
  }
  assert.equal(secretMatches(secret, secret), true);
  assert.equal(secretMatches('é', 'a'), false, 'equal string lengths may encode to different byte lengths');
  assert.equal(secretMatches('é', 'aa'), false, 'equal byte lengths do not imply equal bytes');
  assert.equal(secretMatches('é', 'e\u0301'), false, 'secrets are not Unicode-normalized');
});
