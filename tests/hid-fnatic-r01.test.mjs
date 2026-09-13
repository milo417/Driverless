import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FnaticGen1Error, FNATIC_GEN1_LAYOUT, encodeFnaticGen1Request, inspectFnaticGen1Request,
  copyFnaticGen1InspectedRequest, encodeFnaticGen1Rate, decodeFnaticGen1Rate,
  parseFnaticGen1Profile, patchFnaticGen1Cpi, planFnaticGen1ProfileWrite,
  inspectFnaticGen1KeyMatrix, inspectFnaticGen1ScalarResponse,
} from '../lib/protocols/fnatic-r01-gen1-codec.ts';
import { FnaticGen1ProfileAssembly } from '../lib/protocols/fnatic-r01-profile-assembly.ts';
import { fnaticClutchGen1Offline } from '../lib/protocols/fnatic-r01-clutch.ts';
import { fnaticFlickGen1Offline } from '../lib/protocols/fnatic-r01-flick.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/fnatic-r01-vectors.json', import.meta.url), 'utf8'));
const native = JSON.parse(readFileSync(new URL('./fixtures/fnatic-r01-native-anchors.json', import.meta.url), 'utf8'));
const fromHex = value => new Uint8Array(Buffer.from(value, 'hex'));
const toHex = value => Buffer.from(value).toString('hex');
const original = () => fromHex(fixture.profile.hex);
const isError = code => error => error instanceof FnaticGen1Error && error.code === code;
const callback = (data, reportId = 7) => Uint8Array.of(reportId, ...data);
const withChecksum = data => {
  const result = new Uint8Array(data);
  result[8] = (255 - result.subarray(0, 8).reduce((a, b) => a + b, 0)) & 255;
  return result;
};

const families = [
  ['clutch-gen1', 'clutch', fnaticClutchGen1Offline, '2.0.0.2', 0xa11c, 9],
  ['flick-gen1', 'flick', fnaticFlickGen1Offline, '1.0.0.40', 0xa0f9, 8],
];

