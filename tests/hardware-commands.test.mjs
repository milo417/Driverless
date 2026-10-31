import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test, { after } from 'node:test';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ appType: 'custom', configFile: false, root, resolve: { alias: { '@': root } }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { canApplyHardwareCommand, canDispatchHardwareCommand, hasHardwareCommandChange, performHardwareCommand, validDpiTableValue } = await vite.ssrLoadModule('/lib/protocols/hardware-commands.ts');
const state = {
  adapterId: 'fixture', model: 'Fixture mouse', protocolVersion: 'fixture', hardwareVerified: false, writeMode: 'experimental-device',
  dpiTable: { min: 100, max: 26000, step: 100, minStages: 1, maxStages: 7, axes: 'independent' },
  dpiColors: { colors: [{ r: 255, g: 0, b: 0 }, { r: 0, g: 255, b: 0 }, { r: 0, g: 0, b: 255 }] },
  activeDpiStage: { current: 2, options: [1, 2, 3] },
  telemetry: { activeStage: 2, dpiStages: [{ x: 400, y: 500 }, { x: 800, y: 900 }, { x: 1600, y: 1600 }] },
  settingGroups: [
    { id: 'debounce', section: 'buttons', label: { zh: '去抖', en: 'Debounce' }, fields: [
      { key: 'press', label: { zh: '按下', en: 'Press' }, kind: 'number', current: 2, min: 0, max: 50, step: 1 },
      { key: 'release', label: { zh: '释放', en: 'Release' }, kind: 'number', current: 4, min: 0, max: 50, step: 1 },
    ] },
    { id: 'competitive', section: 'performance', label: { zh: '竞技', en: 'Competitive' }, fields: [
      { key: 'enabled', label: { zh: '启用', en: 'Enabled' }, kind: 'boolean', current: 0 },
    ] },
  ],
};
const group = { kind: 'settingGroup', groupId: 'debounce', values: { press: 3, release: 4 } };
const table = { kind: 'dpiTable', stages: [{ x: 400, y: 600 }, { x: 800, y: 900 }] };
const color = { kind: 'dpiColor', stage: 2, color: { r: 0, g: 128, b: 255 } };

test('whole DPI commands reject missing array slots in requested and current tables', () => {
  const requested = structuredClone(table.stages);
  delete requested[0];
  assert.equal(canApplyHardwareCommand(state, { ...table, stages: requested }), false);
  const current = structuredClone(state.telemetry.dpiStages);
  delete current[0];
  assert.equal(canApplyHardwareCommand({ ...state, telemetry: { ...state.telemetry, dpiStages: current } }, table), false);
});

const parameterState = {
  ...state,
  buttonActions: {
    actions: [
      { id: 'mouse.left', label: { zh: '左键', en: 'Left click' } },
      { id: 'dpi.lock', label: { zh: 'DPI 锁定', en: 'DPI lock' }, category: 'dpi' },
      { id: 'mouse.multi', label: { zh: '连击', en: 'Multiple clicks' } },
    ],
    parameters: [
      { actionId: 'dpi.lock', fields: [{ key: 'dpi', label: { zh: 'DPI', en: 'DPI' }, kind: 'number', min: 50, max: 26000, step: 50 }] },
      { actionId: 'mouse.multi', fields: [
        { key: 'count', label: { zh: '次数', en: 'Count' }, kind: 'number', min: 1, max: 255, step: 1 },
        { key: 'interval', label: { zh: '间隔', en: 'Interval' }, kind: 'number', min: 1, max: 1000, step: 1, unit: 'ms' },
      ] },
    ],
    buttons: [
      { id: 1, current: 'mouse.left', options: ['mouse.left'] },
      { id: 4, current: 'dpi.lock', options: ['mouse.left', 'dpi.lock', 'mouse.multi'], parameters: { dpi: 400 } },
      { id: 5, current: 'mouse.left', options: ['mouse.left', 'dpi.lock'] },
    ],
  },
};

