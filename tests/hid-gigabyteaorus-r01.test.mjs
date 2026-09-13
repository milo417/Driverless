import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as engine from '../lib/protocols/gigabyteaorus-engine-m5.ts';
import * as classic from '../lib/protocols/gigabyteaorus-gcc-classic.ts';
import * as m6 from '../lib/protocols/gigabyteaorus-gcc-m6.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/gigabyteaorus-r01-vectors.json', import.meta.url), 'utf8'));
const families = [
  { name: 'engine', source: engine.ENGINE_M5_SOURCE, encode: engine.encodeEngineM5ReadQuery,
    decode: engine.decodeEngineM5ReadObservation, vendorId: 0x1044, productId: 0x7a36,
    usagePage: 0xff01, vector: fixture.legacy[0] },
  { name: 'classic', source: classic.GCC_CLASSIC_SOURCE, encode: classic.encodeGccClassicReadQuery,
    decode: classic.decodeGccClassicReadObservation, vendorId: 0x1044, productId: 0x7a36,
    usagePage: 0xff01, vector: fixture.legacy[0] },
  { name: 'm6', source: m6.GCC_M6_SOURCE, encode: m6.encodeGccM6ReadQuery,
    decode: m6.decodeGccM6ReadObservation, vendorId: 0x0414, productId: 0x7a55,
    usagePage: 0xff03, vector: fixture.m6[0] },
].map((family) => ({ ...family, selection: Object.freeze({ ...family.source,
  vendorId: family.vendorId, productId: family.productId, usagePage: family.usagePage }) }));

function rejectsCode(fn, code) {
  assert.throws(fn, (error) => error instanceof Error && error.code === code);
}

