import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadCherryModule } from "./helpers/cherry-r01-load-ts.mjs";

const codec = await loadCherryModule("cherry-r01-mw5500-codec.ts");
const images = await loadCherryModule("cherry-r01-mw5500-images.ts");
const fixture = JSON.parse(readFileSync(new URL("./fixtures/cherry-r01-mw5500-vectors.json", import.meta.url), "utf8"));

for (const vector of fixture.vectors) {
  test(`[source] ${vector.id}`, () => {
    const result = codec[vector.method](...vector.args);
    assert.deepEqual(Array.from(result.logical), vector.expected);
    assert.deepEqual(Array.from(result.data), vector.expected.slice(1));
    assert.equal(result.reportId, 0);
    assert.equal(result.effect, "setting-candidate");
  });
}

for (const vector of fixture.reads) {
  test(`[source] read ${vector.block} uses eight payload bytes`, () => {
    const result = codec.buildCherryReadRequest(vector.block);
    assert.equal(result.logical.length, 65);
    assert.deepEqual(Array.from(result.data), vector.expectedData);
    assert.ok(result.logical.slice(9).every((b) => b === 0));
    assert.equal(result.effect, "read-request");
  });
}

test("[source] parameter fields follow independent sparse bytes", () => {
  const raw = new Uint8Array(64);
  raw.set([8, 0xee, 0xb5, 6]);
  raw.set([0x20, 3, 0x40, 6, 0x60, 9, 0x80, 12, 0, 25, 0, 50], 9);
  raw.set([1, 18, 1, 0x12, 0x34, 0x56], 25);
  raw.set([0xfe, 0xdc, 0xba], 43);
  const result = images.decodeCherryParameterImage(raw);
  assert.deepEqual(result.dpiValues, [800, 1600, 2400, 3200, 6400, 12800]);
  assert.deepEqual(result.dpiColors[0], [18, 52, 86]);
  assert.deepEqual(result.dpiColors[5], [254, 220, 186]);
  assert.equal(result.keyResponseCode, 8);
  assert.equal(result.dpiCountCode, 6);
  assert.equal(result.sleepTimeCode, 18);
  assert.equal(result.lodCode, 1);
  assert.equal(result.moveWakeupCode, 1);
  assert.equal(result.sensorFlags.mode, 2);
  assert.equal(result.sensorFlags.motionSync, true);
  assert.equal(result.sensorFlags.ripple, true);
  assert.equal(result.sensorFlags.longDistance, true);
});

test("[source] runtime fields and packed battery", () => {
  const raw = new Uint8Array(64);
  raw.set([8, 3, 7, 4, 2, 0xaa, 0xbb, 0xd7]);
  const result = images.decodeCherryRuntimeImage(raw);
  assert.deepEqual([result.rateCode, result.dpiIndexCode, result.lightEffectCode, result.brightnessCode, result.speedCode], [8, 3, 7, 4, 2]);
  assert.equal(result.batteryPercent, 87);
  assert.equal(result.charging, true);
});

test("[source] key byte order and signed angle", () => {
  const raw = new Uint8Array(64);
  raw.set([0xf0, 0, 0, 2], 12);
  raw.set([0xa1, 0xb2, 0xc3, 0xfe], 36);
  raw[52] = 0xf6;
  const result = images.decodeCherryKeyImage(raw);
  assert.deepEqual(result.keys[0], { index: 0, code3: 240, code2: 0, code1: 0, type: 2 });
  assert.deepEqual(result.keys[6], { index: 6, code3: 161, code2: 178, code1: 195, type: 254 });
  assert.equal(result.sensorAngleCode, -10);
});

test("[synthetic] source provenance stays offline", () => {
  assert.equal(codec.cherryMw5500Evidence.sourceSha256, fixture.sourceSha256);
  assert.equal(codec.cherryMw5500Evidence.registered, false);
  assert.equal(codec.cherryMw5500Evidence.hardwareVerified, false);
  assert.equal(codec.cherryMw5500Evidence.status, "offline-only");
});

test("[synthetic] DPI width and slot guards", () => {
  for (const value of [-1, 65536, NaN, Infinity, 1.1, "800"]) assert.throws(() => codec.encodeCherryDpi(0, value));
  for (const index of [-1, 6, NaN, 1.1]) assert.throws(() => codec.encodeCherryDpi(index, 800));
  assert.equal(codec.encodeCherryDpi(5, 65535).data[3], 255);
});

test("[synthetic] enum and byte guards", () => {
  for (const code of [0, 3, 16, 255, "8", undefined]) assert.throws(() => codec.encodeCherryRateCode(code));
  assert.throws(() => codec.encodeCherryByteSetting("moveWakeup", 2));
  assert.throws(() => codec.encodeCherryByteSetting("unknown", 1));
  assert.throws(() => codec.encodeCherryByteSetting("sleepTimeCode", 256));
  assert.throws(() => codec.buildCherryReadRequest("firmware-write"));
  assert.throws(() => codec.encodeCherryDpiIndex(6));
});