test('parameterized actions validate their own complete fields, current readback and per-button permissions', () => {
  const command = { kind: 'buttonParameters', button: 4, actionId: 'dpi.lock', values: { dpi: 800 } };
  assert.equal(canApplyHardwareCommand(parameterState, command), true);
  assert.equal(hasHardwareCommandChange(parameterState, command), true);
  assert.equal(hasHardwareCommandChange(parameterState, { ...command, values: { dpi: 400 } }), false);
  assert.equal(hasHardwareCommandChange(parameterState, { ...command, button: 5, values: { dpi: 400 } }), true);
  assert.equal(canApplyHardwareCommand(parameterState, { kind: 'buttonAction', button: 4, actionId: 'dpi.lock' }), false);
  assert.equal(canApplyHardwareCommand(parameterState, { ...command, button: 1 }), false);
  assert.equal(canApplyHardwareCommand(parameterState, { ...command, button: 5, actionId: 'mouse.multi', values: { count: 2, interval: 100 } }), false);
  assert.equal(canApplyHardwareCommand(parameterState, { ...command, actionId: 'mouse.multi', values: { count: 2, interval: 100 } }), true);
  for (const values of [{}, { dpi: 800, interval: 1 }, { dpi: 801 }, { dpi: 0 }, { dpi: 26050 }, { dpi: NaN }, { dpi: '800' }, null, [800], Object.create({ dpi: 800 })]) {
    assert.equal(canApplyHardwareCommand(parameterState, { ...command, values }), false);
  }
  for (const current of [undefined, { dpi: 801 }, { dpi: 400, unused: 1 }]) {
    const buttons = parameterState.buttonActions.buttons.map(button => button.id === 4 ? { ...button, parameters: current } : button);
    assert.equal(canApplyHardwareCommand({ ...parameterState, buttonActions: { ...parameterState.buttonActions, buttons } }, command), false);
  }
  const duplicate = { ...parameterState, buttonActions: { ...parameterState.buttonActions, parameters: [...parameterState.buttonActions.parameters, parameterState.buttonActions.parameters[0]] } };
  assert.equal(canApplyHardwareCommand(duplicate, command), false);
  const fields = [parameterState.buttonActions.parameters[0].fields[0], parameterState.buttonActions.parameters[0].fields[0]];
  const invalid = { ...parameterState, buttonActions: { ...parameterState.buttonActions, parameters: [{ actionId: 'dpi.lock', fields }] } };
  assert.equal(canApplyHardwareCommand(invalid, command), false);
  for (const parameters of [null, {}, [null], [{ actionId: '' }]]) {
    const malformed = { ...parameterState, buttonActions: { ...parameterState.buttonActions, parameters } };
    assert.equal(canApplyHardwareCommand(malformed, command), false);
    assert.equal(canApplyHardwareCommand(malformed, { kind: 'buttonAction', button: 4, actionId: 'mouse.left' }), false);
  }
});

test('parameter dispatch copies the numeric draft and requires its dedicated session method', async () => {
  const calls = [];
  const session = { async setButtonParameters(...args) { calls.push(args); return parameterState; } };
  const command = { kind: 'buttonParameters', button: 4, actionId: 'dpi.lock', values: { dpi: 800 } };
  assert.equal(canDispatchHardwareCommand(parameterState, session, command), true);
  assert.equal(canDispatchHardwareCommand(parameterState, {}, command), false);
  assert.equal(canDispatchHardwareCommand({ ...parameterState, writeMode: 'read-only' }, session, command), false);
  const pending = performHardwareCommand(session, command);
  command.values.dpi = 50;
  assert.equal(await pending, parameterState);
  assert.deepEqual(calls, [[4, 'dpi.lock', { dpi: 800 }, { confirm: true }]]);
  await assert.rejects(performHardwareCommand({ setButtonAction() { throw new Error('No parameter-free fallback'); } }, command));
  await assert.rejects(performHardwareCommand(session, { ...command, values: { dpi: Infinity } }));
});

