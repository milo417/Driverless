import assert from "node:assert/strict";
import test from "node:test";
import { loadCodec, registerContract } from "./helpers/asusrog-gearlink-offline-contract.mjs";

const p713 = await loadCodec("p713");
const p714 = await loadCodec("p714");
registerContract("p713", p713, 6802, "1.00.06");
registerContract("p714", p714, 6934, "1.00.04");

test("two pinned sources keep separate identities and provenance", () => {
  assert.notEqual(p713.P713_SOURCE.protocolSha256, p714.P714_SOURCE.protocolSha256);
  assert.notEqual(p713.P713_SOURCE.productId, p714.P714_SOURCE.productId);
  const input = Uint8Array.from(Buffer.from("1204000007000f001f003f0063a5341203fefeff", "hex"));
  const first = p713.decodeP713LogicalReply("performance", input);
  const second = p714.decodeP714LogicalReply("performance", input);
  assert.equal(first.model, "p713");
  assert.equal(second.model, "p714");
  assert.equal(first.webVersion, "1.00.06");
  assert.equal(second.webVersion, "1.00.04");
  assert.equal(first.deviceReadConfirmed, false);
  assert.equal(second.deviceReadConfirmed, false);
});
