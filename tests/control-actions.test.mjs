import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom', configFile: false, root, resolve: { alias: { '@': root } }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());

const {
  canApplyHardwareValue,
  canDispatchHardwareWrite,
  getHardwareCurrentValue,
  getHardwareDpiAxes,
  hasHardwareValueChange,
  performHardwareWrite,
  sessionSupportsHardwareWrite,
} = await vite.ssrLoadModule('/lib/protocols/control-actions.ts');

const state = {
  adapterId: 'test-mouse', model: 'Test mouse', protocolVersion: 'test', hardwareVerified: true,
  writeMode: 'experimental-device',
  dpi: { current: 1600, min: 100, max: 26000, step: 100, editableStages: [1, 2, 3] },
  pollingRate: { current: 1000, options: [125, 500, 1000] },
  liftOffDistance: { current: 1, options: [0.7, 1, 2] },
  debounce: { current: 5, min: 0, max: 30, step: 1 },
  activeDpiStage: { current: 3, options: [1, 2, 3] },
  motionSync: { current: false }, angleSnapping: { current: false },
  angleTuning: { current: 0, min: -30, max: 30, step: 1 },
  sleepTimeout: { current: 5, min: 1, max: 30, step: 1 },
  buttonMappings: { buttons: [
    { id: 1, current: 1, options: [1] },
    { id: 2, current: 3, options: [1, 2, 3, 4, 5] },
    { id: 3, current: 2, options: [1, 2, 3, 4, 5] },
    { id: 4, current: 5, options: [1, 2, 3, 4, 5] },
    { id: 5, current: 4, options: [1, 2, 3, 4, 5] },
  ] },
  telemetry: {
    dpiStages: [{ x: 400, y: 400 }, { x: 800, y: 800 }, { x: 1600, y: 1600 }],
    activeStage: 3,
  },
};

const cases = [
  ['dpi', 1700, undefined, 1600, 'setDpi', [1700, { confirm: true }]],
  ['pollingRate', 500, undefined, 1000, 'setPollingRate', [500, { confirm: true }]],
  ['liftOffDistance', 2, undefined, 1, 'setLiftOffDistance', [2, { confirm: true }]],
  ['debounce', 6, undefined, 5, 'setDebounce', [6, { confirm: true }]],
  ['activeDpiStage', 2, undefined, 3, 'setActiveDpiStage', [2, { confirm: true }]],
  ['dpiStage', 900, 2, 800, 'setDpiStage', [2, 900, { confirm: true }]],
  ['motionSync', 1, undefined, 0, 'setMotionSync', [true, { confirm: true }]],
  ['angleSnapping', 1, undefined, 0, 'setAngleSnapping', [true, { confirm: true }]],
  ['angleTuning', 1, undefined, 0, 'setAngleTuning', [1, { confirm: true }]],
  ['sleepTimeout', 6, undefined, 5, 'setSleepTimeout', [6, { confirm: true }]],
  ['buttonMapping', 3, 4, 5, 'setButtonMapping', [4, 3, { confirm: true }]],
];

function recordingSession(calls) {
  return Object.fromEntries([...new Set(cases.map(row => row[4]))].map(method => [method, async (...args) => {
    calls.push([method, args]);
    return state;
  }]));
}

test('the shared action table exposes current values and dispatches every write kind exactly once', async () => {
  const calls = [];
  const session = recordingSession(calls);
  for (const [kind, value, target, current, method, expectedArgs] of cases) {
    calls.length = 0;
    assert.equal(getHardwareCurrentValue(state, kind, target), current, `${kind} current value`);
    assert.equal(sessionSupportsHardwareWrite(session, kind), true, `${kind} session method`);
    assert.equal(canDispatchHardwareWrite(state, session, kind, value, target), true, `${kind} dispatch gate`);
    assert.equal(await performHardwareWrite(session, kind, value, target), state);
    assert.deepEqual(calls, [[method, expectedArgs]], `${kind} setter call`);
  }
  for (const [kind, method] of [['motionSync', 'setMotionSync'], ['angleSnapping', 'setAngleSnapping']]) {
    calls.length = 0;
    await performHardwareWrite(session, kind, 0);
    assert.deepEqual(calls, [[method, [false, { confirm: true }]]], `${kind} 0 is false`);
    for (const value of [-1, 2, 0.5, NaN, Infinity, true, false, '1']) {
      calls.length = 0;
      await assert.rejects(performHardwareWrite(session, kind, value));
      assert.equal(calls.length, 0, `${kind} ${String(value)} payload`);
    }
  }
  for (const [action, button] of [[5, undefined], [5, 6], [0, 4], [6, 4], [1.5, 4], [5, 0], [5, 1.5]]) {
    calls.length = 0;
    await assert.rejects(performHardwareWrite(session, 'buttonMapping', action, button));
    assert.equal(calls.length, 0, `buttonMapping ${action} on ${button}`);
  }
});

