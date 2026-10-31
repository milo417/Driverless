import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {Device, checksum, descriptor, view} from './helpers/roccat-native-device.mjs';

const vite = await createServer({root: fileURLToPath(new URL('..', import.meta.url)), configFile: false,
  appType: 'custom', optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false, ws: false}});
after(() => vite.close());
const {createRoccatSession, matchRoccatAdapter} = await vite.ssrLoadModule('/lib/protocols/roccat-session.ts');
const {roccatFeature, roccatProfile, roccatFirmware, roccatStatus} = await vite.ssrLoadModule('/lib/protocols/roccat-codec.ts');
const session = device => createRoccatSession(device, {confirmRead: true, timeoutMs: 80, pollIntervalMs: 0, busyDelayMs: 0});
const consent = {confirm: true};
const features = [[4,2],[5,3],[6,40],[7,70],[8,1025],[9,5],[10,29],[12,3],[13,1025],[14,2],[15,5],[16,15],[17,2],[18,7],[26,1025],[27,1025],[28,2]];

// Pin the test double to retained original descriptor evidence, not implementation constants.
test('the independent fixture matches the full original firmware Feature root and capacities', async () => {
  const evidence = JSON.parse(await readFile(new URL('../research/artifacts/roccat-kone-emp-native-controls-20261021.json', import.meta.url), 'utf8'));
  assert.equal(evidence.sha256, '530a001ba2d3a78626473b5b06da4dd0cacd3db07ecfa1188d0e090871791a9e');
  const original = evidence.reportDescriptors[0].roots[4], fixture = descriptor();
  assert.deepEqual([fixture.usagePage, fixture.usage], [original.usagePage, original.usage]);
  assert.deepEqual(fixture.featureReports.map(report => [report.reportId, report.items.reduce((sum, item) => sum + item.reportSize * item.reportCount, 0)]), features.map(([id, size]) => [id, size * 8]));
  assert.deepEqual(original.feature, Object.fromEntries(features.map(([id, size]) => [String(id), size * 8])));
  assert.deepEqual(fixture.children, []); assert.deepEqual(fixture.inputReports, []); assert.deepEqual(fixture.outputReports, []);
});

for (const [id] of features) test(`original Feature ${id} is required with exactly its aggregate bit capacity`, () => {
  for (const fault of ['missing', 'short', 'long', 'duplicate']) {
    const device = new Device(), reports = device.collections[0].featureReports, index = reports.findIndex(report => report.reportId === id);
    if (fault === 'missing') reports.splice(index, 1);
    if (fault === 'short') reports[index].items[0].reportCount--;
    if (fault === 'long') reports[index].items[0].reportCount++;
    if (fault === 'duplicate') reports.push(structuredClone(reports[index]));
    assert.equal(matchRoccatAdapter(device), null, `${id}/${fault}`); assert.throws(() => session(device)); assert.equal(device.opens, 0);
  }
});

test('source Feature root survives filtered siblings and synthesized item segmentation', () => {
  const device = new Device(), root = device.collections[0];
  // All raw protected siblings may have been removed by Chromium.
  assert.ok(matchRoccatAdapter(device));
  for (const report of root.featureReports) {
    const bits = report.items[0].reportCount * 8;
    report.items = bits > 32 ? [{reportSize: 8, reportCount: 1}, {reportSize: 1, reportCount: bits - 8}] : [{reportSize: 1, reportCount: bits}];
  }
  assert.ok(matchRoccatAdapter(device));
  device.collections.unshift({usagePage: 1, usage: 2, children: [{usagePage: 1, usage: 1, children: [], featureReports: [], inputReports: [{reportId: 1, items: [{reportSize: 8, reportCount: 7}]}], outputReports: []}], featureReports: [], inputReports: [], outputReports: []});
  device.collections.push({usagePage: 1, usage: 6, children: [], featureReports: [], inputReports: [], outputReports: [{reportId: 0, items: [{reportSize: 8, reportCount: 1}]}]});
  assert.ok(matchRoccatAdapter(device), 'Protected siblings do not own the Feature reports');
});

