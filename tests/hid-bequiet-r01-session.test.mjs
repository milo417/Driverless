import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { BeQuietR01ExperimentalSession } from '../lib/protocols/bequiet-r01-experimental-session.ts';
import { fromHex, referenceFrame as frame, scriptedExchange } from './helpers/bequiet-r01-reference.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/bequiet-r01-vectors.json', import.meta.url), 'utf8'));
const p = fixture.payloads;
const f = fixture.frames;
const create = (transport, options = {}) => new BeQuietR01ExperimentalSession(transport, { protocolSessionId: 7, ...options });
const dpiSteps = () => [
  { request: f.getDpi2, reply: f.dpiBefore2 },
  { request: f.setDpi3, reply: f.dpiAck3 },
  { request: f.getDpi4, reply: f.dpiAfter4 },
];
const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};

test('DPI write uses literal GET, SET and separate GET vectors', async () => {
  const transport = scriptedExchange(dpiSteps());
  const session = create(transport);
  const result = await session.setDpi({ stage: { index: 1, value: 1600 } });
  transport.complete();
  assert.equal(result.before.stages[1].value, 800);
  assert.equal(result.after.stages[1].value, 1600);
  assert.equal(result.verification, 'separate-get');
  assert.equal(result.persistenceVerified, false);
  assert.equal(session.state, 'active');
});

test('settings writes preserve the opaque click field and reserved flags', async () => {
  const transport = scriptedExchange([
    { request: f.getSettings2, reply: f.settingsBefore2 },
    { request: f.setSettings3, reply: f.settingsAck3 },
    { request: f.getSettings4, reply: f.settingsAfter4 },
  ]);
  const result = await create(transport).setSettings({ rippleControl: true });
  transport.complete();
  assert.equal(result.after.unknownFlags, 0xa0); assert.equal(result.after.clickSpeed, 9);
  assert.equal(result.after.rippleControl, true);
});

test('polling write checks power management and independently reads Hz back', async () => {
  const transport = scriptedExchange([
    { request: f.getPolling2, reply: f.pollingBefore2 },
    { request: f.getSettings3, reply: f.settingsBefore3 },
    { request: f.setPolling4, reply: f.pollingAck4 },
    { request: f.getPolling5, reply: f.pollingAfter5 },
  ]);
  const result = await create(transport).setPollingRate(8000);
  transport.complete(); assert.equal(result.after.hz, 8000); assert.equal(result.persistenceVerified, false);
});

test('ordinary state reads three groups and does not claim full profile GET', async () => {
  const transport = scriptedExchange([
    { request: f.getSettings2, reply: f.settingsBefore2 },
    { request: frame({ feature: 8, command: 3, requestId: 3 }), reply: frame({ feature: 8, command: 3, requestId: 3, payload: p.dpiDefault }) },
    { request: frame({ feature: 6, command: 1, requestId: 4 }), reply: frame({ feature: 6, command: 1, requestId: 4, payload: p.polling1000 }) },
  ]);
  const result = await create(transport).readOrdinaryState();
  transport.complete(); assert.equal(result.settings.sensitivity, 10); assert.equal(result.dpi.stages.length, 5); assert.equal(result.polling.hz, 1000);
  assert.equal(result.bindings, undefined);
});

test('DPI no-op performs only a fresh GET', async () => {
  const transport = scriptedExchange([{ request: f.getDpi2, reply: f.dpiBefore2 }]);
  const result = await create(transport).setDpi({ stage: { index: 1, value: 800 } });
  transport.complete(); assert.equal(result.changed, false); assert.equal(result.verification, 'read-only-noop');
});

test('polling and settings no-ops do not send SET', async () => {
  const polling = scriptedExchange([{ request: f.getPolling2, reply: f.pollingBefore2 }]);
  assert.equal((await create(polling).setPollingRate(1000)).changed, false); polling.complete();
  const settings = scriptedExchange([{ request: f.getSettings2, reply: f.settingsBefore2 }]);
  assert.equal((await create(settings).setSettings({ motionSync: true })).changed, false); settings.complete();
});

test('unknown DPI extensions and stage counts are read-only', async () => {
  for (const payload of [`${p.dpiDefault}01`, '01900103', '00']) {
    const transport = scriptedExchange([{ request: f.getDpi2, reply: frame({ feature: 8, command: 3, payload }) }]);
    await assert.rejects(create(transport).setDpi({ stage: { index: 0, value: 800 } }), { code: 'unsupported-layout' });
    transport.complete();
  }
});

test('unknown settings extensions and enums do not trigger writes', async () => {
  for (const payload of [`${p.settings}00`, '0aa50309023c002c01', '0aa501090d3c002c01']) {
    const transport = scriptedExchange([{ request: f.getSettings2, reply: frame({ feature: 8, command: 1, payload }) }]);
    await assert.rejects(create(transport).setSettings({ rippleControl: true }), { code: 'unsupported-layout' });
    transport.complete();
  }
});

