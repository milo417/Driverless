import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Fake transport only: these tests prove the host's lifecycle and recovery
// semantics. They say nothing about how any device firmware responds.
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const hostModule = await vite.ssrLoadModule('/lib/device-app/session-host.ts');
const { DpiOperationConflict } = await vite.ssrLoadModule('/lib/protocols/dpi-operations.ts');
const { emitWritePhase } = await vite.ssrLoadModule('/lib/protocols/write-progress.ts');
const { deviceHostFor, activeDeviceHosts, writesInFlight, notifyDeviceUnplugged, releaseDeviceHost, resetDeviceHostsForTest, DeviceSessionHost } = hostModule;

beforeEach(() => resetDeviceHostsForTest());

function deferred() { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const device = name => ({ vendorId: 0x1209, productId: 0x8001, productName: name, collections: [] });
const baseState = (rate = 1000) => ({ adapterId: 'fixture', model: 'Fixture', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device', pollingRate: { current: rate, options: [125, 500, 1000] }, telemetry: { pollingRateHz: rate } });

class FakeSession extends EventTarget {
  connects = 0; reads = 0; cancels = 0; disconnects = 0; writes = [];
  connectResult = null; readResult = null; writeResult = null;
  rate = 1000;
  async connect() { this.connects++; return this.connectResult ? this.connectResult.promise : baseState(this.rate); }
  async read() { this.reads++; return this.readResult ? this.readResult.promise : baseState(this.rate); }
  async setPollingRate(value) { this.writes.push(value); if (this.writeResult) return this.writeResult.promise; this.rate = value; return baseState(value); }
  cancel() { this.cancels++; }
  async disconnect() { this.disconnects++; }
  /** What a protocol session does on a fatal failure: dispatch, then reject. */
  end(error) { this.dispatchEvent(new CustomEvent('disconnect', { detail: error })); }
}

function factory() {
  const sessions = [];
  return { sessions, create: device => { const s = new FakeSession(); s.device = device; sessions.push(s); return s; } };
}

function clock() { let t = 1000; return () => (t += 10); }
const write = async (host, value) => (await host.write({ kind: 'pollingRate', value }, session => session.setPollingRate(value, { confirm: true })))?.record ?? null;

test('the same device object always maps to the same host, other objects get their own', () => {
  const f = factory(), a = device('A'), b = device('A');
  assert.equal(deviceHostFor(a, f.create), deviceHostFor(a, f.create));
  assert.notEqual(deviceHostFor(a, f.create), deviceHostFor(b, f.create));
});

test('connect publishes state and a session id, then a write is confirmed and recorded', async () => {
  const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
  await host.connect();
  const ready = host.getSnapshot();
  assert.equal(ready.phase.kind, 'ready'); assert.equal(ready.state.pollingRate.current, 1000); assert.match(ready.sessionId, /^session-/);
  const record = await write(host, 500);
  assert.equal(record.outcome.kind, 'confirmed'); assert.equal(record.sessionId, ready.sessionId); assert.deepEqual(record.label, { kind: 'pollingRate', value: 500 });
  assert.equal(record.settledWhileUnobserved, true); assert.equal(record.seen, false); assert.ok(record.settledAt > record.startedAt);
  assert.equal(host.getSnapshot().state.pollingRate.current, 500); assert.deepEqual(f.sessions[0].writes, [500]);
});

test('an observing view marks results as seen while visible, and unobserved settles are flagged', async () => {
  const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
  await host.connect();
  const release = host.observe();
  assert.equal((await write(host, 500)).settledWhileUnobserved, false);
  release(); release();
  assert.equal((await write(host, 125)).settledWhileUnobserved, true);
  host.markSeen();
  assert.ok(host.getSnapshot().outcomes.every(record => record.seen));
});

test('writes are refused before the first read and while another operation runs (single-flight, no queue)', async () => {
  const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
  assert.equal(await write(host, 500), null);
  await host.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const first = write(host, 500);
  assert.equal(await write(host, 125), null, 'a second write must not start while one is in flight');
  assert.equal(host.getSnapshot().phase.kind, 'busy'); assert.equal(writesInFlight(), 1, 'a host registers itself once it runs an operation');
  pending.resolve(baseState(500));
  assert.equal((await first).outcome.kind, 'confirmed'); assert.deepEqual(f.sessions[0].writes, [500]);
});

test('write phases from the session are published only during that write', async () => {
  const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
  await host.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const steps = []; host.subscribe(() => { const phase = host.getSnapshot().phase; if (phase.kind === 'busy') steps.push(phase.step); });
  const running = write(host, 500);
  emitWritePhase(f.sessions[0], 'sending'); emitWritePhase(f.sessions[0], 'verifying');
  pending.resolve(baseState(500)); await running;
  emitWritePhase(f.sessions[0], 'checking');
  assert.deepEqual(steps.filter(Boolean), ['sending', 'verifying']);
});

test('a failure that does not end the session keeps it open and requires a read before writing', async () => {
  const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
  await host.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const running = write(host, 500);
  pending.reject(new Error('Readback did not match.'));
  const record = await running;
  assert.equal(record.outcome.kind, 'uncertain'); assert.equal(record.outcome.terminal, false);
  const snapshot = host.getSnapshot();
  assert.equal(snapshot.phase.kind, 'needs-read'); assert.equal(snapshot.event.kind, 'failed'); assert.equal(snapshot.event.operation, 'write');
  assert.equal(snapshot.state.pollingRate.current, 1000, 'the last read state is kept for display');
  assert.equal(f.sessions[0].cancels, 0, 'the session is not cancelled');
  f.sessions[0].writeResult = null;
  assert.equal(await write(host, 125), null, 'no write from an unconfirmed baseline');
  await host.refresh();
  assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].reads, 1); assert.equal(f.sessions[0].connects, 1, 'refresh reads, it does not reconnect');
  assert.equal(host.getSnapshot().phase.kind, 'ready');
  assert.equal((await write(host, 125)).outcome.kind, 'confirmed');
});

test('a baseline conflict is recorded as a conflict and keeps the session', async () => {
  const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
  await host.connect();
  const { record } = await host.write({ kind: 'dpi' }, async () => { throw new DpiOperationConflict('Settings changed.'); });
  assert.equal(record.outcome.kind, 'conflict');
  assert.equal(host.getSnapshot().phase.kind, 'needs-read'); assert.equal(host.getSnapshot().event.conflict, true); assert.equal(f.sessions[0].cancels, 0);
});

test('a session that ends itself during a write closes the host and marks the write uncertain and terminal', async () => {
  const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
  await host.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const running = write(host, 500);
  const failure = new Error('Transport timed out.');
  f.sessions[0].end(failure); pending.reject(failure);
  assert.equal(await running, null);
  const snapshot = host.getSnapshot();
  assert.deepEqual(snapshot.phase, { kind: 'closed', by: 'session-ended' });
  assert.equal(snapshot.event.kind, 'session-ended'); assert.equal(snapshot.event.interruptedWrite, true); assert.equal(snapshot.event.detail, failure);
  assert.equal(snapshot.outcomes[0].outcome.kind, 'uncertain'); assert.equal(snapshot.outcomes[0].outcome.terminal, true); assert.deepEqual(snapshot.outcomes[0].label, { kind: 'pollingRate', value: 500 });
  assert.equal(snapshot.outcomes.length, 1, 'the late rejection is not recorded twice');
  await host.connect();
  assert.equal(f.sessions.length, 2); assert.equal(f.sessions[0].disconnects, 1, 'the ended session is closed before a new one opens');
});

test('closing during a write abandons it; a late result cannot touch the reopened session', async () => {
  for (const late of ['resolve', 'reject']) {
    const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
    await host.connect();
    const pending = deferred(); f.sessions[0].writeResult = pending;
    const running = write(host, 500);
    await host.close();
    assert.deepEqual(host.getSnapshot().phase, { kind: 'closed', by: 'user' }); assert.equal(host.getSnapshot().state, null);
    assert.equal(host.getSnapshot().event.interruptedWrite, true); assert.equal(f.sessions[0].cancels, 1); assert.equal(f.sessions[0].disconnects, 1);
    await host.connect();
    if (late === 'resolve') pending.resolve({ ...baseState(500), model: 'Old write result' }); else pending.reject(new Error('Late failure'));
    assert.equal(await running, null);
    const snapshot = host.getSnapshot();
    assert.equal(snapshot.phase.kind, 'ready'); assert.equal(snapshot.state.model, 'Fixture'); assert.equal(snapshot.event, null);
    assert.equal(snapshot.outcomes.length, 1); assert.equal(snapshot.outcomes[0].outcome.terminal, true);
    assert.equal(f.sessions.length, 2); assert.deepEqual(f.sessions[1].writes, []);
  }
});

test('a failed connect does not reuse the half-open session', async () => {
  const f = factory(), host = new DeviceSessionHost(device('A'), f.create, clock());
  const pending = deferred();
  const first = new FakeSession(); first.connectResult = pending;
  const create = () => { const s = f.sessions.length ? new FakeSession() : first; f.sessions.push(s); return s; };
  const h = new DeviceSessionHost(device('B'), create, clock());
  const running = h.connect(); pending.reject(new Error('No reply.')); await running;
  assert.deepEqual(h.getSnapshot().phase, { kind: 'closed', by: 'failure' }); assert.equal(first.cancels, 1);
  await h.connect();
  assert.equal(f.sessions.length, 2); assert.equal(first.disconnects, 1); assert.equal(h.getSnapshot().phase.kind, 'ready');
  assert.equal(host.getSnapshot().phase.kind, 'idle');
});

test('unplug clears the readback, records an interrupted write, and the same device can be revived', async () => {
  const f = factory(), a = device('A'), host = deviceHostFor(a, f.create);
  await host.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const running = write(host, 500);
  assert.equal(writesInFlight(), 1);
  notifyDeviceUnplugged(device('A')); assert.equal(host.getSnapshot().phase.kind, 'busy', 'a different object with equal fields is another device');
  notifyDeviceUnplugged(a);
  assert.deepEqual(host.getSnapshot().phase, { kind: 'closed', by: 'unplugged' }); assert.equal(host.getSnapshot().state, null);
  assert.equal(host.getSnapshot().outcomes[0].outcome.terminal, true); assert.equal(writesInFlight(), 0);
  pending.resolve(baseState(500)); assert.equal(await running, null);
  assert.equal(host.reviveAfterUnplug(), true); assert.equal(host.getSnapshot().phase.kind, 'idle'); assert.equal(host.reviveAfterUnplug(), false);
  await host.connect();
  assert.equal(f.sessions.length, 2); assert.equal(f.sessions[0].cancels, 1); assert.equal(f.sessions[0].disconnects, 1);
});

test('two devices of the same model keep separate sessions, writes and outcomes', async () => {
  const f = factory(), a = device('Same model'), b = device('Same model');
  const hostA = deviceHostFor(a, f.create), hostB = deviceHostFor(b, f.create);
  await hostA.connect(); await hostB.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const runningA = write(hostA, 500);
  const recordB = await write(hostB, 125);
  assert.equal(recordB.outcome.kind, 'confirmed'); assert.equal(writesInFlight(), 1);
  assert.equal(hostA.getSnapshot().phase.kind, 'busy', 'B finishing does not touch A');
  assert.deepEqual(f.sessions[0].writes, [500]); assert.deepEqual(f.sessions[1].writes, [125]);
  assert.equal(f.sessions[0].cancels + f.sessions[1].cancels, 0);
  pending.resolve(baseState(500)); await runningA;
  assert.equal(hostA.getSnapshot().state.pollingRate.current, 500); assert.equal(hostB.getSnapshot().state.pollingRate.current, 125);
  assert.notEqual(hostA.getSnapshot().sessionId, hostB.getSnapshot().sessionId);
  assert.deepEqual(new Set(activeDeviceHosts()), new Set([hostA, hostB]));
});

test('releasing a host waits for its write to settle, then closes it', async () => {
  const f = factory(), host = deviceHostFor(device('A'), f.create);
  await host.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const running = write(host, 500);
  const released = releaseDeviceHost(host);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(f.sessions[0].cancels, 0, 'the write is not cancelled by a release');
  pending.resolve(baseState(500));
  assert.equal((await running).outcome.kind, 'confirmed');
  await released;
  assert.equal(f.sessions[0].disconnects, 1); assert.deepEqual(activeDeviceHosts(), []);
});

test('the unload guard is registered only while a write is in flight', async () => {
  const { installWriteUnloadGuard } = await vite.ssrLoadModule('/lib/device-app/unload-guard.ts');
  const target = new EventTarget(), f = factory(), host = deviceHostFor(device('A'), f.create);
  const fire = () => { const event = new Event('beforeunload', { cancelable: true }); target.dispatchEvent(event); return event.defaultPrevented; };
  const uninstall = installWriteUnloadGuard(target);
  await host.connect();
  assert.equal(fire(), false, 'an idle session does not block leaving');
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const running = write(host, 500);
  assert.equal(fire(), true, 'a write in flight asks for confirmation');
  pending.resolve(baseState(500)); await running;
  assert.equal(fire(), false, 'the guard is removed once the write settles');
  const second = deferred(); f.sessions[0].writeResult = second;
  const again = write(host, 125);
  assert.equal(fire(), true);
  uninstall();
  assert.equal(fire(), false, 'uninstall removes a registered guard');
  second.resolve(baseState(125)); await again;
});

// Regressions for the parent review counterexamples (snapshot-20261021T215926634830Z).

async function withReportedErrors(run) {
  const reported = [], original = console.error;
  console.error = error => reported.push(error);
  try { await run(); } finally { console.error = original; }
  return reported;
}

test('a release requested during the initial connect gap closes the session once connect settles', async () => {
  const f = factory(), a = device('A'), host = deviceHostFor(a, f.create);
  const connecting = host.connect();
  assert.equal(host.hasSession, false);
  const released = releaseDeviceHost(host);
  await connecting; await released;
  assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].cancels, 1); assert.equal(f.sessions[0].disconnects, 1);
  assert.deepEqual(host.getSnapshot().phase, { kind: 'closed', by: 'released' }); assert.equal(host.hasSession, false);
  assert.equal(await write(host, 500), null); assert.deepEqual(activeDeviceHosts(), []);
  assert.equal(await host.connect(), undefined, 'a released host refuses new work until the device is selected again');
  deviceHostFor(a, f.create);
  await host.connect();
  assert.equal(host.getSnapshot().phase.kind, 'ready'); assert.equal(f.sessions.length, 2);
});

