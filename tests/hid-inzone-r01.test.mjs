import test from 'node:test';
import assert from 'node:assert/strict';
import { codec as c, profile as p, session as s } from './helpers/inzone-r01-load.mjs';
import { evidence, frame, vector, payload } from './fixtures/inzone-r01-vectors.mjs';
import { SyntheticTransport, options } from './helpers/inzone-r01-mock.mjs';

const code = expected => error => error?.code === expected;
const Session = s.InzoneR01ExperimentalSession;
const header = bytes => Buffer.from(bytes.slice(0, 4)).toString('hex');
const getInfo = vector('getInfo');

test('fixtures are independent source derivations, not captures', () => {
  assert.equal(c.INZONE_R01_SOURCE, evidence.sourceSha256);
  assert.equal(evidence.kind, 'manual-source-derivation-not-device-capture');
  assert.match(evidence.derivations.dpi30000, /599=0x0257/);
});

test('ordinary GET headers match source indices and profile nibbles', () => {
  for (const [kind, name] of [['settings', 'getSettingsP2'], ['buttonTypes', 'getTypesP2'],
    ['buttonBindings', 'getBindingsP2'], ['buttonDefaults', 'getDefaultsP2'], ['profileName', 'getNameP2']]) {
    assert.deepEqual(c.getRequest(kind, 2), vector(name));
  }
  assert.deepEqual(c.getRequest('deviceInfo'), getInfo);
  assert.deepEqual(c.getRequest('charge'), frame('a0 09 00 00'));
  assert.throws(() => c.getRequest('settings'), code('PROFILE'));
  assert.throws(() => c.getRequest('deviceInfo', 2), code('PROFILE'));
  assert.throws(() => c.getRequest('firmware'), code('INDEX'));
  for (const id of [0, 5, NaN, Infinity, 1.5]) assert.throws(() => c.getRequest('settings', id));
});

for (const [profile, dpi, expected] of [[2, 800, 'dpi800P2'], [2, 1600, 'dpi1600P2'], [4, 30000, 'dpi30000P4']]) {
  test(`DPI ${dpi} has an independently derived little-endian request`, () => {
    assert.deepEqual(c.previewRequests(profile, { dpi }), [vector(expected)]);
  });
}

test('minimum DPI and five polling-rate codes match source constants', () => {
  assert.deepEqual(c.previewRequests(1, { dpi: 100 }), [frame('20 07 10 02 01 00')]);
  const rates = [500, 1000, 2000, 4000, 8000];
  const expected = ['20 10 10 01 00', '20 10 10 01 01', '20 10 10 01 02', '20 10 10 01 03', '20 10 10 01 04'];
  rates.forEach((pollingHz, index) => assert.deepEqual(c.previewRequests(1, { pollingHz }), [frame(expected[index])]));
  assert.deepEqual(c.previewRequests(3, { pollingHz: 8000 }), [vector('rate8000P3')]);
});

for (const [patch, name] of [[{ lod: 2 }, 'lodP2'], [{ sensorSnap: true }, 'snapP2'],
  [{ motionSync: false }, 'motionP2'], [{ led: { alpha: 100, red: 17, green: 34, blue: 51 } }, 'ledP2']]) {
  test(`source-derived ${name} request`, () => assert.deepEqual(c.previewRequests(2, patch), [vector(name)]));
}

test('settings decoder interprets ten source bytes and preserves unrelated fields on patch', () => {
  const original = payload('settingsReply');
  const decoded = c.decodeSettings(original);
  assert.deepEqual(decoded.value, { pollingHz: 8000, sensorSnap: true, lod: 2, dpi: 800, motionSync: true,
    led: { alpha: 100, red: 17, green: 34, blue: 51 } });
  const edited = c.patchSettings(original, { dpi: 1600 });
  assert.deepEqual(Array.from(edited.raw), [4, 1, 2, 31, 0, 1, 100, 17, 34, 51]);
  assert.deepEqual(original, payload('settingsReply'));
  assert.equal(edited.value.dpi, 1600);
});

