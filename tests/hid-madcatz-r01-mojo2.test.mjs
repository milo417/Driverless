import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { MOJO2_R01_STATUS, parseMojo2Config, patchMojo2DpiDefaults, patchMojo2RateCode } from "../lib/protocols/madcatz-r01-mojo2-config.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/madcatz-r01-mojo2-vectors.json", import.meta.url)));
const original = fixture.originalText;
const expected = fixture.expected;
const error = code => exception => exception.code === code;

test("[source] original 1555-byte Cfg.ini digest and text are exact", () => {
  const bytes = Buffer.from(fixture.originalHex, "hex");
  assert.equal(bytes.length, 1555);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "fb4874a7964ab4872c8e4fdd8ed85ef1fbd3fb27342aa44627657cd4dfc22a77");
  assert.equal(parseMojo2Config(bytes).raw, original);
});

test("[source] selected M2 identity is isolated from the HUD family", () => {
  const config = parseMojo2Config(original);
  assert.equal(config.title, "MAD CATZ M.O.J.O. M2");
  assert.equal(config.version, "1.0.6");
  assert.deepEqual(config.identityCandidates, { vendorId: 0x0738, productId: 0x0c17, secondaryProductId: 0xbc10 });
  assert.equal(config.sensorId, 0x3335);
});

test("[source] six DPI defaults are transcribed independently from the original", () => {
  assert.deepEqual(parseMojo2Config(original).dpiDefaults, [400, 800, 1200, 2400, 3200, 6400]);
});

test("[source] original 18 color bytes remain distinct from DPI data", () => {
  assert.deepEqual(parseMojo2Config(original).colorsRaw, [255, 0, 0, 0, 0, 255, 0, 255, 0, 255, 255, 0, 0, 255, 255, 255, 0, 255]);
});

test("[source] default key records retain all four source bytes", () => {
  const buttons = parseMojo2Config(original).buttonDefaults;
  assert.equal(buttons.length, 10);
  assert.deepEqual(Array.from(buttons[0].bytes), [1, 0x11, 0, 1]);
  assert.deepEqual(Array.from(buttons[1].bytes), [1, 0x13, 0, 2]);
  assert.deepEqual(Array.from(buttons[5].bytes), [8, 0xaa, 0, 6]);
  assert.deepEqual(Array.from(buttons[9].bytes), [8, 0xa2, 0, 10]);
});

test("[source] declared KM does not invent missing key definitions", () => {
  const config = parseMojo2Config(original);
  assert.equal(config.declaredKeySlotsRaw, 12);
  assert.deepEqual(config.missingButtonDefaults, ["K11_1", "K12_1"]);
});

test("[source] rate values are driver configuration codes, not HID bytes", () => {
  const config = parseMojo2Config(original);
  assert.equal(config.rateCodeRaw, 4096);
  assert.deepEqual(config.rateCodes, [293, 592, 1280, 4096]);
});

test("[source] raw dimensions and default-level value stay uninterpreted", () => {
  const config = parseMojo2Config(original);
  for (const key of ["dmRaw", "mdnumRaw", "dpiHeightRaw", "defaultLevelRaw"]) assert.equal(config[key], expected[key]);
});

test("[source] DPI-default edit changes only the original DPI value span", () => {
  const expectedText = original.replace("DPI=400,800,1200,2400,3200,6400", "DPI=800,1600,2400,3200,6400,12000");
  assert.equal(patchMojo2DpiDefaults(original, [800, 1600, 2400, 3200, 6400, 12000]), expectedText);
});

test("[source] rate-code edit changes only DR", () => {
  assert.equal(patchMojo2RateCode(original, 0x500), original.replace("DR=0x1000", "DR=0x500"));
});

test("[source] unknown options are retained as data", () => {
  const entries = parseMojo2Config(original).entries;
  assert.deepEqual(entries.find(item => item.section === "OPT" && item.key === "APPDIR"), { section: "OPT", key: "APPDIR", value: "BY-COMBO3" });
  assert.deepEqual(entries.find(item => item.section === "MS" && item.key === "PSD"), { section: "MS", key: "PSD", value: "56,39,30,31" });
});

test("[synthetic] comments, unrelated fields, BOM and line endings survive editing", () => {
  const text = "\ufeff" + original.replace(/\r?\n/g, "\r\n") + "\r\n[Unrecognized]\r\nopaque = keep ; this text\r\n";
  const result = patchMojo2RateCode(text, 0x250);
  assert.equal(result, text.replace("DR=0x1000", "DR=0x250"));
  assert.equal(parseMojo2Config(text).raw, text);
});

