import assert from 'node:assert/strict';
import test from 'node:test';
import {FILE_TIMEOUT_MS, testTimeoutMs} from '../scripts/verify.mjs';

const slow = 'tests/hid-razer.test.mjs';
const additionalSlow = ['tests/hid-gwolves-new.test.mjs'];

test('delivery deadlines: exact slow-file selection and explicit override precedence', () => {
  assert.equal(FILE_TIMEOUT_MS, 300_000);
  assert.equal(testTimeoutMs(slow), 900_000);
  for (const file of additionalSlow) {
    assert.equal(testTimeoutMs(file), 900_000);
    for (const near of [file.replace('.test.', '-extra.test.'), file.replace('tests/', 'server/'), file.slice(6)]) assert.equal(testTimeoutMs(near), 300_000);
  }
  for (const file of ['tests/ordinary.test.mjs', 'tests/hid-other.test.mjs', 'tests/hid-razer-extra.test.mjs', 'server/hid-razer.test.mjs', 'hid-razer.test.mjs', 'toString', 'tests/hid-koone.test.mjs', 'tests/hid-compx.test.mjs']) {
    assert.equal(testTimeoutMs(file), 300_000, file);
  }
  for (const value of [1, 1000, 300_000, 1_200_000]) {
    assert.equal(testTimeoutMs(slow, value), value);
    for (const file of additionalSlow) assert.equal(testTimeoutMs(file, value), value);
    assert.equal(testTimeoutMs('tests/ordinary.test.mjs', value), value);
  }
  for (const invalid of [0, -1, 1.5, NaN, Infinity, 2_147_483_648, null, '900000']) {
    assert.throws(() => testTimeoutMs(slow, invalid), /deadline/);
    for (const file of additionalSlow) assert.throws(() => testTimeoutMs(file, invalid), /deadline/);
  }
});
