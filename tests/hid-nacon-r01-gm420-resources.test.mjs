import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import ts from "typescript";

const source = readFileSync(new URL("../lib/protocols/nacon-r01-gm420-resources.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.ESNext },
}).outputText;
const { parseNaconR01Gm420Skin: parse, inspectNaconR01Gm420Ui: inspect, NACON_R01_GM420_RESOURCE_SCOPE: scope } =
  await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
const fixture = (kind) => readFileSync(new URL(`./fixtures/nacon-r01-gm420-skin_${kind}.ini`, import.meta.url));
const skin = (text) => Buffer.from(`\ufeff${text}`, "utf16le");
const expectCode = (fn, code) => assert.throws(fn, (error) => error.name === "NaconR01ResourceError" && error.code === code);

test("source: three fixed original resources have recorded bytes and hashes", () => {
  const expected = [
    ["advance", 3602, "caff09d823da7c8fec571887d14bab26d577e267b7db1c93242f86c1a8a59bcc"],
    ["main", 5096, "3639dd0406088e54277cdd240f53fa1c605d8d84d09adce766803347c7a756a3"],
    ["keyset", 350, "4a9c67faa950a05ef72fd4911610dc69bc7da6f45538231fd3ea350f4c45e7fa"],
  ];
  for (const [kind, bytes, hash] of expected) {
    const data = fixture(kind);
    assert.equal(data.length, bytes);
    assert.equal(createHash("sha256").update(data).digest("hex"), hash);
  }
});

test("source: DPI control ids and non-default positions match literal rows", () => {
  const document = parse(fixture("advance"), "advance");
  const { dpi } = inspect(document);
  assert.equal(document.controls.length, 43);
  assert.deepEqual(dpi.enableControls.map((c) => c.id), [47, 48, 49, 50, 51, 52]);
  assert.deepEqual(dpi.selectionControls.map((c) => c.id), [60, 61, 62, 63, 64, 65]);
  assert.deepEqual(dpi.colorControls.map((c) => c.id), [77, 78, 79, 80, 81, 82]);
  assert.deepEqual(dpi.sliders.map(({ id, x, y, width, height, line }) => ({ id, x, y, width, height, line })),
    [{ id: 66, x: 604, y: 444, width: 314, height: 50, line: 48 }]);
  assert.equal(dpi.enableControls[5].x, 892);
  assert.equal(dpi.deviceRange, "unknown");
  assert.equal(dpi.stageEncoding, "unknown");
});

test("source: repeated DPI_DATA3 names remain distinct rows", () => {
  const { dpi } = inspect(parse(fixture("advance"), "advance"));
  assert.deepEqual(dpi.valueDisplays.map((c) => [c.id, c.name, c.line]), [
    [70, "DPI_DATA0", 50], [71, "DPI_DATA1", 51], [72, "DPI_DATA2", 52],
    [73, "DPI_DATA3", 53], [74, "DPI_DATA3", 54], [75, "DPI_DATA3", 55],
  ]);
});

