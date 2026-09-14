import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeNativeImage, decodeNativeReadFrame, decodeNativeProfileFrame, nativeProfileFrame, nativeChecksum, nativeFamily,
  nativeReadFrame, parseNativePackageConfig, planNativeScalar, validateNativeWriteAck,
} from '../lib/protocols/redragon-native-config.ts';
import { RedragonNativeSyntheticSession as Session } from '../lib/protocols/redragon-native-session.ts';
import { nativeFixture as fixture, nativePeer, deferred, pause } from './helpers/redragon-native-peer.mjs';

const change = { field: 'debounceRaw', value: 12 };
const checksum = frame => { frame[16] = nativeChecksum(frame.subarray(0, 16)); return frame; };

test('native frame vectors have source-derived commands, length, addresses and checksums', () => {
  assert.deepEqual([...nativeProfileFrame()], [8, 14, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 63]);
  assert.deepEqual([...nativeReadFrame(0, 10)], fixture.vectors.firstRead);
  assert.deepEqual([...nativeReadFrame(190, 2)], fixture.vectors.lastRead);
  const image = decodeNativeImage('m814-pro', Uint8Array.from(fixture.image));
  assert.deepEqual([...planNativeScalar(image, change).request], fixture.vectors.debounce12);
  assert.throws(() => planNativeScalar(image, { field: 'motionSync', value: true }), /unsupported-field/);
});
test('native frame API excludes arbitrary storage, keyboard length bit and ACK-only reads', () => {
  for (const [address, length] of [[-1, 1], [192, 1], [190, 3], [0, 0], [0, 11], [0, 138], [1.5, 2]]) {
    assert.throws(() => nativeReadFrame(address, length));
  }
  const request = nativeReadFrame(0, 2), ack = request.slice(); ack[1] = 7; checksum(ack);
  assert.throws(() => decodeNativeReadFrame(request, ack), /invalid-read-frame/);
  assert.throws(() => validateNativeWriteAck(request, request), /invalid-write-ack/);
});
test('unknown family, physical peer and invalid timeout cannot start a native session', () => {
  assert.throws(() => nativeFamily('all-redragon'), /unknown-family/);
  assert.throws(() => new Session({ ...nativePeer(), kind: 'hardware' }, 'm814-pro'), /synthetic-only/);
  for (const ms of [0, -1, NaN, Infinity, 30001]) assert.throws(() => new Session(nativePeer(), 'm814-pro', ms));
});

test('profile decoder preserves declared bytes and rejects missing or unsupported profile data', () => {
  const response = nativeProfileFrame(); response[5] = 3; response.set([2, 91, 92], 6); checksum(response);
  const decoded = decodeNativeProfileFrame(response);
  assert.equal(decoded.index, 2); assert.deepEqual([...decoded.raw], [2, 91, 92]);
  response[7] = 0; assert.equal(decoded.raw[1], 91);
  for (const [offset, value] of [[0, 0], [1, 7], [2, 1], [3, 1], [4, 1], [5, 0], [5, 11], [5, 129], [6, 4]]) {
    const invalid = nativeProfileFrame(); invalid[5] = 1; invalid[offset] = value; checksum(invalid);
    assert.throws(() => decodeNativeProfileFrame(invalid), /invalid-profile-read/);
  }
  assert.throws(() => decodeNativeProfileFrame(response.slice(0, 16)), /invalid-profile-read/);
});