test('state bounds, current values and per-session methods independently gate writes', async () => {
  const calls = [];
  const session = recordingSession(calls);
  for (const [kind, value, target, current, method] of cases) {
    assert.equal(canDispatchHardwareWrite(state, session, kind, current, target), false, `${kind} unchanged`);
    const withoutMethod = { ...session, [method]: undefined };
    assert.equal(sessionSupportsHardwareWrite(withoutMethod, kind), false, `${kind} missing method`);
    assert.equal(canDispatchHardwareWrite(state, withoutMethod, kind, value, target), false, `${kind} capability gate`);
    await assert.rejects(performHardwareWrite(withoutMethod, kind, value, target));
  }
  assert.equal(calls.length, 0);

  for (const [kind, value, target] of [
    ['dpi', 26001], ['pollingRate', 750], ['liftOffDistance', 1.5], ['debounce', 31],
    ['activeDpiStage', 4], ['dpiStage', 1750, 2], ['motionSync', 2], ['angleSnapping', -1],
    ['angleTuning', 31], ['sleepTimeout', 0], ['buttonMapping', 6, 4],
  ]) {
    assert.equal(canApplyHardwareValue(state, kind, value, target), false, `${kind} invalid value`);
    assert.equal(canDispatchHardwareWrite(state, session, kind, value, target), false, `${kind} invalid dispatch`);
  }
  for (const kind of ['motionSync', 'angleSnapping']) {
    for (const value of [true, false, '1']) assert.equal(canApplyHardwareValue(state, kind, value), false, `${kind} ${String(value)} payload`);
    for (const capability of [undefined, {}, { current: 0 }, { current: null }]) {
      assert.equal(canApplyHardwareValue({ ...state, [kind]: capability }, kind, 1), false, `${kind} malformed capability`);
    }
  }
  for (const value of [-30, 0, 30]) assert.equal(canApplyHardwareValue(state, 'angleTuning', value), true);
  for (const value of [-31, 31, 0.5, NaN, Infinity]) assert.equal(canApplyHardwareValue(state, 'angleTuning', value), false);
  for (const value of [1, 5, 30]) assert.equal(canApplyHardwareValue(state, 'sleepTimeout', value), true);
  for (const value of [0, -1, 31, 5.5, 0xff00, 0xffff, NaN, Infinity]) assert.equal(canApplyHardwareValue(state, 'sleepTimeout', value), false);
  for (const kind of ['angleTuning', 'sleepTimeout']) {
    for (const range of [undefined, { current: 1, min: 0, max: 30, step: 0 }, { current: null, min: 0, max: 30, step: 1 }, { current: 5, min: 0, max: Infinity, step: 1 }]) {
      assert.equal(canApplyHardwareValue({ ...state, [kind]: range }, kind, 5), false, `${kind} malformed range`);
    }
  }
  const stepped = { ...state, angleTuning: { current: 0, min: -30, max: 30, step: 2 } };
  assert.equal(canApplyHardwareValue(stepped, 'angleTuning', -28), true);
  assert.equal(canApplyHardwareValue(stepped, 'angleTuning', -29), false);
  // A sleep sentinel (no sleepTimeout capability, sleep reported off) is not an editable value.
  assert.equal(canApplyHardwareValue({ ...state, sleepTimeout: undefined, telemetry: { ...state.telemetry, sleepTimeoutSeconds: null } }, 'sleepTimeout', 5), false);

  assert.equal(canDispatchHardwareWrite({ ...state, writeMode: 'read-only' }, session, 'dpi', 1700), false);
  assert.equal(canDispatchHardwareWrite({ ...state, dpi: undefined }, session, 'dpi', 1700), false);
  assert.equal(canDispatchHardwareWrite(state, session, 'dpiStage', 900, 4), false);
  assert.equal(getHardwareCurrentValue(state, 'dpiStage', 4), undefined);
  assert.equal(getHardwareCurrentValue(state, 'buttonMapping', 6), undefined);
});

test('unknown JavaScript keys cannot reach inherited object properties or a session method', async () => {
  const session = recordingSession([]);
  for (const kind of ['unknown', 'toString', '__proto__', 'constructor']) {
    assert.equal(getHardwareCurrentValue(state, kind), undefined);
    assert.equal(canApplyHardwareValue(state, kind, 1), false);
    assert.equal(sessionSupportsHardwareWrite(session, kind), false);
    assert.equal(canDispatchHardwareWrite(state, session, kind, 1), false);
    await assert.rejects(performHardwareWrite(session, kind, 1));
  }
});

