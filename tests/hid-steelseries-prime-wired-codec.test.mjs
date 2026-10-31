import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const c = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-wired-codec.ts');
const frame = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
// Independent statically constructed native replies: no command echo.
const dpi = () => frame(2, 1, 8, 0, 16, 0, 0, 0, 255, 255, 52, 18);
test('Prime exact identity, GET commands and zero padding exclude API report placeholder', () => {
  assert.equal(c.PRIME_WIRED.productId, 0x182e);
  for (const [kind, opcode] of [['dpi', 0xe1], ['polling', 0xdd], ['active', 0xe6], ['firmware', 0x90]]) assert.deepEqual(c.primeWiredRead(kind), frame(opcode));
  for (const opcode of [1, 3, 5, 8, 0x70, 0xab, 0xad]) assert.throws(() => c.primeWiredCommand(opcode));
});
test('Prime reply begins with count, retains all five LE16 values and preserves inactive words', () => {
  const value = c.primeWiredDecodeDpi(dpi());
  assert.deepEqual(value.units, [8, 16, 0, 65535, 4660]); assert.deepEqual(value.dpi, [400, 800, null, null, null]);
  assert.deepEqual(c.primeWiredEditDpi(dpi(), 1, 18000), frame(0x61, 2, 1, 8, 0, 104, 1, 0, 0, 255, 255, 52, 18));
  assert.deepEqual(c.primeWiredEncodeActive(0, 2), frame(0x66, 0));
  assert.throws(() => c.primeWiredDecodeDpi(frame(0xe1, 2, 1)));
  for (const value of [0, 51, 18001, NaN]) assert.throws(() => c.primeWiredEditDpi(dpi(), 0, value));
  assert.throws(() => c.primeWiredEditDpi(dpi(), 2, 800));
});
test('Prime independent D3 verifies enabled flag and raw units without opcode echo', () => {
  const value = c.primeWiredDecodeDpi(dpi());
  c.primeWiredVerifySlot(frame(1, 16, 0), value, 1); c.primeWiredVerifySlot(frame(0, 255, 255), value, 3);
  assert.throws(() => c.primeWiredVerifySlot(frame(1, 255, 255), value, 3));
  assert.throws(() => c.primeWiredVerifySlot(frame(0xd3, 1, 16), value, 1));
});
test('Prime firmware ASCII, polling selectors and zero response are decoded independently', () => {
  assert.equal(c.primeWiredDecodeFirmware(frame(...new TextEncoder().encode('1.0.15+4244c08'))), '1.0.15+4244c08');
  for (const [selector, hz] of [[1, 1000], [2, 500], [3, 250], [4, 125]]) { assert.equal(c.primeWiredDecodePolling(frame(selector)).hz, hz); assert.deepEqual(c.primeWiredEncodePolling(hz), frame(0x5d, selector)); }
  assert.equal(c.primeWiredDecodePolling(frame(9)).hz, null); c.primeWiredAcknowledgement(frame());
  assert.throws(() => c.primeWiredAcknowledgement(frame(0x5d))); assert.throws(() => c.primeWiredDecodeDpi(new Uint8Array(65)));
});
