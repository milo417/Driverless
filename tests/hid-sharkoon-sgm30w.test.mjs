import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SGM30W_SOURCE, SGM30W_VISIBLE_BUTTON_IDS, copySgm30wBytes, copySgm30wDescriptor,
  decodeSgm30wImage, decodeSgm30wReadFrame, makeSgm30wImageGets, makeSgm30wMemoryGet,
  makeSgm30wReadRequest, sgm30wChecksum, validateSgm30wReadRequest,
} from '../lib/protocols/sharkoon-sgm30w.ts';
import { SharkoonSgm30wReadSession } from '../lib/protocols/sharkoon-sgm30w-session.ts';
import { fixture, Sgm30wSyntheticDevice, deferFirst, tick } from './helpers/sharkoon-sgm30w-synthetic.mjs';

const raw = () => Uint8Array.from(fixture.image);

test('SGM30W source-bound request vectors and additive checksum', () => {
  assert.deepEqual([...makeSgm30wReadRequest('device-info')], [8, 1, 0, 0, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 68]);
  assert.deepEqual([...makeSgm30wMemoryGet(190, 3)], [8, 8, 0, 0, 190, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 132]);
  assert.equal(sgm30wChecksum(Uint8Array.of(255, 254, 200)), (85 - 709) & 255);
  assert.equal(SGM30W_SOURCE.writesEnabled, false);
  assert.equal(SGM30W_SOURCE.liveRegistration, false);
});

test('SGM30W full image requests include the final three bytes without holes', () => {
  const requests = makeSgm30wImageGets();
  const coverage = new Uint8Array(193);
  assert.equal(requests.length, 20);
  for (const request of requests) {
    assert.equal(request.length, 17);
    assert.equal(request.reduce((a, b) => a + b, 0) & 255, 85);
    for (let i = request[4]; i < request[4] + request[5]; i++) coverage[i]++;
  }
  assert.ok(coverage.every(value => value === 1));
  requests[0][0] = 0;
  assert.equal(makeSgm30wImageGets()[0][0], 8);
});

test('SGM30W restricts memory requests to normal configuration', () => {
  for (const args of [[-1, 1], [0, 0], [0, 11], [192, 2], [193, 1], [1.5, 1], [0, NaN], [65535, 1]]) {
    assert.throws(() => makeSgm30wMemoryGet(...args), /outside-ordinary-image/);
  }
  assert.throws(() => makeSgm30wReadRequest('reset'), /unsupported-read-command/);
});

test('SGM30W rejects SET, ACK, noncanonical and malformed request frames', () => {
  for (let command = 0; command < 256; command++) {
    if ([1, 3, 8, 14, 18].includes(command)) continue;
    const request = makeSgm30wMemoryGet(0, 10);
    request[1] = command;
    assert.throws(() => validateSgm30wReadRequest(request));
  }
  for (const offset of [0, 2, 6, 16]) {
    const request = makeSgm30wMemoryGet(0, 10);
    request[offset] ^= 1;
    assert.throws(() => validateSgm30wReadRequest(request));
  }
  for (const length of [0, 16, 18]) assert.throws(() => validateSgm30wReadRequest(new Uint8Array(length)));
});

test('SGM30W frame parser rejects wrong report, command, length and request echo', () => {
  const device = new Sgm30wSyntheticDevice();
  const request = makeSgm30wMemoryGet(0, 10);
  const frame = device.reply({ request, requestId: 1 }).frame;
  for (const [offset, value, pattern] of [[0, 9, /wrong-report/], [1, 7, /wrong-command/]]) {
    const bad = frame.slice(); bad[offset] = value;
    assert.throws(() => decodeSgm30wReadFrame(request, bad), pattern);
  }
  for (const length of [0, 16, 18]) assert.throws(() => decodeSgm30wReadFrame(request, new Uint8Array(length)));
  assert.throws(() => decodeSgm30wReadFrame(request, request.slice()), /request-echo/);
});

test('SGM30W frame parser preserves unknown response headers without inventing correlation', () => {
  const device = new Sgm30wSyntheticDevice();
  const request = makeSgm30wMemoryGet(0, 10);
  const frame = device.reply({ request, requestId: 1 }).frame;
  const decoded = decodeSgm30wReadFrame(request, frame);
  assert.deepEqual(decoded.raw, frame);
  assert.equal(decoded.association, 'report-and-command-only');
  frame.fill(0);
  assert.equal(decoded.raw[3], 0xaa);
  assert.equal(decoded.raw[16], 0xee);
});