test("source: button selectors and markers are distinct UI inventories", () => {
  const document = parse(fixture("main"), "main");
  const { buttons } = inspect(document);
  assert.equal(document.controls.length, 31);
  assert.deepEqual(buttons.selectors.map((c) => c.id), [20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
  assert.deepEqual(buttons.markers.map((c) => c.id), [35, 36, 37, 38, 39, 40, 41, 42, 43, 44]);
  assert.deepEqual(buttons.ordinaryLabels.map((c) => [c.id, c.text]), [
    [1, "Linkerknop"], [2, "Middenknop"], [3, "Rechterknop"], [4, "Terug"], [5, "Vooruit"],
    [6, "DPI-loop"], [15, "Verlichting"], [16, "DPI+"], [17, "DPI-"],
  ]);
  assert.equal(buttons.physicalButtonCount, "unproven");
  assert.equal(buttons.wireFunctionCodes, "unknown");
});

test("source: keyset text, header suffix and commented controls are preserved", () => {
  const document = parse(fixture("keyset"), "keyset");
  assert.equal(document.controls.length, 4);
  assert.equal(document.controls[3].label, "Op een toets drukken a.u.b.：");
  assert.equal(document.lines[0].raw, "[BUTTONPOS]雅风英文");
  const main = parse(fixture("main"), "main");
  assert.equal(main.controls.some((c) => c.id === 14), false);
  assert.equal(main.lines[29].raw, ";14=IMPORT_CONFIG,422,686,30,30,Importeer, FALSE");
  assert.equal(main.controls.find((c) => c.id === 10).flagLexeme, "FALSE//模式下拉");
});

test("source: APPLY is only a UI row and grants no transport or persistence", () => {
  const document = parse(fixture("main"), "main");
  assert.equal(document.controls.find((c) => c.id === 3).name, "APPLY");
  assert.equal(scope.writeBaselineEligible, false);
  assert.equal(scope.productionRegistered, false);
  assert.equal(scope.hardwareValidated, false);
  for (const key of ["independentGet", "persistence", "freshness", "cacheExclusion"]) {
    assert.equal(scope[key], "unproven");
  }
  assert.equal(scope.inputProvenance, "caller-supplied-unverified-by-parser");
});

test("synthetic: caller Buffer mutation cannot alter frozen evidence", () => {
  const data = fixture("advance");
  const document = parse(data, "advance");
  data.fill(0);
  assert.equal(document.rawBytes[0], 0xff);
  assert.equal(document.controls[0].name, "DPI_SPEEP_TEXT");
  assert.throws(() => { document.rawBytes[0] = 0; }, TypeError);
  assert.throws(() => { document.controls[0].name = "forged"; }, TypeError);
  assert.throws(() => document.controls.push({}), TypeError);
  assert.throws(() => { document.lines[0].raw = "forged"; }, TypeError);
});

test("synthetic: unknown sections, values, tail fields and flags survive", () => {
  const document = parse(skin("[FUTURE]\r\nopaque=aa=bb\r\n[BUTTONPOS]suffix\r\n99=FUTURE_CONTROL,1,2,3,4,label,MAYBE,0xab,keep\r\ncustom=unknown"), "advance");
  assert.equal(document.lines[1].value, "aa=bb");
  assert.equal(document.lines[4].value, "unknown");
  assert.deepEqual(document.controls[0].extraFields, ["0xab", "keep"]);
  assert.equal(document.controls[0].flagToken, "MAYBE");
  assert.equal(document.controls[0].flagObservedInSources, false);
  assert.throws(() => document.controls[0].extraFields.push("forged"), TypeError);
});

test("synthetic: missing BOM, odd length and truncated source are rejected", () => {
  expectCode(() => parse(Buffer.from("test"), "advance"), "encoding");
  expectCode(() => parse(Uint8Array.of(0xff, 0xfe, 0x41), "advance"), "encoding");
  const data = fixture("advance");
  expectCode(() => parse(data.subarray(0, data.length - 1), "advance"), "encoding");
  expectCode(() => parse(Uint8Array.of(0xfe, 0xff, 0x00, 0x41), "advance"), "encoding");
});

test("synthetic: invalid surrogate and incomplete control are rejected", () => {
  expectCode(() => parse(Uint8Array.of(0xff, 0xfe, 0x00, 0xd8), "advance"), "encoding");
  expectCode(() => parse(skin("[BUTTONPOS]\n0=X,1,2,3,4,label"), "advance"), "row");
});

test("synthetic: numeric overflow and negative dimensions are rejected", () => {
  expectCode(() => parse(skin("[BUTTONPOS]\n0=X,9007199254740992,2,3,4,,FALSE"), "advance"), "row");
  expectCode(() => parse(skin("[BUTTONPOS]\n0=X,1,2,-3,4,,FALSE"), "advance"), "row");
  expectCode(() => parse(skin("[BUTTONPOS]\n0=X,1,NaN,3,4,,FALSE"), "advance"), "row");
});

test("synthetic: duplicate ids are preserved without last-write-wins", () => {
  const document = parse(skin("[BUTTONPOS]\n7=FIRST,0,0,0,0,,FALSE\n7=SECOND,-1,-2,3,4,,FALSE"), "advance");
  assert.deepEqual(document.controls.map((c) => [c.id, c.name]), [[7, "FIRST"], [7, "SECOND"]]);
});

test("synthetic: byte limits and unsupported family kind are fail-closed", () => {
  expectCode(() => parse(new Uint8Array(0), "advance"), "size");
  expectCode(() => parse(new Uint8Array(65538), "advance"), "size");
  expectCode(() => parse([], "advance"), "size");
  expectCode(() => parse(skin("[BUTTONPOS]"), "gm300"), "kind");
  const maximum = skin(" ".repeat(32767));
  assert.equal(maximum.length, 65536);
  assert.equal(parse(maximum, "advance").rawBytes.length, 65536);
});

test("synthetic: typed-array subviews respect bounds and copy ownership", () => {
  const data = skin("[BUTTONPOS]\n0=X,1,2,3,4,,FALSE");
  const backing = new Uint8Array(data.length + 8).fill(0x55);
  backing.set(data, 4);
  const document = parse(backing.subarray(4, 4 + data.length), "advance");
  backing.fill(0);
  assert.equal(document.rawBytes.length, data.length);
  assert.equal(document.controls[0].x, 1);
});
