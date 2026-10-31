import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';

const vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const codec = await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-codec.ts');
const {
  RIVAL5, RIVAL5_REPORT_ID, rival5Read, rival5Reply, rival5DecodeDpi,
  rival5DecodePolling, rival5DecodeActive, rival5DecodeFirmware, rival5EncodeDpi,
  rival5EditDpi, rival5EncodePolling, rival5EncodeActive, rival5ValidateRequest,
  rival5Command, rival5VerifySlot, rival5Acknowledgement, copyRival5Bytes,
} = codec;

// Independent synthetic fixtures from ORIGINAL Rival5 native functions
// 0x08007824, 0x08007344, 0x080076c4 and 0x08007310; not hardware captures.
// Firmware SHA-256 45229dadbe832a79884e6df9380098b6eb3d499fcf336b4195ed8670772ca8df.
const reply = (...prefix) => { const bytes = new Uint8Array(64); bytes.set(prefix); return bytes; };
const table = () => reply(0xad, 2, 1, 4, 9, 0, 255, 1);
const firmware = value => reply(0x90, ...new TextEncoder().encode(value));

test('all 180 DPI codes match the separately retained original host case table', async () => {
  const evidence = JSON.parse(await readFile(new URL('../research/artifacts/steelseries-rival5-20261021.json', import.meta.url), 'utf8'));
  assert.equal(evidence.authority, 'original-retained-vendor-firmware-static');
  assert.equal(evidence.hardware_observed, false);
  assert.equal(evidence.dpi_map.length, 180);
  assert.deepEqual(evidence.dpi_map.map(row => row.dpi), Array.from({ length: 180 }, (_, index) => (index + 1) * 100));
  for (const { code, dpi } of evidence.dpi_map) {
    assert.equal(rival5EditDpi(table(), 0, dpi)[3], code);
    assert.equal(rival5DecodeDpi(reply(0xad, 1, 0, code, 255, 1, 255, 1)).dpi[0], dpi);
  }
  assert.equal(rival5DecodeDpi(reply(0xad, 1, 0, 0, 255, 1, 255, 1)).dpi[0], 100);
});

test('wired identity and canonical payloads exclude the host report-zero placeholder', () => {
  assert.equal(RIVAL5.vendorId, 0x1038); assert.equal(RIVAL5.productId, 0x183c);
  assert.equal(RIVAL5_REPORT_ID, 0); assert.equal(RIVAL5.reportBytes, 64);
  for (const [kind, prefix] of [['dpi', [0xad]], ['polling', [0xab]], ['active', [0xae]], ['firmware', [0x90]]]) {
    const request = rival5Read(kind);
    assert.deepEqual(request, reply(...prefix));
    assert.deepEqual(rival5ValidateRequest(request), request);
  }
  assert.deepEqual(rival5Command(0x90, 0), reply(0x90));
  assert.deepEqual(rival5Command(0x11), reply(0x11));
  assert.throws(() => rival5Read('lighting'));
});

test('AD decodes one-byte sensor slots, count and zero based active; disabled slots remain opaque', () => {
  const raw = table(), decoded = rival5DecodeDpi(raw);
  assert.equal(decoded.count, 2); assert.equal(decoded.active, 1);
  assert.deepEqual(decoded.codes, [4, 9, 0, 255, 1]);
  assert.deepEqual(decoded.dpi, [400, 800, 100, null, null]);
  decoded.frame[3] = 99; decoded.codes[0] = 99;
  assert.equal(raw[3], 4);
});

test('DPI edit replaces exactly one sensor code while preserving count, active and all disabled bytes', () => {
  const raw = table();
  const encoded = rival5EditDpi(raw, 0, 18000);
  assert.deepEqual(encoded, reply(0x2d, 2, 1, 0xd6, 9, 0, 255, 1));
  assert.deepEqual(raw, table());
  assert.deepEqual(rival5EncodeDpi(rival5DecodeDpi(raw)), reply(0x2d, 2, 1, 4, 9, 0, 255, 1));
  assert.deepEqual(rival5EditDpi(raw, 1, 100), reply(0x2d, 2, 1, 4, 0, 0, 255, 1));
});

test('AC independently cross-checks enabled flag and raw value even for disabled slots', () => {
  const decoded = rival5DecodeDpi(table());
  rival5VerifySlot(reply(0xac, 1, 9), decoded, 1);
  rival5VerifySlot(reply(0xac, 0, 255), decoded, 3);
  assert.deepEqual(rival5Command(0xac, 3), reply(0xac, 3));
  for (const bad of [reply(0xac, 1, 255), reply(0xac, 0, 0, 0), reply(0xad, 0, 255)]) {
    assert.throws(() => rival5VerifySlot(bad, decoded, 3));
  }
});

test('all polling selectors follow native validation and vendor frequency mapping', () => {
  for (const [selector, hz] of [[1, 1000], [2, 500], [3, 250], [4, 125]]) {
    assert.equal(rival5DecodePolling(reply(0xab, selector)).hz, hz);
    assert.deepEqual(rival5EncodePolling(hz), reply(0x2b, selector));
  }
  const unknown = rival5DecodePolling(reply(0xab, 99));
  assert.equal(unknown.selector, 99); assert.equal(unknown.hz, null);
  for (const hz of [0, 1, 8000, NaN, Infinity, '1000']) assert.throws(() => rival5EncodePolling(hz));
});

