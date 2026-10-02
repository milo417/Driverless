import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const {
  encodeRazerCurrentDpiRead: read,
  encodeRazerCurrentDpiWrite: write,
  decodeRazerCurrentDpiReply: decode
} = await vite.ssrLoadModule('/lib/protocols/razer-current-dpi.ts');
const { RazerUnsupportedRead } = await vite.ssrLoadModule('/lib/protocols/razer-codec.ts');
// Keep packet fixtures independent of the production checksum implementation.
const checksum = frame => {
  frame[88] = frame.subarray(2, 88).reduce((a, b) => a ^ b, 0);
  return frame;
};
const fixture = (head, tailChecksum) =>
  new Uint8Array(Buffer.from(head.padEnd(176, '0') + tailChecksum + '00', 'hex'));
const reply = (query, payload, status = 2) => {
  const frame = Uint8Array.from(query);
  frame[0] = status;
  frame[5] = payload.length;
  frame.fill(0, 8, 88);
  frame.set(payload, 8);
  return new DataView(checksum(frame).buffer);
};

test('current DPI packets use independent seven-byte GET/SET fixtures and storage selectors', () => {
  assert.deepEqual(read(0x1f), fixture('001f00000007048501', '87'));
  assert.deepEqual(read(0xff, 0), fixture('00ff00000007048500', '86'));
  assert.deepEqual(write(0x1f, { x: 1600, y: 800 }), fixture('001f00000007040501064003200000', '62'));
  assert.deepEqual(write(0xff, { x: 1600, y: 800 }, 0), fixture('00ff00000007040500064003200000', '63'));
  for (const transaction of [-1, 256, 1.5, NaN]) assert.throws(() => read(transaction));
  for (const storage of [-1, 2, 0.5, null]) assert.throws(() => read(0x1f, storage));
  for (const dpi of [null, {}, { x: 0, y: 800 }, { x: 65536, y: 800 }, { x: 800, y: 1.5 }])
    assert.throws(() => write(0x1f, dpi));
});

test('GET accepts independently recorded V3 DPI bytes, including store-zero response to store-one request', () => {
  const query = read(0x1f);
  const packet = fixture('021f00000007048500064006400000', '86');
  const parsed = decode(new DataView(packet.buffer), query, 35000);
  assert.deepEqual(
    { status: parsed.status, x: parsed.x, y: parsed.y },
    { status: 'ready', x: 1600, y: 1600 }
  );
  assert.deepEqual(parsed.payload, new Uint8Array([0, 6, 64, 6, 64, 0, 0]));
  const backing = new Uint8Array(110);
  backing.set(packet, 10);
  const offsetParsed = decode(new DataView(backing.buffer, 10, 90), query, 35000);
  backing.fill(255);
  assert.equal(offsetParsed.payload[1], 6);
});

test('SET ACK has no inferred DPI, and a subsequent GET can expose a write that did not apply', () => {
  const query = write(0xff, { x: 3200, y: 6400 }, 1);
  const ack = decode(reply(query, [0, 0, 0, 0, 0, 0, 0]), query, 8500);
  assert.equal(ack.status, 'ready');
  assert.equal(ack.x, undefined);
  assert.equal(ack.y, undefined);
  const get = read(0xff, 0);
  const actual = decode(reply(get, [0, 3, 32, 3, 32, 0, 0]), get, 8500);
  assert.equal(actual.x, 800);
  assert.notEqual(actual.x, 3200);
});

test('busy and unsupported statuses do not decode placeholder bytes as DPI', () => {
  const query = read(0x1f);
  const busy = decode(reply(query, [], 1), query, 35000);
  assert.deepEqual(busy, { status: 'busy', payload: new Uint8Array() });
  assert.throws(() => decode(reply(query, [], 5), query, 35000), RazerUnsupportedRead);
  for (const status of [0, 3, 4, 255])
    assert.throws(() => decode(reply(query, [0, 3, 32, 3, 32, 0, 0], status), query, 35000));
});

// razer-read-boundaries-v5 graded the storage selector, a zero axis and the model
// ceiling separately from framing. None of them selects an offset in the vendor's own
// Protocol25 decoder, so none can make a later field be read from the wrong place, and
// all three report the field as unread instead of discarding a well-formed reply.
test('an unread current-DPI field is reported, not thrown away', () => {
  const query = read(0x1f);
  for (const [payload, expected] of [
    [[2, 3, 32, 3, 32, 0, 0], /storage selector 2/],
    [[0, 0, 0, 3, 32, 0, 0], /zero has no established device meaning/],
    [[0, 3, 32, 0, 0, 0, 0], /zero has no established device meaning/],
    [[0, 0x21, 0x35, 3, 32, 0, 0], /exceeds this build's 8500 ceiling/]
  ]) {
    const result = decode(reply(query, payload), query, 8500);
    assert.equal(result.status, 'ready');
    assert.equal(result.x, undefined, 'an unread field must not be published as a value');
    assert.equal(result.y, undefined);
    assert.ok(result.issues?.length, `${payload} must record why the field is unread`);
    assert.match(result.issues[0], expected);
    assert.ok(result.payload, 'the raw payload is always preserved');
  }
  // A fully readable reply is unchanged.
  const good = decode(reply(query, [0, 3, 32, 3, 32, 0, 0]), query, 8500);
  assert.equal(good.x, 800);
  assert.equal(good.y, 800);
  assert.equal(good.issues, undefined);
});

test('correlation, framing, checksum and model ceiling reject wrong or malformed replies', () => {
  const query = read(0x1f);
  for (const [offset, value] of [
    [1, 0xff],
    [2, 1],
    [3, 1],
    [4, 1],
    [5, 6],
    [6, 0],
    [7, 0x05],
    [89, 1]
  ]) {
    const packet = new Uint8Array(reply(query, [0, 3, 32, 3, 32, 0, 0]).buffer);
    packet[offset] = value;
    checksum(packet);
    assert.throws(() => decode(new DataView(packet.buffer), query, 35000));
  }
  const corrupt = reply(query, [0, 3, 32, 3, 32, 0, 0]);
  corrupt.setUint8(88, 0);
  assert.throws(() => decode(corrupt, query, 35000), /checksum/);
  for (const size of [0, 89, 91])
    assert.throws(() => decode(new DataView(new ArrayBuffer(size)), query, 35000));
  for (const max of [0, 65536, NaN, 8500.5])
    assert.throws(() => decode(reply(query, [0, 3, 32, 3, 32, 0, 0]), query, max));
  const wrongRequest = read(0x1f);
  wrongRequest[7] = 0x86;
  checksum(wrongRequest);
  assert.throws(() => decode(reply(query, [0, 3, 32, 3, 32, 0, 0]), wrongRequest, 35000));
});