test("[synthetic] RGB is exact-width bytes", () => {
  for (const rgb of [[], [1, 2], [1, 2, 3, 4], [256, 0, 0], [-1, 0, 0], [1.5, 2, 3], null]) {
    assert.throws(() => codec.encodeCherryDpiColor(0, rgb));
  }
});

test("[synthetic] calling patch preserves six unrelated bits", () => {
  assert.equal(codec.encodeCherryCallingMode(0xfd, { button5: false, button6: true }).logical[4], 0xfe);
  assert.throws(() => codec.encodeCherryCallingMode(0, { button7: true }));
  assert.throws(() => codec.encodeCherryCallingMode(0, { button5: 1 }));
  assert.throws(() => codec.encodeCherryCallingMode(256, {}));
  assert.throws(() => codec.encodeCherryCallingMode(0, null));
});

test("[synthetic] sensor patch preserves device bit and unknown mode", () => {
  assert.equal(codec.encodeCherrySensorFlags(0xd0, { motionSync: true }).logical[4], 0xd1);
  assert.equal(codec.encodeCherrySensorFlags(0xff, { mode: 0, ripple: false }).logical[4], 0x3b);
  assert.throws(() => codec.encodeCherrySensorFlags(0, { mode: 3 }));
  assert.throws(() => codec.encodeCherrySensorFlags(0, { mode: undefined }));
  assert.throws(() => codec.encodeCherrySensorFlags(0, { unknown: true }));
  assert.throws(() => codec.encodeCherrySensorFlags(0, { motionSync: 1 }));
});

test("[synthetic] setting decoder retains unknown bytes", () => {
  const raw = Uint8Array.from([0, 3, 9, 2, 32, 3, 0xaa, 0xbb, 0xcc]);
  const result = codec.inspectCherrySettingFrame(raw);
  assert.equal(result.kind, "dpi");
  assert.equal(result.value, 800);
  assert.deepEqual(result.raw, raw);
  raw[8] = 0;
  assert.equal(result.raw[8], 0xcc);
});

test("[synthetic] unknown command and malformed response stay untrusted", () => {
  const errorLike = Uint8Array.from([0, 0xff, 0xee, 0, 1, 2, 3, 4, 5]);
  const result = codec.inspectCherrySettingFrame(errorLike);
  assert.equal(result.kind, "unknown");
  assert.deepEqual(result.raw, errorLike);
  assert.throws(() => codec.inspectCherrySettingFrame(new Uint8Array(8)));
  assert.throws(() => codec.inspectCherrySettingFrame(new Uint8Array(10)));
  assert.throws(() => codec.inspectCherrySettingFrame(Uint8Array.from([1, 3, 9, 2, 32, 3, 0, 0, 0])));
});

test("[synthetic] parameter DataView respects offset and owns bytes", () => {
  const backing = new Uint8Array(80).fill(0xa5);
  backing[17] = 0x20;
  backing[18] = 3;
  const result = images.decodeCherryParameterImage(new DataView(backing.buffer, 8, 64));
  assert.equal(result.dpiValues[0], 800);
  assert.equal(result.raw[1], 0xa5);
  backing[9] = 0;
  assert.equal(result.raw[1], 0xa5);
});

test("[synthetic] frame DataView respects offset", () => {
  const backing = new Uint8Array(20);
  backing.set([0, 3, 9, 2, 32, 3, 0, 0, 0], 3);
  assert.equal(codec.inspectCherrySettingFrame(new DataView(backing.buffer, 3, 9)).value, 800);
});

test("[synthetic] all image parsers reject truncation and oversized buffers", () => {
  for (const parser of [images.decodeCherryParameterImage, images.decodeCherryRuntimeImage, images.decodeCherryKeyImage]) {
    for (const length of [0, 1, 8, 63, 65, 128]) assert.throws(() => parser(new Uint8Array(length)));
    assert.throws(() => parser(Array(64).fill(0)));
  }
});

test("[synthetic] unknown incoming enums are preserved", () => {
  const flags = images.decodeCherrySensorFlags(0xff);
  assert.equal(flags.mode, undefined);
  assert.equal(flags.modeBits, 3);
  assert.equal(flags.raw, 255);
  const raw = new Uint8Array(64).fill(255);
  const runtime = images.decodeCherryRuntimeImage(raw);
  assert.equal(runtime.batteryPercent, undefined);
  assert.equal(runtime.batteryCode, 127);
  assert.equal(runtime.rateCode, 255);
  assert.equal(images.decodeCherryParameterImage(raw).dpiCountCode, 255);
  assert.equal(images.decodeCherryKeyImage(raw).keys[0].type, 255);
});

test("[synthetic] independent payload copies cannot alter logical requests", () => {
  const candidate = codec.encodeCherryDpi(0, 800);
  candidate.data[3] = 0;
  assert.equal(candidate.logical[4], 32);
  const request = codec.buildCherryReadRequest("parameters-64");
  request.logical[2] = 0;
  assert.equal(request.data[1], 64);
});