for (const family of ['m814-pro', 'm816-std']) {
  const spec = fixture.families[family];
  const setup = (peer = nativePeer(family), timeout) => ({ peer, session: new Session(peer, family, timeout) });
  const run = (name, fn) => test(`${family}: ${name}`, fn);

  run('actual package INI loader establishes IDs without importing defaults into device state', () => {
    const decoded = parseNativePackageConfig(family, spec.ini);
    assert.equal(decoded.mid, spec.mid); assert.equal(decoded.cid, 23); assert.equal(decoded.vendorId, 0x3554);
    assert.deepEqual(decoded.mousePids, [spec.mousePid]); assert.deepEqual(decoded.receiverPids, spec.receiverPids);
    assert.equal(decoded.interfaceId, 1); assert.equal(decoded.collectionId, 5);
    assert.equal(decoded.sensorLabel, family === 'm814-pro' ? '3104' : '3311');
    assert.equal(decoded.mouseChipLabel, family === 'm814-pro' ? 'CX52850P' : 'CX52850E');
    assert.equal(decoded.receiverChipLabel, family === 'm814-pro' ? 'CX52650N' : 'BK2481');
    assert.ok(decoded.dpiRangeLabel.endsWith(family === 'm814-pro' ? '0x11' : '0x33'));
    const other = family === 'm814-pro' ? 'm816-std' : 'm814-pro';
    assert.throws(() => parseNativePackageConfig(other, spec.ini), /package-family-mismatch/);
    const mutable = nativeFamily(family); mutable.receiverPids[0] = 0;
    assert.deepEqual(nativeFamily(family).receiverPids, spec.receiverPids);
  });
  run('missing, duplicate, malformed and foreign metadata are rejected', () => {
    assert.throws(() => parseNativePackageConfig(family, spec.ini.replace(/^MID=.*$/m, 'MID=255')), /package-family-mismatch/);
    assert.throws(() => parseNativePackageConfig(family, spec.ini.replace(/^Version=.*$/m, 'Version=0.0')), /package-family-mismatch/);
    assert.throws(() => parseNativePackageConfig(family, spec.ini.replace(/^VID=.*$/m, 'VID=%%%')), /invalid-base64/);
    assert.throws(() => parseNativePackageConfig(family, spec.ini.replace(/^MID=.*\r?\n/m, '')), /missing-Device1.MID/);
    assert.throws(() => parseNativePackageConfig(family, spec.ini + '\n[Option]\nCompany=Redragon'), /duplicate-ini-key/);
  });
  run('raw image preserves all bytes and rejects defaults, corruption, truncation and impossible DPI identity', () => {
    const raw = Uint8Array.from(fixture.image), image = decodeNativeImage(family, raw);
    assert.deepEqual(image.raw, raw); assert.equal(image.scalars.debounceRaw, 8);
    image.raw[90] ^= 1; assert.notDeepEqual(image.raw, raw);
    for (const broken of [new Uint8Array(192), new Uint8Array(192).fill(255), raw.slice(0, 191), new Uint8Array(193)]) {
      assert.throws(() => decodeNativeImage(family, broken));
    }
    raw[169] ^= 1; assert.throws(() => decodeNativeImage(family, raw), /invalid-scalar-checksum/);
    raw.set([9, 76], 169); raw.set([7, 78], 4);
    assert.throws(() => decodeNativeImage(family, raw), /invalid-dpi-identity/);
  });

  for (const [field, value, address] of [['reportRate', 2, 0], ['activeDpi', 2, 4], ['debounceRaw', 12, 169]]) {
    run(`narrow ${field} write changes only its scalar/checksum and independently reads all 192 bytes`, async () => {
      const { peer, session } = setup(); const before = await session.read();
      const result = await session.write({ field, value }, before.revision);
      assert.equal(result.changed, true); assert.equal(peer.writeCount, 1); assert.equal(peer.readCount, 120);
      for (let i = 0; i < 192; i++) if (i !== address && i !== address + 1) assert.equal(result.snapshot.raw[i], before.raw[i]);
      assert.equal(result.snapshot.raw[address], Number(value));
      assert.equal((result.snapshot.raw[address] + result.snapshot.raw[address + 1]) & 255, 85);
      assert.equal(session.state, 'ready'); session.close();
    });
  }
  run('complete read contains two sequential 20-frame scans and fresh identity witnesses', async () => {
    const { peer, session } = setup(); const result = await session.read();
    assert.equal(peer.readCount, 40); assert.equal(peer.log.length, 44); assert.equal(result.writable, true);
    assert.equal(peer.profileCount, 2); assert.equal(result.profile.index, 0);
    assert.deepEqual(peer.log.filter(r => r.kind === 'read' && r.frame[1] === 8).map(r => r.frame[4]), [...Array.from({ length: 20 }, (_, i) => i * 10), ...Array.from({ length: 20 }, (_, i) => i * 10)]);
    const value = result.raw[90]; result.raw[90] ^= 1; result.identity.profile = 'mutated'; result.scalars.debounceRaw = 200;
    assert.equal(session.snapshot.raw[90], value); assert.equal(session.snapshot.identity.profile, 'synthetic-profile-0');
    session.close();
  });
  run('receiver candidate is separate and Bluetooth/incorrect identities are refused', async () => {
    for (const pid of spec.receiverPids) {
      const peer = nativePeer(family, 'receiver'); peer.identity.productId = pid;
      const { session } = setup(peer); assert.equal((await session.read()).identity.connection, 'receiver'); session.close();
    }
    for (const patch of [{ mid: 255 }, { cid: 1 }, { connection: 'bluetooth' }, { productId: 1 }, { firmware: '' }, { online: false }]) {
      const { peer, session } = setup(); Object.assign(peer.identity, patch);
      await assert.rejects(session.read(), /unproven-or-wrong-identity/); assert.equal(peer.writeCount, 0); session.close();
    }
  });
  run('unproven profile is readable but cannot be written', async () => {
    const { peer, session } = setup(); peer.identity.profile = null;
    const result = await session.read(); assert.equal(result.writable, false);
    await assert.rejects(session.write(change, result.revision), /profile-unproven-read-only/);
    assert.equal(peer.writeCount, 0); session.close();
  });
  run('no baseline, stale revision and malformed requests issue no SET', async () => {
    const { peer, session } = setup(); await assert.rejects(session.write(change, 1), /fresh-snapshot-required/);
    const before = await session.read();
    await assert.rejects(session.write(change, before.revision + 1), /fresh-snapshot-required/);
    for (const bad of [{ field: 'reset', value: 1 }, { field: 'reportRate', value: 16 }, { field: 'activeDpi', value: 6 },
      { field: 'debounceRaw', value: 1.5 }, { field: 'debounceRaw', value: -1 }, { field: 'motionSync', value: 1 },
      { ...change, hidden: true }]) {
      const image = decodeNativeImage(family, Uint8Array.from(fixture.image)); assert.throws(() => planNativeScalar(image, bad));
    }
    assert.equal(peer.writeCount, 0); session.close();
  });
  run('no-op still checks current state but performs no SET', async () => {
    const { peer, session } = setup(); const before = await session.read();
    const result = await session.write({ field: 'debounceRaw', value: 8 }, before.revision);
    assert.equal(result.changed, false); assert.equal(peer.writeCount, 0); assert.equal(peer.readCount, 80); session.close();
  });
  run('unparsed-byte external edit conflicts before SET and explicit refresh recovers', async () => {
    const { peer, session } = setup(); const before = await session.read(); peer.raw[120] ^= 1;
    await assert.rejects(session.write(change, before.revision), /prewrite-conflict/);
    assert.equal(peer.writeCount, 0); assert.equal(session.snapshot, null);
    const fresh = await session.read(); assert.equal(fresh.raw[120], peer.raw[120]); session.close();
  });
  run('mid-read changes prevent publication of a mixed configuration', async () => {
    const { peer, session } = setup(); peer.before = request => {
      if (request.kind === 'read' && peer.readCount === 20) peer.raw[120] ^= 1;
    };
    await assert.rejects(session.read(), /unstable-complete-read/); assert.equal(session.snapshot, null); session.close();
  });
  run('ACK-only cannot succeed and no SET is replayed automatically', async () => {
    const { peer, session } = setup(); const before = await session.read(); peer.writeMode = 'ack-only';
    await assert.rejects(session.write(change, before.revision), /independent-readback-mismatch/);
    assert.equal(peer.writeCount, 1); assert.equal(session.snapshot, null);
    assert.equal((await session.read()).scalars.debounceRaw, 8); assert.equal(peer.writeCount, 1); session.close();
  });
  run('applied write followed by transport error requires independent refresh, not retry', async () => {
    const { peer, session } = setup(); const before = await session.read(); peer.writeMode = 'apply-then-throw';
    await assert.rejects(session.write(change, before.revision), /unknown-write-outcome/);
    assert.equal(peer.writeCount, 1); assert.equal((await session.read()).scalars.debounceRaw, 12);
    assert.equal(peer.writeCount, 1); session.close();
  });
  run('corrupt ACK or wrong GET address is rejected', async () => {
    const { peer, session } = setup(); const before = await session.read();
    peer.mapReply = reply => reply.kind === 'ack' ? { ...reply, frame: reply.frame.slice(0, 16) } : reply;
    await assert.rejects(session.write(change, before.revision), /invalid-write-ack/); assert.equal(session.snapshot, null);
    peer.mapReply = reply => {
      if (reply.kind === 'read' && reply.frame[1] === 8) { reply.frame[4] ^= 1; checksum(reply.frame); }
      return reply;
    };
    await assert.rejects(session.read(), /read-header-mismatch/); session.close();
  });
  for (const key of ['firmware', 'profile', 'instance']) {
    run(`${key} change blocks SET and quarantines the session`, async () => {
      const { peer, session } = setup(); const before = await session.read(); peer.identity[key] += '-changed';
      await assert.rejects(session.write(change, before.revision), /identity-or-profile-changed/);
      assert.equal(peer.writeCount, 0); assert.equal(session.state, 'quarantined'); session.close();
    });
  }
  run('identity or transport context changed during a read cannot publish', async () => {
    for (const mode of ['identity', 'context']) {
      const { peer, session } = setup(); peer.before = request => {
        if (request.sequence === 44) { if (mode === 'identity') peer.identity.profile += '-changed'; else peer.contextId += '-changed'; }
      };
      await assert.rejects(session.read(), /changed/); assert.equal(session.state, 'quarantined'); assert.equal(session.snapshot, null); session.close();
    }
  });
  run('caller edits cannot change the already-started write', async () => {
    const { peer, session } = setup(); const before = await session.read(), draft = { ...change };
    const work = session.write(draft, before.revision); draft.value = 200;
    assert.equal((await work).snapshot.scalars.debounceRaw, 12); session.close();
  });
  run('one in-flight operation and one owner per synthetic peer', async () => {
    const { peer, session } = setup(); const gate = deferred(); let entered = false;
    peer.before = async () => { if (!entered) { entered = true; await gate.promise; } };
    const work = session.read();
    await assert.rejects(session.read(), /busy/);
    assert.throws(() => new Session(peer, family), /peer-owned-or-quarantined/);
    gate.resolve(); await work; session.close();
    const next = new Session(peer, family); await next.read(); next.close();
  });
  run('cross-instance reply metadata cannot be mistaken for this session', async () => {
    const first = setup(), second = setup(); const firstSnapshot = await first.session.read();
    second.peer.mapReply = reply => ({ ...reply, owner: first.peer.log[0].owner });
    await assert.rejects(second.session.read(), /uncorrelated-response/);
    assert.equal(second.session.state, 'quarantined'); assert.equal(first.session.snapshot.revision, firstSnapshot.revision);
    first.session.close(); second.session.close();
  });
  run('close aborts a pending operation and lease is held until the peer settles', async () => {
    const { peer, session } = setup(); const gate = deferred(), entered = deferred();
    peer.before = async () => { entered.resolve(); await gate.promise; };
    const work = session.read(); await entered.promise; session.close();
    await assert.rejects(work, /closed/); assert.equal(session.snapshot, null);
    assert.throws(() => new Session(peer, family), /peer-owned-or-quarantined/);
    gate.resolve(); await pause(0); peer.before = null;
    const next = new Session(peer, family); await next.read(); next.close();
  });
  run('timeout and late read cannot publish or allow peer reuse', async () => {
    const { peer, session } = setup(nativePeer(family), 10), gate = deferred(); peer.ignoreAbort = true;
    peer.before = async () => { await gate.promise; };
    await assert.rejects(session.read(), /timeout/); gate.resolve(); await pause(0);
    assert.equal(session.state, 'quarantined'); assert.equal(session.snapshot, null); session.close();
    assert.throws(() => new Session(peer, family), /peer-owned-or-quarantined/);
  });
  run('late SET after timeout stays uncertain and is never replayed', async () => {
    const { peer, session } = setup(nativePeer(family), 10), gate = deferred(); const before = await session.read();
    peer.ignoreAbort = true; peer.before = async request => { if (request.kind === 'write') await gate.promise; };
    await assert.rejects(session.write(change, before.revision), /timeout/);
    assert.equal(peer.log.filter(r => r.kind === 'write').length, 1);
    gate.resolve(); await pause(0); assert.equal(peer.writeCount, 1); assert.equal(peer.raw[169], 12);
    assert.equal(session.snapshot, null); assert.equal(session.state, 'quarantined'); session.close();
  });
  run('wire profile is pinned independently of the host profile label', async () => {
    const { peer, session } = setup(); const before = await session.read(); peer.profile[0] = 1;
    await assert.rejects(session.write(change, before.revision), /native-profile-changed/);
    assert.equal(peer.writeCount, 0); assert.equal(session.state, 'quarantined'); session.close();
  });
  run('unproven model sensor feature gates stay read-only with no SET', async () => {
    const { peer, session } = setup();
    for (const field of ['motionSync', 'rippleControl', 'lineCorrection']) {
      const before = await session.read();
      await assert.rejects(session.write({ field, value: true }, before.revision), /unsupported-field/);
      assert.equal(peer.writeCount, 0);
    }
    session.close();
  });
  run('wire profile changes during the complete read are rejected', async () => {
    const { peer, session } = setup(); peer.before = request => {
      if (request.kind === 'read' && request.frame[1] === 14 && peer.profileCount === 1) peer.profile[0] = 2;
    };
    await assert.rejects(session.read(), /native-profile-changed-during-read/);
    assert.equal(session.snapshot, null); session.close();
  });
  run('wire profile changes after ACK cannot confirm a configuration write', async () => {
    const { peer, session } = setup(); const before = await session.read();
    peer.mapReply = reply => { if (reply.kind === 'ack') peer.profile[0] = 3; return reply; };
    await assert.rejects(session.write(change, before.revision), /native-profile-changed/);
    assert.equal(peer.writeCount, 1); assert.equal(session.snapshot, null); session.close();
  });
  run('unparsed collateral bytes changed after ACK fail whole-image readback', async () => {
    const { peer, session } = setup(); const before = await session.read();
    peer.mapReply = reply => { if (reply.kind === 'ack') peer.raw[120] ^= 1; return reply; };
    await assert.rejects(session.write(change, before.revision), /independent-readback-mismatch/);
    assert.equal(peer.writeCount, 1); assert.equal(session.snapshot, null); session.close();
  });
  run('closing at the last identity reply prevents final publication', async () => {
    const { peer, session } = setup(); peer.mapReply = (reply, request) => {
      if (request.sequence === 44) session.close(); return reply;
    };
    await assert.rejects(session.read(), /closed/); assert.equal(session.state, 'closed'); assert.equal(session.snapshot, null);
  });
  run('missing wire profile never defaults to profile zero', async () => {
    const { peer, session } = setup(); peer.profile = new Uint8Array();
    await assert.rejects(session.read(), /invalid-profile-read/); assert.equal(peer.writeCount, 0); session.close();
  });
  run('wrong sequence and family replacement invalidate the trusted session', async () => {
    const one = setup(); one.peer.mapReply = reply => ({ ...reply, sequence: reply.sequence - 1 });
    await assert.rejects(one.session.read(), /uncorrelated-response/); assert.equal(one.session.state, 'quarantined'); one.session.close();
    const two = setup(); const before = await two.session.read(); two.peer.identity.mid = 255;
    await assert.rejects(two.session.write(change, before.revision), /unproven-or-wrong-identity/);
    assert.equal(two.session.state, 'quarantined'); assert.equal(two.peer.writeCount, 0); two.session.close();
  });
}