test('patch validators reject nonfinite, fractional, out-of-range and unknown values', () => {
  for (const dpi of [0, 50, 99, 101, 125, 30050, NaN, Infinity, '800']) {
    assert.throws(() => c.previewRequests(2, { dpi }), code('VALUE'));
  }
  for (const patch of [{ pollingHz: 125 }, { lod: 3 }, { sensorSnap: 1 }, { motionSync: null },
    { led: { alpha: 101, red: 0, green: 0, blue: 0 } }, { led: { alpha: 1.1, red: 0, green: 0, blue: 0 } },
    { led: { alpha: 100, red: -1, green: 0, blue: 0 } }, { dpi: undefined }, { firmware: true }]) {
    assert.throws(() => c.previewRequests(2, patch));
  }
  assert.throws(() => c.previewRequests(2, null));
});

test('strict settings parsing catches lengths and enum failures omitted by the vendor override', () => {
  for (const length of [0, 9, 11]) assert.throws(() => c.decodeSettings(new Uint8Array(length)), code('LENGTH'));
  for (const [offset, value] of [[0, 5], [1, 2], [2, 3], [5, 2], [6, 101]]) {
    const data = payload('settingsReply'); data[offset] = value;
    assert.throws(() => c.decodeSettings(data), code('VALUE'));
  }
  for (const [lo, hi] of [[0, 0], [0x58, 2], [255, 255]]) {
    const data = payload('settingsReply'); data[3] = lo; data[4] = hi;
    assert.throws(() => c.decodeSettings(data), code('VALUE'));
  }
});

test('DataView offsets and unknown report padding survive without aliasing', () => {
  const buffer = new Uint8Array(80).fill(0xab);
  const input = vector('settingsReply'); input[63] = 0xd7;
  buffer.set(input, 8);
  const report = c.inspectReport(new DataView(buffer.buffer, 8, 64));
  assert.deepEqual(report.raw, input);
  assert.equal(report.dataArea[59], 0xd7);
  buffer[8] = 0;
  assert.equal(report.command, 0xa0);
  assert.equal(report.raw[0], 0xa0);
  const opaque = frame('7f ee f9 01 ab');
  assert.deepEqual(c.inspectReport(opaque).raw, opaque);
});

test('report lengths, excluded commands and typed correlations fail closed', () => {
  for (const length of [0, 63, 65]) assert.throws(() => c.inspectReport(new Uint8Array(length)), code('LENGTH'));
  assert.throws(() => c.inspectReport(frame('a0 05 20 3d')), code('LENGTH'));
  for (const index of [4, 110]) assert.throws(() => c.encodeReport(0x20, index, 0, 0, new Uint8Array()), code('INDEX'));
  assert.throws(() => c.encodeReport(0x99, 0, 0, 0, new Uint8Array()), code('COMMAND'));
  assert.throws(() => c.expectReply(getInfo, frame('7f ee f9 01 ab'), 18), code('CORRELATION'));
});

test('EC AC ACK verifies exact command, index, profile, part and length', () => {
  const request = vector('dpi800P2');
  assert.equal(c.expectAck(request, vector('dpiAck')).declaredLength, 2);
  for (const [offset, value] of [[0, 0xa0], [1, 8], [2, 0x30], [2, 0x21], [3, 1], [4, 0], [5, 0xad]]) {
    const reply = vector('dpiAck'); reply[offset] = value;
    assert.throws(() => c.expectAck(request, reply));
  }
  assert.throws(() => c.expectAck(getInfo, vector('dpiAck')), code('COMMAND'));
});

test('all known and unknown device error codes retain their raw evidence', () => {
  for (const deviceCode of [0, 1, 2, 3, 4, 255]) {
    const reply = vector('dpiError'); reply[6] = deviceCode;
    assert.throws(() => c.expectAck(vector('dpi800P2'), reply), error => {
      assert.ok(error instanceof c.InzoneR01DeviceError);
      assert.equal(error.deviceCode, deviceCode);
      assert.deepEqual(error.raw, reply);
      return true;
    });
  }
});

