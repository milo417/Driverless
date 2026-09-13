import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../fixtures/', import.meta.url);
export const rawFixture = (name) => readFileSync(new URL(`hator-r01-${name}`, root));
export const textFixture = (name) => rawFixture(name).toString('utf8');
export const jsonFixture = (name) => JSON.parse(textFixture(name));
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
export const fromHex = (value) => Uint8Array.from(Buffer.from(value, 'hex'));
export const asHex = (value) => Buffer.from(value).toString('hex');
export const golden = jsonFixture('reference-vectors.json');
export const hubImage = () => fromHex(golden.hubImageHex);
export const wiredImage = () => ({ p0: fromHex(golden.wiredP0Hex), p1: fromHex(golden.wiredP1Hex) });

export function errorCode(action, code) {
  assert.throws(action, (error) => {
    assert.equal(error.name, 'HatorFormatError');
    assert.equal(error.code, code);
    return true;
  });
}

export function unchangedExcept(before, after, allowed) {
  assert.equal(after.length, before.length);
  const indices = new Set(allowed);
  for (let i = 0; i < before.length; i++) {
    if (!indices.has(i)) assert.equal(after[i], before[i], `unexpected mutation at ${i}`);
  }
}
