import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { Rival5Device } from './helpers/steelseries-rival5-device.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, envDir: false, appType: 'custom', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, hmr: false, ws: false, watch: null } });
after(() => vite.close());
const { currentDpi, applyCurrentDpi } = await vite.ssrLoadModule('/lib/device-app/current-dpi.ts');
const { createDpiOperationRegistry, DpiOperationConflict } = await vite.ssrLoadModule('/lib/protocols/dpi-operations.ts');
const { createSteelSeriesRival5Session } = await vite.ssrLoadModule('/lib/protocols/steelseries-rival5-session.ts');
const { DeviceSessionHost } = await vite.ssrLoadModule('/lib/device-app/session-host.ts');
const connected = () => true;

async function withMouse(action) {
  const device = new Rival5Device();
  device.poll = 63;
  const session = createSteelSeriesRival5Session(device, { confirmRead: true, timeoutMs: 150 });
  try { await action(device, session, await session.connect()); }
  finally { await session.disconnect(); }
}

for (const verified of [true, false]) {
  test(`Rival 5 ${verified ? 'verified' : 'legacy'} Apply preserves every field except current DPI and reads back after SAVE`, () => withMouse(async (device, session, state) => {
    const driver = verified ? session : { read: () => session.read(), setDpi: (...args) => session.setDpi(...args) };
    const expected = device.snapshot();
    expected.codes[expected.active] = 0x0d; // Native 1200 DPI.
    assert.equal(state.pollingRate, undefined);
    assert.equal(currentDpi(state).x, 800);
    const offset = device.sent.length;
    const updated = await applyCurrentDpi(state, driver, 1200, connected);
    const stableRead = Array(2).fill([0x90, 0xad, 0xac, 0xac, 0xac, 0xac, 0xac, 0xae, 0xab, 0xaa, 0x90]).flat();
    const transaction = [...stableRead, 0x2d, ...stableRead, 0x11, ...stableRead];
    assert.deepEqual(device.sent.slice(offset).map(bytes => bytes[0]), verified ? transaction : [...stableRead, ...transaction, ...stableRead]);
    assert.deepEqual(device.snapshot(), expected);
    assert.deepEqual(device.persisted, expected);
    const expectedState = structuredClone(state);
    expectedState.dpi.current = expectedState.telemetry.dpiX = expectedState.telemetry.dpiY = 1200;
    expectedState.telemetry.dpiStages[expected.active] = { x: 1200, y: 1200 };
    assert.deepEqual(updated, expectedState);
    assert.deepEqual(await session.read(), updated);
  }));
}

test('the host records a physical stage change as a conflict and accepts an edit after a fresh read', async () => {
  const device = new Rival5Device();
  const host = new DeviceSessionHost(device, d => createSteelSeriesRival5Session(d, { confirmRead: true }));
  const apply = () => {
    const { state } = host.getSnapshot();
    return host.write({ kind: 'dpi', value: 1200 }, session =>
      applyCurrentDpi(state, session, 1200, () => host.activeSession === session && host.writing));
  };
  try {
    await host.connect();
    const { sessionId } = host.getSnapshot();
    device.active = 0;
    assert.equal((await apply()).record.outcome.kind, 'conflict');
    assert.equal(host.getSnapshot().phase.kind, 'needs-read');
    assert.deepEqual(device.writes(), []);
    await host.refresh();
    const result = await apply();
    assert.equal(result.record.outcome.kind, 'confirmed');
    assert.equal(result.record.sessionId, sessionId);
    assert.equal(host.getSnapshot().state, result.state);
    assert.equal(result.state.activeDpiStage.current, 1);
    assert.deepEqual(device.codes, [0x0d, 9, 18, 0xff, 1]);
  } finally { await host.close(); }
});

test('a superseded Rival 5 reading cannot authorize a write even with identical values', () => withMouse(async (device, session, state) => {
  const latest = await session.read();
  assert.deepEqual(latest, state);
  const offset = device.sent.length;
  await assert.rejects(applyCurrentDpi(state, session, 1200, connected), DpiOperationConflict);
  assert.equal(device.sent.length, offset);
}));

test('a reading from another Rival 5 cannot authorize traffic on this session', () => withMouse(async (first, firstSession, foreignState) => {
  await withMouse(async (device, session, state) => {
    assert.deepEqual(state, foreignState);
    const offset = device.sent.length;
    await assert.rejects(applyCurrentDpi(foreignState, session, 1200, connected), DpiOperationConflict);
    assert.equal(device.sent.length, offset);
    assert.deepEqual(first.writes(), []);
  });
}));

test('an edited display object cannot retarget the current DPI', () => withMouse(async (device, session, state) => {
  state.activeDpiStage.current = state.telemetry.activeStage = 1;
  await assert.rejects(applyCurrentDpi(state, session, 1200, connected), DpiOperationConflict);
  assert.deepEqual(device.writes(), []);
}));