test('Mouse-A identities and FNATIC SKU use the observed family without a firmware-version inference', () => {
  assert.equal(c.classifyIdentity(0x054c, 0x0fae), 'usb');
  assert.equal(c.classifyIdentity(0x054c, 0x0faf), 'dongle');
  assert.throws(() => c.classifyIdentity(0x054c, 0x0fb0), code('IDENTITY'));
  assert.throws(() => c.classifyIdentity(0x1234, 0x0fae), code('IDENTITY'));
  const standard = c.decodeDeviceInfo(payload('infoReply'));
  assert.equal(standard.edition, 'standard');
  assert.equal(standard.currentProfile, 2);
  assert.deepEqual(Array.from(standard.firmware), [1, 2, 3, 4]);
  const fnatic = payload('infoReply'); fnatic[17] = 1;
  assert.equal(c.decodeDeviceInfo(fnatic).edition, 'FNATIC');
  assert.equal(c.decodeDeviceInfo(fnatic).sourceFamily, 'GM1.1');
  fnatic[17] = 2; assert.throws(() => c.decodeDeviceInfo(fnatic));
  fnatic[17] = 0; fnatic[16] = 0; assert.throws(() => c.decodeDeviceInfo(fnatic));
});

test('four profile enable bits and selector requests have independent byte expectations', () => {
  assert.deepEqual(c.profileSelectRequest(4), vector('selectP4'));
  assert.deepEqual(c.profileEnableRequest([true, false, true, false]), vector('enable13'));
  assert.deepEqual(c.decodeProfileEnable(Uint8Array.of(5)), [true, false, true, false]);
  assert.deepEqual(c.profileEnableRequest([false, false, false, false]), frame('20 01 00 01 00'));
  assert.throws(() => c.profileEnableRequest([true, false, true]));
  assert.throws(() => c.profileEnableRequest([true, false, true, 1]));
  assert.throws(() => c.decodeProfileEnable(Uint8Array.of(16)));
});

test('five binding triples decode independent mouse, keyboard, media and empty bytes', () => {
  const result = p.decodeBindings(payload('bindingsReply'));
  assert.deepEqual(result.values, [
    { kind: 'mouse', button: 1, reserved: 0x7a }, { kind: 'keyboard', modifiers: 5, key: 4 },
    { kind: 'media', usage: 0xe2 }, { kind: 'empty', rawValue: 0x1234 }, { kind: 'mouse', button: 5, reserved: 0x7b },
  ]);
  const edited = p.patchBinding(result.raw, 2, { kind: 'keyboard', modifiers: 128, key: 5 });
  assert.deepEqual(Array.from(edited.raw), [0, 1, 122, 1, 128, 5, 2, 226, 0, 255, 52, 18, 0, 5, 123]);
  assert.deepEqual(result.raw, payload('bindingsReply'));
});

test('binding and button-type validators reject unknown encodings without coercion', () => {
  for (const [offset, value] of [[0, 3], [1, 0], [5, 50], [5, 100], [7, 0]]) {
    const raw = payload('bindingsReply'); raw[offset] = value;
    assert.throws(() => p.decodeBindings(raw));
  }
  assert.throws(() => p.decodeBindings(new Uint8Array(14)));
  assert.throws(() => p.decodeBindings(payload('bindingsReply'), true));
  assert.throws(() => p.decodeButtonTypes(Uint8Array.of(255, 64, 1, 0, 255)));
  assert.throws(() => p.bindingBytes({ kind: 'keyboard', key: 4, modifiers: 256 }));
  assert.throws(() => p.bindingBytes({ kind: 'media', usage: 0x100 }));
});

test('button SET layout has two reserved zeros and source-defined package bytes', () => {
  assert.deepEqual(p.buttonRequest(2, 3, 64, { kind: 'keyboard', modifiers: 3, key: 4 }), vector('buttonP2'));
  assert.deepEqual(p.buttonRequest(2, 1, 255), vector('defaultButtonP2'));
  assert.deepEqual(p.buttonRequest(2, 2, 64, { kind: 'mouse', button: 1, reserved: 99 }), frame('20 09 20 07 02 40 00 00 00 01 00'));
  assert.throws(() => p.buttonRequest(2, 6, 0));
  assert.throws(() => p.buttonRequest(2, 1, 64));
  assert.throws(() => p.buttonRequest(2, 1, 64, { kind: 'empty', rawValue: 65535 }));
  assert.throws(() => p.buttonRequest(2, 1, 255, { kind: 'mouse', button: 1, reserved: 0 }));
});

