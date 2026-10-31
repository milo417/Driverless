import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

// Deferred module loads exercise the real host, without device firmware or I/O.
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { DeviceSessionHost, deviceHostFor, activeDeviceHosts, writesInFlight, notifyDeviceUnplugged, releaseDeviceHost, resetDeviceHostsForTest, markSamePhysicalDevice } = await vite.ssrLoadModule('/lib/device-app/session-host.ts');
const { installWriteUnloadGuard } = await vite.ssrLoadModule('/lib/device-app/unload-guard.ts');
const { groupSelectedFeatureInterfaces } = await vite.ssrLoadModule('/lib/protocols/hid-feature-group.ts');
beforeEach(() => resetDeviceHostsForTest());

function deferred() { let resolve, reject; const promise = new Promise((done, fail) => { resolve = done; reject = fail; }); return { promise, resolve, reject }; }
const device = name => ({ vendorId: 0x1209, productId: 0x8001, productName: name, collections: [] });
const state = name => ({ adapterId: 'fixture', model: name, protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device' });

function factory(name = 'Loaded') {
  const sessions = [];
  const create = device => {
    const session = new class extends EventTarget {
      connects = 0; reads = 0; cancels = 0; disconnects = 0;
      async connect() { this.connects++; return state(name); }
      async read() { this.reads++; return state(name); }
      cancel() { this.cancels++; }
      async disconnect() { this.disconnects++; }
    }();
    session.device = device;
    sessions.push(session);
    return session;
  };
  return { create, sessions };
}

function controlledLoader() {
  const calls = [], waiting = [];
  return {
    calls,
    source: { load(device) {
      const result = deferred(), call = { device, ...result };
      calls.push(call);
      waiting.splice(0).forEach(resolve => resolve());
      return result.promise;
    } },
    async entered(count = 1) {
      while (calls.length < count) await new Promise(resolve => waiting.push(resolve));
      return calls[count - 1];
    },
  };
}

function interfaceGroup() {
  const raw = id => ({ ...device('Grouped'), opened: false, collections: [{ featureReports: [{ reportId: id }] }],
    async open() { this.opened = true; }, async close() { this.opened = false; }, async sendFeatureReport() {}, async receiveFeatureReport() { return new DataView(new ArrayBuffer(1)); } });
  const a = raw(1), b = raw(2);
  return { a, b, group: groupSelectedFeatureInterfaces([a, b], new Map([[1, a], [2, b]])) };
}

test('loading is single-flight, creates no write guard, and refresh reuses the loaded session', async () => {
  const loader = controlledLoader(), f = factory(), a = device('A'), host = deviceHostFor(a, loader.source);
  assert.equal(deviceHostFor(a, loader.source), host, 'host lookup remains synchronous');
  const connecting = host.connect();
  const load = await loader.entered();
  assert.equal(load.device, a);
  assert.deepEqual(host.getSnapshot().phase, { kind: 'busy', operation: 'connect', step: null });
  assert.equal(host.hasSession, false); assert.equal(host.holdsClaim, true);
  assert.deepEqual(activeDeviceHosts(), [host]); assert.equal(writesInFlight(), 0);
  assert.equal(await host.connect(), undefined); assert.equal(await host.refresh(), undefined);
  let writes = 0;
  assert.equal(await host.write({ kind: 'fixture' }, async () => { writes++; return state('write'); }), null);
  const target = new EventTarget(), uninstall = installWriteUnloadGuard(target);
  try {
    const event = new Event('beforeunload', { cancelable: true }); target.dispatchEvent(event);
    assert.equal(event.defaultPrevented, false);
  } finally { uninstall(); }
  assert.equal(loader.calls.length, 1); assert.equal(f.sessions.length, 0); assert.equal(writes, 0);
  load.resolve(f.create);
  assert.deepEqual(await connecting, state('Loaded'));
  await host.refresh();
  assert.equal(loader.calls.length, 1); assert.equal(f.sessions.length, 1);
  assert.equal(f.sessions[0].connects, 1); assert.equal(f.sessions[0].reads, 1);
  await host.close();
});

test('a failed load releases its unused claim and explicit Read Again retries without an automatic retry', async () => {
  const loader = controlledLoader(), f = factory(), host = new DeviceSessionHost(device('A'), loader.source);
  const connecting = host.connect(), load = await loader.entered(), cause = new Error('Chunk unavailable');
  load.reject(cause);
  assert.equal(await connecting, undefined);
  assert.deepEqual(host.getSnapshot().phase, { kind: 'closed', by: 'failure' });
  assert.deepEqual(host.getSnapshot().event, { kind: 'failed', operation: 'connect', cause, conflict: false });
  assert.equal(host.holdsClaim, false); assert.equal(host.busy, false); assert.equal(f.sessions.length, 0);
  assert.equal(loader.calls.length, 1); assert.deepEqual(host.getSnapshot().outcomes, []);
  const retry = host.refresh(), retryLoad = await loader.entered(2);
  retryLoad.resolve(f.create); await retry;
  assert.equal(host.getSnapshot().phase.kind, 'ready'); assert.equal(host.getSnapshot().event, null);
  assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].connects, 1);
  await host.close();
});

