import test from 'node:test';
import assert from 'node:assert/strict';
import { yjxDesktopConfigurationRead, observeYjxDesktopConfiguration,
  yjxDesktopWriteAdmission } from '../lib/protocols/ajazz-yjx-desktop-observation.ts';
import { yjxConfigurationRead, observeYjxConfiguration, AjazzYjxSyntheticReadSession } from '../lib/protocols/ajazz-yjx-observation.ts';
import { AjazzYjxMemoryPeer } from './helpers/ajazz-yjx-r02-peer.mjs';
import { yjxBytes } from './fixtures/ajazz-xcgaming-r01.mjs';

const branches = ['other-product-name', '3299-3311'];
test('R02 desktop Y GET parameter 46 remains distinct from web 48 and 47', () => {
  const expected = new Uint8Array(64); expected.set([85, 14, 165, 11, 46, 1, 1, 1]);
  for (const branch of branches) assert.deepEqual(yjxDesktopConfigurationRead(branch), { reportId: 0, data: expected });
  assert.equal(yjxConfigurationRead('l0a91-carbon').data[4], 48);
  assert.equal(yjxConfigurationRead('aj139-v2-mc').data[4], 47);
  assert.equal(expected.length, 64);
});
for (const branch of branches) {
  test(`R02 desktop Y ${branch} wake uses the explicitly selected high nibble`, () => {
    const raw = yjxBytes(); raw[54] = 0xab; raw[55] = 0xcd;
    const result = observeYjxDesktopConfiguration(branch, raw);
    assert.equal(result.wakeSourceByte, branch === '3299-3311' ? 55 : 54);
    assert.equal(result.wakeRaw, branch === '3299-3311' ? 12 : 10);
    assert.equal(result.moveLightRaw, null);
    assert.equal(observeYjxConfiguration('l0a91-carbon', raw).wakeRaw, 13);
    assert.equal(observeYjxConfiguration('aj139-v2-mc', raw).wakeRaw, 205);
    assert.deepEqual(result.dpiRaw, [400, 800, 1200, 1600, 2000, 2400]);
  });
}
test('R02 desktop Y preserves every unknown byte and wake low nibble', () => {
  for (const branch of branches) {
    const raw = yjxBytes(); const result = observeYjxDesktopConfiguration(branch, raw);
    const selected = result.wakeSourceByte; const other = selected === 54 ? 55 : 54;
    assert.equal(result.unknownMask[selected], 15); assert.equal(result.unknownMask[other], 255);
    for (let i = 0; i < 64; i++) {
      const expected = i === selected ? 15 : (i >= 9 && i < 25) || (i >= 48 && i < 54) ? 0 : 255;
      assert.equal(result.unknownMask[i], expected); assert.equal(result.raw[i], raw[i]);
    }
    raw.fill(0); assert.notEqual(result.raw[54], 0);
    result.unknownMask.fill(0); assert.notEqual(result.raw[54], 0);
  }
});
test('R02 desktop Y branch cannot be guessed from a model, firmware or webpage layout name', () => {
  for (const branch of [undefined, '', 'T520', 'AJ199 Carbon fiber', '1.0.5', 'l0a91-carbon', 'aj139-v2-mc']) {
    assert.throws(() => yjxDesktopConfigurationRead(branch), /unknown-yjx-desktop-branch/);
    assert.throws(() => observeYjxDesktopConfiguration(branch, yjxBytes()), /unknown-yjx-desktop-branch/);
  }
  for (const branch of branches) {
    assert.throws(() => yjxConfigurationRead(branch), /unknown-yjx-layout/);
    assert.throws(() => new AjazzYjxSyntheticReadSession(new AjazzYjxMemoryPeer(), branch), /unknown-yjx-layout/);
  }
});
test('R02 desktop Y rejects truncation, request echo, default patterns and invalid DPI identity', () => {
  for (const size of [0, 32, 63, 65]) assert.throws(() => observeYjxDesktopConfiguration(branches[0], new Uint8Array(size)), /incomplete/);
  for (const value of [0, 255]) { const raw = yjxBytes(); raw.fill(value, 13, 16);
    assert.throws(() => observeYjxDesktopConfiguration(branches[0], raw), /uninitialized/); }
  assert.throws(() => observeYjxDesktopConfiguration(branches[0], yjxDesktopConfigurationRead(branches[0]).data), /uninitialized/);
  for (const [count, active] of [[0, 1], [7, 1], [6, 0], [6, 7]]) {
    const raw = yjxBytes(); raw[11] = count; raw[12] = active;
    assert.throws(() => observeYjxDesktopConfiguration(branches[0], raw), /invalid-yjx-desktop-dpi-identity/);
  }
});
test('R02 desktop Y both source branches retain unconditional bulk-write refusal', () => {
  for (const branch of branches) {
    const result = observeYjxDesktopConfiguration(branch, yjxBytes());
    assert.equal(result.raw.length, 64); assert.equal(yjxDesktopWriteAdmission(branch).admitted, false);
  }
  assert.ok(yjxDesktopWriteAdmission(branches[0]).reasons.some(r => r.includes('low nibble')));
  assert.ok(yjxDesktopWriteAdmission(branches[1]).reasons.some(r => r.includes('payload 55') && r.includes('payload 54')));
});
test('R02 desktop Y a URL query label does not establish hardware identity or write admission', () => {
  for (const value of ['?productName=3299-3311', '/detail?productName=3299-3311']) {
    assert.throws(() => yjxDesktopConfigurationRead(value), /unknown-yjx-desktop-branch/);
  }
  const gate = yjxDesktopWriteAdmission('3299-3311');
  assert.equal(gate.admitted, false);
  assert.ok(gate.reasons.some(r => r.includes('URL productName') && r.includes('unproven')));
});
