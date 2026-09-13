import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildDareuA918xReadRequest as build, parseDareuA918xReadRequest as parse,
  dareuA918xHardwareAdmission,
} from '../lib/protocols/dareu-a918x-read-codec.ts';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/dareu-a918x-read-requests.json', import.meta.url), 'utf8'));
const code = value => error => error?.code === value;
const checksum = frame => { frame[16] = (0x55 - frame.slice(0, 16).reduce((a, b) => a + b, 0)) & 255; return frame; };

for (const row of fixture.cases) {
  test(`source-derived request fixture: ${row.name}`, () => {
    const result = build(row.address, row.length);
    assert.deepEqual(result.nativeFrame, row.nativeFrame);
    assert.equal(result.reportId, 8);
    assert.equal(result.command, 8);
    assert.equal(result.kind, 'offline-read-request');
    assert.deepEqual(parse(new Uint8Array(row.nativeFrame)), result);
    assert.deepEqual(result.featurePayload, row.nativeFrame.slice(1));
  });
}

for (const reportId of [0, 7, 9, 255]) {
  test(`wrong outgoing report ${reportId}`, () => {
    const frame = [...build(84, 10).nativeFrame];
    frame[0] = reportId;
    assert.throws(() => parse(checksum(frame)), code('REPORT'));
  });
}

for (const command of [0, 1, 2, 3, 4, 7, 10, 255]) {
  test(`read-only parser excludes command ${command}`, () => {
    const frame = [...build(84, 10).nativeFrame];
    frame[1] = command;
    assert.throws(() => parse(checksum(frame)), code('COMMAND'));
  });
}

for (const length of [0, 1, 16, 18, 64]) {
  test(`reject native frame length ${length}`, () => {
    assert.throws(() => parse(Array(length).fill(0)), code('FRAME_LENGTH'));
  });
}

for (const value of [-1, 256, 0.5, NaN, '8', undefined]) {
  test(`reject invalid native byte ${String(value)}`, () => {
    const frame = [...build(84, 10).nativeFrame];
    frame[7] = value;
    assert.throws(() => parse(frame), code('FRAME_BYTE'));
  });
}

test('sparse frames cannot validate through array iteration gaps', () => {
  const frame = [...build(84, 10).nativeFrame];
  delete frame[7];
  assert.throws(() => parse(frame), code('FRAME_BYTE'));
});

test('checksum covers the report ID and first fifteen payload bytes', () => {
  const frame = [...build(84, 10).nativeFrame];
  frame[3] ^= 1;
  assert.throws(() => parse(frame), code('CHECKSUM'));
  assert.equal((build(0xffff, 1).nativeFrame.reduce((a, b) => a + b, 0) & 255), 0x55);
});

for (const position of [2, 6, 15]) {
  test(`unknown request data at ${position} is rejected without mutation`, () => {
    const frame = [...build(84, 10).nativeFrame];
    frame[position] = 123;
    checksum(frame);
    const original = [...frame];
    assert.throws(() => parse(frame), code('VARIANT'));
    assert.deepEqual(frame, original);
  });
}

for (const address of [-1, 65536, 1.5, NaN, '84']) {
  test(`reject invalid address ${String(address)}`, () => {
    assert.throws(() => build(address, 1), code('ADDRESS'));
  });
}

for (const length of [0, 11, -1, 1.5, NaN, '1']) {
  test(`reject invalid read count ${String(length)}`, () => {
    assert.throws(() => build(84, length), code('READ_LENGTH'));
  });
}

test('request cannot wrap the sixteen-bit address boundary', () => {
  assert.throws(() => build(0xffff, 2), code('ADDRESS_WRAP'));
  const frame = [...build(0xffff, 1).nativeFrame];
  frame[5] = 2;
  assert.throws(() => parse(checksum(frame)), code('ADDRESS_WRAP'));
});

test('parser also enforces the ten-byte caller segment limit', () => {
  const frame = [...build(84, 10).nativeFrame];
  frame[5] = 11;
  assert.throws(() => parse(checksum(frame)), code('READ_LENGTH'));
});

test('snapshots detach from caller arrays and remain immutable', () => {
  const frame = [...build(84, 10).nativeFrame];
  const result = parse(frame);
  frame[3] = 1;
  assert.equal(result.address, 84);
  assert.equal(result.nativeFrame[3], 0);
  assert.ok(Object.isFrozen(result));
  assert.throws(() => { result.nativeFrame[3] = 1; }, TypeError);
  assert.throws(() => { result.featurePayload[0] = 7; }, TypeError);
});

test('request encoding never grants model or transport admission', () => {
  const result = build(84, 10);
  assert.equal('firmwareCompatible' in result, false);
  assert.equal('saved' in result, false);
  assert.throws(dareuA918xHardwareAdmission, code('NOT_ADMITTED'));
});
