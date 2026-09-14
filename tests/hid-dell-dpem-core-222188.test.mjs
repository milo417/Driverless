import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DellCoreDpiError,
  DELL_DPEM_CORE_SOURCE_VERSION,
  DELL_DPEM_CORE_BLUETOOTH_SOURCE_SHA256,
  dellCore222188BluetoothGen3DpiQuery,
  decodeDellCore222188BluetoothGen3Dpi,
} from '../lib/protocols/dell-dpem-core-222188-codec.ts';
import { SYNTHETIC_CORE_GEN3_DPI } from './fixtures/dell-dpem-core-222188.mjs';

const bytes = () => Uint8Array.from(SYNTHETIC_CORE_GEN3_DPI);
const code = expected => error => error instanceof DellCoreDpiError && error.code === expected;

test('query contains only the reviewed Bluetooth read command and zero payload', () => {
  assert.deepEqual(Array.from(dellCore222188BluetoothGen3DpiQuery()), [0x12, 0x34, ...Array(14).fill(0)]);
  const first = dellCore222188BluetoothGen3DpiQuery();
  first.fill(0xff);
  assert.equal(dellCore222188BluetoothGen3DpiQuery()[0], 0x12);
});

test('all four source fields decode as independent unsigned little-endian words', () => {
  const value = decodeDellCore222188BluetoothGen3Dpi(bytes());
  assert.deepEqual([value.dpiValueWord, value.dpiMinimumWord, value.dpiMaximumWord, value.dpiDeltaWord],
    [0x1234, 0x2345, 0x3456, 0x4567]);
});

test('codec provenance never claims model admission, firmware support, or persistence', () => {
  const value = decodeDellCore222188BluetoothGen3Dpi(bytes());
  assert.equal(DELL_DPEM_CORE_SOURCE_VERSION, '2.2.2.188');
  assert.equal(DELL_DPEM_CORE_BLUETOOTH_SOURCE_SHA256,
    '0a03915876b541a560dfd064d4182fed4fdc963fdbf6e39e84fa7361693d4515');
  assert.equal(value.sourceSoftwareVersion, DELL_DPEM_CORE_SOURCE_VERSION);
  assert.equal(value.mode, 'experimental-codec-only');
  assert.equal(value.modelAdmission, 'unestablished');
  assert.equal(value.firmwareCompatibility, 'unestablished');
  assert.equal(value.completeDeviceConfiguration, false);
  assert.equal(value.responseCorrelation, 'report-and-command-only');
  assert.equal(value.units, 'vendor-dpi-words');
  assert.equal('saved' in value, false);
});

test('source and returned byte buffers cannot mutate an observation', () => {
  const raw = bytes();
  const value = decodeDellCore222188BluetoothGen3Dpi(raw);
  raw.fill(0);
  value.rawReport.fill(0);
  assert.deepEqual(Array.from(value.rawReport), SYNTHETIC_CORE_GEN3_DPI);
  assert.ok(Object.isFrozen(value));
  assert.throws(() => { value.dpiValueWord = 0; }, TypeError);
  assert.throws(() => { value.rawReport = new Uint8Array(16); }, TypeError);
});

for (let offset = 10; offset < 16; offset += 1) {
  test(`unknown report byte ${offset} is preserved`, () => {
    for (let byte = 0; byte <= 255; byte += 1) {
      const raw = bytes();
      raw[offset] = byte;
      const value = decodeDellCore222188BluetoothGen3Dpi(raw);
      assert.deepEqual(value.rawReport, raw);
      assert.equal(value.dpiValueWord, 0x1234);
    }
  });
}

for (const value of [0, 1, 255, 256, 32767, 32768, 65535]) {
  test(`unsigned source word ${value} is never clamped or mapped to a legacy DPI level`, () => {
    const raw = bytes();
    for (const offset of [2, 4, 6, 8]) {
      raw[offset] = value & 255;
      raw[offset + 1] = value >> 8;
    }
    const result = decodeDellCore222188BluetoothGen3Dpi(raw);
    assert.deepEqual([result.dpiValueWord, result.dpiMinimumWord, result.dpiMaximumWord, result.dpiDeltaWord],
      [value, value, value, value]);
  });
}

for (const length of [0, 1, 9, 10, 15, 17, 32, 64]) {
  test(`incorrect full-report length ${length} fails closed`, () => {
    assert.throws(() => decodeDellCore222188BluetoothGen3Dpi(new Uint8Array(length)), code('length'));
  });
}

for (const reportId of [0, 8, 0x13, 255]) {
  test(`report ID ${reportId} cannot enter the Bluetooth decoder`, () => {
    const raw = bytes();
    raw[0] = reportId;
    assert.throws(() => decodeDellCore222188BluetoothGen3Dpi(raw), code('report'));
  });
}

for (const command of [0, 1, 0x12, 0x33, 0x35, 0x7a, 255]) {
  test(`command ${command} cannot masquerade as a Gen3 DPI response`, () => {
    const raw = bytes();
    raw[1] = command;
    assert.throws(() => decodeDellCore222188BluetoothGen3Dpi(raw), code('command'));
  });
}

for (const [label, value] of [
  ['null', null], ['array', SYNTHETIC_CORE_GEN3_DPI],
  ['DataView', new DataView(new ArrayBuffer(16))],
  ['shared buffer', new Uint8Array(new SharedArrayBuffer(16))],
]) {
  test(`${label} is rejected before field access`, () => {
    assert.throws(() => decodeDellCore222188BluetoothGen3Dpi(value), code('argument'));
  });
}

test('exact query echo and an indistinguishable all-zero report remain ambiguous', () => {
  assert.throws(() => decodeDellCore222188BluetoothGen3Dpi(dellCore222188BluetoothGen3DpiQuery()), code('echo'));
});

test('a bounded view uses its own byte offset and does not include surrounding data', () => {
  const storage = new Uint8Array(48).fill(0xaa);
  storage.set(bytes(), 11);
  const result = decodeDellCore222188BluetoothGen3Dpi(storage.subarray(11, 27));
  assert.deepEqual(Array.from(result.rawReport), SYNTHETIC_CORE_GEN3_DPI);
});

test('independent observations have no retained state or cached fallback', () => {
  const a = bytes();
  const b = bytes();
  b[2] ^= 0xff;
  const first = decodeDellCore222188BluetoothGen3Dpi(a);
  const second = decodeDellCore222188BluetoothGen3Dpi(b);
  assert.notEqual(first.dpiValueWord, second.dpiValueWord);
  assert.equal(first.dpiValueWord, 0x1234);
});
