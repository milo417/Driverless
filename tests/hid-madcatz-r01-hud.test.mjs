import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  HUD_R01_STATUS, buildHudReadPlan, decodeHudKeys, decodeHudQueryAck, decodeHudReply, decodeHudSensor,
  encodeHudKeys, encodeHudProfile, encodeHudRate, encodeHudSensor, patchHudButton, patchHudCurrentLevel, patchHudDpi,
} from "../lib/protocols/madcatz-r01-hud-codec.ts";
import { patchHudProfileName, readHudProfile } from "../lib/protocols/madcatz-r01-hud-profile.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/madcatz-r01-hud-vectors.json", import.meta.url)));
const fromHex = text => Uint8Array.from(Buffer.from(text, "hex"));
const hex = bytes => Buffer.from(bytes).toString("hex");
const sensor = () => fromHex(fixture.embedded.sensor.hex);
const keys = () => fromHex(fixture.embedded.keys.hex);
const capture = data => ({ ok: true, data });
const error = code => exception => exception.code === code;

test("[source] embedded sensor FieldRVA digest and known DPI values", () => {
  const input = sensor();
  assert.equal(createHash("sha256").update(input).digest("hex"), fixture.embedded.sensor.sha256);
  const decoded = decodeHudSensor(input);
  assert.equal(decoded.profileId, 1);
  assert.equal(decoded.enabledMask, 15);
  assert.equal(decoded.currentLevel, 2);
  assert.deepEqual(decoded.dpiX, [800, 1600, 3200, 6400, 0, 0, 0, 0]);
  assert.deepEqual(decoded.dpiY, [800, 1600, 3200, 6400, 0, 0, 0, 0]);
  assert.equal(decoded.indicationTypeRaw, 3);
});

test("[source] sensor packet equals independent x86 arithmetic", () => {
  assert.equal(hex(encodeHudSensor(sensor())), fixture.derived.sensorReportHex);
});

test("[source] DPI patch uses source 200-unit positions without touching other bytes", () => {
  const input = sensor();
  const actual = patchHudDpi(input, 2, 1000, 2200);
  const expected = sensor();
  expected[8] = 5;
  expected[16] = 11;
  assert.deepEqual(actual, expected);
  assert.deepEqual(input, sensor());
});

test("[source] current level uses source byte 22", () => {
  const expected = sensor();
  expected[22] = 4;
  assert.deepEqual(patchHudCurrentLevel(sensor(), 4), expected);
});

for (const [hz, expected] of [[125, "06090308f700000000"], [250, "06090304fb00000000"], [500, "06090302fd00000000"], [1000, "06090301fe00000000"]]) {
  test(`[source] native rate ${hz} golden vector`, () => assert.equal(hex(encodeHudRate(3, hz)), expected));
}

test("[source] profile write has interleaved complement bytes", () => {
  assert.equal(hex(encodeHudProfile(2, 5)), "0c0a02fd05fa00000000");
});

test("[source] embedded button map distinguishes backward and forward", () => {
  const decoded = decodeHudKeys(keys());
  assert.equal(decoded.buttons.length, 30);
  assert.deepEqual(decoded.buttons[0], { slot: 0, functionCode: 2, modifierRaw: 0, keyIndexRaw: 0 });
  assert.equal(decoded.buttons[11].functionCode, 6);
  assert.equal(decoded.buttons[12].functionCode, 5);
  assert.equal(decoded.buttons[19].functionCode, 16);
});

test("[source] two key frames match independent source-derived chunks", () => {
  const actual = encodeHudKeys(keys());
  assert.deepEqual(actual.map(hex), fixture.derived.keysReportHex);
  assert.deepEqual(actual.map(item => [item.length, item[1], item[3]]), [[95, 64, 0], [95, 36, 1]]);
});

test("[source] Fn frames differ only in report ID", () => {
  const expected = fixture.derived.keysReportHex.map(fromHex);
  expected.forEach(frame => { frame[0] = 0x18; });
  assert.deepEqual(encodeHudKeys(keys(), true), expected);
});