test('complete setting groups preserve fields and accept only exact keys and device bounds', () => {
  assert.equal(canApplyHardwareCommand(state, group), true);
  for (const values of [{ press: 3 }, { press: 3, release: 4, extra: 1 }, { press: 3.5, release: 4 }, { press: 51, release: 4 }, { press: NaN, release: 4 }, Object.create({ press: 3, release: 4 }), [3, 4], null]) {
    assert.equal(canApplyHardwareCommand(state, { ...group, values }), false);
  }
  for (const groupId of ['missing', '__proto__', 'constructor']) assert.equal(canApplyHardwareCommand(state, { ...group, groupId }), false);
  assert.equal(canApplyHardwareCommand({ ...state, settingGroups: [...state.settingGroups, state.settingGroups[0]] }, group), false);
  const bad = structuredClone(state);
  bad.settingGroups[0].fields[0].current = 99;
  assert.equal(canApplyHardwareCommand(bad, group), false);
  bad.settingGroups[0].fields[0].current = 2;
  bad.settingGroups[0].fields[1].key = 'press';
  assert.equal(canApplyHardwareCommand(bad, group), false);
});

test('booleans and discrete fields retain numeric zero without treating other values as truthy', () => {
  for (const value of [0, 1]) assert.equal(canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: 'competitive', values: { enabled: value } }), true);
  for (const value of [-1, 2, true, false, '1', NaN]) assert.equal(canApplyHardwareCommand(state, { kind: 'settingGroup', groupId: 'competitive', values: { enabled: value } }), false);
  const discrete = structuredClone(state);
  discrete.settingGroups[0].fields[0].options = [0, 2, 4, 8];
  assert.equal(canApplyHardwareCommand(discrete, group), false);
  assert.equal(canApplyHardwareCommand(discrete, { ...group, values: { press: 8, release: 4 } }), true);
});

test('whole DPI tables allow independent axes and count changes while preserving the active stage', () => {
  assert.equal(canApplyHardwareCommand(state, table), true);
  assert.equal(canApplyHardwareCommand(state, { ...table, stages: [...state.telemetry.dpiStages, { x: 3200, y: 6400 }] }), true);
  for (const stages of [[], [{ x: 400, y: 400 }], [{ x: 450, y: 500 }, { x: 800, y: 800 }], [{ x: 400, y: 26001 }, { x: 800, y: 800 }], Array(8).fill({ x: 400, y: 400 }), [null, { x: 800, y: 800 }]]) assert.equal(canApplyHardwareCommand(state, { ...table, stages }), false);
  assert.equal(canApplyHardwareCommand({ ...state, activeDpiStage: undefined, telemetry: { ...state.telemetry, activeStage: undefined } }, table), false);
  assert.equal(canApplyHardwareCommand({ ...state, dpiTable: { ...state.dpiTable, step: 0 } }, table), false);
  const linked = { ...state, dpiTable: { ...state.dpiTable, axes: 'linked' }, telemetry: { ...state.telemetry, dpiStages: state.telemetry.dpiStages.map(({ x }) => ({ x, y: x })) } };
  assert.equal(canApplyHardwareCommand(linked, table), false);
  assert.equal(canApplyHardwareCommand(linked, { ...table, stages: table.stages.map(({ x }) => ({ x, y: x })) }), true);
});

test('a device may restrict a boolean choice until its prerequisite is satisfied', () => {
  const gated = structuredClone(state);
  const field = gated.settingGroups[1].fields[0];
  const command = {kind:'settingGroup',groupId:'competitive',values:{enabled:0}};
  field.current = 1; field.options = [1];
  assert.equal(canApplyHardwareCommand(gated,command),false);
  assert.equal(canDispatchHardwareCommand(gated,{setSettingGroup() {}},command),false);
  assert.equal(canApplyHardwareCommand(gated,{...command,values:{enabled:1}}),true);
  field.options = [0,1];
  assert.equal(canDispatchHardwareCommand(gated,{setSettingGroup() {}},command),true);
  for (const options of [[],[1,2],[0,true],[0,NaN]]) {
    field.options = options;
    assert.equal(canApplyHardwareCommand(gated,command),false);
  }
});

test('DPI colors require a known stored stage and integer RGB bytes', () => {
  assert.equal(canApplyHardwareCommand(state, color), true);
  for (const stage of [0, 4, 1.5, NaN]) assert.equal(canApplyHardwareCommand(state, { ...color, stage }), false);
  for (const value of [-1, 256, 0.5, NaN, '1']) assert.equal(canApplyHardwareCommand(state, { ...color, color: { r: value, g: 0, b: 0 } }), false);
  assert.equal(canApplyHardwareCommand({ ...state, dpiColors: undefined }, color), false);
  assert.equal(canApplyHardwareCommand({ ...state, dpiColors: { colors: [{ r: 999, g: 0, b: 0 }, ...state.dpiColors.colors.slice(1)] } }, color), false);
});