test('close during loading ignores late fulfilment or rejection after a newer connection', async () => {
  for (const late of ['resolve', 'reject']) {
    const loader = controlledLoader(), abandoned = factory('Abandoned'), current = factory('Current');
    const host = new DeviceSessionHost(device(late), loader.source);
    const first = host.connect(), oldLoad = await loader.entered();
    await host.close();
    assert.equal(host.holdsClaim, false);
    const next = host.connect(), nextLoad = await loader.entered(2);
    nextLoad.resolve(current.create); await next;
    const ready = host.getSnapshot();
    if (late === 'resolve') oldLoad.resolve(abandoned.create); else oldLoad.reject(new Error('Stale load failed'));
    assert.equal(await first, undefined);
    assert.equal(host.getSnapshot(), ready); assert.equal(host.activeSession, current.sessions[0]);
    assert.equal(abandoned.sessions.length, 0); assert.equal(current.sessions[0].connects, 1);
    assert.equal(host.holdsClaim, true); assert.equal(host.busy, false);
    await host.close();
  }
});

test('unplug during loading releases the claim and late completion cannot replace a revived connection', async () => {
  for (const late of ['resolve', 'reject']) {
    const loader = controlledLoader(), abandoned = factory('Abandoned'), current = factory('Revived'), a = device(late);
    const host = deviceHostFor(a, loader.source), first = host.connect(), oldLoad = await loader.entered();
    notifyDeviceUnplugged(a);
    assert.deepEqual(host.getSnapshot().phase, { kind: 'closed', by: 'unplugged' });
    assert.equal(host.holdsClaim, false); assert.equal(host.busy, false);
    assert.equal(host.getSnapshot().event.interruptedWrite, false); assert.deepEqual(host.getSnapshot().outcomes, []);
    assert.equal(host.reviveAfterUnplug(), true);
    const next = host.connect(), nextLoad = await loader.entered(2);
    nextLoad.resolve(current.create); await next;
    const ready = host.getSnapshot();
    if (late === 'resolve') oldLoad.resolve(abandoned.create); else oldLoad.reject(new Error('Unplugged load failed'));
    await first;
    assert.equal(host.getSnapshot(), ready); assert.equal(abandoned.sessions.length, 0);
    assert.equal(host.activeSession, current.sessions[0]); assert.equal(host.holdsClaim, true);
    await host.close();
  }
});

test('releasing during loading skips construction and closes without recording an interrupted write', async () => {
  const loader = controlledLoader(), f = factory(), host = new DeviceSessionHost(device('A'), loader.source);
  const connecting = host.connect(), load = await loader.entered(), released = releaseDeviceHost(host);
  load.resolve(f.create); await connecting; await released;
  assert.equal(f.sessions.length, 0); assert.equal(host.hasSession, false); assert.equal(host.holdsClaim, false);
  assert.deepEqual(host.getSnapshot().phase, { kind: 'closed', by: 'released' });
  assert.equal(host.getSnapshot().event.interruptedWrite, false); assert.deepEqual(host.getSnapshot().outcomes, []);
  assert.equal(await host.refresh(), undefined); assert.equal(loader.calls.length, 1);
});

test('a rejected load also settles a pending release without retaining a claim', async () => {
  const loader = controlledLoader(), host = new DeviceSessionHost(device('A'), loader.source);
  const connecting = host.connect(), load = await loader.entered(), released = releaseDeviceHost(host);
  load.reject(new Error('Download failed after release'));
  await connecting; await released;
  assert.deepEqual(host.getSnapshot().phase, { kind: 'closed', by: 'released' });
  assert.equal(host.holdsClaim, false); assert.equal(host.busy, false); assert.equal(host.hasSession, false);
  assert.deepEqual(host.getSnapshot().outcomes, []);
});