for (const [kind, profile, expected] of [
  ["profile", 0, "a00c0a0000000000"], ["sensor", 3, "a004380003000000"],
  ["rate", 3, "a006090003000000"], ["keys", 3, "a0085d0003000000"],
  ["keysFn", 3, "a0185d0003000000"], ["oneProfile", 3, "a00aff0003000000"],
]) {
  test(`[source] ${kind} read selection vector`, () => assert.equal(hex(buildHudReadPlan(kind, profile).request), expected));
}

test("[source] profile GET ABI count is adjacent to ID, unlike write framing", () => {
  const decoded = decodeHudReply("profile", capture(fromHex("0c0a0205deadbeef1234")), 2);
  assert.equal(decoded.profileCount, 5);
  assert.equal(hex(decoded.unknownTail), "deadbeef1234");
});

test("[synthetic] sensor reply preserves unusual fields and unverified tail", () => {
  const reply = fromHex(fixture.derived.sensorReportHex);
  reply[6] = 0x9a;
  reply[24] = 0;
  reply[55] = 0xe7;
  const decoded = decodeHudReply("sensor", capture(reply), 1);
  assert.equal(decoded.sensor.reserved, 0x9a);
  assert.equal(decoded.sensor.currentLevel, 0);
  assert.equal(decoded.unknownTail.at(-1), 0xe7);
  assert.deepEqual(decoded.raw, reply);
});

test("[synthetic] aggregate read follows independent CIL offsets and preserves 255 bytes", () => {
  const raw = new Uint8Array(255).fill(0xee);
  raw.set([0x0a, 0xff, 3, 4]);
  raw.set(sensor().subarray(1), 5);
  raw.set(keys().subarray(1), 65);
  raw.set(keys().subarray(1), 157);
  const decoded = decodeHudReply("oneProfile", capture(raw), 3);
  assert.equal(decoded.hz, 250);
  assert.equal(decoded.sensor.profileId, 3);
  assert.equal(decoded.sensor.currentLevel, 2);
  assert.equal(decoded.keys.buttons[11].functionCode, 6);
  assert.equal(decoded.keysFn.buttons[19].functionCode, 16);
  assert.equal(decoded.lightRaw.length, 9);
  assert.deepEqual(decoded.raw, raw);
  assert.deepEqual(decoded.unknownTail, new Uint8Array(8).fill(0xee));
});

test("[synthetic] unknown rate remains unknown", () => {
  assert.equal(decodeHudReply("rate", capture(fromHex("0609017f0000000000")), 1).hz, null);
});

test("[synthetic] acknowledgment status and report identity are validated", () => {
  assert.equal(hex(decodeHudQueryAck(capture(fromHex("a001deadbeef1234")))), "a001deadbeef1234");
  assert.throws(() => decodeHudQueryAck(capture(fromHex("a000000000000000"))), error("ack"));
  assert.throws(() => decodeHudQueryAck(capture(fromHex("0401000000000000"))), error("identity"));
});

test("[synthetic] transport and disconnect failures cannot yield stale state", () => {
  for (const parse of [result => decodeHudReply("sensor", result, 1), decodeHudQueryAck]) {
    assert.throws(() => parse({ ok: false, data: sensor() }), error("transport"));
    assert.throws(() => parse({ ok: true, disconnected: true, data: sensor() }), error("disconnected"));
    assert.throws(() => parse({ ok: true }), error("length"));
  }
});

test("[synthetic] wrong response ID and profile fail", () => {
  const raw = fromHex(fixture.derived.sensorReportHex);
  assert.throws(() => decodeHudReply("sensor", capture(raw), 2), error("identity"));
  raw[0] = 6;
  assert.throws(() => decodeHudReply("sensor", capture(raw), 1), error("identity"));
});

test("[synthetic] exact lengths reject truncated and oversized inputs", () => {
  for (const [size, parse] of [[48, decodeHudSensor], [91, decodeHudKeys], [8, input => decodeHudQueryAck(capture(input))], [255, input => decodeHudReply("oneProfile", capture(input))]]) {
    for (const length of [0, size - 1, size + 1]) assert.throws(() => parse(new Uint8Array(length)), error("length"));
  }
});