test('high polling is refused while power management is enabled', async () => {
  const transport = scriptedExchange([
    { request: f.getPolling2, reply: f.pollingBefore2 },
    { request: f.getSettings3, reply: frame({ feature: 8, command: 1, requestId: 3, payload: p.settingsPower }) },
  ]);
  await assert.rejects(create(transport).setPollingRate(8000), { code: 'state' }); transport.complete();
});

test('enabling power management does not silently lower a high polling rate', async () => {
  const transport = scriptedExchange([
    { request: f.getSettings2, reply: f.settingsBefore2 },
    { request: frame({ feature: 6, command: 1, requestId: 3 }), reply: frame({ feature: 6, command: 1, requestId: 3, payload: p.polling8000 }) },
  ]);
  await assert.rejects(create(transport).setSettings({ powerManagement: true }), { code: 'state' }); transport.complete();
});

test('experimental entry points exclude unevidenced fields and invalid rates', async () => {
  const transport = scriptedExchange([]); const session = create(transport);
  await assert.rejects(session.setSettings({ sensitivity: 10 }), { code: 'scope' });
  await assert.rejects(session.setSettings({ clickSpeed: 9 }), { code: 'scope' });
  assert.throws(() => session.setPollingRate(16000), { code: 'enum' });
  assert.throws(() => session.setDpi(null), { code: 'patch' });
  transport.complete();
});

test('unknown polling response values and extension bytes are read-only', async () => {
  for (const payload of ['3412', 'e80301']) {
    const transport = scriptedExchange([{ request: f.getPolling2, reply: frame({ feature: 6, command: 1, payload }) }]);
    await assert.rejects(create(transport).setPollingRate(8000), { code: 'unsupported-layout' }); transport.complete();
  }
});

test('write ACK alone cannot pass independent readback verification', async () => {
  const steps = dpiSteps(); steps[2].reply = frame({ feature: 8, command: 3, requestId: 4, payload: p.dpiDefault });
  const transport = scriptedExchange(steps); const session = create(transport);
  await assert.rejects(session.setDpi({ stage: { index: 1, value: 1600 } }), error => error.code === 'readback' && error.mayHaveChanged);
  transport.complete(); assert.equal(session.state, 'faulted');
  await assert.rejects(session.readOrdinaryState(), { code: 'inactive' }); transport.complete();
});

test('non-success SET status records uncertainty and sends no retry or readback', async () => {
  const transport = scriptedExchange([
    { request: f.getDpi2, reply: f.dpiBefore2 },
    { request: f.setDpi3, reply: frame({ feature: 8, command: 4, requestId: 3, status: 7 }) },
  ]);
  const session = create(transport);
  await assert.rejects(session.setDpi({ stage: { index: 1, value: 1600 } }), error => error.code === 'status' && error.cause.status === 7 && error.mayHaveChanged);
  transport.complete(); assert.equal(session.state, 'faulted');
});

test('response correlation failures poison the exchange before any write', async () => {
  const transport = scriptedExchange([{ request: f.getDpi2, reply: frame({ feature: 8, command: 3, requestId: 99, payload: p.dpiDefault }) }]);
  const session = create(transport);
  await assert.rejects(session.setDpi({ stage: { index: 1, value: 1600 } }), error => error.code === 'correlation' && !error.mayHaveChanged);
  await assert.rejects(session.setDpi({ activeIndex: 0 }), { code: 'inactive' });
  transport.complete();
});

test('notifications cannot satisfy an outstanding request', async () => {
  const transport = scriptedExchange([{ request: f.getDpi2, reply: frame({ feature: 8, command: 2, requestId: 0, payload: `01${p.dpiDefault}` }) }]);
  await assert.rejects(create(transport).setDpi({ activeIndex: 0 }), { code: 'correlation' }); transport.complete();
});

test('transport rejection is latched and not replayed', async () => {
  const transport = scriptedExchange([{ request: f.getDpi2, error: new Error('Device disconnected') }]);
  const session = create(transport);
  await assert.rejects(session.setDpi({ activeIndex: 0 }), error => error.code === 'transport' && !error.mayHaveChanged);
  await assert.rejects(session.setDpi({ activeIndex: 0 }), { code: 'inactive' }); transport.complete();
});

test('timeout aborts an uncooperative exchange and ignores its late result', async () => {
  const late = deferred();
  const transport = scriptedExchange([{ request: f.getDpi2, run: () => late.promise }]);
  const session = create(transport, { timeoutMs: 10 });
  await assert.rejects(session.setDpi({ activeIndex: 0 }), error => error.code === 'timeout' && !error.mayHaveChanged);
  assert.equal(transport.calls[0].signal.aborted, true);
  late.resolve(fromHex(f.dpiBefore2)); await nextTurn();
  assert.equal(session.state, 'faulted'); transport.complete();
});