test('guessed vendor roots, nested Feature roots, extra channels and malformed trees fail closed', () => {
  const empty = () => ({usagePage: 0xff00, usage: 1, children: [], featureReports: [], inputReports: [], outputReports: []});
  for (const mutate of [
    d => d.collections[0].usagePage = 0xff00, d => d.collections[0].usage = 1,
    d => d.collections = [{...empty(), children: d.collections}],
    d => d.collections = [{...empty(), usagePage: 1, usage: 6, children: d.collections}],
    d => d.collections.push({...empty(), featureReports: [structuredClone(d.collections[0].featureReports[1])]}),
    d => d.collections.push({...empty(), featureReports: [{reportId: 99, items: [{reportSize: 8, reportCount: 1}]}]}),
    d => d.collections[0].featureReports.push({reportId: 99, items: [{reportSize: 8, reportCount: 1}]}),
    d => d.collections[0].children.push(empty()),
    d => d.collections[0].inputReports.push({reportId: 6, items: [{reportSize: 8, reportCount: 40}]}),
    d => d.collections[0].outputReports.push({reportId: 6, items: [{reportSize: 8, reportCount: 40}]}),
    d => d.collections[0].featureReports[0].items[0].reportSize = 0,
    d => d.collections[0].featureReports[0].items[0].reportCount = NaN,
    d => d.collections[0].featureReports[0].items[0].reportCount = 1.5,
    d => d.collections[0].featureReports[0].items[0].reportSize = Infinity,
    d => d.collections[0].inputReports = null,
    d => d.collections[0].children = [d.collections[0]],
  ]) {
    const device = new Device(); mutate(device); assert.equal(matchRoccatAdapter(device), null); assert.throws(() => session(device)); assert.equal(device.opens, 0);
  }
});

test('only original native Feature5 length4 and Feature9 length6 are accepted, including offset payload views', () => {
  for (const prefixed of [true, false]) for (const opaque of [0, 255]) {
    const profile = Uint8Array.of(5, 4, 2, opaque), identity = Uint8Array.of(9, 6, 117, opaque, 6, 1);
    assert.equal(roccatProfile(roccatFeature(view(prefixed ? profile : profile.slice(1)), 5, 3)), 2);
    assert.equal(roccatFirmware(roccatFeature(view(prefixed ? identity : identity.slice(1)), 9, 5)), '1.17');
  }
  for (const profile of [[5,3,2], [5,3,2,0], [5,4,5,0], [5,4,2,0,0]]) assert.throws(() => roccatProfile(Uint8Array.from(profile)));
  assert.throws(() => roccatStatus(Uint8Array.of(4, 1, 9)));
});

for (const field of [0, 1, 2, 4, 5, 'short', 'long']) test(`unsupported firmware identity ${field} fails before any selector or setting SET`, async () => {
  const device = new Device();
  if (field === 'short') device.firmware = device.firmware.slice(0, 4);
  else if (field === 'long') device.firmware = Uint8Array.from([...device.firmware, 0]);
  else device.firmware[field] ^= 1;
  const current = session(device); let states = 0; current.addEventListener('statechange', () => states++);
  try {
    await assert.rejects(current.connect()); assert.equal(states, 0); assert.equal(device.writes.length, 0);
    assert.deepEqual(device.io, [{operation: 'receive', id: 9}]);
  } finally {await current.disconnect();}
});

test('the historical three-byte Feature5 fixture is rejected without settings writes', async () => {
  const device = new Device(); device.onRead = (id, raw) => id === 5 ? Uint8Array.of(5, 3, device.activeProfile) : raw;
  const current = session(device);
  try {await assert.rejects(current.connect()); assert.equal(device.writes.length, 0); assert.equal(device.io.filter(row => row.operation === 'send').length, 0);}
  finally {await current.disconnect();}
});

for (const boundary of ['within-read', 'between-repeats']) test(`opaque profile data changes ${boundary} prevent a mixed publication`, async () => {
  const device = new Device(); device.onRead = (id, raw) => {
    if (id === 5 && device.profileReads === (boundary === 'within-read' ? 1 : 2)) device.profileOpaque ^= 1;
    return raw;
  };
  const current = session(device); let states = 0; current.addEventListener('statechange', () => states++);
  try {await assert.rejects(current.connect(), /changed/); assert.equal(states, 0); assert.equal(device.writes.length, 0);}
  finally {await current.disconnect();}
});

