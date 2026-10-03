import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createProtocolTestServer } from './helpers/vite.mjs';

const vite = await createProtocolTestServer(import.meta.url);
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/incott-codec.ts');

// Frozen, synthetic native buffers constructed from the disassembly parameters.
// They are NOT captures, and are NOT generated with any production encoder.
// GamingMouse.exe SHA256 9188e95717df25ccbd0ea1628be35ac9743a9c1686e84bff35a3ce030d5adb60:
// GET82 0x44A570 writes native[1]=82, [2]=stage, [3]=axis.
// SET02 0x44A490 writes native[1..8]=02,stage,CPIlo,CPIhi,R,G,B,axis.
const GET_STAGE0_BOTH = Uint8Array.of(0x09, 0x82, 0x00, 0x00, 0, 0, 0, 0, 0);
const GET_STAGE2_X = Uint8Array.of(0x09, 0x82, 0x02, 0x01, 0, 0, 0, 0, 0);
const GET_STAGE5_Y = Uint8Array.of(0x09, 0x82, 0x05, 0x02, 0, 0, 0, 0, 0);
// Hardware-confirmed reply correlation: stage at native byte 2, axis at byte 8.
const REPLY_800 = Uint8Array.of(0x09, 0x82, 0x02, 0x0f, 0x00, 0x12, 0x34, 0x56, 0x01);
const REPLY_20000 = Uint8Array.of(0x09, 0x82, 0x05, 0x8f, 0x01, 0xab, 0xcd, 0xef, 0x02);
const SET_STAGE2_X_20000 = Uint8Array.of(0x09, 0x02, 0x02, 0x8f, 0x01, 0x12, 0x34, 0x56, 0x01);
const SET_STAGE5_Y_45000 = Uint8Array.of(0x09, 0x02, 0x05, 0x83, 0x03, 0xab, 0xcd, 0xef, 0x02);
const SET_STAGE0_BOTH_50 = Uint8Array.of(0x09, 0x02, 0x00, 0x00, 0x00, 0x12, 0x34, 0x56, 0x00);
const bodyOf = native => native.slice(1);
// Windows HidD_*Feature buffers are the report ID followed by the eight-byte body.
const windowsFeatureBuffer = body => Uint8Array.of(codec.INCOTT_FEATURE_REPORT_ID, ...body);
const viewOf = bytes => {
  const backing = new Uint8Array(bytes.length + 11).fill(0xdc);
  backing.set(bytes, 5);
  return new DataView(backing.buffer, 5, bytes.length);
};

test('Incott frozen GET82 vectors keep native report ID separate from WebHID send payload', () => {
  for (const [stage, axis, native] of [
    [0, 0, GET_STAGE0_BOTH],
    [2, 1, GET_STAGE2_X],
    [5, 2, GET_STAGE5_Y]
  ]) {
    const actual = codec.incottDpiReadRequest(stage, axis);
    assert.deepEqual(actual, bodyOf(native));
    assert.equal(actual.byteLength, 8);
    assert.equal(actual[0], 0x82);
    assert.deepEqual(windowsFeatureBuffer(actual), native);
  }
  assert.equal(codec.INCOTT_FEATURE_REPORT_ID, 9);
});

test('Incott feature normalization respects DataView bounds and exact native framing', () => {
  const framed = viewOf(REPLY_800);
  const request = bodyOf(GET_STAGE2_X);
  const normalized = codec.incottFeatureReply(framed, request);
  assert.deepEqual(normalized, bodyOf(REPLY_800));
  assert.deepEqual(codec.incottFeatureReply(viewOf(bodyOf(REPLY_800)), request), normalized);
  new Uint8Array(framed.buffer).fill(0);
  assert.deepEqual(normalized, bodyOf(REPLY_800), 'normalization owns its bytes');
  for (const bad of [
    [],
    [9],
    [...REPLY_800, 0],
    [8, ...bodyOf(REPLY_800)],
    [0, ...bodyOf(REPLY_800)],
    [9, ...REPLY_800]
  ]) {
    assert.equal(codec.incottFeatureReply(viewOf(Uint8Array.from(bad)), request), null);
  }
  assert.equal(
    codec.incottFeatureReply(viewOf(REPLY_800), bodyOf(GET_STAGE5_Y)),
    null,
    'wrong stage and axis'
  );
  const wrongAxis = bodyOf(GET_STAGE2_X);
  wrongAxis[2] = 2;
  assert.equal(codec.incottFeatureReply(viewOf(REPLY_800), wrongAxis), null, 'wrong axis on the same stage');
  assert.equal(codec.incottFeatureReply(viewOf(REPLY_800), codec.incottStateReadRequest('stages')), null);
  assert.equal(codec.incottFeatureReply(REPLY_800, request), null);
  assert.equal(codec.incottFeatureReply(viewOf(REPLY_800), Uint8Array.of(0x82)), null);
});

