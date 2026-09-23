import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadBitdoR8Readonly } from "./helpers/bitdo-r8-load-readonly.mjs";

const api = await loadBitdoR8Readonly();
const fixture = JSON.parse(await readFile(new URL("./fixtures/bitdo-r8-macos-readonly.json", import.meta.url), "utf8"));
const dpi = () => Uint8Array.from(Buffer.from(fixture.dpi.hex, "hex"));
const rate = () => Uint8Array.from(Buffer.from(fixture.rate.hex, "hex"));
const parseDpi = api.parseBitdoR8MacosDpiCallbackBody;
const parseRate = api.parseBitdoR8MacosRateCallbackBody;

test("DPI words and prefix match the independently transcribed fixture", () => {
  const parsed = parseDpi(dpi());
  assert.equal(parsed.prefixWordLE, fixture.dpi.expectedPrefixWordLE);
  assert.deepEqual(parsed.rawValuesLE, fixture.dpi.expectedRawValuesLE);
});

test("rate count, opaque prefix and words match the fixture", () => {
  const parsed = parseRate(rate());
  assert.equal(parsed.countByte, fixture.rate.expectedCountByte);
  assert.equal(parsed.prefixByte1, fixture.rate.expectedPrefixByte1);
  assert.deepEqual(parsed.rawValuesLE, fixture.rate.expectedRawValuesLE);
});

test("all unused body bytes and tail bytes are preserved", () => {
  assert.equal(Buffer.from(parseDpi(dpi()).copyBytes()).toString("hex"), fixture.dpi.hex);
  assert.equal(Buffer.from(parseRate(rate()).copyBytes()).toString("hex"), fixture.rate.hex);
});

test("source minimum lengths are enforced", () => {
  assert.throws(() => parseDpi(dpi().subarray(0, 17)), RangeError);
  assert.throws(() => parseRate(rate().subarray(0, 15)), RangeError);
  assert.equal(parseDpi(dpi().subarray(0, 18)).rawValuesLE.length, 6);
  assert.equal(parseRate(rate().subarray(0, 16)).rawValuesLE.length, 6);
});

test("rate values cannot extend beyond the supplied body", () => {
  const body = rate().subarray(0, 16);
  body[0] = 7;
  assert.throws(() => parseRate(body), /exceed the callback body/);
});

test("the source zero-count branch yields no values", () => {
  const body = rate();
  body[0] = 0;
  assert.deepEqual(parseRate(body).rawValuesLE, []);
  assert.deepEqual(parseRate(body).copyBytes(), body);
});

test("source helper offset arithmetic rejects 127 entries", () => {
  const body = new Uint8Array(300);
  body[0] = 127;
  assert.throws(() => parseRate(body), /byte-offset bound/);
  body[0] = 126;
  assert.deepEqual(parseRate(body.subarray(0, 256)).rawValuesLE, Array(126).fill(0));
});

test("input mutation cannot alter a parsed snapshot", () => {
  const body = dpi();
  const parsed = parseDpi(body);
  body.fill(0);
  assert.deepEqual(parsed.rawValuesLE, fixture.dpi.expectedRawValuesLE);
  assert.equal(Buffer.from(parsed.copyBytes()).toString("hex"), fixture.dpi.hex);
});

test("returned byte copies are isolated across reads and instances", () => {
  const first = parseRate(rate());
  const second = parseRate(rate());
  first.copyBytes().fill(0);
  assert.equal(Buffer.from(first.copyBytes()).toString("hex"), fixture.rate.hex);
  assert.deepEqual(first.copyBytes(), second.copyBytes());
  assert.notEqual(first.copyBytes(), second.copyBytes());
});

test("parsed objects and values are frozen", () => {
  const parsed = parseDpi(dpi());
  assert.ok(Object.isFrozen(parsed));
  assert.ok(Object.isFrozen(parsed.rawValuesLE));
  assert.throws(() => { parsed.rawValuesLE[0] = 0; }, TypeError);
});

test("subarray boundaries are respected and non-byte inputs fail", () => {
  const backing = new Uint8Array(dpi().length + 4);
  backing.set(dpi(), 2);
  assert.deepEqual(parseDpi(backing.subarray(2, backing.length - 2)).rawValuesLE, fixture.dpi.expectedRawValuesLE);
  for (const value of [null, undefined, [], new DataView(new ArrayBuffer(24))]) {
    assert.throws(() => parseDpi(value), TypeError);
    assert.throws(() => parseRate(value), TypeError);
  }
});

test("exports admit no device, writer, live session or support claim", () => {
  assert.deepEqual(Object.keys(api).sort(), [
    "BITDO_R8_MACOS_READONLY_SOURCE",
    "parseBitdoR8MacosDpiCallbackBody",
    "parseBitdoR8MacosRateCallbackBody",
  ]);
  assert.equal(api.BITDO_R8_MACOS_READONLY_SOURCE.sha256, fixture.sourceSha256);
  assert.equal(api.BITDO_R8_MACOS_READONLY_SOURCE.deviceAdmission, false);
  assert.equal(api.BITDO_R8_MACOS_READONLY_SOURCE.writesImplemented, false);
  assert.equal(api.BITDO_R8_MACOS_READONLY_SOURCE.hardwareVerified, false);
});