test('a stable opaque profile change blocks the old intent, then explicit read can establish a fresh baseline', async () => {
  const device = new Device(), current = session(device);
  try {
    await current.connect(); device.profileOpaque = 0xff;
    await assert.rejects(current.setPollingRate(500, consent), /changed/); assert.equal(device.writes.length, 0);
    const before = device.io.length; await assert.rejects(current.setPollingRate(500, consent), /Refresh/); assert.equal(device.io.length, before);
    await current.read(); await current.setPollingRate(500, consent); assert.equal(device.writes.length, 1); assert.equal(device.profileOpaque, 0xff);
  } finally {await current.disconnect();}
});

for (const phase of ['read', 'before-write', 'after-write']) test(`the complete firmware identity remains pinned across ${phase}`, async () => {
  const device = new Device(), current = session(device); let states = 0;
  try {
    await current.connect(); current.addEventListener('statechange', () => states++);
    if (phase === 'after-write') device.onSend = id => {if (id === 6) device.firmware[3] ^= 1;};
    else device.firmware[3] ^= 1;
    await assert.rejects(phase === 'read' ? current.read() : current.setPollingRate(500, consent), /identity changed/);
    assert.equal(states, 0); assert.equal(device.writes.length, phase === 'after-write' ? 1 : 0);
    const traffic = device.io.length; await assert.rejects(current.setPollingRate(125, consent)); assert.equal(device.io.length, traffic);
  } finally {await current.disconnect();}
});

test('an opaque profile change after the sole SET never publishes success or retries the write', async () => {
  const device = new Device(), current = session(device); let states = 0;
  try {
    await current.connect(); current.addEventListener('statechange', () => states++);
    device.onSend = id => {if (id === 6) device.profileOpaque ^= 1;};
    await assert.rejects(current.setPollingRate(500, consent), /confirm/); assert.equal(states, 0); assert.equal(device.writes.length, 1);
    await assert.rejects(current.setPollingRate(125, consent)); assert.equal(device.writes.length, 1);
  } finally {await current.disconnect();}
});

for (const phase of ['connect', 'before-write', 'after-write']) test(`unknown polling bit4 at ${phase} is rejected without another settings SET`, async () => {
  const device = new Device(), current = session(device);
  const change = () => {device.reports[2][18] |= 0x10; checksum(device.reports[2]);};
  try {
    if (phase === 'connect') change();
    else {await current.connect(); if (phase === 'after-write') device.onSend = id => {if (id === 6) change();}; else change();}
    await assert.rejects(phase === 'connect' ? current.connect() : current.setPollingRate(500, consent), /polling/);
    assert.equal(device.writes.length, phase === 'after-write' ? 1 : 0);
    assert.equal(device.reports[2][18] & 0x10, 0x10, 'Never clear an uninterpreted original flag');
  } finally {await current.disconnect();}
});

for (const operation of ['connect', 'read', 'write', 'no-op']) test(`cancelling after the final identity read cannot return or publish ${operation} success`, async () => {
  const device = new Device(), current = session(device), events = [];
  try {
    if (operation !== 'connect') await current.connect();
    current.addEventListener('disconnect', () => events.push('disconnect'));
    current.addEventListener('statechange', () => events.push('statechange'));
    const finalIdentityRead = operation === 'connect' ? 4 : operation === 'write' ? 12 : 8;
    device.onRead = (id, raw) => {
      if (id === 9 && device.identityReads === finalIdentityRead) {
        // Native completion has resolved through the transport's final check,
        // while the async snapshot caller has not yet published its result.
        let cancel = () => {events.push('cancel requested'); current.cancel();};
        for (let depth = 0; depth < 4; depth++) {const next = cancel; cancel = () => queueMicrotask(next);}
        queueMicrotask(cancel);
      }
      return raw;
    };
    const action = operation === 'connect' ? current.connect() : operation === 'read' ? current.read()
      : current.setPollingRate(operation === 'write' ? 500 : 1000, consent);
    await assert.rejects(action, /cancelled/);
    assert.deepEqual(events, ['cancel requested', 'disconnect']);
    assert.equal(device.writes.length, operation === 'write' ? 1 : 0);
    const traffic = device.io.length; await assert.rejects(current.setPollingRate(125, consent)); assert.equal(device.io.length, traffic);
  } finally {await current.disconnect();}
});