test('linked X/Y DPI writes remain actionable when only Y differs', () => {
  const session = recordingSession([]);
  const linkedScalar = {
    ...state,
    dpi: { ...state.dpi, axes: 'xy' },
    telemetry: { ...state.telemetry, dpiX: 1600, dpiY: 800 },
  };
  assert.equal(hasHardwareValueChange(linkedScalar, 'dpi', 1600), true);
  assert.equal(canDispatchHardwareWrite(linkedScalar, session, 'dpi', 1600), true);
  assert.equal(hasHardwareValueChange({ ...linkedScalar, telemetry: { ...linkedScalar.telemetry, dpiY: 1600 } }, 'dpi', 1600), false);
  assert.equal(hasHardwareValueChange({ ...linkedScalar, dpi: { ...linkedScalar.dpi, axes: 'x' } }, 'dpi', 1600), false);

  const linkedStage = {
    ...state,
    dpi: { ...state.dpi, axes: 'xy' },
    telemetry: { ...state.telemetry, dpiStages: state.telemetry.dpiStages.map((row, index) => index === 1 ? { x: 800, y: 850 } : row) },
  };
  assert.equal(hasHardwareValueChange(linkedStage, 'dpiStage', 800, 2), true);
  assert.equal(canDispatchHardwareWrite(linkedStage, session, 'dpiStage', 800, 2), true);
  assert.equal(hasHardwareValueChange({ ...linkedStage, telemetry: { ...linkedStage.telemetry, dpiStages: state.telemetry.dpiStages } }, 'dpiStage', 800, 2), false);
  assert.equal(hasHardwareValueChange(state, 'pollingRate', 1000), false);
});

test('discrete device choices allow sub-minute sleep and exact debounce values only', () => {
  const sleep = { ...state, sleepTimeout: { current: 0.5, min: 0, max: 30, step: 1, values: [0, 1 / 6, 0.5, 1, 5, 10, 30] } };
  for (const value of sleep.sleepTimeout.values) assert.equal(canApplyHardwareValue(sleep, 'sleepTimeout', value), true);
  for (const value of [1 / 3, 2, 6, 0xffff, NaN]) assert.equal(canApplyHardwareValue(sleep, 'sleepTimeout', value), false);
  assert.equal(canApplyHardwareValue({ ...sleep, sleepTimeout: { ...sleep.sleepTimeout, current: 2 } }, 'sleepTimeout', 5), false);
  const debounce = { ...state, debounce: { current: 4, min: 0, max: 20, step: 1, values: [0, 1, 2, 4, 8, 15, 20] } };
  for (const value of debounce.debounce.values) assert.equal(canApplyHardwareValue(debounce, 'debounce', value), true);
  for (const value of [3, 5, 16, 0.5]) assert.equal(canApplyHardwareValue(debounce, 'debounce', value), false);
  assert.equal(canApplyHardwareValue({ ...debounce, debounce: { ...debounce.debounce, values: [] } }, 'debounce', 4), false);
});

test('named LOD levels preserve zero option IDs without treating them as millimeters', async () => {
  const named = {...state, liftOffDistance:{current:1, options:[0,1,2], levels:{0:'ultra-low',1:'low',2:'medium'}}};
  for (const value of [0,1,2]) assert.equal(canApplyHardwareValue(named, 'liftOffDistance', value), true);
  for (const value of [-1,0.7,3,NaN]) assert.equal(canApplyHardwareValue(named, 'liftOffDistance', value), false);
  assert.equal(canApplyHardwareValue({...named, liftOffDistance:{current:1,options:[0,1,2]}}, 'liftOffDistance', 0), false);
  assert.equal(canApplyHardwareValue({...named, liftOffDistance:{...named.liftOffDistance,levels:{1:'low',2:'medium'}}}, 'liftOffDistance', 0), false);
  assert.equal(canApplyHardwareValue({...named, liftOffDistance:{...named.liftOffDistance,current:0,levels:{1:'low',2:'medium'}}}, 'liftOffDistance', 2), false);
  const calls = [];
  const session = {async setLiftOffDistance(...args) {calls.push(args); return named;}};
  assert.equal(canDispatchHardwareWrite(named, session, 'liftOffDistance', 0), true);
  await performHardwareWrite(session, 'liftOffDistance', 0);
  assert.deepEqual(calls, [[0,{confirm:true}]]);
});

test('DPI stage writes use the target stage axis binding independently of the active stage', () => {
  const mixed = {
    ...state,
    dpi: { ...state.dpi, axes: 'xy', stageAxes: { 1: 'xy', 2: 'x', 3: 'xy' } },
    telemetry: { ...state.telemetry, dpiStages: [{ x: 400, y: 400 }, { x: 800, y: 850 }, { x: 1600, y: 1500 }] },
  };
  const session = recordingSession([]);
  assert.equal(getHardwareDpiAxes(mixed, 2), 'x');
  assert.equal(hasHardwareValueChange(mixed, 'dpiStage', 800, 2), false);
  assert.equal(canDispatchHardwareWrite(mixed, session, 'dpiStage', 800, 2), false);
  assert.equal(canDispatchHardwareWrite(mixed, session, 'dpiStage', 900, 2), true);
  const activeUnbound = { ...mixed, dpi: { ...mixed.dpi, axes: 'x' } };
  assert.equal(getHardwareDpiAxes(activeUnbound, 3), 'xy');
  assert.equal(canDispatchHardwareWrite(activeUnbound, session, 'dpiStage', 1600, 3), true);
});