for (const family of families) {
  const { name, source, selection, encode, decode, vector } = family;
  test(`${name}: frozen metadata has no transport or hardware admission`, () => {
    assert.equal(source.registered, false);
    assert.equal(source.transportImplemented, false);
    assert.equal(source.hardwareEvidence, 'hardware-unverified');
    assert.equal(source.firmwareRange, 'unresolved');
    assert.equal(source.connectionMode, 'unresolved');
    assert.ok(Object.isFrozen(source));
  });
  for (const item of fixture.requests) {
    test(`${name}: literal query ${item.query.kind} ${item.query.slot ?? ''}`, () => {
      assert.deepEqual(Array.from(encode(selection, item.query)), item.bytes);
    });
  }
  for (const [field, value, code] of [
    ['brand', 'unrelated-brand', 'source-family'],
    ['family', 'unrelated-family', 'source-family'],
    ['componentSha256', '0'.repeat(64), 'source-version'],
    ['vendorId', 0x1234, 'source-identity'],
    ['vendorId', String(selection.vendorId), 'source-identity'],
    ['productId', 0xffff, 'source-identity'],
    ['productId', NaN, 'source-identity'],
    ['usagePage', 1, 'source-usage-page'],
  ]) {
    test(`${name}: reject mismatched ${field} ${String(value)}`, () => {
      const bad = { ...selection, [field]: value };
      rejectsCode(() => encode(bad, vector.query), code);
      rejectsCode(() => decode(bad, vector.query, Uint8Array.from(vector.bytes)), code);
    });
  }
  test(`${name}: reject malformed and unsupported queries`, () => {
    for (const query of [null, undefined, {}, { kind: 'write' }, { kind: 197 }]) {
      rejectsCode(() => encode(selection, query), 'query');
    }
    for (const slot of [-1, 4, 255, 0.5, NaN, Infinity, '1']) {
      rejectsCode(() => encode(selection, { kind: 'dpi-slot', slot }), 'slot');
    }
  });
  test(`${name}: exact length, every truncation and oversized buffers`, () => {
    for (const size of [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 65]) {
      rejectsCode(() => decode(selection, vector.query, new Uint8Array(size)), 'length');
    }
  });
  test(`${name}: reject ambiguous buffer types and shared storage`, () => {
    for (const buffer of [null, [], vector.bytes, new ArrayBuffer(9), new Uint16Array(9),
      new Uint8Array(new SharedArrayBuffer(9))]) {
      rejectsCode(() => decode(selection, vector.query, buffer), 'buffer-type');
    }
  });
  test(`${name}: reject report-prefix and command mismatches`, () => {
    for (const prefix of [1, 9, 255]) {
      const bad = Uint8Array.from(vector.bytes); bad[0] = prefix;
      rejectsCode(() => decode(selection, vector.query, bad), 'report-prefix');
    }
    for (const command of [0, 0xc1, 0xc4, 0xff]) {
      const bad = Uint8Array.from(vector.bytes); bad[1] = command;
      rejectsCode(() => decode(selection, vector.query, bad), 'command');
    }
  });
  test(`${name}: reject wrong and out-of-range response slots`, () => {
    const wrong = Uint8Array.from(vector.bytes); wrong[2] = 1;
    rejectsCode(() => decode(selection, vector.query, wrong), 'slot-association');
    wrong[2] = 4;
    rejectsCode(() => decode(selection, vector.query, wrong), 'slot');
  });
  test(`${name}: respect typed subview offsets`, () => {
    const storage = new Uint8Array(30).fill(0x77);
    storage.set(vector.bytes, 11);
    for (const view of [storage.subarray(11, 20), new DataView(storage.buffer, 11, 9)]) {
      assert.deepEqual(decode(selection, vector.query, view).bytes, vector.bytes);
    }
  });
  test(`${name}: preserve every byte without aliasing input or other results`, () => {
    const input = Uint8Array.from(vector.bytes);
    const first = decode(selection, vector.query, input);
    const second = decode(selection, vector.query, input);
    input.fill(0);
    assert.deepEqual(first.bytes, vector.bytes);
    assert.deepEqual(second.bytes, vector.bytes);
    assert.notEqual(first.bytes, second.bytes);
    assert.ok(Object.isFrozen(first));
    assert.ok(Object.isFrozen(first.bytes));
    assert.ok(Object.isFrozen(first.ignoredBytes));
    assert.throws(() => { first.bytes[0] = 4; }, TypeError);
    assert.deepEqual(Array.from(Uint8Array.from(first.bytes)), vector.bytes);
    assert.equal(first.deviceStateConfirmed, false);
    assert.equal(first.savedStateConfirmed, false);
  });
  test(`${name}: query arrays are independent`, () => {
    const first = encode(selection, vector.query);
    first.fill(255);
    assert.deepEqual(Array.from(encode(selection, vector.query)), fixture.requests[0].bytes);
  });
  test(`${name}: report-rate bytes remain uninterpreted hertz`, () => {
    const value = decode(selection, fixture.rate.query, Uint8Array.from(fixture.rate.bytes));
    assert.equal(value.rawCode, 8);
    assert.equal(value.hertz, null);
    assert.deepEqual(value.ignoredBytes, [170, 187, 204, 221, 238, 255]);
  });
  test(`${name}: rate request echo cannot confirm device or saved state`, () => {
    const query = { kind: 'report-rate' };
    const value = decode(selection, query, encode(selection, query));
    assert.equal(value.equalsRequest, true);
    assert.equal(value.deviceStateConfirmed, false);
    assert.equal(value.savedStateConfirmed, false);
  });
}

for (const family of families.slice(0, 2)) {
  for (const item of fixture.legacy) {
    test(`${family.name}: literal low-byte DPI observation slot ${item.query.slot}`, () => {
      const value = family.decode(family.selection, item.query, Uint8Array.from(item.bytes));
      assert.equal(value.rawX, item.rawX);
      assert.equal(value.rawY, item.rawY);
      assert.equal(value.legacyUiXDpi ?? value.observedUiDpi, item.xDpi);
      assert.deepEqual(value.ignoredBytes, item.bytes.slice(5));
    });
  }
  test(`${family.name}: high bytes never silently extend the legacy GET fields`, () => {
    const input = Uint8Array.from([0, 197, 0, 8, 16, 255, 255, 255, 255]);
    const value = family.decode(family.selection, fixture.requests[0].query, input);
    assert.equal(value.rawX, 8);
    assert.equal(value.rawY, 16);
    assert.deepEqual(value.ignoredBytes, [255, 255, 255, 255]);
  });
  test(`${family.name}: empty/request buffer is visible as unconfirmed echo`, () => {
    const query = fixture.requests[0].query;
    const value = family.decode(family.selection, query, family.encode(family.selection, query));
    assert.equal(value.equalsRequest, true);
    assert.equal(value.rawX, 0);
    assert.equal(value.deviceStateConfirmed, false);
    assert.equal(value.savedStateConfirmed, false);
  });
}