test('Incott selector-bearing state replies must echo their query selector', () => {
  for (const [kind, reply] of [
    ['online', Uint8Array.of(0x8e, 1, 0, 0, 0, 0, 1, 0)],
    ['profile', Uint8Array.of(0x86, 9, 2, 0, 0, 0, 0, 0)]
  ]) {
    const request = codec.incottStateReadRequest(kind);
    assert.deepEqual(codec.incottFeatureReply(viewOf(reply), request), reply);
    reply[1] ^= 1;
    assert.equal(codec.incottFeatureReply(viewOf(reply), request), null);
  }
});

test('Incott native DPI replies use LE16 at payload2 and preserve correlated stage, RGB and axis', () => {
  const first = codec.decodeIncottDpiReply(bodyOf(REPLY_800), 0x3395);
  assert.equal(first.dpi, 800);
  assert.equal(first.rawCpi, 15);
  assert.deepEqual(first.rgb, [0x12, 0x34, 0x56]);
  assert.equal(first.raw[1], 2);
  assert.equal(first.raw[7], 1);
  assert.equal('stage' in first, false);
  assert.equal('axis' in first, false);
  assert.equal(codec.decodeIncottDpiReply(bodyOf(REPLY_20000), 0x3950).dpi, 20000);
  const offset = new Uint8Array(19).fill(0xff);
  offset.set(bodyOf(REPLY_800), 7);
  assert.equal(codec.decodeIncottDpiReply(offset.subarray(7, 15), 0x3395).dpi, 800);
  assert.throws(() => codec.decodeIncottDpiReply(REPLY_800, 0x3395), /eight-byte/);
  assert.throws(
    () => codec.decodeIncottDpiReply(Uint8Array.of(0x81, 0, 15, 0, 0, 0, 0, 0), 0x3395),
    /command/
  );
});

test('Incott frozen SET02 vectors preserve read RGB and select only the requested axis', () => {
  const before = bodyOf(REPLY_800);
  const x = codec.incottDpiWriteRequest(2, 1, 20000, 0x3395, before);
  assert.deepEqual(x, bodyOf(SET_STAGE2_X_20000));
  assert.deepEqual(windowsFeatureBuffer(x), SET_STAGE2_X_20000);
  assert.deepEqual(
    codec.incottDpiWriteRequest(5, 2, 45000, 0x3950, bodyOf(REPLY_20000)),
    bodyOf(SET_STAGE5_Y_45000)
  );
  assert.deepEqual(codec.incottDpiWriteRequest(0, 0, 50, 0x3395, before), bodyOf(SET_STAGE0_BOTH_50));
  assert.deepEqual(before, bodyOf(REPLY_800), 'source reading remains unchanged');
  before.fill(0);
  assert.deepEqual(x, bodyOf(SET_STAGE2_X_20000), 'packet does not alias source');
});

test('Incott sensor table boundaries reject rounding, unknown sensors and overflowing raw CPI', () => {
  // Independently calculated (DPI/50)-1 boundaries: 50=0000, 32000=027f, 45000=0383.
  for (const [sensor, dpi, raw] of [
    [0x3395, 50, 0],
    [0x3395, 32000, 639],
    [0x3950, 50, 0],
    [0x3950, 45000, 899]
  ]) {
    assert.equal(codec.incottDpiToRaw(dpi, sensor), raw);
    assert.equal(codec.incottRawToDpi(raw, sensor), dpi);
  }
  for (const dpi of [-50, 0, 49, 51, 800.5, 32050, NaN, Infinity])
    assert.throws(() => codec.incottDpiToRaw(dpi, 0x3395));
  for (const raw of [-1, 0.5, 640, 65535, NaN, Infinity])
    assert.throws(() => codec.incottRawToDpi(raw, 0x3395));
  assert.throws(() => codec.incottDpiToRaw(45050, 0x3950));
  assert.throws(() => codec.incottDpiToRaw(800, 0x3955), /sensor/);
  assert.throws(() => codec.incottRawToDpi(15, 0), /sensor/);
  assert.throws(() => codec.incottDpiWriteRequest(2, 1, 45000, 0x3395, bodyOf(REPLY_800)));
  assert.throws(() => codec.decodeIncottDpiReply(Uint8Array.of(0x82, 0, 0x80, 2, 1, 2, 3, 0), 0x3395));
});

