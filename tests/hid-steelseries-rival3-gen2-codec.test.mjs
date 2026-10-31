import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const c = await vite.ssrLoadModule('/lib/protocols/steelseries-rival3-gen2-codec.ts');
// Native source-derived expected bytes, never a hardware capture.
const frame = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
const raw = () => frame(0xb4, 2, 1, 8, 18, 18, 36, 0, 255, 52, 59, 254, 0);
test('exact wired identity and native requests exclude report-ID placeholder', () => {
  assert.equal(c.RIVAL3_GEN2.productId, 0x1870); assert.equal(c.RIVAL3_GEN2_REPORT_ID, 0);
  for (const [kind, command] of [['dpi', 0xb4], ['polling', 0xab], ['active', 0xae], ['firmware', 0x90]]) assert.deepEqual(c.rival3Gen2Read(kind), frame(command));
  for (const [command, args] of [[0x11, []], [0xb3, [4]], [0xad, []]]) assert.deepEqual(c.rival3Gen2Command(command, ...args), frame(command, ...args));
  assert.throws(() => c.rival3Gen2Command(0x90, 1)); assert.throws(() => c.rival3Gen2Read('lighting'));
});
test('B4 decodes all interleaved XY bytes and preserves unknown disabled slots', () => {
  const value = c.rival3Gen2DecodeDpi(raw());
  assert.deepEqual(value.units, [8, 18, 18, 36, 0, 255, 52, 59, 254, 0]);
  assert.deepEqual(value.dpi, [{ x: 400, y: 800 }, { x: 800, y: 1600 }, { x: null, y: null }, { x: 2300, y: 2600 }, { x: null, y: null }]);
  assert.deepEqual(c.rival3Gen2EncodeDpi(value), frame(0x34, 2, 1, 8, 18, 18, 36, 0, 255, 52, 59, 254, 0));
});
test('scalar edit preserves split Y, keeps equal axes coupled, and preserves all other raw slots', () => {
  assert.deepEqual(c.rival3Gen2EditDpi(raw(), 1, 8500), frame(0x34, 2, 1, 8, 18, 197, 36, 0, 255, 52, 59, 254, 0));
  assert.deepEqual(c.rival3Gen2EditDpi(raw(), 0, 3200), frame(0x34, 2, 1, 73, 18, 18, 36, 0, 255, 52, 59, 254, 0));
  const coupled = raw(); coupled[4] = coupled[3];
  assert.deepEqual(c.rival3Gen2EditDpi(coupled, 0, 200), frame(0x34, 2, 1, 4, 4, 18, 36, 0, 255, 52, 59, 254, 0));
  for (const dpi of [0, 50, 199, 250, 8501, NaN, '800']) assert.throws(() => c.rival3Gen2EditDpi(raw(), 0, dpi));
  for (const index of [-1, 2, 4, 0.5]) assert.throws(() => c.rival3Gen2EditDpi(raw(), index, 800));
  assert.equal(c.rival3Gen2DpiOptions().length, 84);
});
test('B3 XY and AD X-only reads independently verify every enabled and disabled byte', () => {
  const value = c.rival3Gen2DecodeDpi(raw());
  c.rival3Gen2VerifySlot(frame(0xb3, 0, 52, 59), value, 3);
  c.rival3Gen2VerifySlot(frame(0xb3, 1, 18, 36), value, 1);
  c.rival3Gen2VerifyX(frame(0xad, 2, 1, 8, 18, 0, 52, 254), value);
  for (const bad of [frame(0xb3, 1, 52, 59), frame(0xb3, 0, 52, 60), frame(0xac, 0, 52, 59)]) assert.throws(() => c.rival3Gen2VerifySlot(bad, value, 3));
  assert.throws(() => c.rival3Gen2VerifyX(frame(0xad, 2, 1, 8, 18, 0, 53, 254), value));
});
test('polling selectors and active stage use native bounds', () => {
  for (const [hz, selector] of [[1000, 1], [500, 2], [250, 3], [125, 4]]) { assert.deepEqual(c.rival3Gen2EncodePolling(hz), frame(0x2b, selector)); assert.equal(c.rival3Gen2DecodePolling(frame(0xab, selector)).hz, hz); }
  assert.equal(c.rival3Gen2DecodePolling(frame(0xab, 9)).hz, null);
  assert.deepEqual(c.rival3Gen2EncodeActive(1, 2), frame(0x2e, 1));
  for (const args of [[2, 2], [-1, 2], [0, 6]]) assert.throws(() => c.rival3Gen2EncodeActive(...args));
});
test('firmware is full native ASCII with exact echo and zero padding', () => {
  const good = frame(0x90, ...new TextEncoder().encode('1.1.6 +e57ff6a1'));
  assert.equal(c.rival3Gen2DecodeFirmware(good), '1.1.6 +e57ff6a1');
  for (const bad of [frame(0x90, 1, 1, 6), frame(0xad), new Uint8Array(65)]) assert.throws(() => c.rival3Gen2DecodeFirmware(bad));
  good[63] = 1; assert.throws(() => c.rival3Gen2DecodeFirmware(good));
});
test('strict framing rejects size, metadata, opcode, padding, and incomplete table errors', () => {
  for (const bad of [raw().slice(0, 13), new Uint8Array(65), frame(0xad, 2, 1), frame(0xb4, 0), frame(0xb4, 2, 2)]) assert.throws(() => c.rival3Gen2DecodeDpi(bad));
  const dirty = raw(); dirty[63] = 1; assert.throws(() => c.rival3Gen2DecodeDpi(dirty));
  for (const units of [[8, 8], Array(10).fill(256), new Array(10)]) assert.throws(() => c.rival3Gen2EncodeDpi({ count: 2, active: 1, units }));
  for (const prefix of [[0x21], [0x29], [0x2d], [0xb3, 5], [0x11, 1], [0x2b, 5]]) assert.throws(() => c.rival3Gen2ValidateRequest(frame(...prefix)));
});
test('DataView offsets and copies are respected', () => {
  const memory = new Uint8Array(80).fill(99); memory.set(raw(), 8);
  const result = c.rival3Gen2DecodeDpi(new DataView(memory.buffer, 8, 64)); result.frame[3] = 1; result.units[0] = 1;
  assert.equal(memory[11], 8); assert.throws(() => c.copyRival3Gen2Bytes([1]));
});
test('ACK alone proves neither accepted state nor persistence', () => {
  c.rival3Gen2Acknowledgement(frame(0x34), c.rival3Gen2EditDpi(raw(), 0, 800));
  c.rival3Gen2Acknowledgement(frame(0x11), c.rival3Gen2Command(0x11));
  for (const bad of [frame(0x2b), frame(0x34, 1), frame(0x34, 0, 1)]) assert.throws(() => c.rival3Gen2Acknowledgement(bad, c.rival3Gen2EditDpi(raw(), 0, 800)));
});