test('SGM30W pure image decoder keeps unknown fields and all sixteen button slots', () => {
  const source = raw(); const image = decodeSgm30wImage(source);
  assert.deepEqual(image.raw, source);
  assert.equal(image.stages.length, 8);
  assert.equal(image.buttons.length, 16);
  assert.deepEqual(image.buttons.filter(x => x.visibleInSourceUi).map(x => x.id).sort((a, b) => a - b), [...SGM30W_VISIBLE_BUTTON_IDS].sort((a, b) => a - b));
  assert.deepEqual(image.unknownTail, source.slice(160));
  assert.deepEqual(image.rawLighting, source.slice(76, 96));
  assert.equal(image.buttons[15].functionCode, source[156]);
  assert.equal(image.buttons[15].dataUnsigned, source[157] | (source[158] << 8));
  source.fill(0);
  assert.deepEqual(image.raw, raw());
});

test('SGM30W all 54 DPI dictionary entries match independent source-derived fixtures', () => {
  for (const [code, value] of fixture.dpiPairs) {
    const source = raw(); source[12] = code & 255; source[14] = code >>> 8;
    assert.equal(decodeSgm30wImage(source).stages[0].displayDpi, value);
  }
  for (const code of [0, 1, 5, 0x7777, 0xffff]) {
    const source = raw(); source[12] = code & 255; source[14] = code >>> 8;
    assert.equal(decodeSgm30wImage(source).stages[0].displayDpi, null);
  }
});

test('SGM30W raw DPI count, active stage and unknown codes are not replaced with defaults', () => {
  const source = raw(); source[2] = 254; source[4] = 253;
  const image = decodeSgm30wImage(source);
  assert.equal(image.rawDpiCount, 254);
  assert.equal(image.rawActiveStage, 253);
  assert.equal(image.stages[6].displayDpi, null);
  assert.equal(image.stages[5].displayDpi, 6000);
});

test('SGM30W rate code retains literal UI label and unknown values', () => {
  for (const [code, hz] of [[8, 125], [4, 250], [2, 500], [1, 1000]]) {
    const source = raw(); source[0] = code;
    assert.equal(decodeSgm30wImage(source).polling.displayHz, hz);
    assert.equal(decodeSgm30wImage(source).polling.sourceLabel, `${hz}Hz/ms`);
  }
  const source = raw(); source[0] = 255;
  assert.equal(decodeSgm30wImage(source).polling.displayHz, null);
  assert.equal(decodeSgm30wImage(source).polling.rawCode, 255);
});

test('SGM30W input length and shared-buffer checks fail closed', () => {
  for (const length of [0, 192, 194]) assert.throws(() => decodeSgm30wImage(new Uint8Array(length)));
  assert.throws(() => copySgm30wBytes(new Uint8Array(new SharedArrayBuffer(17)), 17));
  assert.throws(() => copySgm30wBytes(new Uint16Array(17), 17));
});

test('SGM30W constructor identities differ from dispatch keys and reject unrelated collections', () => {
  assert.equal(copySgm30wDescriptor(fixture.descriptor).productId, 4496);
  assert.equal(copySgm30wDescriptor({ ...fixture.descriptor, productId: 4497 }).productId, 4497);
  for (const [field, value] of [['vendorId', 0x261d], ['productId', 144], ['productId', 145], ['usagePage', 1], ['usage', 1], ['inputReportBytes', 16], ['outputReportBytes', 18], ['collectionKey', '']]) {
    assert.throws(() => copySgm30wDescriptor({ ...fixture.descriptor, [field]: value }));
  }
});

test('SGM30W synthetic session requires two fresh complete reads', async () => {
  const device = new Sgm30wSyntheticDevice(); const session = new SharkoonSgm30wReadSession(device);
  const snapshot = await session.readFresh();
  assert.equal(snapshot.status, 'synthetic-read-only');
  assert.equal(snapshot.independentPasses, 2);
  assert.deepEqual(snapshot.image.raw, device.image);
  assert.deepEqual([...snapshot.identityBytes], [0x31, 0x42, 0x53, 0x12, 0x34, 1]);
  assert.equal(device.calls.filter(x => x.request[1] === 8).length, 40);
  assert.equal(device.calls.length, 46);
  assert.ok(device.calls.every(x => x.request[1] !== 7));
  session.close();
});