test('unchanged, disconnected, read-only and unsupported operations cannot dispatch', async () => {
  const session = { setSettingGroup() {}, setDpiTable() {}, setDpiColor() {} };
  const unchanged = [
    { ...group, values: { press: 2, release: 4 } },
    { ...table, stages: structuredClone(state.telemetry.dpiStages) },
    { ...color, color: { ...state.dpiColors.colors[1] } },
  ];
  for (const command of unchanged) assert.equal(hasHardwareCommandChange(state, command), false);
  for (const command of [group, table, color]) {
    assert.equal(canDispatchHardwareCommand(state, session, command), true);
    assert.equal(canDispatchHardwareCommand(null, session, command), false);
    assert.equal(canDispatchHardwareCommand({ ...state, writeMode: 'read-only' }, session, command), false);
    assert.equal(canDispatchHardwareCommand(state, {}, command), false);
    await assert.rejects(performHardwareCommand({}, command));
  }
  for (const kind of ['setDpi', 'toString', '__proto__']) {
    assert.equal(canApplyHardwareCommand(state, { kind }), false);
    await assert.rejects(performHardwareCommand(session, { kind }));
  }
});

test('dispatch calls exactly one consented setter with a detached payload', async () => {
  const calls = [];
  const session = Object.fromEntries(['setSettingGroup', 'setDpiTable', 'setDpiColor'].map(method => [method, async (...args) => { calls.push([method, ...args]); return state; }]));
  const g = structuredClone(group), t = structuredClone(table), c = structuredClone(color);
  const pending = [performHardwareCommand(session, g), performHardwareCommand(session, t), performHardwareCommand(session, c)];
  g.values.press = 49; t.stages[0].x = 2000; c.color.r = 255;
  assert.deepEqual(await Promise.all(pending), [state, state, state]);
  assert.deepEqual(calls, [
    ['setSettingGroup', 'debounce', group.values, { confirm: true }],
    ['setDpiTable', table.stages, { confirm: true }],
    ['setDpiColor', 2, color.color, { confirm: true }],
  ]);
});

test('semantic button actions require an exact button, known action and per-button permission', async () => {
  const mapped = { ...state, buttonActions: {
    actions: [
      { id: 'mouse.left', label: { zh: '左键', en: 'Left click' } },
      { id: 'mouse.disabled', label: { zh: '禁用', en: 'Disabled' } },
      { id: 'dpi.cycle', label: { zh: '循环 DPI', en: 'Cycle DPI' } },
    ],
    buttons: [{ id: 1, current: 'mouse.left', options: ['mouse.left'] }, { id: 4, current: 'dpi.cycle', options: ['mouse.left', 'mouse.disabled', 'dpi.cycle'] }],
  } };
  const command = { kind: 'buttonAction', button: 4, actionId: 'mouse.disabled' };
  assert.equal(canApplyHardwareCommand(mapped, command), true);
  assert.equal(canApplyHardwareCommand(mapped, { ...command, button: 1 }), false);
  for (const actionId of ['unknown', '__proto__', 'constructor', 1]) assert.equal(canApplyHardwareCommand(mapped, { ...command, actionId }), false);
  for (const button of [0, 2, 33, 4.5, NaN]) assert.equal(canApplyHardwareCommand(mapped, { ...command, button }), false);
  assert.equal(canApplyHardwareCommand({ ...mapped, buttonActions: { ...mapped.buttonActions, buttons: [mapped.buttonActions.buttons[1], mapped.buttonActions.buttons[1]] } }, command), false);
  assert.equal(canApplyHardwareCommand({ ...mapped, buttonActions: { ...mapped.buttonActions, actions: [...mapped.buttonActions.actions, mapped.buttonActions.actions[0]] } }, command), false);
  const calls = [];
  const session = { async setButtonAction(...args) { calls.push(args); return mapped; } };
  assert.equal(canDispatchHardwareCommand(mapped, session, command), true);
  assert.equal(canDispatchHardwareCommand(mapped, session, { ...command, actionId: 'dpi.cycle' }), false);
  assert.equal(await performHardwareCommand(session, command), mapped);
  assert.deepEqual(calls, [[4, 'mouse.disabled', { confirm: true }]]);
  await assert.rejects(performHardwareCommand({ setButtonMapping() { throw new Error('No fallback'); } }, command));
});

