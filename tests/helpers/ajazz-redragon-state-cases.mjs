import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as immediate } from 'node:timers/promises';

const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
export function transactionCases(spec) {
  const run = (name, body) => test(`${spec.name}: ${name}`, body);
  const setup = timeout => { const peer = spec.peer(); return { peer, session: spec.session(peer, timeout) }; };
  run('complete fresh read and detached snapshots', async () => {
    const { peer, session } = setup();
    const first = await session.read();
    assert.equal(peer.history.length, spec.readCount);
    assert.equal(session.state, 'ready');
    spec.mutateSnapshot(first);
    assert.equal(spec.value(session.snapshot), 2);
    assert.equal(peer.writes, 0);
  });
  run('SET is followed by independent complete GET', async () => {
    const { peer, session } = setup(); const first = await session.read();
    const result = await session.write(spec.change(), first.revision);
    assert.equal(result.changed, true); assert.equal(spec.value(result.snapshot), 4);
    assert.equal(peer.writes, 1); assert.equal(peer.history.length, spec.readCount * 3 + 1);
    const index = peer.history.findIndex(r => r.kind === 'write');
    assert.equal(peer.history.slice(index + 1).filter(r => r.kind === 'read').length, spec.readCount);
    assert.equal(peer.maxActive, 1); assert.ok(result.snapshot.revision > first.revision);
  });
  run('no-op still rereads and never sends SET', async () => {
    const { peer, session } = setup(); const first = await session.read();
    const result = await session.write(spec.change(2), first.revision);
    assert.equal(result.changed, false); assert.equal(peer.writes, 0);
    assert.equal(peer.history.length, spec.readCount * 2);
  });
  run('missing snapshot refuses before transport', async () => {
    const { peer, session } = setup();
    await assert.rejects(session.write(spec.change(), 1), /fresh-snapshot-required/);
    assert.equal(peer.history.length, 0);
  });
  run('stale revision refuses before transport', async () => {
    const { peer, session } = setup(); const first = await session.read(); await session.read();
    const count = peer.history.length;
    await assert.rejects(session.write(spec.change(), first.revision), /fresh-snapshot-required/);
    assert.equal(peer.history.length, count); assert.equal(peer.writes, 0); assert.equal(session.snapshot, null);
  });
  run('invalid value refuses before any additional GET or SET', async () => {
    const { peer, session } = setup(); const first = await session.read(); const count = peer.history.length;
    await assert.rejects(session.write(spec.change(99), first.revision), /invalid-rate/);
    assert.equal(peer.history.length, count); assert.equal(peer.writes, 0);
  });
  run('external reserved-byte change conflicts before SET', async () => {
    const { peer, session } = setup(); const first = await session.read(); spec.mutateReserved(peer);
    await assert.rejects(session.write(spec.change(), first.revision), /prewrite-conflict/);
    assert.equal(peer.writes, 0); assert.equal(session.snapshot, null);
  });
  run('ACK with unchanged device state never confirms success', async () => {
    const { peer, session } = setup(); const first = await session.read(); peer.dropWrites = true;
    await assert.rejects(session.write(spec.change(), first.revision), /independent-readback-mismatch/);
    assert.equal(peer.writes, 1); assert.equal(session.snapshot, null); assert.equal(session.state, 'needs-read');
  });
  run('untouched-byte corruption after SET fails verification', async () => {
    const { peer, session } = setup(); const first = await session.read();
    peer.afterWrite = () => spec.mutateReserved(peer);
    await assert.rejects(session.write(spec.change(), first.revision), /independent-readback-mismatch/);
    assert.equal(peer.writes, 1); assert.equal(session.snapshot, null);
  });
  run('applied write with lost ACK remains unknown and is not retried', async () => {
    const { peer, session } = setup(); const first = await session.read();
    peer.afterWrite = () => { throw Error('synthetic-lost-ack'); };
    await assert.rejects(session.write(spec.change(), first.revision), /synthetic-lost-ack/);
    assert.equal(peer.writes, 1); assert.equal(session.snapshot, null);
    peer.afterWrite = null;
    assert.equal(spec.value(await session.read()), 4); assert.equal(peer.writes, 1);
  });
  run('ordinary failed read clears state and permits explicit fresh read', async () => {
    const { peer, session } = setup(); await session.read();
    peer.before = () => { throw Error('synthetic-read-failure'); };
    await assert.rejects(session.read(), /synthetic-read-failure/);
    assert.equal(session.snapshot, null); assert.equal(session.state, 'needs-read');
    peer.before = null; assert.equal(spec.value(await session.read()), 2);
  });
  run('short complete-GET response is rejected', async () => {
    const { peer, session } = setup();
    peer.reply = reply => ({ ...reply, data: reply.data.slice(0, 8) });
    await assert.rejects(session.read(), /incomplete/); assert.equal(session.snapshot, null);
  });
  run('wrong local request correlation is rejected', async () => {
    const { peer, session } = setup(); peer.reply = reply => ({ ...reply, requestId: reply.requestId - 1 });
    await assert.rejects(session.read(), /uncorrelated-response/);
  });
  run('ACK cannot substitute for GET payload', async () => {
    const { peer, session } = setup(); peer.reply = reply => ({ ...reply, kind: 'ack' });
    await assert.rejects(session.read(), /uncorrelated-response/);
  });
  run('wrong block and context envelope cannot satisfy GET', async () => {
    const { peer, session } = setup(); peer.reply = reply => ({ ...reply, block: 'wrong', context: 'old-profile' });
    await assert.rejects(session.read(), /uncorrelated-response/);
  });
  run('changed device context quarantines and discards snapshot', async () => {
    const { peer, session } = setup(); const first = await session.read(); peer.generation += '/changed';
    await assert.rejects(session.write(spec.change(), first.revision), /context-changed/);
    assert.equal(session.state, 'quarantined'); assert.equal(session.snapshot, null); assert.equal(peer.writes, 0);
  });
  run('identity changes invalidate admitted snapshot', async () => {
    const { peer, session } = setup(); await session.read(); spec.mutateIdentity(peer);
    await assert.rejects(session.read(), /identity-changed|firmware-changed/);
    assert.equal(session.state, 'quarantined'); assert.equal(session.snapshot, null);
  });
  run('caller cannot mutate requested value during preflight reads', async () => {
    const { peer, session } = setup(); const first = await session.read(); const change = spec.change();
    peer.before = () => spec.mutateChange(change);
    const result = await session.write(change, first.revision);
    assert.equal(spec.value(result.snapshot), 4);
  });
  run('busy transaction refuses concurrent access without overlap', async () => {
    const { peer, session } = setup(); const gate = deferred(); const started = deferred();
    peer.before = async () => { started.resolve(); await gate.promise; };
    const reading = session.read(); await started.promise;
    await assert.rejects(session.read(), /busy/); assert.equal(peer.history.length, 1);
    gate.resolve(); await reading; assert.equal(peer.maxActive, 1);
  });
  run('timeout quarantines before late response and blocks new I/O', async () => {
    const { peer, session } = setup(15); const gate = deferred();
    peer.before = () => gate.promise;
    await assert.rejects(session.read(), /timeout/);
    assert.equal(session.state, 'quarantined'); assert.equal(session.snapshot, null);
    await assert.rejects(session.read(), /quarantined/); assert.equal(peer.history.length, 1);
    gate.resolve(); await immediate(); assert.equal(peer.active, 0); assert.equal(session.snapshot, null);
  });
  run('close cancels an in-flight request and late completion stays closed', async () => {
    const { peer, session } = setup(); const gate = deferred(); const started = deferred();
    peer.before = () => { started.resolve(); return gate.promise; };
    const reading = session.read(); await started.promise; session.close();
    await assert.rejects(reading, /closed/); gate.resolve(); await immediate();
    assert.equal(session.state, 'closed'); assert.equal(session.snapshot, null); assert.equal(peer.active, 0);
  });
  run('wrong postwrite GET correlation invalidates the whole transaction', async () => {
    const { peer, session } = setup(); const first = await session.read();
    peer.reply = (reply, request, p) => p.writes && request.kind === 'read' ? { ...reply, requestId: 0 } : reply;
    await assert.rejects(session.write(spec.change(), first.revision), /uncorrelated-response/);
    assert.equal(peer.writes, 1); assert.equal(session.snapshot, null);
  });
  run('identity change inside a multi-read snapshot is rejected', async () => {
    const { peer, session } = setup(); let changed = false;
    peer.before = request => {
      if (!changed && request.block !== 'identity') { changed = true; spec.mutateIdentity(peer); }
    };
    await assert.rejects(session.read(), /identity-changed-during-read/);
    assert.equal(session.snapshot, null); assert.equal(peer.writes, 0);
  });
  run('timed-out SET is never retried and late application cannot publish success', async () => {
    const { peer, session } = setup(15); const first = await session.read(); const gate = deferred();
    peer.before = request => request.kind === 'write' ? gate.promise : undefined;
    await assert.rejects(session.write(spec.change(), first.revision), /timeout/);
    assert.equal(session.state, 'quarantined'); assert.equal(session.snapshot, null);
    await assert.rejects(session.read(), /quarantined/);
    gate.resolve(); await immediate();
    assert.equal(peer.writes, 1); assert.equal(peer.history.filter(r => r.kind === 'write').length, 1);
    assert.equal(session.snapshot, null); assert.equal(peer.active, 0);
  });
}