test('selecting the device again while a release waits keeps the session', async () => {
  const f = factory(), a = device('A'), host = deviceHostFor(a, f.create);
  const connecting = host.connect();
  const released = releaseDeviceHost(host);
  assert.equal(deviceHostFor(a, f.create), host);
  await connecting; await released;
  assert.equal(host.getSnapshot().phase.kind, 'ready'); assert.equal(f.sessions[0].cancels, 0);
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const target = new EventTarget(), { installWriteUnloadGuard } = await vite.ssrLoadModule('/lib/device-app/unload-guard.ts');
  const uninstall = installWriteUnloadGuard(target);
  const running = write(host, 500);
  const event = new Event('beforeunload', { cancelable: true }); target.dispatchEvent(event);
  assert.equal(writesInFlight(), 1); assert.equal(event.defaultPrevented, true);
  notifyDeviceUnplugged(a);
  assert.deepEqual(host.getSnapshot().phase, { kind: 'closed', by: 'unplugged' }, 'a registry unplug reaches the host');
  pending.resolve(baseState(500)); await running; uninstall();
});

test('a throwing subscriber is reported and cannot lock the host', async () => {
  const f = factory(), host = deviceHostFor(device('A'), f.create);
  const stop = host.subscribe(() => { throw new Error('view subscriber failed'); });
  const reported = await withReportedErrors(() => host.connect());
  stop();
  assert.ok(reported.some(error => error.message === 'view subscriber failed'));
  assert.equal(host.getSnapshot().phase.kind, 'ready'); assert.equal(host.busy, false); assert.equal(f.sessions[0].connects, 1);
  assert.equal((await write(host, 500)).outcome.kind, 'confirmed');
});