test('opaque current button records can be explicitly replaced without authorizing an opaque SET', async () => {
  const calls = [];
  const session = { async setButtonAction(...args) { calls.push(args); return state; } };
  for (const current of ['custom-09020d00', 'custom-060355', 'unknown.6.0.251.84']) {
    const mapped = { ...state, buttonActions: {
      actions: [
        { id: 'mouse.left', label: { zh: '左键', en: 'Left click' } },
        { id: 'mouse.back', label: { zh: '后退', en: 'Back' } },
      ],
      buttons: [{ id: 1, current: 'mouse.left', options: ['mouse.left'] }, { id: 4, current, options: ['mouse.left', 'mouse.back'] }],
    } };
    const command = { kind: 'buttonAction', button: 4, actionId: 'mouse.back' };
    assert.equal(canApplyHardwareCommand(mapped, command), true);
    assert.equal(hasHardwareCommandChange(mapped, command), true);
    assert.equal(canDispatchHardwareCommand(mapped, session, command), true);
    assert.equal(canApplyHardwareCommand(mapped, { ...command, actionId: current }), false);
    assert.equal(canApplyHardwareCommand(mapped, { ...command, actionId: 'custom-invented' }), false);
    assert.equal(canApplyHardwareCommand(mapped, { ...command, button: 1 }), false);
    assert.equal(canApplyHardwareCommand({ ...mapped, writeMode: 'read-only' }, command), false);
    assert.equal(canApplyHardwareCommand({ ...mapped, buttonActions: { ...mapped.buttonActions, buttons: [{ id: 4, current, options: [] }] } }, command), false);
    const preserved = structuredClone(mapped);
    await performHardwareCommand(session, command);
    assert.deepEqual(mapped, preserved);
    assert.deepEqual(calls.at(-1), [4, 'mouse.back', { confirm: true }]);
    const applied = { ...mapped, buttonActions: { ...mapped.buttonActions, buttons: [{ id: 4, current: 'mouse.back', options: ['mouse.left', 'mouse.back'] }] } };
    assert.equal(hasHardwareCommandChange(applied, command), false);
    assert.equal(canDispatchHardwareCommand(applied, session, command), false);
  }
});

test('opaque current records permit only complete advertised keyboard and parameter replacements', () => {
  const mapped = structuredClone(parameterState);
  mapped.buttonActions.buttons[1].current = 'custom-09020d00';
  delete mapped.buttonActions.buttons[1].parameters;
  const parameters = { kind: 'buttonParameters', button: 4, actionId: 'dpi.lock', values: { dpi: 800 } };
  assert.equal(canApplyHardwareCommand(mapped, parameters), true);
  assert.equal(hasHardwareCommandChange(mapped, parameters), true);
  assert.equal(canApplyHardwareCommand(mapped, { ...parameters, values: { dpi: 801 } }), false);
  assert.equal(canApplyHardwareCommand(mapped, { ...parameters, values: {} }), false);
  mapped.buttonActions.actions.push({ id: 'keyboard.combo', label: { zh: '键盘', en: 'Keyboard' } });
  mapped.buttonActions.buttons[1].options.push('keyboard.combo');
  mapped.buttonActions.keyboard = { actionId: 'keyboard.combo', modifierMask: 15, usages: [{ usage: 6, label: { zh: 'C', en: 'C' } }] };
  const keyboard = { kind: 'keyboardBinding', button: 4, binding: { usage: 6, modifiers: 1 } };
  assert.equal(canApplyHardwareCommand(mapped, keyboard), true);
  assert.equal(hasHardwareCommandChange(mapped, keyboard), true);
  assert.equal(canApplyHardwareCommand(mapped, { ...keyboard, binding: { usage: 7, modifiers: 1 } }), false);
  assert.equal(canApplyHardwareCommand(mapped, { ...keyboard, binding: { usage: 6, modifiers: 16 } }), false);
  assert.equal(canApplyHardwareCommand(mapped, { ...keyboard, button: 1 }), false);
});


