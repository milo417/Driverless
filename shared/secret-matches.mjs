import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Compare an untrusted header with a secret already validated by its caller.
 * @param {unknown} supplied
 * @param {string} expected
 */
export function secretMatches(supplied, expected) {
  if (typeof supplied !== 'string') return false;
  const actualDigest = createHash('sha256').update(supplied, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(actualDigest, expectedDigest);
}