for (const [family, label, api, version, pid, uiLabels] of families) {
  const name = title => `${family}: ${title}`;
  const proof = native.families[label];

  test(name('separate software identity remains unregistered'), () => {
    assert.equal(api.descriptor.family, family);
    assert.equal(api.descriptor.settingsVersion, version);
    assert.equal(api.descriptor.candidateVendorId, 0x04d9);
    assert.equal(api.descriptor.candidateProductId, pid);
    assert.equal(api.descriptor.settingsSha256, proof.sha256);
    assert.equal(api.descriptor.buttonUiLabels.length, uiLabels);
    assert.equal(api.descriptor.registered, false);
    assert.equal(api.descriptor.hardwareIdentityVerified, false);
    assert.equal(typeof api.send, 'undefined');
  });

  test(name('native instruction literals independently anchor units and length'), () => {
    assert.equal(proof.anchors.featureLength.hex, 'c7460809000000');
    assert.equal(proof.anchors.vendorId.hex, 'c700d9040000');
    assert.equal(Buffer.from(proof.anchors.productId.hex, 'hex').readUInt32LE(3), pid);
    assert.equal(proof.anchors.cpiMinimum.hex, 'bb01000000');
    assert.equal(proof.anchors.cpiMaximumX.hex, 'c780a000000064000000');
    assert.equal(proof.anchors.cpiMaximumY.hex, 'c780a000000064000000');
    assert.equal(proof.anchors.cpiScaleX.hex, '6bdb32');
    assert.equal(proof.anchors.cpiScaleY.hex, '6bdb32');
    assert.equal(proof.anchors.threeCpiStages.hex, '83fe03');
    assert.equal(FNATIC_GEN1_LAYOUT.controlBytes, 9);
    assert.equal(FNATIC_GEN1_LAYOUT.cpiMin, 50);
    assert.equal(FNATIC_GEN1_LAYOUT.cpiMax, 5000);
    assert.ok(proof.mapsHex.includes('b008'));
    assert.ok(proof.mapsHex.includes('b004'));
    assert.ok(proof.mapsHex.includes('b002'));
    assert.ok(proof.mapsHex.includes('b001'));
    assert.ok(proof.profileWriteHex.includes('66c745dc000c'));
    assert.ok(proof.profileWriteHex.includes('c645df80'));
  });

  for (const vector of fixture.commands) {
    const variant = vector.request.hz ?? vector.request.profileIndex ?? 'global';
    test(name(`literal ${vector.request.kind} ${variant}`), () => {
      const packet = api.encodeRequest(vector.request);
      assert.equal(toHex(packet), vector.expectedHex);
      assert.deepEqual(inspectFnaticGen1Request(family, fromHex(vector.expectedHex)).request, vector.request);
    });
  }

  test(name('all supported interval bytes have independent frequency expectations'), () => {
    for (const [hz, code] of [[125, 8], [250, 4], [500, 2], [1000, 1]]) {
      assert.equal(encodeFnaticGen1Rate(hz), code);
      assert.equal(decodeFnaticGen1Rate(code), hz);
    }
    for (const bad of [0, 3, 5, 16, 255, -1, 1.5, NaN]) assert.throws(() => decodeFnaticGen1Rate(bad), isError('enum'));
    for (const bad of [0, 126, 2000, NaN, '125']) assert.throws(() => encodeFnaticGen1Rate(bad), isError('enum'));
  });

  test(name('invalid profile and stage indices fail without native clamping'), () => {
    for (const bad of [-1, 3, 255, NaN, Infinity, 0.5, '1', undefined]) {
      assert.throws(() => api.encodeRequest({ kind: 'set-current-profile', profileIndex: bad }), isError('enum'));
      assert.throws(() => api.encodeRequest({ kind: 'set-cpi-stage', profileIndex: 0, stageIndex: bad }), isError('enum'));
    }
    assert.throws(() => api.encodeRequest({ kind: 'toString' }), isError('enum'));
    assert.throws(() => api.encodeRequest(null), isError('enum'));
  });

  test(name('strict control lengths, report ID, checksum and write length'), () => {
    for (const size of [0, 8, 10, 32]) assert.throws(() => inspectFnaticGen1Request(family, new Uint8Array(size)), isError('length'));
    assert.throws(() => inspectFnaticGen1Request(family, Array(9).fill(0)), isError('length'));
    const corrupt = fromHex('008402000000000078');
    assert.throws(() => inspectFnaticGen1Request(family, corrupt), isError('checksum'));
    assert.throws(() => inspectFnaticGen1Request(family, withChecksum(Uint8Array.of(1, 0x84, 2, 0, 0, 0, 0, 0, 0))), isError('report-id'));
    assert.throws(() => inspectFnaticGen1Request(family, withChecksum(Uint8Array.of(0, 0x0c, 1, 127, 0, 0, 0, 0, 0))), isError('length'));
    assert.throws(() => inspectFnaticGen1Request(family, withChecksum(Uint8Array.of(0, 4, 1, 4, 0, 0, 0, 0, 0))), isError('enum'));
  });

  test(name('unknown requests and reserved bytes are retained exactly'), () => {
    for (const opcode of [0x7e, 0x84]) {
      const input = withChecksum(Uint8Array.of(0, opcode, 2, 0, 0x12, 0x34, 0x56, 0x78, 0));
      const packet = inspectFnaticGen1Request(family, input);
      assert.deepEqual(packet.reserved, Uint8Array.of(0x12, 0x34, 0x56, 0x78));
      assert.equal(packet.request === null, opcode === 0x7e);
      assert.equal(packet.runtimeEligible, false);
      assert.deepEqual(copyFnaticGen1InspectedRequest(packet), input);
      input.fill(0);
      assert.equal(packet.raw[4], 0x12);
    }
  });

  test(name('profile fields match independent synthetic byte positions'), () => {
    const profile = api.parseProfile(original());
    assert.deepEqual(profile.cpiStages.map(x => x.xCpi), fixture.profile.expectedX);
    assert.deepEqual(profile.cpiStages.map(x => x.yCpi), fixture.profile.expectedY);
    assert.deepEqual(profile.rawFields, { profilesEnabled: 7, pollingEnabled: 9, cpiMaxStage: 3, ledEffect: 1, cpiEnabled: 7 });
    assert.deepEqual(profile.issues, []);
    assert.equal(profile.family, family);
    assert.equal(profile.runtimeEligible, false);
  });

  test(name('CPI edit matches full independent oracle and changes only two bytes'), () => {
    const input = original();
    const edited = api.patchCpi(input, fixture.profile.patches);
    assert.equal(toHex(edited), fixture.profile.expectedPatchedHex);
    assert.equal(toHex(input), fixture.profile.hex);
    const changes = [...edited.keys()].filter(i => edited[i] !== input[i]);
    assert.deepEqual(changes, fixture.profile.changedOffsets);
    for (let i = 0; i < 128; i++) if (!changes.includes(i)) assert.equal(edited[i], input[i]);
  });

  test(name('unknown CPI bytes survive parsing and unrelated edits'), () => {
    const input = original();
    input[0x54] = 0;
    input[0x5c] = 255;
    const parsed = api.parseProfile(input);
    assert.equal(parsed.cpiStages[0].xCpi, null);
    assert.equal(parsed.cpiStages[0].yCpi, null);
    assert.equal(parsed.issues.length, 2);
    assert.equal(parsed.raw[0x5c], 255);
    const edited = api.patchCpi(input, [{ stageIndex: 2, xCpi: 50 }]);
    assert.equal(edited[0x54], 0);
    assert.equal(edited[0x5c], 255);
    assert.equal(edited[0x56], 1);
  });

  test(name('CPI range and quantization are validated'), () => {
    for (const bad of [0, 49, 51, 5001, 5050, -50, 50.5, NaN, Infinity, '800', null]) {
      assert.throws(() => api.patchCpi(original(), [{ stageIndex: 0, xCpi: bad }]), isError('enum'));
    }
    assert.equal(api.patchCpi(original(), [{ stageIndex: 0, xCpi: 50, yCpi: 5000 }])[0x54], 1);
    assert.equal(api.patchCpi(original(), [{ stageIndex: 0, xCpi: 50, yCpi: 5000 }])[0x5c], 100);
  });

  test(name('patch shape, duplicates and partial failures are atomic'), () => {
    const input = original();
    for (const patches of [[], null, [{ stageIndex: 0 }], [{ stageIndex: 3, xCpi: 800 }], [{ stageIndex: 0, xCpi: 800, extra: 1 }], [{ stageIndex: 0, xCpi: 800 }, { stageIndex: 0, yCpi: 900 }], [{ stageIndex: 0, xCpi: 800 }, { stageIndex: 1, yCpi: 1 }]]) {
      assert.throws(() => api.patchCpi(input, patches), isError('enum'));
      assert.equal(toHex(input), fixture.profile.hex);
    }
  });

  test(name('profile and key images require complete 128-byte inputs'), () => {
    for (const size of [0, 64, 127, 129, 4096]) {
      assert.throws(() => api.parseProfile(new Uint8Array(size)), isError('length'));
      assert.throws(() => api.patchCpi(new Uint8Array(size), fixture.profile.patches), isError('length'));
      assert.throws(() => inspectFnaticGen1KeyMatrix(family, new Uint8Array(size)), isError('length'));
    }
  });

  test(name('Buffer and subarray inputs are defensively copied'), () => {
    const backing = Buffer.alloc(140, 0xee);
    backing.set(original(), 5);
    const input = backing.subarray(5, 133);
    const parsed = api.parseProfile(input);
    const edited = api.patchCpi(input, fixture.profile.patches);
    backing.fill(0);
    assert.equal(toHex(parsed.raw), fixture.profile.hex);
    assert.equal(toHex(edited), fixture.profile.expectedPatchedHex);
  });

  test(name('offline write plan uses source-sized arguments without success claims'), () => {
    const plan = api.planProfileWrite(2, original(), fixture.profile.patches);
    assert.equal(toHex(plan.command), '000c03800000000070');
    assert.deepEqual(plan.nativeWriteArguments.map(x => x.length), [64, 64]);
    assert.equal(Buffer.concat(plan.nativeWriteArguments).toString('hex'), fixture.profile.expectedPatchedHex);
    assert.equal(plan.mode, 'offline-native-argument-plan');
    assert.equal(plan.runtimeEligible, false);
    assert.equal(plan.independentReadbackVerified, false);
    assert.equal(plan.persistenceVerified, false);
  });

  test(name('opaque button slots are little-endian and leave the tail untouched'), () => {
    const input = original();
    input.set([0x11, 0x22, 0x33, 0x44]);
    const result = inspectFnaticGen1KeyMatrix(family, input);
    assert.equal(result.slots.length, 16);
    assert.equal(result.slots[0].opaqueWord, 0x44332211);
    assert.deepEqual(result.unparsedTail, input.slice(64));
    assert.equal(result.mappingVerified, false);
    assert.equal(result.runtimeEligible, false);
  });

  test(name('scalar response bytes never establish semantic success'), () => {
    const response = Uint8Array.of(0, 0xde, 0xad, 2, 0xff, 0xee, 0xdd, 0xcc, 0xbb);
    for (const [kind, expected] of [['cpi-stage', 1], ['report-rate', 500]]) {
      const result = inspectFnaticGen1ScalarResponse(family, kind, response, { ok: true });
      assert.equal(result.value, expected);
      assert.equal(result.semanticAckVerified, false);
      assert.equal(result.runtimeEligible, false);
      assert.equal(result.confidence, 'field-only-unverified-response');
      assert.deepEqual(result.raw, response);
    }
  });

  for (const reason of ['transport', 'disconnected', 'timeout']) {
    test(name(`scalar transfer ${reason} fails even with plausible data`), () => {
      assert.throws(() => inspectFnaticGen1ScalarResponse(family, 'cpi-stage', fromHex('008401020000000078'), { ok: false, reason }), isError(reason));
    });
  }

  test(name('scalar inspection rejects malformed input without guessing status'), () => {
    assert.throws(() => inspectFnaticGen1ScalarResponse(family, 'cpi-stage', new Uint8Array(8), { ok: true }), isError('length'));
    assert.throws(() => inspectFnaticGen1ScalarResponse(family, 'cpi-stage', new Uint8Array(9), { ok: true }), isError('enum'));
    assert.throws(() => inspectFnaticGen1ScalarResponse(family, 'report-rate', Uint8Array.of(0, 0, 0, 3, 0, 0, 0, 0, 0), { ok: true }), isError('enum'));
    assert.throws(() => inspectFnaticGen1ScalarResponse(family, 'cpi-stage', new Uint8Array(9), undefined), isError('transport'));
    assert.throws(() => inspectFnaticGen1ScalarResponse(family, 'other', new Uint8Array(9), { ok: true }), isError('enum'));
    assert.throws(() => inspectFnaticGen1ScalarResponse(family, 'cpi-stage', Uint8Array.of(1, 0, 0, 1, 0, 0, 0, 0, 0), { ok: true }), isError('report-id'));
  });

  test(name('callback assembly strips only the supplied report prefix'), () => {
    const assembly = new FnaticGen1ProfileAssembly(family, 7);
    assert.equal(assembly.pushNativeCallback(callback(original().slice(0, 64))), 'collecting');
    assert.equal(assembly.receivedBytes, 64);
    assert.throws(() => assembly.result(), isError('incomplete'));
    assert.equal(assembly.pushNativeCallback(callback(original().slice(64))), 'complete');
    const result = assembly.result();
    assert.equal(toHex(result.raw), fixture.profile.hex);
    assert.equal(result.sequenceVerified, false);
    assert.equal(result.semanticAckVerified, false);
    assert.equal(result.runtimeEligible, false);
    result.raw.fill(0);
    assert.equal(toHex(assembly.result().raw), fixture.profile.hex);
    assert.throws(() => assembly.pushNativeCallback(callback([1])), isError('state'));
  });

  test(name('offline replay supports arbitrary bounded fragmentation'), () => {
    const assembly = new FnaticGen1ProfileAssembly(family, 201);
    for (const [start, end] of [[0, 7], [7, 68], [68, 128]]) {
      const part = callback(original().slice(start, end), 201);
      assembly.pushNativeCallback(part);
      part.fill(0);
    }
    assert.equal(toHex(assembly.result().raw), fixture.profile.hex);
    assert.equal(assembly.receivedBytes, 128);
  });

  test(name('wrong callback ID, zero payload and overflow are terminal'), () => {
    for (const [report, code] of [[callback([1], 8), 'report-id'], [Uint8Array.of(7), 'length'], [callback(new Uint8Array(129)), 'overflow']]) {
      const assembly = new FnaticGen1ProfileAssembly(family, 7);
      assert.throws(() => assembly.pushNativeCallback(report), isError(code));
      assert.equal(assembly.state, 'failed');
      assert.throws(() => assembly.result(), isError('incomplete'));
      assert.throws(() => assembly.pushNativeCallback(callback(original())), isError('state'));
    }
    const assembly = new FnaticGen1ProfileAssembly(family, 7);
    assembly.pushNativeCallback(callback(new Uint8Array(100)));
    assert.throws(() => assembly.pushNativeCallback(callback(new Uint8Array(29))), isError('overflow'));
    assert.equal(assembly.receivedBytes, 100);
  });

  for (const reason of ['transport', 'disconnected', 'timeout']) {
    test(name(`partial profile ${reason} cannot produce a result`), () => {
      const assembly = new FnaticGen1ProfileAssembly(family, 7);
      assembly.pushNativeCallback(callback(original().slice(0, 64)));
      assert.throws(() => assembly.abort(reason), isError(reason));
      assert.equal(assembly.state, 'failed');
      assert.throws(() => assembly.result(), isError('incomplete'));
      assert.throws(() => assembly.abort(reason), isError('state'));
    });
  }

  test(name('report identity is never guessed'), () => {
    for (const id of [undefined, -1, 256, 1.5, NaN, '7']) assert.throws(() => new FnaticGen1ProfileAssembly(family, id), isError('enum'));
  });
}

test('other Fnatic and co-branded families cannot enter these codecs', () => {
  for (const family of ['clutch2', 'bolt', 'op2', 'inzone', 'maya', undefined, null]) {
    assert.throws(() => encodeFnaticGen1Request(family, { kind: 'query-current-profile' }), isError('family'));
    assert.throws(() => parseFnaticGen1Profile(family, original()), isError('family'));
    assert.throws(() => patchFnaticGen1Cpi(family, original(), fixture.profile.patches), isError('family'));
    assert.throws(() => planFnaticGen1ProfileWrite(family, 0, original(), fixture.profile.patches), isError('family'));
    assert.throws(() => new FnaticGen1ProfileAssembly(family, 7), isError('family'));
  }
});