test('reclaiming before loading completes cancels the release and preserves the connection', async () => {
  const loader = controlledLoader(), f = factory(), a = device('A'), host = deviceHostFor(a, loader.source);
  const connecting = host.connect(), load = await loader.entered(), released = releaseDeviceHost(host);
  assert.equal(deviceHostFor(a, loader.source), host);
  load.resolve(f.create); await connecting; await released;
  assert.equal(host.getSnapshot().phase.kind, 'ready'); assert.equal(host.holdsClaim, true);
  assert.equal(f.sessions.length, 1); assert.equal(f.sessions[0].cancels, 0); assert.equal(f.sessions[0].disconnects, 0);
  await host.close();
});

test('distinct device objects with identical IDs load concurrently', async () => {
  const loader = controlledLoader(), f = factory(), a = device('Same'), b = device('Same');
  const hostA = deviceHostFor(a, loader.source), hostB = deviceHostFor(b, loader.source);
  const first = hostA.connect(), second = hostB.connect();
  await loader.entered(2);
  assert.deepEqual(loader.calls.map(call => call.device), [a, b]);
  assert.equal(hostA.holdsClaim, true); assert.equal(hostB.holdsClaim, true);
  loader.calls[1].resolve(f.create); await second;
  assert.equal(hostB.getSnapshot().phase.kind, 'ready'); assert.equal(hostA.busy, true);
  loader.calls[0].resolve(f.create); await first;
  assert.equal(f.sessions.length, 2);
  await hostA.close(); await hostB.close();
});

test('an overlapping member waits for a loading group to release before its own load starts', { timeout: 2000 }, async () => {
  const loader = controlledLoader(), f = factory(), { group, a } = interfaceGroup();
  const wrapper = deviceHostFor(group, loader.source), member = deviceHostFor(a, loader.source);
  const first = wrapper.connect(), groupLoad = await loader.entered(), next = member.connect();
  assert.equal(loader.calls.length, 1); assert.equal(wrapper.holdsClaim, true); assert.equal(member.holdsClaim, false);
  groupLoad.resolve(f.create); await first;
  const memberLoad = await loader.entered(2);
  assert.equal(f.sessions.length, 0, 'the released group never constructs a session');
  assert.equal(wrapper.holdsClaim, false); assert.equal(member.holdsClaim, true);
  memberLoad.resolve(f.create); await next;
  assert.equal(member.getSnapshot().phase.kind, 'ready'); assert.equal(f.sessions.length, 1);
  assert.equal(f.sessions[0].device, a); await member.close();
});

test('multiple overlapping contenders settle without opening released loads or retaining multiple claims', { timeout: 2000 }, async () => {
  const loader = controlledLoader(), f = factory(), { group, a, b } = interfaceGroup();
  markSamePhysicalDevice([a, b]);
  const hosts = [group, a, b].map(device => deviceHostFor(device, loader.source));
  const first = hosts[0].connect(), groupLoad = await loader.entered();
  const second = hosts[1].connect(), third = hosts[2].connect();
  groupLoad.resolve(f.create); await first;
  const nextLoad = await loader.entered(2);
  nextLoad.resolve(f.create);
  const lastLoad = await loader.entered(3);
  lastLoad.resolve(f.create);
  await second; await third;
  assert.equal(hosts.filter(host => host.holdsClaim).length, 1);
  assert.equal(hosts.filter(host => host.hasSession).length, 1);
  assert.ok(f.sessions.every(session => session.disconnects === 1 || session === hosts.find(host => host.hasSession).activeSession));
  assert.ok(f.sessions.length <= 2, 'a released loader can be skipped before construction');
  await hosts.find(host => host.hasSession).close();
});

test('a failed retained close prevents loading until explicit retry has closed the old session', async () => {
  const loader = controlledLoader(), first = factory('First'), next = factory('Next'), host = new DeviceSessionHost(device('A'), loader.source);
  const connecting = host.connect(), load = await loader.entered();
  load.resolve(first.create); await connecting;
  let failClose = true;
  first.sessions[0].disconnect = async function () { this.disconnects++; if (failClose) throw new Error('Close failed'); };
  await host.close();
  assert.equal(host.retainedSessions, 1); assert.equal(host.holdsClaim, true);
  await host.refresh();
  assert.equal(loader.calls.length, 1); assert.equal(host.getSnapshot().event.kind, 'failed');
  assert.equal(host.holdsClaim, true);
  failClose = false;
  const retry = host.refresh(), retryLoad = await loader.entered(2);
  assert.equal(host.retainedSessions, 0); assert.equal(first.sessions[0].disconnects, 3);
  retryLoad.resolve(next.create); await retry;
  assert.equal(next.sessions[0].connects, 1); await host.close();
});