test('source-derived save images preserve the selected blocks and ignored binding bytes', () => {
  const blocks = { settings: payload('settingsReply'), buttonTypes: payload('typesReply'), bindings: payload('bindingsReply') };
  assert.deepEqual(p.saveProfileRequests(2, blocks), ['saveSettingsP2', 'saveTypesP2', 'saveBindingsP2'].map(vector));
  assert.deepEqual(p.saveProfileRequests(2, { settings: blocks.settings }), [vector('saveSettingsP2')]);
  assert.throws(() => p.saveProfileRequests(2, {}));
  assert.throws(() => p.saveProfileRequests(2, { unknown: new Uint8Array() }));
});

test('primary-click guard evaluates effective default and redefined bindings', () => {
  assert.equal(p.hasPrimaryClick(payload('typesReply'), payload('bindingsReply'), payload('defaultsReply')), true);
  assert.equal(p.hasPrimaryClick(Uint8Array.of(0, 64, 64, 0, 255), payload('bindingsReply'), payload('defaultsReply')), false);
  assert.equal(p.hasPrimaryClick(Uint8Array.of(64, 0, 0, 0, 0), payload('bindingsReply'), payload('defaultsReply')), true);
});

test('name packets use four-byte UTF-8 slots and a character count rather than byte count', () => {
  assert.deepEqual(p.profileNameRequests(2, 'Pé猫'), [vector('nameHeaderP2'), vector('namePartP2')]);
  const body = vector('namePartReply'); body[63] = 0xba;
  const result = p.decodeProfileName(2, [vector('nameHeaderReply'), body]);
  assert.equal(result.name, 'Pé猫');
  assert.equal(result.characterCount, 3);
  assert.equal(result.reports[1].raw[63], 0xba);
  assert.equal(result.reports[1].declaredLength, 3);
});

test('empty, 15-slot, 16-slot and 64-character name boundaries are explicit', () => {
  assert.deepEqual(p.profileNameRequests(2, ''), [frame('20 02 20 01 00')]);
  assert.equal(p.decodeProfileName(2, [frame('a0 02 20 01 00')]).name, '');
  assert.equal(p.profileNameRequests(2, 'A'.repeat(15)).length, 2);
  const sixteen = p.profileNameRequests(2, 'ABCDEFGHIJKLMNOP');
  assert.equal(sixteen.length, 3);
  assert.deepEqual(sixteen[2], frame('20 02 22 01 50 00 00 00'));
  const maximum = p.profileNameRequests(4, 'A'.repeat(64));
  assert.equal(maximum.length, 6);
  assert.deepEqual(Array.from(maximum.at(-1).slice(0, 8)), [32, 2, 69, 4, 65, 0, 0, 0]);
});

test('lossy and oversized name inputs remain unsupported', () => {
  for (const name of ['A'.repeat(65), '😀', '\ud800', '\u0000', '\ufeff']) {
    assert.throws(() => p.profileNameRequests(2, name), code('NAME'));
  }
});

test('name parsing rejects missing, duplicate, misordered and malformed slots', () => {
  const a = vector('nameHeaderReply'); const b = vector('namePartReply');
  for (const list of [[], [a], [b, a], [a, b, b], [frame('a0 02 20 01 41')]]) {
    assert.throws(() => p.decodeProfileName(2, list));
  }
  const short = b.slice(); short[3] = 2;
  assert.throws(() => p.decodeProfileName(2, [a, short]));
  const badUtf8 = b.slice(); badUtf8.set([0xff, 0, 0, 0], 4);
  assert.throws(() => p.decodeProfileName(2, [a, badUtf8]), code('NAME'));
  const astral = b.slice(); astral.set([0xf0, 0x9f, 0x98, 0x80], 4);
  assert.throws(() => p.decodeProfileName(2, [a, astral]), code('NAME'));
});

