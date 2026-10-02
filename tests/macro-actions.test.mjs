import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createServer } from 'vite';
import { macroFixture } from './helpers/macro-fixture.mjs';

const vite = await createServer({
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { macroDraftByteLength, validMacroBinding } = await vite.ssrLoadModule(
  '/lib/protocols/macro-actions.ts'
);
const {
  canApplyHardwareCommand: canApply,
  hasHardwareCommandChange: hasChange,
  canDispatchHardwareCommand: canDispatch,
  performHardwareCommand: perform
} = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');

test('macro event sizes follow advertised encoding thresholds and semantic allowlists', () => {
  const { macros } = macroFixture();
  assert.equal(macroDraftByteLength(macros, macros.slots[0].events), 12);
  for (const [milliseconds, bytes] of [
    [0, 2],
    [255, 2],
    [256, 3],
    [65535, 3],
    [65536, 4],
    [16777215, 4],
    [16777216, 5],
    [4294967295, 5]
  ])
    assert.equal(macroDraftByteLength(macros, [{ type: 'delay', milliseconds }]), bytes);
  for (const event of [
    null,
    {},
    { type: 'key', usage: 5, pressed: true },
    { type: 'key', usage: 4, pressed: 1 },
    { type: 'key', usage: 4, pressed: true, extra: 1 },
    { type: 'modifier', mask: 3, pressed: true },
    { type: 'mouse', buttons: 3 },
    { type: 'wheel', delta: 0 },
    { type: 'delay', milliseconds: -1 },
    { type: 'delay', milliseconds: NaN },
    { type: 'delay', milliseconds: 1.5 },
    { type: 'delay', milliseconds: 4294967296 }
  ])
    assert.equal(macroDraftByteLength(macros, [event]), null, JSON.stringify(event));
  // The source accepts unpaired and repeated presses; the shared editor must not invent sequence rules.
  assert.equal(
    macroDraftByteLength(macros, [
      { type: 'key', usage: 4, pressed: true },
      { type: 'key', usage: 4, pressed: true }
    ]),
    4
  );
});

test('macro writes distinguish empty and opaque slots and enforce event and byte limits', () => {
  const state = macroFixture();
  const command = { kind: 'macro', slot: 2, events: [{ type: 'delay', milliseconds: 100 }] };
  assert.equal(canApply(state, command), true);
  assert.equal(hasChange(state, command), true);
  assert.equal(hasChange(state, { ...command, slot: 1, events: state.macros.slots[0].events }), false);
  for (const slot of [0, 3, 4, 1.5]) assert.equal(canApply(state, { ...command, slot }), false);
  assert.equal(canApply(state, { ...command, events: [] }), false);
  assert.equal(canApply({ ...state, writeMode: 'read-only' }, command), false);
  assert.equal(canApply(null, command), false);
  const pair = { type: 'delay', milliseconds: 1 };
  assert.equal(canApply(state, { ...command, events: Array(2045).fill(pair) }), true);
  assert.equal(canApply(state, { ...command, events: Array(2046).fill(pair) }), false);
  assert.equal(
    canApply(state, { ...command, events: Array(819).fill({ type: 'delay', milliseconds: 4294967295 }) }),
    false
  );
  assert.equal(canApply(state, { kind: 'deleteMacro', slot: 1 }), true);
  for (const slot of [2, 3, 9]) assert.equal(canApply(state, { kind: 'deleteMacro', slot }), false);
  assert.equal(
    canApply(
      { ...state, macros: { ...state.macros, slots: [...state.macros.slots, state.macros.slots[0]] } },
      command
    ),
    false
  );
});

test('macro bindings require saved contents, supported playback and a retained left click', () => {
  const state = macroFixture();
  const command = { kind: 'macroBinding', button: 4, binding: { slot: 1, mode: 'repeat', repeat: 3 } };
  assert.equal(canApply(state, command), true);
  assert.equal(hasChange(state, command), false);
  for (const mode of ['repeat', 'hold', 'toggle'])
    assert.equal(canApply(state, { ...command, binding: { slot: 1, mode, repeat: 1 } }), true);
  assert.equal(canApply(state, { ...command, button: 1 }), false);
  for (const binding of [
    { slot: 2, mode: 'repeat', repeat: 1 },
    { slot: 3, mode: 'repeat', repeat: 1 },
    { slot: 1, mode: 'repeat', repeat: 256 },
    { slot: 1, mode: 'repeat', repeat: 0 },
    { slot: 1, mode: 'hold', repeat: 2 },
    { slot: 1, mode: 'loop', repeat: 1 }
  ])
    assert.equal(canApply(state, { ...command, binding }), false);
  assert.equal(canApply(state, { kind: 'buttonAction', button: 4, actionId: 'macro.binding' }), false);
  assert.equal(canApply(state, { kind: 'buttonAction', button: 4, actionId: 'mouse.left' }), true);
  state.macros.slots[0] = { id: 1, editable: true, byteLength: 0, events: [] };
  assert.equal(canApply(state, command), false);
  assert.equal(canApply(state, { kind: 'buttonAction', button: 4, actionId: 'mouse.left' }), true);
});

test('macro dispatch calls the matching macro setter once', async () => {
  const state = macroFixture();
  const events = [{ type: 'key', usage: 4, pressed: true }];
  const calls = [];
  const session = {
    setMacro: async (...args) => {
      calls.push(['set', ...args]);
      return state;
    },
    deleteMacro: async (...args) => {
      calls.push(['delete', ...args]);
      return state;
    },
    setMacroBinding: async (...args) => {
      calls.push(['bind', ...args]);
      return state;
    }
  };
  const command = { kind: 'macro', slot: 2, events };
  assert.equal(canDispatch(state, session, command), true);
  assert.equal(canDispatch(state, {}, command), false);
  await perform(session, command);
  assert.deepEqual(calls[0], ['set', 2, [{ type: 'key', usage: 4, pressed: true }], { confirm: true }]);
  const binding = { slot: 1, mode: 'hold', repeat: 1 };
  await perform(session, { kind: 'macroBinding', button: 4, binding });
  assert.deepEqual(calls[1], ['bind', 4, { slot: 1, mode: 'hold', repeat: 1 }, { confirm: true }]);
  await perform(session, { kind: 'deleteMacro', slot: 1 });
  assert.deepEqual(calls[2], ['delete', 1, { confirm: true }]);
});

test('existing macro references can be unbound when the store or slot cannot be read', () => {
  for (const unavailable of ['absent-store', 'missing-slot', 'invalid-store', 'opaque-slot']) {
    const state = macroFixture();
    if (unavailable === 'absent-store') delete state.macros;
    if (unavailable === 'missing-slot') state.macros.slots = state.macros.slots.filter(slot => slot.id !== 1);
    if (unavailable === 'invalid-store') state.macros.maxBytes = 0;
    if (unavailable === 'opaque-slot') delete state.macros.slots[0].events;
    const binding = state.buttonActions.buttons[1].macro;
    assert.equal(validMacroBinding(state, binding, false), true, unavailable);
    assert.equal(validMacroBinding(state, binding, true), false, unavailable);
    assert.equal(
      canApply(state, { kind: 'buttonAction', button: 4, actionId: 'mouse.left' }),
      true,
      unavailable
    );
    assert.equal(canApply(state, { kind: 'macroBinding', button: 4, binding }), false, unavailable);
  }
  const state = macroFixture();
  delete state.macros;
  for (const binding of [
    undefined,
    {},
    { slot: 0, mode: 'repeat', repeat: 1 },
    { slot: 65536, mode: 'repeat', repeat: 1 },
    { slot: 1.5, mode: 'repeat', repeat: 1 },
    { slot: 1, mode: 'loop', repeat: 1 },
    { slot: 1, mode: 'repeat', repeat: 0 },
    { slot: 1, mode: 'repeat', repeat: 256 },
    { slot: 1, mode: 'hold', repeat: 2 },
    { slot: 1, mode: 'repeat', repeat: 1, extra: true }
  ]) {
    assert.equal(validMacroBinding(state, binding, false), false, JSON.stringify(binding));
    state.buttonActions.buttons[1].macro = binding;
    assert.equal(
      canApply(state, { kind: 'buttonAction', button: 4, actionId: 'mouse.left' }),
      false,
      JSON.stringify(binding)
    );
  }
});

test('native macro layouts measure real records without requiring generic cost metadata', async () => {
  const { ninjutsoMacroStore, encodeNinjutsoMacroEvents } = await vite.ssrLoadModule(
    '/lib/protocols/ninjutso-macros.ts'
  );
  const { eepromMacroLayout } = await vite.ssrLoadModule('/lib/protocols/eeprom16-buttons-macros.ts');
  const { eepromMacroRecords } = await vite.ssrLoadModule('/lib/protocols/eeprom16-events.ts');
  const { macros: generic } = macroFixture();
  const events = [
    { type: 'key', usage: 4, pressed: true },
    { type: 'delay', milliseconds: 10 },
    { type: 'key', usage: 4, pressed: false },
    { type: 'delay', milliseconds: 20 }
  ];
  for (const family of ['atk', 'vgn']) {
    const store = {
      ...generic,
      delay: { min: family === 'atk' ? 1 : 0, max: 65535 },
      storageLayout: eepromMacroLayout(family)
    };
    delete store.storageCost;
    assert.equal(
      macroDraftByteLength(store, events),
      eepromMacroRecords(events, store.storageLayout).length * 5
    );
    assert.equal(macroDraftByteLength(store, [...events, { type: 'delay', milliseconds: 70000 }]), null);
    assert.equal(
      macroDraftByteLength(store, [
        { type: 'key', usage: 65535, pressed: true },
        { type: 'delay', milliseconds: 10 }
      ]),
      null
    );
  }
  const ninEvents = [
    { type: 'delay', milliseconds: 10 },
    { type: 'key', usage: 4, pressed: true },
    { type: 'delay', milliseconds: 20 },
    { type: 'key', usage: 4, pressed: false }
  ];
  const store = { ...generic, delay: { min: 0, max: 65000 }, storageLayout: { kind: 'ninjutso' } };
  delete store.storageCost;
  assert.equal(macroDraftByteLength(store, ninEvents), encodeNinjutsoMacroEvents(ninEvents).length - 1);
  assert.equal(macroDraftByteLength(store, [{ type: 'key', usage: 4, pressed: false }]), null);
  assert.equal(macroDraftByteLength({ ...store, storageLayout: { kind: 'unknown' } }, ninEvents), null);
  const withoutCosts = { ...generic };
  delete withoutCosts.storageCost;
  assert.equal(macroDraftByteLength(withoutCosts, generic.slots[0].events), null);
  assert.equal(typeof ninjutsoMacroStore, 'function');
});