for (const [phase, command, expectedWrites] of [
  ['preflight', 0xaa, []],
  ['live readback', 0x2d, [0x2d]],
  ['post-save readback', 0x11, [0x2d, 0x11]],
]) {
  test(`host ownership lost during Rival 5 ${phase} prevents confirmation`, () => withMouse(async (device, session, state) => {
    let owned = true;
    device.onReply = (_reply, request) => { if (request[0] === command) owned = false; };
    await assert.rejects(applyCurrentDpi(state, session, 1200, () => owned),
      error => phase === 'preflight' ? error instanceof DpiOperationConflict : error instanceof Error && !(error instanceof DpiOperationConflict));
    assert.deepEqual(device.writes().map(bytes => bytes[0]), expectedWrites);
  }));
}

test('a changed unrelated button byte after SAVE rejects the whole Rival 5 transaction', () => withMouse(async (device, session, state) => {
  device.onReply = (_reply, request) => { if (request[0] === 0x11) device.buttons[54] ^= 1; };
  await assert.rejects(applyCurrentDpi(state, session, 1200, connected), /post-save readback mismatch/i);
  assert.deepEqual(device.writes().map(bytes => bytes[0]), [0x2d, 0x11]);
}));

test('acknowledgement without changed readback cannot confirm an edit', () => withMouse(async (device, session, state) => {
  device.ignoreSettings.add(0x2d);
  await assert.rejects(applyCurrentDpi(state, session, 1200, connected), /readback/i);
  assert.deepEqual(device.writes().map(bytes => bytes[0]), [0x2d]);
}));

test('stored slots alone cannot identify the current DPI or authorize a write', () => {
  const stages = { dpiStageControls: { min: 100, max: 18000, step: 100, stages: [{ stage: 1, value: 400 }] }, telemetry: { dpiStages: [{ x: 400, y: 400 }] } };
  assert.equal(currentDpi(stages).x, undefined);
  assert.equal(currentDpi(stages).domain, undefined);
  assert.equal(currentDpi({ ...stages, telemetry: { dpiX: 800, dpiY: 900 } }).x, 800);
});

test('native requests target the observed active slot and refuse a change of active slot', async () => {
  const target = { kind: 'stored-bank', sessionId: 's', deviceId: 'test', linkId: 'usb', profileId: '1', bankId: 'dpi' };
  const observed = { target, enabledSlots: [{ id: '1', stage: 1, x: 400, y: 400 }, { id: '2', stage: 2, x: 800, y: 900 }], activeSlotId: '2' };
  const calls = [];
  const state = () => ({ adapterId: 'test', model: 'Fixture', writeMode: 'experimental-device', dpiControl: port.describe() });
  const port = createDpiOperationRegistry({
    snapshot: () => ({ observed, revision: { config: 'stable', capability: 'stable' }, rules: observed.enabledSlots.map(slot => ({ slotId: slot.id, axes: 'x-only', domain: { kind: 'values', values: [400, 800, 1200] } })) }),
    write: async (request, revalidate) => {
      const offer = revalidate();
      const slot = observed.enabledSlots.find(slot => slot.id === offer.rule.slotId);
      calls.push(slot.id);
      slot.x = request.args.x;
      return { kind: 'confirmed', state: state(), mutation: 'issued' };
    },
  });
  const session = { dpiOperations: port, setVerifiedCurrentDpi: () => assert.fail('native operation must take priority') };
  const initial = state();
  observed.activeSlotId = undefined;
  assert.deepEqual(currentDpi({ ...state(), dpi: { current: 400 } }), {});
  observed.activeSlotId = '1';
  await assert.rejects(applyCurrentDpi(initial, session, 1200, connected), DpiOperationConflict);
  assert.deepEqual(calls, []);
  observed.activeSlotId = '2';
  const result = currentDpi(await applyCurrentDpi(initial, session, 1200, connected));
  assert.equal(result.x, 1200);
  assert.equal(result.y, 900);
  assert.deepEqual(calls, ['2']);
});

for (const fault of ['unchanged', 'wrong-profile', 'changed-y', 'missing-y']) {
  test(`legacy setter success is insufficient when an independent read shows ${fault}`, async () => {
    const initial = { adapterId: 'test', model: 'Fixture', writeMode: 'experimental-device', settingsTarget: 'profile:1',
      dpi: { current: 800, min: 100, max: 4000, step: 100, axes: 'x' }, telemetry: { dpiX: 800, dpiY: 900 } };
    const optimistic = { ...initial, dpi: { ...initial.dpi, current: 1000 }, telemetry: { dpiX: 1000, dpiY: 900 } };
    const actual = structuredClone(fault === 'unchanged' ? initial : optimistic);
    if (fault === 'wrong-profile') actual.settingsTarget = 'profile:2';
    if (fault === 'changed-y') actual.telemetry.dpiY = 1000;
    if (fault === 'missing-y') delete actual.telemetry.dpiY;
    let writes = 0, reads = 0;
    const session = { read: async () => ++reads === 1 ? initial : actual, setDpi: async () => { writes++; return optimistic; } };
    await assert.rejects(applyCurrentDpi(initial, session, 1000, connected), /did not confirm/);
    assert.deepEqual([writes, reads], [1, 2]);
  });
}
