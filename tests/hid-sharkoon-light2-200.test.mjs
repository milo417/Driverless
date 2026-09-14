import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIGHT2_200_SOURCE, copyLight2Bytes, copyLight2Descriptor, decodeLight2Configuration,
  decodeLight2Identity, makeLight2ReadRequest,
} from '../lib/protocols/sharkoon-light2-200.ts';
import { SharkoonLight2ReadSession } from '../lib/protocols/sharkoon-light2-200-session.ts';
import { Light2SyntheticDevice, configurationFrames, descriptor, deferFirst, tick } from './helpers/sharkoon-light2-200-synthetic.mjs';

test('Light2 uses report 4 output reports with a 63-byte payload', () => {
  assert.deepEqual([...makeLight2ReadRequest('configuration')], [4, 0xa0, 1, 1, ...Array(60).fill(0)]);
  assert.deepEqual([...makeLight2ReadRequest('identity')], [4, 0xa0, 1, 0, ...Array(60).fill(0)]);
  for (const kind of ['bootloader', 'reset', 'macro', 'set', 0xa5]) assert.throws(() => makeLight2ReadRequest(kind));
  assert.equal(LIGHT2_200_SOURCE.writesEnabled, false);
  assert.equal(LIGHT2_200_SOURCE.liveRegistration, false);
});

test('Light2 complete pair is order-independent and preserves all 128 bytes', () => {
  const frames = configurationFrames(); const image = decodeLight2Configuration(frames.slice().reverse());
  assert.deepEqual(image.raw, Uint8Array.from([...frames[0], ...frames[1]]));
  assert.deepEqual(image.settings, frames[0].slice(6));
  assert.deepEqual(image.secondPayload, frames[1].slice(6));
  assert.equal(image.settings.length, 58);
  assert.equal(image.secondPayload.length, 58);
  assert.equal(image.frames[0][5], 0xbc);
  assert.equal(image.association, 'opcode-subcommand-and-part-only');
  assert.equal(image.buttonAssignmentsDecoded, false);
  frames[0].fill(0); frames[1].fill(0);
  assert.equal(image.raw[0], 4);
  assert.equal(image.frames[1][4], 2);
});

test('Light2 DPI raw codes retain color/Y ambiguity without fabricated units', () => {
  const frames = configurationFrames(); frames[0].set([0xa7, 0x42, 0xe1], 9);
  const image = decodeLight2Configuration(frames);
  assert.equal(image.dpiRecords.length, 8);
  assert.equal(image.dpiRecords[0].xCode, 0xa42);
  assert.equal(image.dpiRecords[0].yLowByte, 0xe1);
  assert.equal(image.dpiRecords[0].yAndColorHighNibble, 7);
  assert.equal(image.dpiRecords[0].dpi, null);
});

test('Light2 source rate tags stay distinct from a measured frequency', () => {
  for (const [code, tag] of [[0, '0x125'], [1, '0x250'], [2, '0x500'], [3, '0x1000'], [255, null]]) {
    const frames = configurationFrames(); frames[0][33] = code;
    const image = decodeLight2Configuration(frames);
    assert.equal(image.polling.sourceUiTag, tag);
    assert.equal(image.polling.rawCode, code);
    assert.equal(image.polling.measuredHz, null);
  }
});

test('Light2 settings offsets preserve unknown active/mask/flags values', () => {
  const frames = configurationFrames(); const image = decodeLight2Configuration(frames);
  assert.equal(image.rawMarker, frames[0][6]);
  assert.equal(image.rawActiveStage, frames[0][7]);
  assert.equal(image.rawStageMask, frames[0][8]);
  assert.equal(image.rawAngleAndLod, frames[0][34]);
  assert.equal(image.rawLineRippleAndDebounce, frames[0][35]);
  assert.deepEqual(image.remainingSettings, frames[0].slice(36));
});

test('Light2 rejects duplicate, missing, unknown and excess configuration parts', () => {
  const frames = configurationFrames();
  for (const input of [[], [frames[0]], [frames[1]], [frames[0], frames[0]], [...frames, frames[0]], {}]) {
    assert.throws(() => decodeLight2Configuration(input));
  }
  for (const index of [0, 3, 255]) {
    const bad = configurationFrames(); bad[0][4] = index;
    assert.throws(() => decodeLight2Configuration(bad), /wrong-part-index/);
  }
});

