import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite = await createServer({
  root:fileURLToPath(new URL('../..', import.meta.url)),
  configFile:false,
  appType:'custom',
  optimizeDeps:{noDiscovery:true, include:[]},
  server:{middlewareMode:true, hmr:false},
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/research/protocols/attackshark-codec.ts');

function body(command) {
  const bytes = new Uint8Array(64);
  bytes[0] = command;
  return bytes;
}

function identity(id = 3015) {
  const bytes = body(0x8f);
  new DataView(bytes.buffer).setUint32(1, id, true);
  return bytes;
}

function dpiBody() {
  const bytes = body(0x37); // GET reader does not check a response-command echo.
  bytes[1] = 0xa1;
  bytes[2] = 2;
  bytes[3] = 0xb3;
  const x = [50, 400, 800, 1600, 10000, 26000, 0x4321, 0x8765];
  const y = [100, 450, 850, 1650, 10100, 25950, 0x1234, 0x5678];
  const colors = [0x102030, 0x405060, 0x708090, 0xa0b0c0, 0xd0e0f0, 0x123456, 0xabcdef, 0x654321];
  for (let i = 0; i < 8; i += 1) {
    bytes[8 + i * 2] = x[i] & 255;
    bytes[9 + i * 2] = x[i] >>> 8;
    bytes[24 + i * 2] = y[i] & 255;
    bytes[25 + i * 2] = y[i] >>> 8;
    bytes[40 + i * 3] = colors[i] >>> 16;
    bytes[41 + i * 3] = (colors[i] >>> 8) & 255;
    bytes[42 + i * 3] = colors[i] & 255;
  }
  return bytes;
}

test('8F identity accepts only the static CH585 internal ID', () => {
  const decoded = codec.decodeAttackSharkCh585IdentityBody(identity());
  assert.equal(decoded.command, 0x8f);
  assert.equal(decoded.internalId, 3015);
  assert.equal(decoded.family, 'CH585/RY6608');
  assert.equal(decoded.staticIdentityMatch, true);
  assert.equal(decoded.hardwareVerified, false);
  assert.deepEqual(decoded.bytes, identity());
  assert.throws(() => codec.decodeAttackSharkCh585IdentityBody(identity(1660)), /Pan1080/);
  for (const id of [0, 3014, 0xffffffff]) {
    assert.throws(() => codec.decodeAttackSharkCh585IdentityBody(identity(id)), /internal ID/);
  }
});

test('90 DPI body decodes all eight X/Y/color slots and marks two unused slots', () => {
  const source = dpiBody();
  const decoded = codec.decodeAttackSharkCh585DpiBody(source);
  assert.equal(decoded.requestCommand, 0x90);
  assert.equal(decoded.currentStage, 2);
  assert.deepEqual(decoded.uninterpretedHeader, {byte0:0x37, byte1:0xa1, byte3:0xb3});
  assert.equal(decoded.configuredStageCount, 6);
  assert.equal(decoded.stages.length, 8);
  assert.deepEqual(decoded.stages[2], {
    stageIndex:2,
    configured:true,
    xDpi:800,
    yDpi:850,
    color:0x708090,
    rgb:[0x70, 0x80, 0x90],
  });
  assert.deepEqual(decoded.stages.slice(6).map(stage => ({
    configured:stage.configured,
    x:stage.xDpi,
    y:stage.yDpi,
    color:stage.color,
  })), [
    {configured:false, x:0x4321, y:0x1234, color:0xabcdef},
    {configured:false, x:0x8765, y:0x5678, color:0x654321},
  ]);
  decoded.bytes[8] ^= 0xff;
  assert.equal(source[8], 50);
});

test('preserving DPI patch changes only selected fields and never mutates input', () => {
  const source = dpiBody();
  const original = source.slice();
  const patched = codec.patchAttackSharkCh585DpiBody(source, {
    stageIndex:2,
    xDpi:1200,
    yDpi:1250,
    color:0x0102fe,
  });
  const changed = new Set([12, 13, 28, 29, 46, 47, 48]);
  for (let i = 0; i < 64; i += 1) {
    assert.equal(patched[i], changed.has(i) ? patched[i] : original[i], `offset ${i}`);
  }
  assert.deepEqual(source, original);
  assert.equal(patched[0], 0x37);
  assert.deepEqual(codec.decodeAttackSharkCh585DpiBody(patched).stages[2], {
    stageIndex:2,
    configured:true,
    xDpi:1200,
    yDpi:1250,
    color:0x0102fe,
    rgb:[1, 2, 254],
  });
});

test('DPI patch rejects out-of-range and unused stages and invalid values', () => {
  const source = dpiBody();
  for (const stageIndex of [-1, 8, 1.5, NaN]) {
    assert.throws(() => codec.patchAttackSharkCh585DpiBody(source, {stageIndex, xDpi:800}), /stage/);
  }
  for (const stageIndex of [6, 7]) {
    assert.throws(() => codec.patchAttackSharkCh585DpiBody(source, {stageIndex, xDpi:800}), /unused/);
  }
  for (const xDpi of [0, 49, 75, 26050, NaN, Infinity]) {
    assert.throws(() => codec.patchAttackSharkCh585DpiBody(source, {stageIndex:0, xDpi}), /DPI/);
  }
  for (const color of [-1, 0x1000000, 1.5, NaN]) {
    assert.throws(() => codec.patchAttackSharkCh585DpiBody(source, {stageIndex:0, color}), /color/);
  }
  assert.throws(() => codec.patchAttackSharkCh585DpiBody(source, {stageIndex:0}), /does not contain/);
});

test('88 report-rate body decodes every official CH585 code and rejects unknown codes', () => {
  for (const [code, hz] of [[0x08,125],[0x04,250],[0x02,500],[0x01,1000],[0x84,2000],[0x82,4000],[0x81,8000]]) {
    const bytes = body(0xee);
    bytes[1] = code;
    assert.deepEqual(codec.decodeAttackSharkCh585ReportRateBody(bytes), {
      requestCommand:0x88,
      responseByte0:0xee,
      code,
      hz,
      hardwareVerified:false,
    });
  }
  for (const code of [0, 3, 0x80, 0xff]) {
    const bytes = body(0x88);
    bytes[1] = code;
    assert.throws(() => codec.decodeAttackSharkCh585ReportRateBody(bytes), /report-rate code/);
  }
});

test('only identity requires a response echo; lengths and subview boundaries stay strict', () => {
  const dpi = dpiBody(); dpi[0] = 0x10;
  assert.equal(codec.decodeAttackSharkCh585DpiBody(dpi).uninterpretedHeader.byte0, 0x10);
  const rate = body(0x08); rate[1] = 1;
  assert.equal(codec.decodeAttackSharkCh585ReportRateBody(rate).hz, 1000);
  assert.throws(() => codec.decodeAttackSharkCh585IdentityBody(body(0x90)), /command/);
  for (const length of [0, 63, 65]) {
    assert.throws(() => codec.decodeAttackSharkCh585DpiBody(new Uint8Array(length)), /64-byte/);
  }
  const backing = new Uint8Array(66);
  backing.set(dpiBody(), 1);
  const subview = new Uint8Array(backing.buffer, 1, 64);
  assert.equal(subview.byteOffset, 1);
  const decoded = codec.decodeAttackSharkCh585DpiBody(subview);
  assert.equal(decoded.stages[2].xDpi, 800);
  backing[13] = 0;
  assert.equal(decoded.bytes[12], 0x20);
  const shortSubview = new Uint8Array(new ArrayBuffer(64), 1, 63);
  assert.throws(() => codec.decodeAttackSharkCh585DpiBody(shortSubview), /64-byte/);

  const buffer = Buffer.alloc(128, 0xcc);
  buffer.set(identity(), 32);
  const bufferView = buffer.subarray(32, 96);
  const identityDecoded = codec.decodeAttackSharkCh585IdentityBody(bufferView);
  buffer.fill(0, 32, 96);
  assert.equal(identityDecoded.internalId, 3015);
  assert.equal(identityDecoded.bytes[0], 0x8f);
  assert.equal(identityDecoded.bytes[1], 0xc7);
});

test('GET90 leaves unread header bytes uninterpreted and preserves them in patches', () => {
  const source = dpiBody();
  source[1] = 0xff;
  source[2] = 0xfe;
  source[3] = 0xfd;
  const decoded = codec.decodeAttackSharkCh585DpiBody(source);
  assert.equal(decoded.currentStage, 0xfe);
  assert.deepEqual(decoded.uninterpretedHeader, {byte0:0x37, byte1:0xff, byte3:0xfd});
  const patched = codec.patchAttackSharkCh585DpiBody(source, {stageIndex:5, xDpi:26000});
  assert.deepEqual([...patched.slice(0, 8)], [...source.slice(0, 8)]);
});