test('SGM30W repeated reads never use a cached image', async () => {
  const device = new Sgm30wSyntheticDevice(); const session = new SharkoonSgm30wReadSession(device);
  const first = await session.readFresh(); const second = await session.readFresh();
  assert.equal(device.calls.length, 92);
  assert.notEqual(first.image.raw, second.image.raw);
  session.close();
});

test('SGM30W caller mutation cannot forge a private baseline', async () => {
  const device = new Sgm30wSyntheticDevice(); const session = new SharkoonSgm30wReadSession(device);
  const first = await session.readFresh();
  first.image.raw.fill(0); first.identityBytes.fill(0); first.image.stages[0].record.fill(0);
  const second = await session.verifyUnchanged(first);
  assert.deepEqual(second.image.raw, device.image);
  assert.equal(device.calls.length, 92);
  session.close();
});

test('SGM30W foreign and fabricated baselines cause no exchanges', async () => {
  const firstDevice = new Sgm30wSyntheticDevice(); const secondDevice = new Sgm30wSyntheticDevice();
  const first = new SharkoonSgm30wReadSession(firstDevice); const second = new SharkoonSgm30wReadSession(secondDevice);
  const baseline = await first.readFresh();
  await assert.rejects(second.verifyUnchanged(baseline), /foreign-or-invalid-baseline/);
  await assert.rejects(second.verifyUnchanged({ ...baseline }), /foreign-or-invalid-baseline/);
  assert.equal(secondDevice.calls.length, 0);
  first.close(); second.close();
});

test('SGM30W same-instance and cross-instance endpoint overlap is refused', async () => {
  const device = new Sgm30wSyntheticDevice(); const release = deferFirst(device);
  const first = new SharkoonSgm30wReadSession(device);
  const otherDevice = new Sgm30wSyntheticDevice(); otherDevice.endpointKey = device.endpointKey;
  const other = new SharkoonSgm30wReadSession(otherDevice);
  const pending = first.readFresh(); await tick();
  await assert.rejects(first.readFresh(), /endpoint-busy/);
  await assert.rejects(other.readFresh(), /endpoint-busy/);
  assert.equal(otherDevice.calls.length, 0);
  await release(); await pending;
  await other.readFresh();
  first.close(); other.close();
});

test('SGM30W independently changed image is rejected without partial snapshot', async () => {
  const device = new Sgm30wSyntheticDevice();
  device.hook = (_, d) => { if (d.calls.length === 24) d.image[192] ^= 1; };
  const session = new SharkoonSgm30wReadSession(device);
  await assert.rejects(session.readFresh(), /independent-read-mismatch/);
  assert.equal(session.state, 'tainted');
  assert.equal(device.calls.filter(x => x.request[1] === 8).length, 40);
});

test('SGM30W identity, firmware and profile changes between complete reads are rejected', async t => {
  for (const field of ['identity', 'firmware', 'profile']) await t.test(field, async () => {
    const device = new Sgm30wSyntheticDevice();
    device.hook = (_, d) => { if (d.calls.length === 24) { if (field === 'profile') d.profile++; else d[field][0]++; } };
    const session = new SharkoonSgm30wReadSession(device);
    await assert.rejects(session.readFresh(), /independent-read-mismatch/);
  });
});

test('SGM30W external change requires a new baseline and never emits SET', async () => {
  const device = new Sgm30wSyntheticDevice(); const session = new SharkoonSgm30wReadSession(device);
  const baseline = await session.readFresh(); device.image[180] ^= 7;
  await assert.rejects(session.verifyUnchanged(baseline), /external-change/);
  assert.equal(device.calls.length, 92);
  assert.ok(device.calls.every(x => x.request[1] !== 7));
  await assert.rejects(session.verifyUnchanged(baseline), /foreign-or-invalid-baseline/);
});

test('SGM30W wrong host association rejects stale or cross-endpoint responses', async t => {
  for (const field of ['requestId', 'endpointKey']) await t.test(field, async () => {
    const device = new Sgm30wSyntheticDevice();
    device.hook = (call, d) => ({ ...d.reply(call), [field]: field === 'requestId' ? call.requestId - 1 : 'other-endpoint' });
    await assert.rejects(new SharkoonSgm30wReadSession(device).readFresh(), /unbound-response/);
    assert.equal(device.calls.length, 1);
  });
});