test('Light2 rejects wrong report/subcommand/opcode/length and SET ACK', () => {
  for (const [offset, value] of [[0, 8], [1, 0xa8], [2, 0], [3, 2]]) {
    const frames = configurationFrames(); frames[0][offset] = value;
    assert.throws(() => decodeLight2Configuration(frames));
  }
  for (const length of [0, 63, 65]) {
    assert.throws(() => decodeLight2Configuration([new Uint8Array(length), configurationFrames()[1]]));
  }
  assert.throws(() => decodeLight2Configuration([makeLight2ReadRequest('configuration'), configurationFrames()[1]]));
});

test('Light2 rejects shared buffers and non-byte views', () => {
  assert.throws(() => copyLight2Bytes(new Uint8Array(new SharedArrayBuffer(64)), 64));
  assert.throws(() => copyLight2Bytes(new Uint16Array(64), 64));
});

test('Light2 identity response retains raw version bytes without firmware admission', () => {
  const raw = new Uint8Array(64); raw.set([4, 0xa0, 1, 0, 0, 0x42, 0x17]);
  const identity = decodeLight2Identity(raw); raw.fill(0);
  assert.deepEqual([...identity.versionBytes], [0x42, 0x17]);
  assert.equal(identity.firmwareCompatibility, 'unknown');
  assert.throws(() => decodeLight2Identity(makeLight2ReadRequest('identity')), /request-echo/);
  assert.throws(() => decodeLight2Identity(configurationFrames()[0]));
});

test('Light2 package PID overrides the executable default; descriptors remain source-bound', () => {
  assert.equal(copyLight2Descriptor(descriptor).productId, 0x2203);
  for (const [field, value] of [['vendorId', 0], ['productId', 0x2121], ['usagePage', 0xff02], ['inputReportBytes', 63], ['outputReportBytes', 65], ['usage', -1], ['usage', NaN], ['usage', 65536], ['collectionKey', '']]) {
    assert.throws(() => copyLight2Descriptor({ ...descriptor, [field]: value }));
  }
});

test('Light2 session independently requests both parts twice', async () => {
  const device = new Light2SyntheticDevice(); const session = new SharkoonLight2ReadSession(device);
  const snapshot = await session.readFresh();
  assert.equal(snapshot.independentPasses, 2);
  assert.equal(snapshot.status, 'synthetic-read-only');
  assert.equal(device.calls.length, 4);
  assert.deepEqual(device.calls.map(call => call.request[3]), [0, 1, 0, 1]);
  assert.deepEqual(snapshot.image.frames[1], device.frames[1]);
  session.close();
});

test('Light2 fresh reads and baseline checks use no cache', async () => {
  const device = new Light2SyntheticDevice(); const session = new SharkoonLight2ReadSession(device);
  const baseline = await session.readFresh();
  baseline.image.raw.fill(0); baseline.image.frames[0].fill(0); baseline.identity.versionBytes.fill(0);
  const checked = await session.verifyUnchanged(baseline);
  assert.deepEqual(checked.image.frames[0], device.frames[0]);
  assert.equal(device.calls.length, 8);
  session.close();
});

test('Light2 external changes in either part or the version fail baseline comparison', async t => {
  for (const changed of ['part1', 'part2', 'version']) await t.test(changed, async () => {
    const device = new Light2SyntheticDevice(); const session = new SharkoonLight2ReadSession(device);
    const baseline = await session.readFresh();
    if (changed === 'version') device.version[0]++;
    else device.frames[changed === 'part1' ? 0 : 1][63] ^= 1;
    await assert.rejects(session.verifyUnchanged(baseline), /external-change/);
    assert.equal(device.calls.length, 8);
    assert.equal(session.state, 'tainted');
  });
});

test('Light2 independent read mismatch taints the session', async () => {
  const device = new Light2SyntheticDevice();
  device.hook = (_, current) => { if (current.calls.length === 3) current.frames[1][63] ^= 1; };
  const session = new SharkoonLight2ReadSession(device);
  await assert.rejects(session.readFresh(), /independent-read-mismatch/);
  await assert.rejects(session.readFresh(), /session-tainted/);
  assert.equal(device.calls.length, 4);
});