test('active stage has an independent AE GET and exact 2E SET bounded by count', () => {
  assert.equal(rival5DecodeActive(reply(0xae, 1)).active, 1);
  assert.deepEqual(rival5EncodeActive(1, 2), reply(0x2e, 1));
  for (const args of [[2, 2], [-1, 2], [0, 0], [0, 6], [1.5, 5]]) assert.throws(() => rival5EncodeActive(...args));
  assert.throws(() => rival5DecodeActive(reply(0xae, 5)));
});

test('firmware is opcode-prefixed ASCII; native getter always exposes exact build', () => {
  assert.equal(rival5DecodeFirmware(firmware('1.0.16')), '1.0.16');
  assert.equal(rival5DecodeFirmware(firmware('1.0.16 +344d4866')), RIVAL5.firmware);
  for (const bad of [reply(0x90, 1, 0, 11), firmware('1.0.16 +notahash'), firmware('unrelated'), reply(0xad, 49, 46, 48, 46, 49, 49)]) {
    assert.throws(() => rival5DecodeFirmware(bad));
  }
  const dirty = firmware('1.0.16'); dirty[30] = 1;
  assert.throws(() => rival5DecodeFirmware(dirty));
  assert.throws(() => rival5DecodeFirmware(new Uint8Array(64).fill(49)));
});

test('DataView offset and input ownership are respected without mutating source buffers', () => {
  const memory = new Uint8Array(80).fill(77); memory.set(table(), 8);
  const view = new DataView(memory.buffer, 8, 64), decoded = rival5DecodeDpi(view);
  assert.deepEqual(decoded.codes, [4, 9, 0, 255, 1]);
  decoded.frame[3] = 99; assert.equal(memory[11], 4);
  const copy = copyRival5Bytes(view); copy[0] = 0; assert.equal(memory[8], 0xad);
  assert.throws(() => copyRival5Bytes([0xad]));
});

test('incomplete, report-ID-prefixed, mismatched and padded replies are rejected', () => {
  for (const raw of [table().slice(0, 13), new Uint8Array(63), new Uint8Array(65), reply(0xab, 1)]) {
    assert.throws(() => rival5DecodeDpi(raw));
  }
  const dirty = table(); dirty[63] = 1;
  assert.throws(() => rival5DecodeDpi(dirty));
  assert.throws(() => rival5Reply(reply(0xab, 1), 'active'));
  assert.throws(() => rival5DecodePolling(reply(0xab, 1, 1)));
});

test('malformed table metadata and partial raw tables cannot authorize replacements', () => {
  for (const [count, active] of [[0, 0], [6, 0], [2, 2], [1, 255]]) {
    const raw = table(); raw[1] = count; raw[2] = active;
    assert.throws(() => rival5DecodeDpi(raw));
  }
  for (const codes of [[8, 16], [4, 9, 0, 0, 256], [8, 16, 0, 0, -1], [8, 16, 0, 0, 0.5], [8, 16, 0, 0, NaN], new Array(5)]) {
    assert.throws(() => rival5EncodeDpi({ count: 2, active: 1, codes }));
  }
});

test('DPI edit rejects disabled slots and unsupported targets before constructing a request', () => {
  for (const index of [-1, 2, 4, 0.5, NaN]) assert.throws(() => rival5EditDpi(table(), index, 800));
  for (const dpi of [0, 49, 75, 18050, 65535, NaN, Infinity, '800']) assert.throws(() => rival5EditDpi(table(), 0, dpi));
});

test('request validator limits opcodes, selectors and padding while preserving raw disabled slots', () => {
  for (const raw of [reply(0x21), reply(0x29), reply(0x2b, 0), reply(0x2b, 5), reply(0x90, 2), reply(0xac, 5), reply(0x2e, 5), reply(0xab, 1), reply(0x11, 1)]) {
    assert.throws(() => rival5ValidateRequest(raw));
  }
  const set = rival5EditDpi(table(), 0, 800);
  assert.deepEqual(rival5ValidateRequest(set), set);
  assert.throws(() => rival5Command(0x21, 0, 255, 255, 255));
  assert.throws(() => rival5Command(0x2b, 1.5));
  assert.throws(() => rival5Command(0x2b, ...Array(64).fill(0)));
});

test('generic success shaped SET responses require exact command and zero status/padding', () => {
  const request = rival5EncodePolling(500);
  rival5Acknowledgement(reply(0x2b), request);
  rival5Acknowledgement(reply(0x11), rival5Command(0x11));
  for (const bad of [reply(0x2d), reply(0x2b, 1), reply(0x2b, 0, 1), new Uint8Array(2)]) assert.throws(() => rival5Acknowledgement(bad, request));
  assert.throws(() => rival5Acknowledgement(reply(0xab), rival5Read('polling')));
});