test('Incott all native-supported stage and axis selectors are bounded before packet construction', () => {
  for (const stage of [-1, 6, 0.5, NaN, Infinity]) {
    assert.throws(() => codec.incottDpiReadRequest(stage, 1));
    assert.throws(() => codec.incottDpiWriteRequest(stage, 1, 800, 0x3395, bodyOf(REPLY_800)));
  }
  for (const axis of [-1, 3, 1.5, NaN, Infinity]) {
    assert.throws(() => codec.incottDpiReadRequest(0, axis));
    assert.throws(() => codec.incottDpiWriteRequest(0, axis, 800, 0x3395, bodyOf(REPLY_800)));
  }
  for (let stage = 0; stage < 6; stage++)
    for (let axis = 0; axis < 3; axis++) {
      assert.equal(codec.incottDpiReadRequest(stage, axis)[1], stage);
      assert.equal(codec.incottDpiReadRequest(stage, axis)[2], axis);
    }
});

test('Incott GET8F uses link-specific sensor offsets without defaulting unknown identities', () => {
  // Conflicting tag bytes intentionally establish which link selects which offset.
  const body = Uint8Array.of(0x8f, 1, 2, 2, 0xf0, 0xf1, 0xa5, 0xe7);
  const wired = codec.decodeIncottIdentity(body, 'wired');
  const wireless = codec.decodeIncottIdentity(body, 'receiver');
  assert.equal(wired.model, 'G23');
  assert.equal(wired.sensor, 0x3395);
  assert.equal(wired.is8kReceiver, false);
  assert.equal(wireless.sensor, 0x3950);
  assert.equal(wireless.is8kReceiver, true);
  for (const [modelId, model] of [
    [1, 'Ghero'],
    [3, 'G24'],
    [6, 'G29'],
    [8, 'G23V2'],
    [14, 'G23V2'],
    [9, 'FM23']
  ]) {
    const frame = Uint8Array.of(0x8f, 1, modelId, 0, 0xf0, 0, 0, 0);
    assert.equal(codec.decodeIncottIdentity(frame, 'wired').model, model);
  }
  const unknown = codec.decodeIncottIdentity(Uint8Array.of(0x8f, 1, 0xfe, 0, 0xee, 0xee, 0, 0), 'wired');
  assert.equal(unknown.sensor, null);
  assert.equal(unknown.model, null);
  assert.throws(() => codec.decodeIncottIdentity(Uint8Array.of(0x8f, 0, 2, 0, 0xf0, 0, 0, 0), 'wired'));
  assert.throws(() => codec.decodeIncottIdentity(body, 'bluetooth'));
  body.fill(0);
  assert.equal(wired.raw[2], 2);
});

test('Incott state queries have literal selectors and do not offer generic SET commands', () => {
  const expected = {
    identity: [0x8f, 0, 0, 0, 0, 0, 0, 0],
    stages: [0x83, 0, 0, 0, 0, 0, 0, 0],
    rate: [0x81, 0, 0, 0, 0, 0, 0, 0],
    online: [0x8e, 1, 0, 0, 0, 0, 0, 0],
    profile: [0x86, 9, 0, 0, 0, 0, 0, 0]
  };
  for (const [kind, frozen] of Object.entries(expected))
    assert.deepEqual([...codec.incottStateReadRequest(kind)], frozen);
  assert.throws(() => codec.incottStateReadRequest('reset'));
});