test("[synthetic] value-span edits retain spacing and an absent final newline", () => {
  const text = original.replace("DR=0x1000", "  DR  =  0x1000  ").trimEnd();
  assert.equal(patchMojo2RateCode(text, 0x125), text.replace("0x1000  ", "0x125  "));
});

test("[synthetic] duplicate keys and sections fail case-insensitively", () => {
  assert.throws(() => parseMojo2Config(original.replace("DM=6", "DM=6\ndm=6")), error("duplicate"));
  assert.throws(() => parseMojo2Config(original + "\n[ms]\nextra=1\n"), error("duplicate"));
});

test("[synthetic] unknown rate codes are preserved without being enabled", () => {
  const text = original.replace("DR=0x1000", "DR=0x7777");
  assert.equal(parseMojo2Config(text).rateCodeRaw, 0x7777);
  assert.throws(() => patchMojo2RateCode(text, 0x7777), error("enum"));
  assert.throws(() => patchMojo2RateCode(original, 125), error("enum"));
});

test("[synthetic] explicit RATE configuration overrides native fallback only", () => {
  const text = original.replace("DR=0x1000", "RATE4=0x4444\nDR=0x1000");
  assert.deepEqual(parseMojo2Config(text).rateCodes, [0x125, 0x250, 0x500, 0x4444]);
  assert.equal(patchMojo2RateCode(text, 0x4444), text.replace("DR=0x1000", "DR=0x4444"));
});

test("[synthetic] identity/version mismatch cannot expand admission to another model", () => {
  for (const [before, after] of [["M.O.J.O. M2", "M.O.J.O 7+"], ["Ver=1.0.6", "Ver=1.0.7"], ["0x0C17", "0x0C19"], ["0xBC10", "0x1C02"], ["Sensor = 0x3335", "Sensor = 0x3395"]]) {
    assert.throws(() => parseMojo2Config(original.replace(before, after)), error("identity"));
  }
});

test("[synthetic] malformed integer and list values fail without partial parsing", () => {
  for (const text of [
    original.replace("DM=6", "DM=6x"), original.replace("DPIH=14", "DPIH=-1"),
    original.replace("DM=6", "DM=7"), original.replace("400,800,1200,2400,3200,6400", "400,800"),
    original.replace("400,800,1200,2400,3200,6400", "0,800,1200,2400,3200,6400"),
    original.replace("DR=0x1000", "DR=4294967296"), original.replace("DPIH=14", "DPIH=1.5"),
  ]) assert.throws(() => parseMojo2Config(text));
});

test("[synthetic] opaque button bytes are retained while wrong record lengths fail", () => {
  const text = original.replace("K1_1=0x01,0x11,0x00,0x01", "K1_1=0xEF,0xCD,0xAB,0x01");
  assert.deepEqual(Array.from(parseMojo2Config(text).buttonDefaults[0].bytes), [0xef, 0xcd, 0xab, 1]);
  assert.equal(patchMojo2RateCode(text, 0x500).includes("K1_1=0xEF,0xCD,0xAB,0x01"), true);
  assert.throws(() => parseMojo2Config(text.replace("0xEF,0xCD,0xAB,0x01", "0xEF,0xCD,0xAB")), error("length"));
  assert.throws(() => parseMojo2Config(text.replace("0xEF,0xCD,0xAB,0x01", "256,0,0,1")), error("value"));
});

test("[synthetic] missing fields and malformed INI fail", () => {
  assert.throws(() => parseMojo2Config(original.replace(/VID= 0x0738\r?\n/, "")), error("missing"));
  assert.throws(() => parseMojo2Config("before-section=1\n" + original), error("format"));
  assert.throws(() => parseMojo2Config(original + "\nmalformed\n"), error("format"));
});

test("[synthetic] DPI edits reject holes, bad values and changed dimensions", () => {
  for (const value of [[], [1, 2, 3, 4, 5], Array(6), [0, 1, 2, 3, 4, 5], [Infinity, 1, 2, 3, 4, 5], [4294967296, 1, 2, 3, 4, 5], [1.5, 1, 2, 3, 4, 5]]) {
    assert.throws(() => patchMojo2DpiDefaults(original, value));
  }
});

test("[synthetic] encoding, control-character and size errors fail", () => {
  assert.throws(() => parseMojo2Config(Uint8Array.of(0xff, 0xfe, 0x61, 0)), error("encoding"));
  assert.throws(() => parseMojo2Config(original + "\0"), error("format"));
  assert.throws(() => parseMojo2Config(" ".repeat(262145)), error("length"));
});

test("[synthetic] configuration-only status exposes no live transport", () => {
  assert.equal(MOJO2_R01_STATUS, "offline-config-only");
  assert.equal(parseMojo2Config(original).status, "offline-config-only");
});