test('notifications distinguish GET CC/DD status from truthy notification bytes', () => {
  assert.equal(c.decodeNotification(vector('profileNotification')).value, 3);
  assert.equal(c.decodeNotification(vector('rfDisconnectNotification')).connected, false);
  const truthy = c.decodeNotification(frame('99 01 00 01 ff'));
  assert.equal(truthy.connected, true); assert.equal(truthy.rawValue, 255);
  assert.throws(() => c.decodeNotification(frame('99 00 00 01 00')));
  assert.throws(() => c.decodeNotification(frame('99 03 00 01 04')));
  assert.throws(() => c.decodeNotification(frame('99 02 00 01 02')));
});

function scripted(entries) {
  return new SyntheticTransport((bytes, transport) => {
    const entry = entries[transport.sent.length - 1];
    assert.ok(entry, 'unexpected extra request');
    assert.deepEqual(bytes, typeof entry.request === 'string' ? vector(entry.request) : entry.request);
    for (const response of entry.responses ?? []) transport.emit(typeof response === 'string' ? vector(response) : response);
  });
}

function previewScript(after = 'previewReply', dpiAck = 'dpiAck') {
  return [
    { request: 'getInfo', responses: ['infoReply'] },
    { request: frame('a0 01 00 00'), responses: ['enabledReply'] },
    { request: 'getSettingsP2', responses: ['settingsReply'] },
    { request: 'dpi1600P2', responses: [dpiAck] },
    { request: 'rate1000P2', responses: ['rateAck'] },
    { request: 'getSettingsP2', responses: after ? [after] : [] },
  ];
}

test('experimental full profile read includes all known ordinary GET groups and multi-packet name', async () => {
  const transport = new SyntheticTransport(); const session = new Session(transport, options);
  const result = await session.readProfile(2);
  assert.equal(result.settings.value.value.dpi, 800);
  assert.equal(result.name.name, 'Pé猫');
  assert.equal(result.buttonBindings.value.values[0].reserved, 122);
  assert.deepEqual(transport.sent.map(header), ['a0000000', 'a0010000', 'a0052000', 'a0072000', 'a0062000', 'a0082000', 'a0022000']);
  assert.equal(session.productionRegistered, false);
  assert.equal(session.saveToProfile, undefined);
  session.close(); assert.equal(transport.reports.size, 0); assert.equal(transport.disconnects.size, 0);
});

test('status reads use the source connection-specific entry points', async () => {
  const dongle = new SyntheticTransport(); const a = new Session(dongle, options);
  const status = await a.readStatus();
  assert.equal(status.wireless.value.connected, true); assert.equal(status.battery.value, 3); assert.equal(status.charge.value, true);
  assert.deepEqual(dongle.sent.map(header), ['a0030000', 'a0040000', 'a0090000']); a.close();
  const usb = new SyntheticTransport(); const b = new Session(usb, { ...options, productId: 0x0fae });
  assert.equal((await b.readStatus()).wireless, undefined);
  assert.deepEqual(usb.sent.map(header), ['a0040000', 'a0090000']); b.close();
});

test('preview requires EC AC plus an independent GET and never claims persistence', async () => {
  const transport = scripted(previewScript());
  const session = new Session(transport, { ...options, allowPreviewWrites: true });
  const result = await session.updatePreview(2, { dpi: 1600, pollingHz: 1000 });
  assert.equal(result.after.value.value.dpi, 1600);
  assert.equal(result.after.value.value.pollingHz, 1000);
  assert.equal(result.readback, 'independent-get'); assert.equal(result.persistence, 'unverified');
  assert.equal(result.acknowledgements.length, 2); assert.equal(transport.sent.length, 6);
  assert.equal(transport.sent.some(bytes => bytes[0] === 0x20 && bytes[1] === 0x50), false);
  session.close();
});

test('preview transactions remain serialized against another queued read', async () => {
  const entries = [...previewScript(), { request: 'getInfo', responses: ['infoReply'] }];
  const transport = scripted(entries); const session = new Session(transport, { ...options, allowPreviewWrites: true });
  const update = session.updatePreview(2, { dpi: 1600, pollingHz: 1000 });
  const read = session.readDeviceInfo();
  await Promise.all([update, read]); assert.equal(transport.sent.length, 7);
  assert.equal(transport.maximumActive, 1); session.close();
});