test('Incott GET83 validates count/active while retaining the three unknown native status bytes', () => {
  const raw = Uint8Array.of(0x83, 6, 5, 0xa5, 0xc6, 0xe7, 0x88, 0x99);
  const result = codec.decodeIncottStageState(raw);
  assert.equal(result.count, 6);
  assert.equal(result.active, 5);
  assert.deepEqual(result.raw, raw);
  assert.equal(codec.decodeIncottStageState(Uint8Array.of(0x83, 1, 0, 0, 0, 0, 0, 0)).active, 0);
  for (const [count, active] of [
    [0, 0],
    [7, 0],
    [6, 6],
    [1, 1]
  ])
    assert.throws(() => codec.decodeIncottStageState(Uint8Array.of(0x83, count, active, 0, 0, 0, 0, 0)));
});

test('Incott rate, online and profile decoding preserve the official index semantics', () => {
  for (const [index, rate] of [
    [0, 1000],
    [1, 500],
    [2, 250],
    [3, 125],
    [4, 8000],
    [5, 4000],
    [6, 2000]
  ]) {
    assert.equal(codec.decodeIncottRate(Uint8Array.of(0x81, index, 0, 0, 0, 0, 0, 0)), rate);
  }
  assert.throws(() => codec.decodeIncottRate(Uint8Array.of(0x81, 7, 0, 0, 0, 0, 0, 0)));
  assert.equal(codec.decodeIncottOnline(Uint8Array.of(0x8e, 0xa5, 0, 0, 0, 0, 1, 0)), true);
  assert.equal(codec.decodeIncottOnline(Uint8Array.of(0x8e, 0xa5, 0, 0, 0, 0, 0, 0)), false);
  assert.throws(() => codec.decodeIncottOnline(Uint8Array.of(0x8e, 0, 0, 0, 0, 0, 2, 0)));
  assert.equal(codec.decodeIncottProfile(Uint8Array.of(0x86, 9, 3, 0, 0, 0, 0xa5, 0xe7)), 3);
  assert.equal(codec.decodeIncottProfile(Uint8Array.of(0x86, 9, 0, 0, 0, 0, 0, 0)), 0);
  for (const raw of [
    [0x86, 8, 3, 0, 0, 0, 0, 0],
    [0x86, 9, 4, 0, 0, 0, 0, 0],
    [0x86, 9, 3, 1, 0, 0, 0, 0]
  ])
    assert.throws(() => codec.decodeIncottProfile(Uint8Array.from(raw)));
});

// Complete synthetic software frames: external Motion captures contain abbreviated prefixes only.
test('Incott Motion Sync literal GET/SET vectors accept exact off and preserve unknown raw bytes', () => {
  const request = codec.incottStateReadRequest('motion');
  assert.deepEqual([...request], [0x84, 4, 0, 0, 0, 0, 0, 0]);
  for (const value of [false, true])
    assert.deepEqual([...codec.incottMotionSyncWriteRequest(value)], [4, 4, Number(value), 0, 0, 0, 0, 0]);
  for (const invalid of [0, 1, 'true', null, undefined, {}, NaN])
    assert.throws(() => codec.incottMotionSyncWriteRequest(invalid), /Boolean/);
  for (let value = 0; value <= 255; value++) {
    const raw = Uint8Array.of(0x84, 4, value, 0xa1, 0xb2, 0xc3, 0xd4, 0xe5);
    for (const frame of [raw, Uint8Array.of(9, ...raw)])
      assert.deepEqual(codec.incottFeatureReply(viewOf(frame), request), raw);
    const reading = codec.decodeIncottMotionSync(raw);
    assert.equal(reading.current, value <= 1 ? value === 1 : undefined);
    assert.deepEqual(reading.raw, raw);
    raw.fill(0);
    assert.equal(reading.raw[7], 0xe5, 'decoder retains its own full raw body');
  }
  assert.deepEqual(codec.incottFeatureReply(viewOf(request), request), request, 'all-zero off is valid GET');
  for (const invalid of [
    [0x84, 0, 1, 0, 0, 0, 0, 0],
    [4, 4, 1, 0, 0, 0, 0, 0],
    [0x84, 4],
    [8, ...request],
    [...request, 0],
    [9, ...request, 0]
  ])
    assert.equal(codec.incottFeatureReply(viewOf(Uint8Array.from(invalid)), request), null);
  assert.throws(() => codec.decodeIncottMotionSync(Uint8Array.of(0x84, 0, 1, 0, 0, 0, 0, 0)), /selector/);
});
