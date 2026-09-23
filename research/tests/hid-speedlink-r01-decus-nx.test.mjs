import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { loadSpeedlinkTypeScript } from "./helpers/speedlink-r01-loader.mjs";

const api = await loadSpeedlinkTypeScript("research/protocols/speedlink-r01-decus-nx-offline.ts");
const config = readFileSync(new URL("./fixtures/speedlink-r01-decus-config.bin", import.meta.url));
const reset = readFileSync(new URL("./fixtures/speedlink-r01-decus-reset.bin", import.meta.url));
const read = api.readDecusNxOfflineConfig;
const mutate = (from, to) => Buffer.from(config.toString("latin1").replace(from, to), "latin1");
const error = (code) => (value) => value instanceof api.DecusNxParseError && value.code === code;

test("frozen INI fixture bytes match both recorded source hashes", () => {
  assert.equal(createHash("sha256").update(config).digest("hex"), api.DECUS_NX_EVIDENCE.configSha256);
  assert.equal(createHash("sha256").update(reset).digest("hex"), api.DECUS_NX_EVIDENCE.resetSha256);
});
test("shared DPI reads fixed source indices without inventing DPI units", () => {
  assert.deepEqual(read(config).sharedDpi, {
    section: "ShareData", selectedStageRaw: 1, stageIndicesRaw: [5, 10, 13, 15, 16, 22],
    enabledRaw: [1, 1, 1, 1, 1, 1], dpiUnits: "unknown",
  });
});
test("source profile names remain distinct from UI labels", () => {
  assert.deepEqual(read(config).profiles, { count: 4, currentIndexRaw: 0, names: ["Office", "Game I", "Game II", "Game III"] });
});
test("reset marker differs while its shared indices are independently fixed", () => {
  const result = read(reset);
  assert.equal(result.modelMarker, "DECUS NX");
  assert.deepEqual(result.sharedDpi.stageIndicesRaw, [5, 10, 13, 15, 16, 22]);
});
test("Config0 leftovers never override ShareData DPI", () => {
  assert.equal(Buffer.from(read(config).copyRawValue("Config0", "DPI_LEVEL")).toString(), "0");
  assert.equal(read(config).sharedDpi.selectedStageRaw, 1);
});
test("an extra Config4 remains preserved and is not a fifth active name", () => {
  const result = read(config);
  assert.equal(result.profiles.names.length, 4);
  assert.equal(Buffer.from(result.copyRawValue("Config4", "K2")).toString(), "50");
});
test("non-default raw indices and enable values are preserved without guessed limits", () => {
  const modified = mutate("DPI_SET0=5", "DPI_SET0=65535");
  const result = read(Buffer.from(modified.toString("latin1").replace("DPI_SET_EN0=1", "DPI_SET_EN0=7"), "latin1"));
  assert.equal(result.sharedDpi.stageIndicesRaw[0], 65535);
  assert.equal(result.sharedDpi.enabledRaw[0], 7);
});
test("zero and the reader's largest safe integer remain raw values", () => {
  assert.equal(read(mutate("DPI_SET0=5", "DPI_SET0=0")).sharedDpi.stageIndicesRaw[0], 0);
  assert.equal(read(mutate("DPI_SET0=5", "DPI_SET0=9007199254740991")).sharedDpi.stageIndicesRaw[0], Number.MAX_SAFE_INTEGER);
});
test("invalid numeric syntax and unsafe integers fail without coercion", () => {
  for (const value of ["-1", "1.5", "0x10", "NaN", "5x", "9007199254740992"]) {
    assert.throws(() => read(mutate("DPI_SET0=5", `DPI_SET0=${value}`)), error("invalid-integer"));
  }
});
test("unknown fields and original non-ASCII bytes survive byte-for-byte", () => {
  const modified = Buffer.concat([config, Buffer.from("\n[Unknown]\nOpaque=\x81\xfe\n", "latin1")]);
  const result = read(modified);
  assert.deepEqual(Buffer.from(result.copySourceBytes()), modified);
  assert.deepEqual([...result.copyRawValue("Unknown", "Opaque")], [129, 254]);
});
test("dotted unknown sections isolate same-name DPI fields and preserve raw records", () => {
  const modified = Buffer.concat([config, Buffer.from("\n[Future.Settings]\nDPI_SET0=901\nDPI_SET_EN0=0\nDPI_LEVEL=4\nOpaque=\x81\xfe\n", "latin1")]);
  const result = read(modified);
  assert.deepEqual(result.sharedDpi.stageIndicesRaw, [5, 10, 13, 15, 16, 22]);
  assert.deepEqual(result.sharedDpi.enabledRaw, [1, 1, 1, 1, 1, 1]);
  assert.equal(result.sharedDpi.selectedStageRaw, 1);
  assert.equal(Buffer.from(result.copyRawValue("ShareData", "DPI_SET0")).toString(), "5");
  assert.equal(Buffer.from(result.copyRawValue("future.settings", "dpi_set0")).toString(), "901");
  assert.deepEqual([...result.copyRawValue("Future.Settings", "Opaque")], [129, 254]);
  const headingLine = modified.toString("latin1").split(/\r\n|\n|\r/).indexOf("[Future.Settings]") + 1;
  assert.ok(headingLine > 0);
  assert.deepEqual(result.entries.find((entry) => entry.section === "Future.Settings" && entry.key === "DPI_SET0"),
    { section: "Future.Settings", key: "DPI_SET0", line: headingLine + 1 });
  assert.ok(!result.unparsedLines.includes(headingLine));
  assert.deepEqual(Buffer.from(result.copySourceBytes()), modified);
});
test("unknown dotted-section fields cannot fill missing ShareData fields", () => {
  const text = config.toString("latin1");
  const start = text.indexOf("[ShareData]");
  assert.ok(start > 0);
  for (const [key, original] of [["DPI_SET0", "5"], ["DPI_SET_EN0", "1"], ["DPI_LEVEL", "1"]]) {
    const shared = text.slice(start).replace(`${key}=${original}`, `REMOVED_${key}=${original}`);
    assert.notEqual(shared, text.slice(start));
    const modified = Buffer.from(text.slice(0, start) + shared + `\n[Future.Settings]\n${key}=7\n`, "latin1");
    assert.throws(() => read(modified), (value) => error("missing-field")(value) && value.message === `Missing ShareData.${key}`);
  }
});
test("an unknown dotted header immediately ends the ShareData scope", () => {
  const modified = mutate("[ShareData]", "[ShareData]\n[Future.Settings]");
  assert.throws(() => read(modified), (value) => error("missing-field")(value) && value.message === "Missing ShareData.DPI_SET0");
});
test("punctuated section names retain comments, values and exact source bytes", () => {
  for (const name of ["Future.Settings", "Future-Settings v2", "Future/Settings:2"]) {
    for (const comment of ["", " ; note", " # note", " // note"]) {
      const modified = Buffer.concat([config, Buffer.from(`\n \t[${name}]${comment}\n;[Ignored]\n# [Ignored]\n// [Ignored]\nDPI_SET0=902\nNote=[Literal]\n`, "latin1")]);
      const result = read(modified);
      assert.equal(result.sharedDpi.stageIndicesRaw[0], 5);
      assert.equal(Buffer.from(result.copyRawValue(name, "DPI_SET0")).toString(), "902");
      assert.equal(Buffer.from(result.copyRawValue(name, "Note")).toString(), "[Literal]");
      assert.deepEqual(Buffer.from(result.copySourceBytes()), modified);
    }
  }
});
test("malformed section candidates fail before any previous-scope assignment", () => {
  for (const heading of ["[Future.Settings", "[Future.Settings] junk", "[Future.Settings]x=1", "[[Future.Settings]]", "[]", "[   ]", "[Future.\x01Settings]", "[Future.\x7fSettings]"]) {
    for (const base of [config, mutate("DPI_SET0=5", "REMOVED=5")]) {
      const modified = Buffer.concat([base, Buffer.from(`\n \t${heading}\nDPI_SET0=903\n`, "latin1")]);
      assert.throws(() => read(modified), error("invalid-section"));
    }
  }
});
test("real duplicate dotted sections and keys remain ambiguous within their scope", () => {
  assert.throws(() => read(Buffer.concat([config, Buffer.from("\n[Future.Settings]\nX=1\n[future.settings]\nX=2\n")])), error("duplicate-section"));
  assert.throws(() => read(Buffer.concat([config, Buffer.from("\n[Future.Settings]\nDPI_SET0=901\ndpi_set0=902\n")])), error("duplicate-key"));
});
test("source and returned byte mutations cannot alter the saved file snapshot", () => {
  for (const input of [Uint8Array.from(config), Buffer.from(config)]) {
    const result = read(input);
    input.fill(0);
    result.copySourceBytes().fill(0);
    result.copyRawValue("ShareData", "DPI_SET0").fill(0);
    assert.deepEqual(Buffer.from(result.copySourceBytes()), config);
    assert.equal(Buffer.from(result.copyRawValue("ShareData", "DPI_SET0")).toString(), "5");
    assert.equal(result.sharedDpi.stageIndicesRaw[0], 5);
  }
});
test("case-insensitive duplicate keys and duplicate sections are ambiguous", () => {
  assert.throws(() => read(mutate("DPI_SET0=5", "DPI_SET0=5\ndpi_set0=6")), error("duplicate-key"));
  assert.throws(() => read(Buffer.concat([config, Buffer.from("\n[sharedata]\n")])), error("duplicate-section"));
});
test("truncation before required shared fields fails", () => {
  const cut = config.indexOf(Buffer.from("[ShareData]"));
  assert.ok(cut > 0);
  assert.throws(() => read(config.subarray(0, cut)), error("missing-field"));
});
test("length and input-type guards are reader policy", () => {
  assert.throws(() => read(new Uint8Array()), error("input-size"));
  assert.throws(() => read(new Uint8Array(api.DECUS_NX_MAX_INI_BYTES + 1)), error("input-size"));
  assert.throws(() => read("INI"), error("invalid-input"));
});
test("NUL input and a missing stage fail closed", () => {
  assert.throws(() => read(Buffer.concat([config, Buffer.from([0])])), error("nul-byte"));
  assert.throws(() => read(mutate("DPI_SET0=5", "REMOVED=5")), error("missing-field"));
});
test("unexpected marker and unsupported profile schema are rejected", () => {
  assert.throws(() => read(mutate("PRODUCTNAME_EN=Speedlink DECUS NX", "PRODUCTNAME_EN=Other")), error("model-marker"));
  assert.throws(() => read(mutate("ConfigNum=4", "ConfigNum=5")), error("profile-count"));
});
test("line-ending changes and non-default selected-profile values are file-only", () => {
  const modified = mutate("CurConfig=0", "CurConfig=3");
  assert.equal(read(Buffer.from(modified.toString("latin1").replace(/\r\n/g, "\n"), "latin1")).profiles.currentIndexRaw, 3);
  assert.equal(read(config).kind, "offline-file");
});
test("device write, readback, ACK and persistence stay unqualified", () => {
  const evidence = api.DECUS_NX_EVIDENCE;
  assert.equal(evidence.writeBaselineEligible, false);
  assert.equal(evidence.productionRegistered, false);
  assert.equal(evidence.hardwareVerified, false);
  assert.equal(evidence.independentGet, "unproven");
  assert.equal(evidence.freshness, "unproven");
  assert.equal(evidence.cacheExclusion, "unproven");
  assert.equal(evidence.ack, "unknown");
  assert.equal(evidence.devicePersistence, "unproven");
});
