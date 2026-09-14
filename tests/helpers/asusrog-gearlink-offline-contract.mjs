import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

export async function loadCodec(model) {
  assert.ok(model === "p713" || model === "p714");
  const source = readFileSync(new URL(`../../lib/protocols/asusrog-gearlink-${model}-codec.ts`, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
}

export function registerContract(model, module, productId, version) {
  const label = model.toUpperCase();
  const source = module[`${label}_SOURCE`];
  const build = module[`build${label}UsbReadRequest`];
  const decode = module[`decode${label}LogicalReply`];
  const inspect = module[`inspect${label}Identity`];
  const fixtures = JSON.parse(readFileSync(new URL(`../fixtures/asusrog-gearlink-${model}-vectors.json`, import.meta.url), "utf8"));
  const bytes = key => Uint8Array.from(Buffer.from(fixtures[key], "hex"));
  const checkFields = (actual, expected) => {
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(actual[key], value, key);
    assert.equal(actual.deviceReadConfirmed, false);
    assert.equal(actual.persistenceConfirmed, false);
    assert.equal(actual.freshness, "unproven");
  };
  const identity = {
    model, connection: "usb", vendorId: 2821, productId,
    controlUsagePage: 65281, eventUsagePage: 65473, usage: 1,
  };
  const cases = [
    ["deviceInfo", "deviceInfoHex", "12000000", 19],
    ["performance", "performanceHex", "12040000", 20],
    ["splitDpi", "splitHex", "12040200", 20],
    ["dpiColors", "colorsHex", "12040300", 16],
  ];
  const add = (name, callback) => test(`${label}: ${name}`, callback);

  add("source identity and public API remain unregistered", () => {
    assert.equal(source.model, model);
    assert.equal(source.webVersion, version);
    assert.equal(source.vendorId, 2821);
    assert.equal(source.productId, productId);
    assert.equal(source.registered, false);
    assert.equal(source.hardwareVerified, false);
    assert.deepEqual(Object.keys(module).sort(), [
      `${label}_SOURCE`, `build${label}UsbReadRequest`, `decode${label}LogicalReply`, `inspect${label}Identity`,
    ].sort());
  });
  add("four read requests match hand-defined 64-byte images", () => {
    for (const [kind, , hex] of cases) {
      assert.deepEqual(Array.from(build(kind)), Array.from(Buffer.from(hex + "00".repeat(60), "hex")));
    }
  });
  add("request arrays are isolated across calls and fields", () => {
    const first = build("performance");
    first.fill(255);
    assert.equal(build("performance")[0], 0x12);
    assert.equal(build("splitDpi")[2], 2);
  });
  add("performance matches independent endian, unit and bit-field vector", () => {
    checkFields(decode("performance", bytes("performanceHex")), fixtures.performanceExpected);
  });
  add("split DPI uses four one-based independent X/Y pairs", () => {
    checkFields(decode("splitDpi", bytes("splitHex")), { stages: fixtures.splitExpected });
  });
  add("DPI colors retain four exact RGB triples", () => {
    checkFields(decode("dpiColors", bytes("colorsHex")), { colors: fixtures.colorsExpected });
  });
  add("device info preserves raw fields and one-based profile conversion", () => {
    checkFields(decode("deviceInfo", bytes("deviceInfoHex")), fixtures.deviceInfoExpected);
  });
  add("all accessed bytes are required, including the vendor off-by-one cases", () => {
    for (const [kind, fixture, , minimum] of cases) {
      const input = bytes(fixture);
      assert.equal(input.length, minimum);
      for (let length = 0; length < minimum; length++) {
        assert.throws(() => decode(kind, input.slice(0, length)), RangeError);
      }
    }
  });
  add("command, field and index mismatches are rejected", () => {
    for (const [kind, fixture] of cases) {
      for (let offset = 0; offset < 4; offset++) {
        const input = bytes(fixture);
        input[offset] ^= 1;
        assert.throws(() => decode(kind, input), TypeError);
      }
    }
  });
  add("unknown or prototype read kinds cannot select a command", () => {
    for (const kind of ["setDPI", "constructor", "__proto__", "toString", "", null]) {
      assert.throws(() => build(kind), TypeError);
      assert.throws(() => decode(kind, bytes("performanceHex")), TypeError);
    }
  });
  add("bridge JSON, success values, public IDs and non-byte views are rejected", () => {
    for (const input of [true, "6802", "6934", [], new DataView(new ArrayBuffer(20)),
      { class_id: "10050000", result: "0", file_data: "e30=" }, { result: "0" }]) {
      assert.throws(() => decode("performance", input), TypeError);
    }
  });
  add("a report-ID prefix cannot masquerade as logical reply bytes", () => {
    const reply = bytes("performanceHex");
    const prefixed = new Uint8Array(reply.length + 1);
    prefixed.set(reply, 1);
    assert.throws(() => decode("performance", prefixed), TypeError);
  });
  add("input subview offsets are respected", () => {
    const input = bytes("performanceHex");
    const storage = new Uint8Array(input.length + 11).fill(0xab);
    storage.set(input, 7);
    checkFields(decode("performance", storage.subarray(7, 7 + input.length)), fixtures.performanceExpected);
  });
  add("unknown trailing data is preserved without assuming a descriptor length", () => {
    const input = bytes("performanceHex");
    const extended = new Uint8Array(37).fill(0x9a);
    extended.set(input);
    const result = decode("performance", extended);
    assert.deepEqual(result.raw, Array.from(extended));
    assert.deepEqual(result.raw.slice(20), Array(17).fill(0x9a));
    checkFields(result, fixtures.performanceExpected);
  });
  add("analysis input size is bounded at 4096 bytes", () => {
    const atLimit = new Uint8Array(4096);
    atLimit.set(bytes("performanceHex"));
    assert.equal(decode("performance", atLimit).raw.length, 4096);
    assert.throws(() => decode("performance", new Uint8Array(4097)), RangeError);
  });
  add("unknown polling codes and large words are never silently clamped", () => {
    const input = bytes("performanceHex");
    input[4] = 255; input[5] = 255;
    input[12] = 255; input[13] = 255;
    const result = decode("performance", input);
    assert.equal(result.dpi[0], 3276800);
    assert.equal(result.usbRfHz, null);
    assert.equal(result.boosterHz, null);
    assert.equal(result.bluetoothHz, null);
    assert.equal(result.pollingUnknownBits, 0x0f00);
  });
  add("signed angle boundaries preserve the complete 16-bit value", () => {
    for (const [low, high, expected] of [[0, 0, 0], [255, 127, 32767], [0, 128, -32768], [255, 255, -1]]) {
      const input = bytes("performanceHex");
      input[18] = low; input[19] = high;
      assert.equal(decode("performance", input).angleTuning, expected);
    }
  });
  add("snapshots cannot be changed through input buffers or result arrays", () => {
    const input = bytes("splitHex");
    const result = decode("splitDpi", input);
    const original = Array.from(input);
    input.fill(0);
    assert.deepEqual(result.raw, original);
    assert.ok(Object.isFrozen(result));
    assert.ok(Object.isFrozen(result.raw));
    assert.ok(Object.isFrozen(result.stages));
    assert.ok(Object.isFrozen(result.stages[0]));
    assert.throws(() => { result.stages[0].x = 1; }, TypeError);
  });
  add("a full source identity match grants no device access", () => {
    const result = inspect(identity);
    assert.equal(result.sourceIdentityMatches, true);
    assert.equal(result.canReadDevice, false);
    assert.equal(result.canWriteDevice, false);
    assert.equal(result.hardwareVerified, false);
    assert.equal(result.registered, false);
    assert.ok(result.missingAdmission.includes("firmware-range"));
  });
  add("wrong model, vendor, product, collection and usage fail identity matching", () => {
    for (const [field, value] of Object.entries({ model: model === "p713" ? "p714" : "p713",
      vendorId: 1, productId: 0x195c, controlUsagePage: 65280, eventUsagePage: 65472, usage: 2 })) {
      assert.equal(inspect({ ...identity, [field]: value }).sourceIdentityMatches, false, field);
    }
    assert.equal(inspect({ ...identity, productId: String(productId) }).sourceIdentityMatches, false);
    assert.equal(inspect({ publicViewId: String(productId), productName: source.model }).sourceIdentityMatches, false);
    assert.equal(inspect(Object.create(identity)).sourceIdentityMatches, false);
  });
  add("standard, unknown, OMNI and Bluetooth routes remain closed", () => {
    for (const connection of ["wireless", "legacy-wireless", "omni", "bluetooth", "unknown"]) {
      const result = inspect({ ...identity, connection });
      assert.equal(result.sourceIdentityMatches, false);
      assert.equal(result.canWriteDevice, false);
    }
    for (const receiverId of [6862, 6864, 6804, 6936]) {
      assert.equal(inspect({ ...identity, productId: receiverId }).sourceIdentityMatches, false);
    }
  });
  add("ACKs, echoes and plausible observations never become fresh or persisted state", () => {
    for (const [kind] of cases) {
      const result = decode(kind, build(kind));
      assert.equal(result.deviceReadConfirmed, false);
      assert.equal(result.persistenceConfirmed, false);
      assert.equal(result.freshness, "unproven");
      assert.equal("success" in result, false);
    }
    assert.throws(() => decode("performance", Uint8Array.of(0x51, 0x31, 0, 0)), RangeError);
  });
  add("separate concurrent pure calls share no mutable observation state", async () => {
    const [first, second] = await Promise.all([
      Promise.resolve().then(() => decode("performance", bytes("performanceHex"))),
      Promise.resolve().then(() => decode("performance", bytes("performanceHex"))),
    ]);
    assert.notEqual(first.raw, second.raw);
    assert.deepEqual(first.raw, second.raw);
    assert.notEqual(first.dpi, second.dpi);
  });
}
