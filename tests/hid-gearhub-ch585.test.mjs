import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeGearhubCh585State } from '../lib/protocols/gearhub-ch585-read-codec.ts';
import { SyntheticPan1080 } from './helpers/gearhub-pan1080-synthetic.mjs';

const make = () => {
  const fixture = new SyntheticPan1080();
  const options = Uint8Array.from({ length: 64 }, (_, i) => i);
  options[0] = 0x9f; options[8] = 3; options[15] = 0x81;
  const dpi = fixture.dpis[3].slice(); dpi[0] = 0x90;
  return { identity: fixture.identity, options, dpi };
};

test('CH585 read offsets are distinct from Pan1080', () => {
  const { identity, options, dpi } = make();
  const result = decodeGearhubCh585State(identity, options, dpi);
  assert.equal(result.profile, 3);
  assert.equal(result.rateHz, 8000);
  assert.equal(result.debounce, 9);
  assert.equal(result.sleepWireless, 0x0c0b);
  assert.equal(result.motionSyncCode, 19);
  assert.equal(result.dpiSlots.length, 8);
  assert.equal(result.retailModel, undefined);
  assert.deepEqual(result.raw.options, options);
});

test('CH585 does not promote a familiar ID to retail protocol admission', () => {
  const { identity, options, dpi } = make();
  options[15] = 0x77; dpi[3] = 0;
  const result = decodeGearhubCh585State(identity, options, dpi);
  assert.equal(result.deviceId, 1893);
  assert.equal(result.retailModel, undefined);
  assert.equal(result.rateHz, undefined);
  assert.equal(result.dpiCountByteUninterpreted, 0);
});

test('R2 RY6601 variant remains a separate decoder-only scope', () => {
  const { identity, options, dpi } = make();
  new DataView(identity.buffer).setUint32(1, 3016, true);
  const result = decodeGearhubCh585State(identity, options, dpi);
  assert.equal(result.deviceId, 3016);
  assert.equal(result.family, 'ch585-decoder-only');
  assert.equal(result.retailModel, undefined);
  assert.equal(result.sourceVersion, 'desktop-3.1.12');
  assert.equal(result.qmkExtensions, undefined);
});

test('qmk extension fields require the exact separately reviewed source version', () => {
  const { identity, options, dpi } = make();
  const result = decodeGearhubCh585State(identity, options, dpi, 'qmk-5.0.10');
  assert.equal(result.sourceVersion, 'qmk-5.0.10');
  assert.equal(result.qmkExtensions.fpsCode, 28);
  assert.equal(result.qmkExtensions.sensorAngleCode, 39);
  assert.equal(result.qmkExtensions.lowLatencyCode, 40);
  assert.throws(() => decodeGearhubCh585State(identity, options, dpi, 'qmk-current'));
  assert.throws(() => decodeGearhubCh585State(identity, options, dpi, 'desktop-3.1.13'));
});

test('CH585 rejects truncated, mixed-family and mismatched-profile data', () => {
  const { identity, options, dpi } = make();
  assert.throws(() => decodeGearhubCh585State(identity, options.slice(0, 41), dpi));
  const pan = options.slice(); pan[0] = 0xd3;
  assert.throws(() => decodeGearhubCh585State(identity, pan, dpi));
  dpi[1] = 2;
  assert.throws(() => decodeGearhubCh585State(identity, options, dpi));
});