test('ENGINE: current DPI query and independent literal response', () => {
  const family = families[0];
  const item = fixture.current;
  assert.deepEqual(Array.from(family.encode(family.selection, item.query)), item.request);
  const value = family.decode(family.selection, item.query, Uint8Array.from(item.bytes));
  assert.equal(value.slot, 2);
  assert.equal(value.legacyUiXDpi, 1000);
  assert.equal(value.legacyUiYDpi, 2000);
});

test('GCC classic: six source identities remain distinct from M6', () => {
  const family = families[1];
  for (const [vendorId, productId, model] of [[0x1044, 0x7a36, 'M5'],
    [0x0414, 0x7a40, 'M2'], [0x1044, 0x7a40, 'M2'], [0x1044, 0x7a28, 'M3'],
    [0x0414, 0x7a3f, 'M4'], [0x1044, 0x7a3f, 'M4']]) {
    const selection = { ...family.selection, vendorId, productId };
    assert.equal(family.decode(selection, family.vector.query, Uint8Array.from(family.vector.bytes)).model, model);
  }
  rejectsCode(() => family.encode({ ...family.selection, vendorId: 0x0414, productId: 0x7a55 }, family.vector.query), 'source-identity');
});

for (const item of fixture.m6) {
  test(`GCC M6: independently authored big-endian vector slot ${item.query.slot}`, () => {
    const family = families[2];
    const value = family.decode(family.selection, item.query, Uint8Array.from(item.bytes));
    assert.equal(value.rawX, item.rawX);
    assert.equal(value.rawY, item.rawY);
    assert.equal(value.observedUiDpi, item.xDpi);
    assert.equal(value.xWithinObservedUiRange, true);
  });
}

test('GCC M6: second source PID does not imply a named connection mode', () => {
  const family = families[2];
  assert.deepEqual(Array.from(family.encode({ ...family.selection, productId: 0x7a56 }, family.vector.query)), fixture.requests[0].bytes);
  assert.equal(family.source.connectionMode, 'unresolved');
});

test('GCC M6: native invalid fields reject zero axes and sentinel rate', () => {
  const family = families[2];
  for (const indexes of [[3, 4], [5, 6]]) {
    const bytes = Uint8Array.from(family.vector.bytes);
    for (const index of indexes) bytes[index] = 0;
    rejectsCode(() => family.decode(family.selection, family.vector.query, bytes), 'native-zero-dpi');
  }
  const rate = Uint8Array.from(fixture.rate.bytes); rate[2] = 255;
  rejectsCode(() => family.decode(family.selection, fixture.rate.query, rate), 'native-invalid-rate');
});

test('GCC M6: preserve out-of-UI-range fields without inventing hardware limits', () => {
  const family = families[2];
  const bytes = Uint8Array.from([0, 197, 0, 255, 255, 0, 1, 9, 8]);
  const value = family.decode(family.selection, family.vector.query, bytes);
  assert.equal(value.rawX, 65535);
  assert.equal(value.xWithinObservedUiRange, false);
  assert.deepEqual(value.bytes, Array.from(bytes));
});

test('GCC families: require the pinned UI/plugin version as well as native component', () => {
  for (const family of families.slice(1)) {
    rejectsCode(() => family.encode({ ...family.selection, pluginSha256: '1'.repeat(64) }, family.vector.query), 'source-version');
  }
});

test('same-shaped bytes do not authorize merging the three source families', () => {
  const query = { kind: 'dpi-slot', slot: 0 };
  const bytes = Uint8Array.from([0, 197, 0, 1, 64, 0, 16, 170, 187]);
  const a = families[0].decode(families[0].selection, query, bytes);
  const b = families[2].decode(families[2].selection, query, bytes);
  assert.equal(a.rawX, 1);
  assert.equal(a.rawY, 64);
  assert.equal(b.rawX, 320);
  assert.equal(b.rawY, 16);
  rejectsCode(() => families[0].encode(families[2].selection, query), 'source-family');
  rejectsCode(() => families[2].encode(families[0].selection, query), 'source-family');
});