test('SGM30W descriptor or transport mode change invalidates an in-flight read', async t => {
  for (const field of ['collectionKey', 'productId', 'mode']) await t.test(field, async () => {
    const device = new Sgm30wSyntheticDevice();
    device.hook = (_, d) => { if (field === 'mode') d.mode = 'live'; else d.descriptor[field] = field === 'productId' ? 4497 : 'changed'; };
    await assert.rejects(new SharkoonSgm30wReadSession(device).readFresh(), /identity-changed/);
  });
});

test('SGM30W malformed, ACK-only and echoed replies cannot produce a snapshot', async t => {
  for (const variant of ['length', 'report', 'ack', 'echo']) await t.test(variant, async () => {
    const device = new Sgm30wSyntheticDevice();
    device.hook = (call, d) => {
      const reply = d.reply(call);
      if (variant === 'length') reply.frame = reply.frame.slice(0, 16);
      if (variant === 'report') reply.frame[0] = 7;
      if (variant === 'ack') reply.frame[1] = 7;
      if (variant === 'echo') reply.frame = call.request.slice();
      return reply;
    };
    const session = new SharkoonSgm30wReadSession(device);
    await assert.rejects(session.readFresh());
    await assert.rejects(session.readFresh(), /session-tainted/);
    assert.equal(device.calls.length, 1);
  });
});

test('SGM30W timeout quarantines endpoint until the late reply settles', async () => {
  const device = new Sgm30wSyntheticDevice(); const release = deferFirst(device);
  const session = new SharkoonSgm30wReadSession(device, 15);
  await assert.rejects(session.readFresh(), /read-timeout/);
  const replacementDevice = new Sgm30wSyntheticDevice(); replacementDevice.endpointKey = device.endpointKey;
  const replacement = new SharkoonSgm30wReadSession(replacementDevice);
  await assert.rejects(replacement.readFresh(), /endpoint-busy/);
  await release();
  assert.equal(device.calls.length, 1);
  await assert.rejects(session.readFresh(), /session-tainted/);
  await replacement.readFresh(); replacement.close(); session.close();
});

test('SGM30W close rejects pending work and ignores its late completion', async () => {
  const device = new Sgm30wSyntheticDevice(); const release = deferFirst(device);
  const session = new SharkoonSgm30wReadSession(device);
  const pending = session.readFresh(); const rejected = assert.rejects(pending, /session-closed/);
  await tick(); session.close(); await rejected;
  await release();
  assert.equal(device.calls.length, 1);
  await assert.rejects(session.readFresh(), /session-closed/);
});

test('SGM30W transport failure and inactive receiver remain failures', async () => {
  const failed = new Sgm30wSyntheticDevice(); failed.hook = () => { throw new Error('read-lost'); };
  await assert.rejects(new SharkoonSgm30wReadSession(failed).readFresh(), /read-lost/);
  const receiver = new Sgm30wSyntheticDevice(); receiver.descriptor.productId = 4497; receiver.active = 0;
  await assert.rejects(new SharkoonSgm30wReadSession(receiver).readFresh(), /receiver-not-active/);
  assert.equal(receiver.calls.length, 1);
});

test('SGM30W receiver read checks active status in each complete pass', async () => {
  const receiver = new Sgm30wSyntheticDevice(); receiver.descriptor.productId = 4497;
  const session = new SharkoonSgm30wReadSession(receiver);
  await session.readFresh();
  assert.equal(receiver.calls.filter(x => x.request[1] === 3).length, 2);
  assert.equal(receiver.calls.length, 48);
  session.close();
});

test('SGM30W live mode and invalid timing are not admitted; no save surface exists', () => {
  const device = new Sgm30wSyntheticDevice(); device.mode = 'live';
  assert.throws(() => new SharkoonSgm30wReadSession(device), /live-transport-not-admitted/);
  device.mode = 'synthetic-only';
  for (const value of [0, -1, Infinity, NaN, 60001]) assert.throws(() => new SharkoonSgm30wReadSession(device, value));
  const session = new SharkoonSgm30wReadSession(device);
  for (const method of ['write', 'set', 'save', 'apply', 'reset', 'pair']) assert.equal(session[method], undefined);
  session.close();
});
