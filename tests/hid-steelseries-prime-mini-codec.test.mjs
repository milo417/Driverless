import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/steelseries-prime-mini-codec.ts');
const {
  PRIME_MINI, PRIME_MINI_REPORT_ID, primeMiniRead, primeMiniReply, primeMiniDecodeDpi,
  primeMiniDecodePolling, primeMiniDecodeActive, primeMiniDecodeFirmware, primeMiniEncodeDpi,
  primeMiniEditDpi, primeMiniEncodePolling, primeMiniEncodeActive, primeMiniValidateRequest,
  primeMiniCommand, primeMiniVerifySlot, primeMiniAcknowledgement, copyPrimeMiniBytes,
} = codec;

// Independent synthetic fixtures from ORIGINAL native functions 6040, 5cfc,
// 5ebc, 5cc8, 5bec, 5d6c and 5f84. These are not captures from hardware.
// Native image SHA-256 e3f1a3e698cbfebc9854391c01ec945d496d2564cda299722279237dcff1eb2b.
const reply = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
const table = () => reply(0xad, 2, 1, 8, 0, 16, 0, 0, 0, 255, 255, 52, 18);
const firmware = value => reply(0x90, ...new TextEncoder().encode(value));

test('wired identity and canonical payloads exclude the host report-zero placeholder', () => {
  assert.equal(PRIME_MINI.vendorId, 0x1038); assert.equal(PRIME_MINI.productId, 0x184d);
  assert.equal(PRIME_MINI_REPORT_ID, 0); assert.equal(PRIME_MINI.reportBytes, 64);
  for (const [kind, prefix] of [['dpi', [0xad]], ['polling', [0xab]], ['active', [0xae]], ['firmware', [0x90, 1]]]) {
    const request = primeMiniRead(kind);
    assert.deepEqual(request, reply(...prefix));
    assert.deepEqual(primeMiniValidateRequest(request), request);
  }
  assert.deepEqual(primeMiniCommand(0x90, 0), reply(0x90));
  assert.deepEqual(primeMiniCommand(0x11), reply(0x11));
  assert.throws(() => primeMiniRead('lighting'));
});

test('AD decodes LE16 slots, count and zero based active; disabled slots remain opaque', () => {
  const raw = table(), decoded = primeMiniDecodeDpi(raw);
  assert.equal(decoded.count, 2); assert.equal(decoded.active, 1);
  assert.deepEqual(decoded.units, [8, 16, 0, 65535, 4660]);
  assert.deepEqual(decoded.dpi, [400, 800, null, null, null]);
  decoded.frame[3] = 99; decoded.units[0] = 99;
  assert.equal(raw[3], 8);
});

test('DPI edit replaces exactly one LE16 unit while preserving count, active and all disabled words', () => {
  const raw = table();
  const encoded = primeMiniEditDpi(raw, 0, 18000);
  assert.deepEqual(encoded, reply(0x2d, 2, 1, 0x68, 1, 16, 0, 0, 0, 255, 255, 52, 18));
  assert.deepEqual(raw, table());
  assert.deepEqual(primeMiniEncodeDpi(primeMiniDecodeDpi(raw)), reply(0x2d, 2, 1, 8, 0, 16, 0, 0, 0, 255, 255, 52, 18));
  assert.deepEqual(primeMiniEditDpi(raw, 1, 50), reply(0x2d, 2, 1, 8, 0, 1, 0, 0, 0, 255, 255, 52, 18));
});

test('AC independently cross-checks enabled flag and raw value even for disabled slots', () => {
  const decoded = primeMiniDecodeDpi(table());
  primeMiniVerifySlot(reply(0xac, 1, 16, 0), decoded, 1);
  primeMiniVerifySlot(reply(0xac, 0, 255, 255), decoded, 3);
  assert.deepEqual(primeMiniCommand(0xac, 3), reply(0xac, 3));
  for (const bad of [reply(0xac, 1, 255, 255), reply(0xac, 0, 0, 0), reply(0xad, 0, 255, 255)]) {
    assert.throws(() => primeMiniVerifySlot(bad, decoded, 3));
  }
});

test('all polling selectors follow native validation and vendor frequency mapping', () => {
  for (const [selector, hz] of [[1, 1000], [2, 500], [3, 250], [4, 125]]) {
    assert.equal(primeMiniDecodePolling(reply(0xab, selector)).hz, hz);
    assert.deepEqual(primeMiniEncodePolling(hz), reply(0x2b, selector));
  }
  const unknown = primeMiniDecodePolling(reply(0xab, 99));
  assert.equal(unknown.selector, 99); assert.equal(unknown.hz, null);
  for (const hz of [0, 1, 8000, NaN, Infinity, '1000']) assert.throws(() => primeMiniEncodePolling(hz));
});