test('a subscriber failing on the ready update does not turn a successful write into uncertain', async () => {
  const f = factory(), host = deviceHostFor(device('A'), f.create);
  await host.connect();
  const stop = host.subscribe(() => { if (host.getSnapshot().phase.kind === 'ready') throw new Error('render failure'); });
  let result;
  const reported = await withReportedErrors(async () => { result = await host.write({ kind: 'pollingRate', value: 500 }, session => session.setPollingRate(500)); });
  stop();
  assert.equal(reported.length > 0, true);
  assert.equal(result.record.outcome.kind, 'confirmed'); assert.equal(result.state.pollingRate.current, 500);
  assert.equal(host.getSnapshot().phase.kind, 'ready');
});

test('operation records survive a JSON round trip, including conflict and uncertain causes', async () => {
  const f = factory(), host = deviceHostFor(device('A'), f.create);
  await host.connect();
  await host.write({ kind: 'dpi' }, async () => { throw new DpiOperationConflict('hardware baseline changed'); });
  await host.refresh();
  const mismatch = Object.assign(new Error('Readback did not match.'), { code: 'FINALMOUSE_READBACK_MISMATCH', setting: 'dpi', expected: 1600, observed: 800, raw: new Uint8Array([1]) });
  await host.write({ kind: 'dpi', value: 1600 }, async () => { throw mismatch; });
  const records = host.getSnapshot().outcomes;
  assert.deepEqual(JSON.parse(JSON.stringify(records)), records);
  assert.deepEqual(records[1].outcome, { kind: 'conflict', cause: { name: 'Error', message: 'hardware baseline changed' } });
  assert.deepEqual(records[0].outcome, { kind: 'uncertain', terminal: false, cause: { name: 'Error', message: 'Readback did not match.', code: 'FINALMOUSE_READBACK_MISMATCH', setting: 'dpi', expected: 1600, observed: 800 } });
});