test("[synthetic] DPI bounds and step checks reject wrapping and unknown UI slots", () => {
  for (const value of [0, 199, 201, 51200, NaN, Infinity]) assert.throws(() => patchHudDpi(sensor(), 0, value, 800), error("value"));
  for (const slot of [-1, 4, 8, 0.5]) assert.throws(() => patchHudDpi(sensor(), slot, 800, 800), error("value"));
});

test("[synthetic] disabled or invalid current levels fail encoding", () => {
  const raw = sensor();
  raw[3] = 1;
  assert.throws(() => patchHudCurrentLevel(raw, 2), error("value"));
  assert.throws(() => encodeHudSensor(raw), error("value"));
  raw[22] = 0;
  assert.throws(() => encodeHudSensor(raw), error("value"));
});

test("[synthetic] 2000-Hz ambiguity and unsupported values stay closed", () => {
  for (const hz of [2000, 8000, 0, NaN]) assert.throws(() => encodeHudRate(1, hz), error("enum"));
  assert.throws(() => encodeHudProfile(6, 5), error("value"));
  assert.throws(() => buildHudReadPlan("profile", 1), error("value"));
  assert.throws(() => buildHudReadPlan("firmware", 1), error("enum"));
});

test("[synthetic] button edit retains other unknown entries and excludes RF actions", () => {
  const original = keys();
  original.set([0xef, 0xab, 0xcd], 1 + 8 * 3);
  const modified = patchHudButton(original, 0, "right");
  assert.deepEqual(modified.slice(4), original.slice(4));
  assert.deepEqual(Array.from(modified.slice(1, 4)), [3, 0, 0]);
  assert.throws(() => patchHudButton(original, 0, "RFModeKeying"), error("enum"));
  assert.throws(() => patchHudButton(original, 30, "left"), error("value"));
});

const profile = '{\n "ProfileId":1, "ProfileName":"Test", "Sensor":{"DpiX":18446744073709551615,"DpiY":537921540}, "Unknown":{"large":9007199254740993,"arr":[true,null,"a\\\"b"]}\n}';

test("[synthetic] profile UInt64 is lossless and DPI words use little-endian bytes", () => {
  const actual = readHudProfile(profile);
  assert.equal(actual.dpiWordX, 18446744073709551615n);
  assert.deepEqual(actual.dpiX, Array(8).fill(51000));
  assert.deepEqual(actual.dpiY, [800, 1600, 3200, 6400, 0, 0, 0, 0]);
});

test("[synthetic] profile name edit preserves every unrelated byte and numeric lexeme", () => {
  assert.equal(patchHudProfileName(profile, 'New "Name"'), profile.replace('"Test"', '"New \\"Name\\""'));
});

test("[synthetic] profile parser accepts UTF-8 input without changing it", () => {
  assert.equal(readHudProfile(new TextEncoder().encode(profile)).raw, profile);
});

test("[synthetic] malformed profile syntax, duplicate properties, and precision hazards fail", () => {
  for (const text of [profile + 'x', profile.replace('"ProfileId":1', '"ProfileId":1,"ProfileId":2'), profile.replace('18446744073709551615', '18446744073709551616'), profile.replace('537921540', '1e3'), profile.replace('[true,null', '[true,,null'), '{}', '[]', '{"bad":01}', '{"bad":"\\q"}']) {
    assert.throws(() => readHudProfile(text), error("profile-format"));
  }
});

test("[synthetic] profile resource limits and malformed UTF-8 fail", () => {
  assert.throws(() => readHudProfile(' '.repeat(1048577)), error("profile-format"));
  assert.throws(() => readHudProfile('{"x":' + '['.repeat(34) + '0' + ']'.repeat(34) + '}'), error("profile-format"));
  assert.throws(() => readHudProfile(Uint8Array.of(0xc0, 0xaf)), error("profile-format"));
  assert.throws(() => patchHudProfileName(profile, "\u0000"), error("profile-format"));
});

test("[synthetic] code remains explicitly offline and never registers a device", () => {
  assert.equal(HUD_R01_STATUS, "offline-unregistered");
});