test('keyboard bindings validate the advertised key set, modifier mask and per-button permissions', async () => {
  const mapped = { ...state, buttonActions: {
    actions: [
      { id: 'mouse.left', label: { zh: '左键', en: 'Left click' } },
      { id: 'keyboard.combo', label: { zh: '键盘组合', en: 'Keyboard shortcut' }, category: 'keyboard' },
      { id: 'media.play', label: { zh: '播放', en: 'Play' }, category: 'media' },
    ],
    keyboard: { actionId: 'keyboard.combo', modifierMask: 15, usages: [{ usage: 4, label: { zh: 'A', en: 'A' } }, { usage: 6, label: { zh: 'C', en: 'C' } }] },
    buttons: [
      { id: 1, current: 'mouse.left', options: ['mouse.left'] },
      { id: 4, current: 'keyboard.combo', options: ['mouse.left', 'keyboard.combo', 'media.play'], keyboard: { usage: 4, modifiers: 1 } },
    ],
  } };
  const command = { kind: 'keyboardBinding', button: 4, binding: { usage: 6, modifiers: 3 } };
  const session = { async setKeyboardBinding() { return mapped; } };
  assert.equal(canDispatchHardwareCommand(mapped, session, command), true);
  const modifierOnly = { ...mapped, buttonActions: { ...mapped.buttonActions, keyboard: { ...mapped.buttonActions.keyboard, usages: [{ usage: 0, label: { zh: '仅修饰键', en: 'Modifier only' } }] } } };
  // Keep a valid existing key while the destination key set adds modifier-only usage.
  modifierOnly.buttonActions.keyboard.usages.push(...mapped.buttonActions.keyboard.usages);
  assert.equal(canApplyHardwareCommand(modifierOnly, { ...command, binding: { usage: 0, modifiers: 0 } }), false);
  assert.equal(canApplyHardwareCommand(modifierOnly, { ...command, binding: { usage: 0, modifiers: 1 } }), true);
  const restricted = { ...mapped, buttonActions: { ...mapped.buttonActions, keyboard: { ...mapped.buttonActions.keyboard, modifierOptions: [0, 1, 2, 4, 8] } } };
  assert.equal(canApplyHardwareCommand(restricted, command), false);
  assert.equal(canApplyHardwareCommand(restricted, { ...command, binding: { usage: 6, modifiers: 4 } }), true);
  for (const modifierOptions of [[], [0, 1, 1], [0, 16], [0, -1], [0, 1.5]]) assert.equal(canApplyHardwareCommand({ ...restricted, buttonActions: { ...restricted.buttonActions, keyboard: { ...restricted.buttonActions.keyboard, modifierOptions } } }, { ...command, binding: { usage: 6, modifiers: 0 } }), false);
  assert.equal(canApplyHardwareCommand(mapped, { ...command, button: 1 }), false);
  assert.equal(canApplyHardwareCommand(mapped, { kind: 'buttonAction', button: 4, actionId: 'keyboard.combo' }), false);
  assert.equal(canApplyHardwareCommand(mapped, { kind: 'buttonAction', button: 4, actionId: 'media.play' }), true);
  assert.equal(hasHardwareCommandChange(mapped, { ...command, binding: { usage: 4, modifiers: 1 } }), false);
  for (const binding of [null, [], {}, { usage: 4 }, { usage: 4, modifiers: 1, extra: 2 }, { usage: 5, modifiers: 0 }, { usage: 6, modifiers: 16 }, { usage: 4, modifiers: 1.5 }, { usage: 4, modifiers: -1 }, { usage: '4', modifiers: 1 }, Object.create({ usage: 4, modifiers: 1 })]) {
    assert.equal(canApplyHardwareCommand(mapped, { ...command, binding }), false);
  }
  for (const keyboard of [undefined, { ...mapped.buttonActions.keyboard, modifierMask: 256 }, { ...mapped.buttonActions.keyboard, modifierMask: -1 }, { ...mapped.buttonActions.keyboard, usages: [] }, { ...mapped.buttonActions.keyboard, usages: [mapped.buttonActions.keyboard.usages[0], mapped.buttonActions.keyboard.usages[0]] }]) {
    assert.equal(canApplyHardwareCommand({ ...mapped, buttonActions: { ...mapped.buttonActions, keyboard } }, command), false);
  }
  for (const keyboard of [undefined, { usage: 255, modifiers: 1 }, { usage: 4, modifiers: 128 }]) {
    const buttons = mapped.buttonActions.buttons.map(button => button.id === 4 ? { ...button, keyboard } : button);
    assert.equal(canApplyHardwareCommand({ ...mapped, buttonActions: { ...mapped.buttonActions, buttons } }, command), false);
  }
  assert.equal(canDispatchHardwareCommand(mapped, {}, command), false);
  assert.equal(canDispatchHardwareCommand({ ...mapped, writeMode: 'read-only' }, session, command), false);
  const calls = [];
  const draft = structuredClone(command);
  const pending = performHardwareCommand({ async setKeyboardBinding(...args) { calls.push(args); return mapped; } }, draft);
  draft.binding.usage = 4; draft.binding.modifiers = 0;
  assert.equal(await pending, mapped);
  assert.deepEqual(calls, [[4, { usage: 6, modifiers: 3 }, { confirm: true }]]);
  await assert.rejects(performHardwareCommand({ setButtonAction() { throw new Error('No parameter-free fallback'); } }, command));
  await assert.rejects(performHardwareCommand(session, { ...command, binding: { usage: 6, modifiers: 256 } }));
});