test('Light2 missing second GET part is a failure, even with a complete first part', async () => {
  const device = new Light2SyntheticDevice();
  device.hook = (call, current) => {
    const reply = current.reply(call);
    if (call.request[3] === 1) reply.frames = [reply.frames[0]];
    return reply;
  };
  await assert.rejects(new SharkoonLight2ReadSession(device).readFresh(), /incomplete-or-extra-response/);
  assert.equal(device.calls.length, 2);
});

test('Light2 cross-instance and forged baselines are refused without I/O', async () => {
  const first = new SharkoonLight2ReadSession(new Light2SyntheticDevice());
  const otherDevice = new Light2SyntheticDevice(); const other = new SharkoonLight2ReadSession(otherDevice);
  const baseline = await first.readFresh();
  await assert.rejects(other.verifyUnchanged(baseline), /foreign-or-invalid-baseline/);
  await assert.rejects(first.verifyUnchanged({ ...baseline }), /foreign-or-invalid-baseline/);
  assert.equal(otherDevice.calls.length, 0);
  first.close(); other.close();
});

test('Light2 endpoint leases reject same-instance and cross-instance overlap', async () => {
  const device = new Light2SyntheticDevice(); const release = deferFirst(device);
  const first = new SharkoonLight2ReadSession(device); const otherDevice = new Light2SyntheticDevice();
  otherDevice.endpointKey = device.endpointKey; const other = new SharkoonLight2ReadSession(otherDevice);
  const pending = first.readFresh(); await tick();
  await assert.rejects(first.readFresh(), /endpoint-busy/);
  await assert.rejects(other.readFresh(), /endpoint-busy/);
  await release(); await pending;
  await other.readFresh();
  first.close(); other.close();
});

test('Light2 stale/cross-endpoint host envelopes are rejected', async t => {
  for (const field of ['requestId', 'endpointKey']) await t.test(field, async () => {
    const device = new Light2SyntheticDevice();
    device.hook = (call, current) => ({ ...current.reply(call), [field]: field === 'requestId' ? 0 : 'other' });
    await assert.rejects(new SharkoonLight2ReadSession(device).readFresh(), /unbound-response/);
  });
});

test('Light2 identity collection change during a request is detected', async () => {
  const device = new Light2SyntheticDevice();
  device.hook = (_, current) => { current.descriptor.collectionKey = 'different'; };
  await assert.rejects(new SharkoonLight2ReadSession(device).readFresh(), /identity-changed/);
});

test('Light2 timeout holds the lease until the late response settles', async () => {
  const device = new Light2SyntheticDevice(); const release = deferFirst(device);
  const session = new SharkoonLight2ReadSession(device, 15);
  await assert.rejects(session.readFresh(), /read-timeout/);
  const otherDevice = new Light2SyntheticDevice(); otherDevice.endpointKey = device.endpointKey;
  const other = new SharkoonLight2ReadSession(otherDevice);
  await assert.rejects(other.readFresh(), /endpoint-busy/);
  await release();
  assert.equal(device.calls.length, 1);
  await assert.rejects(session.readFresh(), /session-tainted/);
  await other.readFresh(); other.close(); session.close();
});

test('Light2 close aborts work and discards late replies', async () => {
  const device = new Light2SyntheticDevice(); const release = deferFirst(device);
  const session = new SharkoonLight2ReadSession(device);
  const pending = session.readFresh(); const rejected = assert.rejects(pending, /session-closed/);
  await tick(); session.close(); await rejected; await release();
  assert.equal(device.calls.length, 1);
  await assert.rejects(session.readFresh(), /session-closed/);
});

test('Light2 lost response propagates and never enables a write', async () => {
  const device = new Light2SyntheticDevice(); device.hook = () => { throw new Error('response-lost'); };
  const session = new SharkoonLight2ReadSession(device);
  await assert.rejects(session.readFresh(), /response-lost/);
  for (const name of ['save', 'write', 'apply', 'reset', 'pair']) assert.equal(session[name], undefined);
});

test('Light2 live transports and invalid timeouts are refused', () => {
  const device = new Light2SyntheticDevice(); device.mode = 'live';
  assert.throws(() => new SharkoonLight2ReadSession(device), /live-transport-not-admitted/);
  device.mode = 'synthetic-only';
  for (const timeout of [0, -1, 0.5, Infinity, 60001]) assert.throws(() => new SharkoonLight2ReadSession(device, timeout));
});
