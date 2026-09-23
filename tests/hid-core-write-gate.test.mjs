import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { SETTING_CAPABILITY, writeRefusal } = await vite.ssrLoadModule('/lib/protocols/core/write-gate.ts');
const { SETTING_KEYS } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');

const BASE = { adapterId: 'gate', model: 'Gate', protocolVersion: 'test', hardwareVerified: false, writeMode: 'experimental-device' };
const button = id => ({ id, current: 'left', options: ['left', 'right'] });
const macroStore = { slots: [{ id: 1, events: [], byteLength: 0, editable: true }], maxBytes: 64, maxEvents: 16, keyboardUsages: [], modifierMasks: [] };

// For every setting: the state fields that offer it, and for per-item settings an item that exists and one that does not.
const CASES = {
  dpi: { offer: { dpi: { current: 800, min: 100, max: 1600, step: 100 } } },
  pollingRate: { offer: { pollingRate: { current: 1000, options: [500, 1000] } } },
  liftOffDistance: { offer: { liftOffDistance: { current: 1, options: [1, 2] } } },
  debounce: { offer: { debounce: { current: 4, min: 0, max: 20, step: 1 } } },
  activeDpiStage: { offer: { activeDpiStage: { current: 1, options: [1, 2] } }, item: 2, missing: 3 },
  dpiStage: { offer: { dpiStageControls: { min: 100, max: 1600, step: 100, stages: [{ stage: 1, value: 400 }, { stage: 2, value: 800 }] } }, item: 2, missing: 3 },
  motionSync: { offer: { motionSync: { current: true } } },
  angleSnapping: { offer: { angleSnapping: { current: false } } },
  angleTuning: { offer: { angleTuning: { current: 0, min: -30, max: 30, step: 1 } } },
  sleepTimeout: { offer: { sleepTimeout: { current: 60, min: 10, max: 600, step: 10 } } },
  buttonMapping: { offer: { buttonMappings: { buttons: [{ id: 1, current: 1, options: [1, 2] }] } }, item: 1, missing: 4 },
  dpiTable: { offer: { dpiTable: { min: 100, max: 1600, step: 100, minStages: 1, maxStages: 4, axes: 'linked' } } },
  dpiColor: { offer: { dpiColors: { colors: [{ r: 1, g: 2, b: 3 }, { r: 4, g: 5, b: 6 }] } }, item: 2, missing: 3 },
  buttonAction: { offer: { buttonActions: { actions: [], buttons: [button(1)] } }, item: 1, missing: 2 },
  keyboardBinding: { offer: { buttonActions: { actions: [], keyboard: { actionId: 'key', usages: [], modifierMask: 0 }, buttons: [button(1)] } }, item: 1, missing: 2 },
  buttonParameters: { offer: { buttonActions: { actions: [], parameters: [], buttons: [button(1)] } }, item: 1, missing: 2 },
  macro: { offer: { macros: macroStore }, item: 1, missing: 2 },
  macroBinding: { offer: { buttonActions: { actions: [], macro: { actionId: 'macro', modes: ['repeat'] }, buttons: [button(1)] } }, item: 1, missing: 2 },
  settingGroup: { offer: { settingGroups: [{ id: 'sensor', label: { zh: '传感器', en: 'Sensor' }, section: 'performance', fields: [] }] }, item: 'sensor', missing: 'lighting' },
};

test('every setting key has a capability and a case here', () => {
  assert.deepEqual(Object.keys(SETTING_CAPABILITY).sort(), [...SETTING_KEYS].sort());
  assert.deepEqual(Object.keys(CASES).sort(), [...SETTING_KEYS].sort());
});

for (const setting of Object.keys(CASES)) {
  const { offer, item, missing } = CASES[setting];
  const targets = item === undefined ? [{ setting }] : [{ setting }, { setting, item }];

  test(`${setting}: no state, read-only, capability absent, item absent and offered`, () => {
    for (const target of targets) {
      assert.equal(writeRefusal(undefined, target), 'not-connected');
      assert.equal(writeRefusal({ ...BASE, ...offer, writeMode: 'read-only' }, target), 'read-only');
      assert.equal(writeRefusal(BASE, target), 'unavailable');
      assert.equal(writeRefusal({ ...BASE, ...offer }, target), undefined);
    }
    if (missing !== undefined) assert.equal(writeRefusal({ ...BASE, ...offer }, { setting, item: missing }), 'unavailable');
  });
}

test('read-only is reported before a missing capability', () => {
  assert.equal(writeRefusal({ ...BASE, writeMode: 'read-only' }, { setting: 'pollingRate' }), 'read-only');
});

test('DPI is offered by a legacy dpi range or by the registered DPI operations', () => {
  const dpiControl = { operations: [], slots: [] };
  assert.equal(writeRefusal({ ...BASE, dpiControl }, { setting: 'dpi' }), undefined);
  assert.equal(writeRefusal({ ...BASE, dpiControl }, { setting: 'dpiStage', item: 5 }), undefined);
});

test('a stored stage is also offered through the editable stages of the DPI range', () => {
  const state = { ...BASE, dpi: { current: 800, min: 100, max: 1600, step: 100, editableStages: [1, 2] } };
  assert.equal(writeRefusal(state, { setting: 'dpiStage' }), undefined);
  assert.equal(writeRefusal(state, { setting: 'dpiStage', item: 2 }), undefined);
  assert.equal(writeRefusal(state, { setting: 'dpiStage', item: 3 }), 'unavailable');
  assert.equal(writeRefusal({ ...BASE, dpi: { ...state.dpi, editableStages: [] } }, { setting: 'dpiStage' }), 'unavailable');
});

test('a DPI color stage is one-based and must be a number', () => {
  const state = { ...BASE, ...CASES.dpiColor.offer };
  assert.equal(writeRefusal(state, { setting: 'dpiColor', item: 0 }), 'unavailable');
  assert.equal(writeRefusal(state, { setting: 'dpiColor', item: '1' }), 'unavailable');
  assert.equal(writeRefusal(state, { setting: 'dpiColor', item: 1 }), undefined);
});
