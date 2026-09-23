import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite = await createServer({
  root:fileURLToPath(new URL('../..', import.meta.url)), configFile:false, appType:'custom',
  optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false},
});
after(() => vite.close());
const codec = await vite.ssrLoadModule('/research/protocols/attackshark-pan1080-codec.ts');

function identity(id = 1660, command = 0x8f) {
  const body = new Uint8Array(64); body[0] = command;
  new DataView(body.buffer).setUint32(1, id, true);
  return body;
}

function dpiBody(count = 6) {
  const body = Uint8Array.from({length:64}, (_, index) => (index * 17 + 9) & 255);
  body[0] = 0x37; // GET reader never checks a response-command echo.
  body[1] = 0xa5;
  body[2] = 2;
  body[3] = count;
  for (let i = 0; i < 8; i += 1) {
    const x = 400 + i * 50, y = 450 + i * 50, color = 0x102030 + i * 0x010101;
    body[8 + i * 2] = x & 255; body[9 + i * 2] = x >>> 8;
    body[24 + i * 2] = y & 255; body[25 + i * 2] = y >>> 8;
    body[40 + i * 3] = color >>> 16;
    body[41 + i * 3] = (color >>> 8) & 255;
    body[42 + i * 3] = color & 255;
  }
  return body;
}

test('8F identity accepts 1660 and rejects the CH585 sibling and other IDs', () => {
  const decoded = codec.decodeAttackSharkPan1080IdentityBody(identity());
  assert.equal(decoded.internalId, 1660);
  assert.equal(decoded.family, 'Pan1080-8K');
  assert.equal(decoded.staticIdentityMatch, true);
  assert.equal(decoded.hardwareVerified, false);
  assert.throws(() => codec.decodeAttackSharkPan1080IdentityBody(identity(3015)), /CH585/);
  for (const id of [0, 1659, 0xffffffff]) assert.throws(() => codec.decodeAttackSharkPan1080IdentityBody(identity(id)), /internal ID/);
  assert.throws(() => codec.decodeAttackSharkPan1080IdentityBody(identity(1660, 0x90)), /identity command/);
});

test('D4 request decoder follows the GET reader count and X/Y/RGB offsets', () => {
  const decoded = codec.decodeAttackSharkPan1080DpiBody(dpiBody());
  assert.equal(decoded.requestCommand, 0xd4);
  assert.deepEqual([...decoded.uninterpretedHeader], [0x37, 0xa5]);
  assert.equal(decoded.rawCurrentStage, 2);
  assert.equal(decoded.sourceCurrentStage, 2);
  assert.equal(decoded.reportedStageCount, 6);
  assert.equal(decoded.staticConfiguredStageCount, 6);
  assert.equal(decoded.stages.length, 6);
  assert.deepEqual(decoded.stages[2], {
    stageIndex:2, xDpi:500, yDpi:550, color:0x122232, rgb:[0x12,0x22,0x32],
  });
});

test('DPI decoder bounds the count but preserves the documented current-stage transform', () => {
  const empty = dpiBody(0); empty[2] = 9;
  const decoded = codec.decodeAttackSharkPan1080DpiBody(empty);
  assert.equal(decoded.rawCurrentStage, 9);
  assert.equal(decoded.sourceCurrentStage, 0);
  assert.deepEqual(decoded.stages, []);
  assert.throws(() => codec.decodeAttackSharkPan1080DpiBody(dpiBody(9)), /eight-slot/);
});

test('option decoders clone all unknown bytes and isolate exact subviews', () => {
  const backing = new Uint8Array(66);
  backing.set(dpiBody(), 1);
  const view = new Uint8Array(backing.buffer, 1, 64);
  const decoded = codec.decodeAttackSharkPan1080DpiBody(view);
  const snapshot = decoded.bytes.slice();
  backing.fill(0);
  assert.deepEqual(decoded.bytes, snapshot);
  assert.equal(decoded.stages[0].xDpi, 400);
  assert.equal(decoded.uninterpretedHeader[0], 0x37);
});

test('D3 option0 rate decoder covers all explicit switch cases without requiring echo', () => {
  for (const [code, hz] of [[8,125],[4,250],[2,500],[1,1000],[0x84,2000],[0x82,4000],[0x81,8000]]) {
    const body = Uint8Array.from({length:64}, (_, index) => (index * 29) & 255);
    body[0] = 0xee; body[9] = code;
    const decoded = codec.decodeAttackSharkPan1080ReportRateBody(body);
    assert.equal(decoded.requestCommand, 0xd3);
    assert.equal(decoded.code, code);
    assert.equal(decoded.hz, hz);
    assert.equal(decoded.bytes[0], 0xee);
  }
  for (const code of [0, 3, 0x80, 0xff]) {
    const body = new Uint8Array(64); body[9] = code;
    assert.throws(() => codec.decodeAttackSharkPan1080ReportRateBody(body), /report-rate code/);
  }
});

test('all decoders reject non-64-byte bodies while accepting 64-byte subviews', () => {
  for (const length of [0, 63, 65]) {
    const body = new Uint8Array(length);
    assert.throws(() => codec.decodeAttackSharkPan1080DpiBody(body), /64-byte/);
    assert.throws(() => codec.decodeAttackSharkPan1080ReportRateBody(body), /64-byte/);
    assert.throws(() => codec.decodeAttackSharkPan1080IdentityBody(body), /64-byte/);
  }
  const backing = new Uint8Array(66); backing.set(identity(), 1);
  assert.equal(codec.decodeAttackSharkPan1080IdentityBody(new Uint8Array(backing.buffer, 1, 64)).internalId, 1660);

  const buffer = Buffer.alloc(128, 0xcc);
  buffer.set(identity(), 32);
  const bufferView = buffer.subarray(32, 96);
  const decoded = codec.decodeAttackSharkPan1080IdentityBody(bufferView);
  buffer.fill(0, 32, 96);
  assert.equal(decoded.internalId, 1660);
  assert.equal(decoded.bytes[0], 0x8f);
  assert.equal(decoded.bytes[1], 0x7c);
});