test('active stage has an independent AE GET and exact 2E SET bounded by count', () => {
  assert.equal(primeMiniDecodeActive(reply(0xae, 1)).active, 1);
  assert.deepEqual(primeMiniEncodeActive(1, 2), reply(0x2e, 1));
  for (const args of [[2, 2], [-1, 2], [0, 0], [0, 6], [1.5, 5]]) assert.throws(() => primeMiniEncodeActive(...args));
  assert.throws(() => primeMiniDecodeActive(reply(0xae, 5)));
});

test('firmware is opcode-prefixed ASCII; hash selector 1 exposes exact native build', () => {
  assert.equal(primeMiniDecodeFirmware(firmware('1.0.11')), '1.0.11');
  assert.equal(primeMiniDecodeFirmware(firmware('1.0.11 +b30061bc')), PRIME_MINI.firmware);
  for (const bad of [reply(0x90, 1, 0, 11), firmware('1.0.11 +notahash'), firmware('unrelated'), reply(0xad, 49, 46, 48, 46, 49, 49)]) {
    assert.throws(() => primeMiniDecodeFirmware(bad));
  }
  const dirty = firmware('1.0.11'); dirty[30] = 1;
  assert.throws(() => primeMiniDecodeFirmware(dirty));
  assert.throws(() => primeMiniDecodeFirmware(new Uint8Array(64).fill(49)));
});

test('DataView offset and input ownership are respected without mutating source buffers', () => {
  const memory = new Uint8Array(80).fill(77); memory.set(table(), 8);
  const view = new DataView(memory.buffer, 8, 64), decoded = primeMiniDecodeDpi(view);
  assert.deepEqual(decoded.units, [8, 16, 0, 65535, 4660]);
  decoded.frame[3] = 99; assert.equal(memory[11], 8);
  const copy = copyPrimeMiniBytes(view); copy[0] = 0; assert.equal(memory[8], 0xad);
  assert.throws(() => copyPrimeMiniBytes([0xad]));
});

test('incomplete, report-ID-prefixed, mismatched and padded replies are rejected', () => {
  for (const raw of [table().slice(0, 13), new Uint8Array(63), new Uint8Array(65), reply(0xab, 1)]) {
    assert.throws(() => primeMiniDecodeDpi(raw));
  }
  const dirty = table(); dirty[63] = 1;
  assert.throws(() => primeMiniDecodeDpi(dirty));
  assert.throws(() => primeMiniReply(reply(0xab, 1), 'active'));
  assert.throws(() => primeMiniDecodePolling(reply(0xab, 1, 1)));
});

test('malformed table metadata and partial raw tables cannot authorize replacements', () => {
  for (const [count, active] of [[0, 0], [6, 0], [2, 2], [1, 255]]) {
    const raw = table(); raw[1] = count; raw[2] = active;
    assert.throws(() => primeMiniDecodeDpi(raw));
  }
  for (const units of [[8, 16], [8, 16, 0, 0, 65536], [8, 16, 0, 0, -1], [8, 16, 0, 0, 0.5], [8, 16, 0, 0, NaN], new Array(5)]) {
    assert.throws(() => primeMiniEncodeDpi({ count: 2, active: 1, units }));
  }
});

test('DPI edit rejects disabled slots and unsupported targets before constructing a request', () => {
  for (const index of [-1, 2, 4, 0.5, NaN]) assert.throws(() => primeMiniEditDpi(table(), index, 800));
  for (const dpi of [0, 49, 75, 18050, 65535, NaN, Infinity, '800']) assert.throws(() => primeMiniEditDpi(table(), 0, dpi));
});

test('request validator limits opcodes, selectors and padding while preserving raw disabled slots', () => {
  for (const raw of [reply(0x21), reply(0x29), reply(0x2b, 0), reply(0x2b, 5), reply(0x90, 2), reply(0xac, 5), reply(0x2e, 5), reply(0xab, 1), reply(0x11, 1)]) {
    assert.throws(() => primeMiniValidateRequest(raw));
  }
  const set = primeMiniEditDpi(table(), 0, 800);
  assert.deepEqual(primeMiniValidateRequest(set), set);
  assert.throws(() => primeMiniCommand(0x21, 0, 255, 255, 255));
  assert.throws(() => primeMiniCommand(0x2b, 1.5));
  assert.throws(() => primeMiniCommand(0x2b, ...Array(64).fill(0)));
});

test('generic success shaped SET responses require exact command and zero status/padding', () => {
  const request = primeMiniEncodePolling(500);
  primeMiniAcknowledgement(reply(0x2b), request);
  primeMiniAcknowledgement(reply(0x11), primeMiniCommand(0x11));
  for (const bad of [reply(0x2d), reply(0x2b, 1), reply(0x2b, 0, 1), new Uint8Array(2)]) assert.throws(() => primeMiniAcknowledgement(bad, request));
  assert.throws(() => primeMiniAcknowledgement(reply(0xab), primeMiniRead('polling')));
});