test('unrequested identities and read-only mode do not emit requests', () => {
  const transport = new SyntheticTransport();
  assert.throws(() => new Session(transport, { ...options, productId: 0x0fb0 }), code('IDENTITY'));
  assert.throws(() => new Session(transport, { ...options, mode: 'production' }), code('MODE'));
  assert.equal(transport.reports.size, 0);
  const session = new Session(transport, options);
  assert.throws(() => session.updatePreview(2, { dpi: 1600 }), code('READ_ONLY'));
  assert.equal(transport.sent.length, 0); session.close();
});

test('invalid preview arguments fail before the first transport request', () => {
  const transport = new SyntheticTransport(); const session = new Session(transport, { ...options, allowPreviewWrites: true });
  for (const patch of [{ dpi: NaN }, {}, { unknown: 1 }]) assert.throws(() => session.updatePreview(2, patch));
  assert.throws(() => session.readProfile(0)); assert.equal(transport.sent.length, 0); session.close();
});

test('inactive or disabled profiles do not receive preview writes', async () => {
  const aTransport = new SyntheticTransport(); const a = new Session(aTransport, { ...options, allowPreviewWrites: true });
  await assert.rejects(a.updatePreview(3, { dpi: 1600 }), code('PROFILE'));
  assert.equal(aTransport.sent.length, 1);
  const disabled = vector('enabledReply'); disabled[4] = 1;
  const bTransport = scripted([{ request: 'getInfo', responses: ['infoReply'] },
    { request: frame('a0 01 00 00'), responses: [disabled] }]);
  const b = new Session(bTransport, { ...options, allowPreviewWrites: true });
  await assert.rejects(b.updatePreview(2, { dpi: 1600 }), code('PROFILE'));
  assert.equal(bTransport.sent.length, 2);
});

test('readback mismatch faults the experiment with no rollback or save replay', async () => {
  const transport = scripted(previewScript('settingsReply')); const session = new Session(transport, { ...options, allowPreviewWrites: true });
  await assert.rejects(session.updatePreview(2, { dpi: 1600, pollingHz: 1000 }), code('READBACK_MISMATCH'));
  assert.equal(session.state, 'faulted'); assert.equal(transport.sent.length, 6);
  await assert.rejects(session.readDeviceInfo(), code('READBACK_MISMATCH'));
  assert.equal(transport.sent.length, 6);
});

test('ACK-only preview completion is rejected when its independent GET never arrives', async () => {
  const transport = scripted(previewScript(null));
  const session = new Session(transport, { ...options, allowPreviewWrites: true, timeoutMs: 20 });
  await assert.rejects(session.updatePreview(2, { dpi: 1600, pollingHz: 1000 }), code('TIMEOUT'));
  assert.equal(transport.sent.length, 6); assert.equal(session.hasPendingRequest, false);
});

test('bad ACK and explicit device errors stop dependent work', async () => {
  const bad = vector('dpiAck'); bad[5] = 0xad;
  for (const [reply, expected] of [[bad, 'ACK'], ['dpiError', 'DEVICE_ERROR']]) {
    const transport = scripted(previewScript('previewReply', reply));
    const session = new Session(transport, { ...options, allowPreviewWrites: true });
    await assert.rejects(session.updatePreview(2, { dpi: 1600, pollingHz: 1000 }), code(expected));
    assert.equal(transport.sent.length, 4); assert.equal(transport.reports.size, 0);
  }
});

test('timeout poisons queued operations and performs no automatic retry', async () => {
  const transport = new SyntheticTransport(() => {}); const session = new Session(transport, { ...options, timeoutMs: 20 });
  const results = await Promise.allSettled([session.readDeviceInfo(), session.readDeviceInfo()]);
  assert.ok(results.every(result => result.status === 'rejected' && result.reason.code === 'TIMEOUT'));
  assert.equal(transport.sent.length, 1); assert.equal(session.hasPendingRequest, false);
  assert.equal(transport.signals[0].aborted, true);
  await assert.rejects(session.readDeviceInfo(), code('TIMEOUT')); assert.equal(transport.sent.length, 1);
});