test('a write scheduled by a ready notification cannot erase the previous write', async () => {
  for (const schedule of ['microtask', 'synchronous']) {
    const f = factory(), host = deviceHostFor(device(`A-${schedule}`), f.create);
    await host.connect();
    let second, queued = false;
    const start = () => { second = write(host, 125); };
    const stop = host.subscribe(() => {
      if (host.getSnapshot().phase.kind !== 'ready' || queued || host.getSnapshot().outcomes.length === 0) return;
      queued = true;
      if (schedule === 'microtask') queueMicrotask(start); else start();
    });
    const first = await write(host, 500);
    await second; stop();
    assert.equal(first.outcome.kind, 'confirmed', schedule);
    assert.deepEqual(host.getSnapshot().outcomes.map(record => record.label.value), [125, 500], schedule);
    assert.deepEqual(f.sessions[0].writes, [500, 125], schedule);
  }
});

const { groupSelectedFeatureInterfaces } = await vite.ssrLoadModule('/lib/protocols/hid-feature-group.ts');
function interfaceGroup() {
  const raw = id => ({ vendorId: 0x1209, productId: 0x8002, productName: 'Grouped', opened: false, collections: [{ featureReports: [{ reportId: id }] }],
    async open() { this.opened = true; }, async close() { this.opened = false; }, async sendFeatureReport() {}, async receiveFeatureReport() { return new DataView(new ArrayBuffer(1)); } });
  const a = raw(1), b = raw(2);
  return { group: groupSelectedFeatureInterfaces([a, b], new Map([[1, a], [2, b]])), a, b };
}