test('whole DPI tables use authoritative nonuniform values for both current and requested axes', () => {
  const values = [
    ...Array.from({ length: 991 }, (_, index) => 100 + index * 10),
    ...Array.from({ length: 400 }, (_, index) => 10050 + index * 50),
    ...Array.from({ length: 120 }, (_, index) => 30100 + index * 100),
  ];
  const discrete = { ...state, dpiTable: { ...state.dpiTable, min: 100, max: 42000, step: 100, values } };
  const request = value => ({ kind: 'dpiTable', stages: [{ x: value, y: 500 }, { x: 800, y: 900 }] });
  for (const value of [100, 110, 9990, 10000, 10050, 30000, 30100, 42000]) {
    assert.equal(validDpiTableValue(discrete.dpiTable, value), true);
    assert.equal(canApplyHardwareCommand(discrete, request(value)), true);
    assert.equal(canDispatchHardwareCommand(discrete, { setDpiTable() {} }, request(value)), true);
  }
  for (const value of [0, 99, 111, 10010, 10025, 30050, 42001, 42100, NaN, Infinity, '110']) {
    assert.equal(validDpiTableValue(discrete.dpiTable, value), false);
    assert.equal(canApplyHardwareCommand(discrete, request(value)), false);
    assert.equal(canApplyHardwareCommand(discrete, { ...request(110), stages: [{ x: 110, y: value }, { x: 800, y: 900 }] }), false);
  }
  const missingCurrent = { ...discrete, dpiTable: { ...discrete.dpiTable, values: values.filter(value => value !== 1600) } };
  assert.equal(canApplyHardwareCommand(missingCurrent, request(110)), false, 'An unrecognized current slot must not be silently overwritten or dropped');
  const missingY = { ...discrete, dpiTable: { ...discrete.dpiTable, values: values.filter(value => value !== 900) } };
  assert.equal(canDispatchHardwareCommand(missingY, { setDpiTable() {} }, request(110)), false);
  assert.equal(canDispatchHardwareCommand({ ...discrete, writeMode: 'read-only' }, { setDpiTable() {} }, request(110)), false);
  assert.equal(canDispatchHardwareCommand(discrete, {}, request(110)), false);
  assert.equal(canApplyHardwareCommand(state, request(110)), false, 'Uniform capabilities keep their original grid');
});