test('disconnect before a queued operation prevents all I/O', async () => {
  const transport = scriptedExchange([]); const session = create(transport);
  const pending = session.setDpi({ activeIndex: 0 }); session.disconnect();
  await assert.rejects(pending, { code: 'inactive' }); assert.equal(session.state, 'closed'); transport.complete();
});

test('disconnect during GET rejects in-flight and queued operations', async () => {
  const started = deferred();
  const transport = scriptedExchange([{ request: f.getDpi2, run: () => { started.resolve(); return new Promise(() => {}); } }]);
  const session = create(transport);
  const first = session.setDpi({ activeIndex: 0 }); const second = session.setDpi({ activeIndex: 2 });
  const results = Promise.allSettled([first, second]); await started.promise; session.disconnect();
  const settled = await results;
  assert.equal(settled[0].status, 'rejected'); assert.equal(settled[0].reason.code, 'disconnected');
  assert.equal(settled[0].reason.mayHaveChanged, false); assert.equal(settled[1].reason.code, 'inactive');
  transport.complete();
});

test('disconnect during SET reports an uncertain outcome and never reads back', async () => {
  const started = deferred();
  const transport = scriptedExchange([
    { request: f.getDpi2, reply: f.dpiBefore2 },
    { request: f.setDpi3, run: () => { started.resolve(); return new Promise(() => {}); } },
  ]);
  const session = create(transport);
  const pending = session.setDpi({ stage: { index: 1, value: 1600 } }); await started.promise; session.disconnect();
  await assert.rejects(pending, error => error.code === 'disconnected' && error.mayHaveChanged);
  assert.equal(session.state, 'closed'); transport.complete();
});

test('SET transport errors and readback transport errors retain write uncertainty', async () => {
  for (const failureIndex of [1, 2]) {
    const steps = dpiSteps().slice(0, failureIndex + 1);
    steps[failureIndex] = { request: steps[failureIndex].request, error: new Error('USB gone') };
    const transport = scriptedExchange(steps);
    await assert.rejects(create(transport).setDpi({ stage: { index: 1, value: 1600 } }), error => error.code === 'transport' && error.mayHaveChanged);
    transport.complete();
  }
});

test('queued transactions are atomic and capture caller patch values', async () => {
  const started = deferred(); const release = deferred();
  const secondPayload = '05580201400603b00401d00701307501';
  const steps = dpiSteps();
  steps[0] = { request: f.getDpi2, run: () => { started.resolve(); return release.promise; } };
  steps.push(
    { request: frame({ feature: 8, command: 3, requestId: 5 }), reply: frame({ feature: 8, command: 3, requestId: 5, payload: p.dpi1600 }) },
    { request: frame({ feature: 8, command: 4, requestId: 6, payload: secondPayload }), reply: frame({ feature: 8, command: 4, requestId: 6 }) },
    { request: frame({ feature: 8, command: 3, requestId: 7 }), reply: frame({ feature: 8, command: 3, requestId: 7, payload: secondPayload }) },
  );
  const transport = scriptedExchange(steps); const session = create(transport);
  const first = session.setDpi({ stage: { index: 1, value: 1600 } });
  const patch = { stage: { index: 0, value: 600 } }; const second = session.setDpi(patch); patch.stage.value = 800;
  await started.promise; assert.equal(transport.calls.length, 1); release.resolve(fromHex(f.dpiBefore2));
  const results = await Promise.all([first, second]);
  assert.equal(results[1].after.stages[0].value, 600); transport.complete();
});

test('request IDs increment and wrap without using notification id zero', async () => {
  const ids = [];
  const session = create({ async exchange(reportId, request) {
    assert.equal(reportId, 0); ids.push(request[4]);
    const payload = request[5] === 6 ? p.polling1000 : request[6] === 1 ? p.settings : p.dpiDefault;
    return frame({ sessionId: request[2], requestId: request[4], feature: request[5], command: request[6], payload });
  } });
  for (let i = 0; i < 86; i++) await session.readOrdinaryState();
  assert.equal(ids[0], 2); assert.equal(ids[253], 255); assert.equal(ids[254], 1); assert.equal(ids[255], 2);
  assert.ok(ids.every(id => id !== 0));
});

test('protocol session and timeout arguments are explicit and bounded', () => {
  for (const protocolSessionId of [0, -1, 256, 1.5, NaN]) {
    assert.throws(() => new BeQuietR01ExperimentalSession({ exchange() {} }, { protocolSessionId }), { code: 'range' });
  }
  assert.throws(() => create({ exchange() {} }, { timeoutMs: 0 }), { code: 'range' });
  assert.throws(() => create({}), TypeError);
});