test('switching from a grouped wrapper to its member lets the write settle and closes the wrapper first', async () => {
  const f = factory(), { group, a } = interfaceGroup();
  const wrapper = deviceHostFor(group, f.create), member = deviceHostFor(a, f.create);
  await wrapper.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const running = write(wrapper, 500);
  const opening = member.connect();
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(f.sessions.length, 1, 'the member does not open while the wrapper writes');
  assert.equal(f.sessions[0].cancels, 0, 'switching does not cancel the write');
  pending.resolve(baseState(500));
  assert.equal((await running).outcome.kind, 'confirmed');
  await opening;
  assert.equal(f.sessions[0].disconnects, 1); assert.deepEqual(wrapper.getSnapshot().phase, { kind: 'closed', by: 'released' });
  assert.equal(member.getSnapshot().phase.kind, 'ready'); assert.equal(f.sessions.length, 2);
});

test('a failed close of an overlapping selection blocks reopening until the close succeeds', async () => {
  const f = factory(), { group, b } = interfaceGroup();
  const wrapper = deviceHostFor(group, f.create), member = deviceHostFor(b, f.create);
  await wrapper.connect();
  let failClose = true;
  f.sessions[0].disconnect = async function () { this.disconnects++; if (failClose) throw new Error('close failed'); };
  await member.connect();
  assert.deepEqual(member.getSnapshot().phase, { kind: 'closed', by: 'failure' });
  assert.equal(member.getSnapshot().event.cause.code, 'OVERLAPPING_INTERFACE_OPEN');
  assert.equal(f.sessions.length, 1, 'no second owner opens over the same raw interface');
  assert.equal(wrapper.retainedSessions, 1);
  failClose = false;
  await member.connect();
  assert.equal(member.getSnapshot().phase.kind, 'ready'); assert.equal(wrapper.retainedSessions, 0); assert.equal(f.sessions[0].disconnects, 2);
});