test('malformed explicit DPI lists never fall back to the uniform step grid', () => {
  const invalid = [[], null, {}, '400,500,800,900,1600', [400, 500, 800, 900, 1600, 1600], [500, 400, 800, 900, 1600],
    [0, 400, 500, 800, 900, 1600], [400, 500, 800, 900, 1600, 26001], [400, 500, 800, 900, 1600, Infinity],
    [400, 500, 800, 900, 1600, NaN], [400, 500, 800, 900, 1600, 1600.5], [400, 500, 800, 900, 1600, '2000'],
    [...[400, 500, 800, 900, 1600], ...new Array(1)]];
  for (const values of invalid) {
    const malformed = { ...state, dpiTable: { ...state.dpiTable, values } };
    assert.equal(validDpiTableValue(malformed.dpiTable, 400), false);
    assert.equal(canApplyHardwareCommand(malformed, table), false);
    assert.equal(canDispatchHardwareCommand(malformed, { setDpiTable() {} }, table), false);
  }
  const sparse = [400, 500, 800, 900, 1600]; sparse.length++;
  assert.equal(canApplyHardwareCommand({ ...state, dpiTable: { ...state.dpiTable, values: sparse } }, table), false);
  assert.equal(canApplyHardwareCommand({ ...state, dpiTable: { ...state.dpiTable, values: [400, 500, 600, 800, 900, 1600] } }, table), true);
});

test('fixed stored DPI tables dispatch without active telemetry only at their exact current and target size', () => {
  const fixed = { ...state, dpiTable: { ...state.dpiTable, minStages: 3, maxStages: 3 }, activeDpiStage: undefined,
    telemetry: { dpiStages: structuredClone(state.telemetry.dpiStages) } };
  const command = { kind: 'dpiTable', stages: [{ x: 600, y: 700 }, ...structuredClone(fixed.telemetry.dpiStages.slice(1))] };
  assert.equal(canApplyHardwareCommand(fixed, command), true);
  assert.equal(hasHardwareCommandChange(fixed, command), true);
  assert.equal(canDispatchHardwareCommand(fixed, { setDpiTable() {} }, command), true);
  assert.equal(canDispatchHardwareCommand(fixed, {}, command), false);
  assert.equal(canDispatchHardwareCommand({ ...fixed, writeMode: 'read-only' }, { setDpiTable() {} }, command), false);
  assert.equal(hasHardwareCommandChange(fixed, { ...command, stages: structuredClone(fixed.telemetry.dpiStages) }), false);
  for (const stages of [command.stages.slice(1), [...command.stages, { x: 3200, y: 3200 }], Array(3)]) {
    assert.equal(canApplyHardwareCommand(fixed, { ...command, stages }), false);
    assert.equal(canApplyHardwareCommand({ ...fixed, telemetry: { dpiStages: stages } }, command), false);
  }
  assert.equal(canApplyHardwareCommand({ ...fixed, dpiTable: { ...fixed.dpiTable, minStages: 2 } }, command), false);
  assert.equal(canApplyHardwareCommand({ ...fixed, dpiTable: { ...fixed.dpiTable, maxStages: 4 } }, command), false);
});

test('fixed DPI tables never treat a supplied invalid active observation as missing', () => {
  const fixed = { ...state, dpiTable: { ...state.dpiTable, minStages: 3, maxStages: 3 }, activeDpiStage: undefined,
    telemetry: { dpiStages: structuredClone(state.telemetry.dpiStages) } };
  const command = { kind: 'dpiTable', stages: [{ x: 600, y: 700 }, ...structuredClone(fixed.telemetry.dpiStages.slice(1))] };
  for (const active of [0, -1, 4, 1.5, NaN, Infinity, '2', null]) {
    for (const invalid of [
      { ...fixed, activeDpiStage: { current: active, options: [1, 2, 3] } },
      { ...fixed, telemetry: { ...fixed.telemetry, activeStage: active } },
      { ...fixed, activeDpiStage: { current: 2, options: [1, 2, 3] }, telemetry: { ...fixed.telemetry, activeStage: active } },
      { ...fixed, activeDpiStage: { current: active, options: [1, 2, 3] }, telemetry: { ...fixed.telemetry, activeStage: 2 } },
    ]) assert.equal(canApplyHardwareCommand(invalid, command), false);
  }
  assert.equal(canApplyHardwareCommand({ ...fixed, activeDpiStage: { options: [1, 2, 3] } }, command), false);
  for (const active of [1, 2, 3]) assert.equal(canApplyHardwareCommand({ ...fixed, telemetry: { ...fixed.telemetry, activeStage: active } }, command), true);
});