test('a hung send cannot succeed merely because a response arrived first', async () => {
  const transport = new SyntheticTransport(async (bytes, mock, signal) => {
    mock.emit(vector('infoReply'));
    await new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const session = new Session(transport, { ...options, timeoutMs: 20 });
  await assert.rejects(session.readDeviceInfo(), code('TIMEOUT'));
  assert.equal(transport.signals[0].aborted, true); assert.equal(session.state, 'faulted');
});

test('send rejection after a synchronous response is still a failure', async () => {
  const failure = new Error('synthetic send rejection');
  const transport = new SyntheticTransport(async (bytes, mock) => {
    mock.emit(vector('infoReply')); await Promise.resolve(); throw failure;
  });
  const session = new Session(transport, options);
  await assert.rejects(session.readDeviceInfo(), error => error === failure);
  assert.equal(session.state, 'faulted'); assert.equal(transport.reports.size, 0);
});

test('two independent reads have at most one outstanding send', async () => {
  const transport = new SyntheticTransport(async (bytes, mock) => {
    mock.emit(vector('infoReply')); await new Promise(resolve => setTimeout(resolve, 5));
  });
  const session = new Session(transport, options);
  await Promise.all([session.readDeviceInfo(), session.readDeviceInfo()]);
  assert.equal(transport.maximumActive, 1); assert.equal(transport.sent.length, 2); session.close();
});

test('unrelated response headers cannot satisfy the outstanding request', async () => {
  const wrong = vector('infoReply'); wrong[2] = 0x10;
  const transport = scripted([{ request: 'getInfo', responses: [wrong, 'infoReply'] }]);
  const session = new Session(transport, options);
  assert.equal((await session.readDeviceInfo()).value.currentProfile, 2); session.close();
});

test('malformed frames and wrong embedded identities fault the session', async () => {
  const wrongId = vector('infoReply'); wrongId[6] = 0;
  for (const reply of [new Uint8Array(63), wrongId]) {
    const transport = scripted([{ request: 'getInfo', responses: [reply] }]);
    const session = new Session(transport, options);
    await assert.rejects(session.readDeviceInfo()); assert.equal(session.state, 'faulted');
  }
});

test('physical disconnect aborts pending and queued requests and removes listeners', async () => {
  const transport = new SyntheticTransport((bytes, mock) => mock.disconnect()); const session = new Session(transport, options);
  const results = await Promise.allSettled([session.readDeviceInfo(), session.readDeviceInfo()]);
  assert.ok(results.every(result => result.status === 'rejected' && result.reason.code === 'DISCONNECTED'));
  assert.equal(transport.sent.length, 1); assert.equal(transport.disconnects.size, 0); assert.equal(transport.reports.size, 0);
});

test('receiver disconnection notification prevents a later matching reply from succeeding', async () => {
  const transport = scripted([{ request: 'getInfo', responses: ['rfDisconnectNotification', 'infoReply'] }]);
  const session = new Session(transport, options);
  await assert.rejects(session.readDeviceInfo(), code('DISCONNECTED'));
  assert.equal(transport.sent.length, 1);
});

test('wireless GET disconnected status prevents dependent battery requests', async () => {
  const transport = scripted([{ request: frame('a0 03 00 00'), responses: [frame('a0 03 00 01 dd')] }]);
  const session = new Session(transport, options);
  await assert.rejects(session.readStatus(), code('DISCONNECTED')); assert.equal(transport.sent.length, 1);
});

test('closing a pending experiment rejects it without sending close or forget commands', async () => {
  const transport = new SyntheticTransport(() => {}); const session = new Session(transport, options);
  const read = session.readDeviceInfo();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(session.hasPendingRequest, true); session.close();
  await assert.rejects(read, code('CLOSED'));
  assert.equal(transport.sent.length, 1); assert.equal(session.state, 'closed'); assert.equal(session.hasPendingRequest, false);
});

test('notification observer failures do not resolve or reject a transaction', async () => {
  const transport = scripted([{ request: 'getInfo', responses: ['profileNotification', 'infoReply'] }]);
  const session = new Session(transport, { ...options, onNotification: () => { throw new Error('observer'); } });
  assert.equal((await session.readDeviceInfo()).value.currentProfile, 2); session.close();
});