test('an overlapping connect started from an observer cannot deadlock; the later selection ends up as sole owner', async () => {
  for (const mode of ['synchronous', 'microtask', 'both-observers']) {
    resetDeviceHostsForTest();
    const f = factory(), { group, a } = interfaceGroup();
    // Ownership invariant: a new session only opens after every earlier one disconnected.
    const create = device => { assert.ok(f.sessions.every(s => s.disconnects > 0), `${mode}: two sessions alive at once`); return f.create(device); };
    const wrapper = deviceHostFor(group, create), member = deviceHostFor(a, create);
    let memberConnect = null, wrapperAgain = null;
    const stopWrapper = wrapper.subscribe(() => {
      if (memberConnect || wrapper.getSnapshot().phase.kind !== 'busy') return;
      memberConnect = mode === 'microtask' ? new Promise(resolve => queueMicrotask(() => resolve(member.connect()))) : member.connect();
    });
    const stopMember = mode === 'both-observers' ? member.subscribe(() => {
      if (!wrapperAgain && member.getSnapshot().phase.kind === 'busy') wrapperAgain = wrapper.connect();
    }) : () => {};
    const wrapperConnect = wrapper.connect();
    let timer;
    const settled = await Promise.race([
      Promise.all([wrapperConnect, memberConnect, wrapperAgain]).then(() => true),
      new Promise(resolve => { timer = setTimeout(() => resolve(false), 1000); }),
    ]);
    clearTimeout(timer); stopWrapper(); stopMember();
    assert.equal(settled, true, `${mode}: both connects settle`);
    assert.equal(member.hasSession, true, mode); assert.equal(member.getSnapshot().phase.kind, 'ready', mode);
    assert.equal(wrapper.hasSession, false, mode); assert.deepEqual(wrapper.getSnapshot().phase, { kind: 'closed', by: 'released' }, mode);
    // Whether the wrapper opened before the release request arrived depends only on
    // the scheduling mode; both outcomes are valid as long as ownership never overlapped.
    assert.ok(f.sessions.length === 1 || f.sessions.length === 2, mode);
    assert.equal(f.sessions.at(-1).device, a, `${mode}: the member owns the last session`);
    assert.ok(f.sessions.slice(0, -1).every(s => s.disconnects === 1), mode);
    assert.equal(wrapper.holdsClaim, false, mode); assert.equal(member.holdsClaim, true, mode);
    await member.close();
    assert.equal(member.holdsClaim, false, `${mode}: a clean close returns the claim`);
  }
});

test('distinct devices never wait for each other, and reselecting the exact object reuses its host', async () => {
  const f = factory(), a = device('Same'), b = device('Same');
  const hostA = deviceHostFor(a, f.create); await hostA.connect();
  const pending = deferred(); f.sessions[0].writeResult = pending;
  const running = write(hostA, 500);
  const hostB = deviceHostFor(b, f.create); await hostB.connect();
  assert.equal(hostB.getSnapshot().phase.kind, 'ready'); assert.equal(hostA.writing, true);
  assert.equal(deviceHostFor(a, f.create), hostA);
  pending.resolve(baseState(500)); await running;
  assert.equal(f.sessions.length, 2);
});
