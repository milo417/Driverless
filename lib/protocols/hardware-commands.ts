import type { DeviceRuntimeState, MouseSession } from './runtime';
import type { DeviceKeyboardBinding, DeviceMacroBinding, DeviceMacroEvent, DeviceSettingGroup, DeviceDpiTable } from './settings-types';
import { canDeleteMacro, canReplaceMacro, hasMacroDraftChange, isMacroEvent, validMacroBinding } from './macro-actions';

export type HardwareCommand =
  | { kind: 'settingGroup'; groupId: string; values: Record<string, number> }
  | { kind: 'dpiTable'; stages: { x: number; y: number }[] }
  | { kind: 'dpiColor'; stage: number; color: { r: number; g: number; b: number } }
  | { kind: 'buttonAction'; button: number; actionId: string }
  | { kind: 'keyboardBinding'; button: number; binding: DeviceKeyboardBinding }
  | { kind: 'buttonParameters'; button: number; actionId: string; values: Record<string, number> }
  | { kind: 'macro'; slot: number; events: DeviceMacroEvent[] }
  | { kind: 'deleteMacro'; slot: number }
  | { kind: 'macroBinding'; button: number; binding: DeviceMacroBinding };

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const integer = (value: unknown): value is number => finite(value) && Number.isInteger(value);
const record = (value: unknown): value is Record<string, number> => !!value && typeof value === 'object' && !Array.isArray(value);
const validColor = (color: { r: number; g: number; b: number } | undefined): boolean => !!color && [color.r, color.g, color.b].every(value => integer(value) && value >= 0 && value <= 255);

type ButtonActions = NonNullable<DeviceRuntimeState['buttonActions']>;
function validKeyboardBinding(binding: DeviceKeyboardBinding | undefined): boolean {
  return record(binding) && Object.keys(binding).length === 2 && Object.hasOwn(binding, 'usage') && Object.hasOwn(binding, 'modifiers')
    && integer(binding.usage) && binding.usage >= 0 && binding.usage <= 0xffff
    && integer(binding.modifiers) && binding.modifiers >= 0 && binding.modifiers <= 0xff;
}

function supportsKeyboardBinding(keyboard: ButtonActions['keyboard'], binding: DeviceKeyboardBinding | undefined): boolean {
  if (!keyboard || !validKeyboardBinding(binding) || typeof keyboard.actionId !== 'string' || !keyboard.actionId
    || binding!.usage === 0 && binding!.modifiers === 0
    || !integer(keyboard.modifierMask) || keyboard.modifierMask < 0 || keyboard.modifierMask > 0xff
    || !keyboard.usages.length || !keyboard.usages.every(key => integer(key.usage) && key.usage >= 0 && key.usage <= 0xffff)) return false;
  const usages = keyboard.usages.map(key => key.usage);
  const modifiers = keyboard.modifierOptions;
  return new Set(usages).size === usages.length && usages.includes(binding!.usage) && (binding!.modifiers & ~keyboard.modifierMask) === 0
    && (modifiers === undefined || modifiers.length > 0 && new Set(modifiers).size === modifiers.length
      && modifiers.every(value => integer(value) && value >= 0 && value <= 255 && (value & ~keyboard.modifierMask) === 0) && modifiers.includes(binding!.modifiers));
}

function supportsButtonParameters(capability: ButtonActions, actionId: string, values: unknown): boolean {
  const definitions = capability.parameters;
  if (!Array.isArray(definitions) || !record(values) || typeof actionId !== 'string'
    || definitions.some(definition => !definition || typeof definition.actionId !== 'string' || !definition.actionId)
    || new Set(definitions.map(definition => definition.actionId)).size !== definitions.length
    || definitions.some(definition => definition.actionId === capability.keyboard?.actionId || definition.actionId === capability.macro?.actionId)) return false;
  const fields = definitions.find(definition => definition.actionId === actionId)?.fields;
  if (!Array.isArray(fields) || !fields.length || fields.some(field => !field || typeof field.key !== 'string' || !field.key)
    || new Set(fields.map(field => field.key)).size !== fields.length || Object.keys(values).length !== fields.length) return false;
  return fields.every(field => Object.hasOwn(values, field.key) && validField(field, values[field.key]));
}

function buttonContext(state: DeviceRuntimeState, id: number) {
  const capability = state.buttonActions;
  if (!capability || !integer(id) || id < 1 || id > 32) return null;
  const buttons = capability.buttons.filter(button => button.id === id);
  const actions = capability.actions.map(action => action.id);
  if (buttons.length !== 1 || new Set(actions).size !== actions.length
    || typeof buttons[0].current !== 'string' || !buttons[0].current) return null;
  // A raw current assignment may be outside the implemented action vocabulary.
  // It remains visible as an opaque value; only the requested replacement must
  // belong to the adapter's advertised actions and this button's permissions.
  const button = buttons[0];
  if (capability.parameters !== undefined && (!Array.isArray(capability.parameters)
    || capability.parameters.some(definition => !definition || typeof definition.actionId !== 'string' || !definition.actionId))) return null;
  if (button.current === capability.keyboard?.actionId && !supportsKeyboardBinding(capability.keyboard, button.keyboard)) return null;
  if (button.current === capability.macro?.actionId && !validMacroBinding(state, button.macro, false)) return null;
  if (capability.parameters?.some(definition => definition.actionId === button.current)
    && !supportsButtonParameters(capability, button.current, button.parameters)) return null;
  return { capability, button, actions };
}

function validField(field: Omit<DeviceSettingGroup['fields'][number], 'current'>, value: unknown): boolean {
  if (!finite(value)) return false;
  if (field.kind === 'boolean') return (value === 0 || value === 1)
    && (!field.options || field.options.length > 0 && field.options.every(option => option === 0 || option === 1) && field.options.includes(value));
  if (field.kind !== 'number') return false;
  if (field.options) return field.options.length > 0 && field.options.every(finite) && field.options.includes(value);
  if (!finite(field.min) || !finite(field.max) || !finite(field.step) || field.step <= 0 || field.min > field.max) return false;
  const steps = (value - field.min) / field.step;
  return value >= field.min && value <= field.max && Math.abs(steps - Math.round(steps)) < 1e-8;
}

/** Explicit DPI lists describe nonuniform hardware grids without rounding input. */
export function validDpiTableValue(range: DeviceDpiTable | undefined, value: unknown): boolean {
  if (!range || !integer(range.min) || !integer(range.max) || !integer(range.step)
    || range.min <= 0 || range.min > range.max || range.step <= 0
    || !integer(value) || value < range.min || value > range.max) return false;
  if (range.values === undefined) return (value - range.min) % range.step === 0;
  const values = range.values;
  return Array.isArray(values) && values.length > 0
    && Array.from(values).every((entry, index) => integer(entry) && entry >= range.min && entry <= range.max
      && (index === 0 || entry > values[index - 1]))
    && values.includes(value);
}

/** Validate complete semantic payloads against the most recent device capabilities. */
export function canApplyHardwareCommand(state: DeviceRuntimeState | null, command: HardwareCommand): boolean {
  if (!state || state.writeMode === 'read-only' || !command) return false;
  if (command.kind === 'buttonAction') {
    const context = buttonContext(state, command.button);
    return !!context && typeof command.actionId === 'string' && command.actionId !== context.capability.keyboard?.actionId && command.actionId !== context.capability.macro?.actionId
      && !context.capability.parameters?.some(definition => definition.actionId === command.actionId)
      && context.actions.includes(command.actionId) && context.button.options.includes(command.actionId);
  }
  if (command.kind === 'buttonParameters') {
    const context = buttonContext(state, command.button);
    return !!context && context.actions.includes(command.actionId) && context.button.options.includes(command.actionId)
      && supportsButtonParameters(context.capability, command.actionId, command.values);
  }
  if (command.kind === 'keyboardBinding') {
    const context = buttonContext(state, command.button);
    const keyboard = context?.capability.keyboard;
    return !!context && !!keyboard && context.actions.includes(keyboard.actionId) && context.button.options.includes(keyboard.actionId)
      && supportsKeyboardBinding(keyboard, command.binding);
  }
  if (command.kind === 'macro') return canReplaceMacro(state, command.slot, command.events);
  if (command.kind === 'deleteMacro') return canDeleteMacro(state, command.slot);
  if (command.kind === 'macroBinding') {
    const context = buttonContext(state, command.button);
    const macro = context?.capability.macro;
    return !!context && !!macro && context.actions.includes(macro.actionId) && context.button.options.includes(macro.actionId) && (!context.button.macroSlots || context.button.macroSlots.includes(command.binding.slot)) && validMacroBinding(state, command.binding, true);
  }
  if (command.kind === 'dpiColor') {
    const colors = state.dpiColors?.colors;
    return !!colors?.length && colors.length <= 32 && colors.every(validColor) && integer(command.stage) && command.stage >= 1 && command.stage <= colors.length && validColor(command.color);
  }
  if (command.kind === 'settingGroup') {
    if (typeof command.groupId !== 'string' || !record(command.values)) return false;
    const matches = state.settingGroups?.filter(group => group.id === command.groupId);
    if (matches?.length !== 1) return false;
    const fields = matches[0].fields;
    const keys = Object.keys(command.values);
    return fields.length > 0 && keys.length === fields.length && new Set(fields.map(field => field.key)).size === fields.length
      && fields.every(field => Object.hasOwn(command.values, field.key) && validField(field, field.current) && validField(field, command.values[field.key]));
  }
  if (command.kind === 'dpiTable') {
    const range = state.dpiTable;
    const current = state.telemetry?.dpiStages;
    const stages = command.stages;
    if (!range || !Array.isArray(stages) || !current?.length || !integer(range.min) || !integer(range.max) || !integer(range.step)
      || range.min <= 0 || range.min > range.max || range.step <= 0
      || !integer(range.minStages) || !integer(range.maxStages) || range.minStages < 1 || range.maxStages < range.minStages || range.maxStages > 32
      || !['independent', 'linked'].includes(range.axes)) return false;
    const validAxis = (value: unknown) => validDpiTableValue(range, value);
    const validRows = (rows: { x: number; y: number }[]) => rows.length >= range.minStages && rows.length <= range.maxStages
      && Array.from(rows).every(row => !!row && validAxis(row.x) && validAxis(row.y) && (range.axes === 'independent' || row.x === row.y));
    if (!validRows(current) || !validRows(stages)) return false;
    const observedActive = [];
    if (state.activeDpiStage !== undefined) observedActive.push(state.activeDpiStage?.current);
    if (state.telemetry?.activeStage !== undefined) observedActive.push(state.telemetry.activeStage);
    // A fixed stored table cannot remove a possibly active slot. Missing active
    // telemetry is therefore safe only when both tables retain that exact size.
    // Supplied invalid observations remain invalid; never replace them with a default.
    if (!observedActive.length) return range.minStages === range.maxStages
      && current.length === range.minStages && stages.length === range.minStages;
    return observedActive.every(active => integer(active) && active >= 1 && active <= current.length && active <= stages.length);
  }
  return false;
}

export function hasHardwareCommandChange(state: DeviceRuntimeState | null, command: HardwareCommand): boolean {
  if (!canApplyHardwareCommand(state, command)) return false;
  if (command.kind === 'buttonAction') return state!.buttonActions!.buttons.find(button => button.id === command.button)!.current !== command.actionId;
  if (command.kind === 'buttonParameters') {
    const button = state!.buttonActions!.buttons.find(button => button.id === command.button)!;
    return button.current !== command.actionId || Object.entries(command.values).some(([key, value]) => button.parameters?.[key] !== value);
  }
  if (command.kind === 'macro') return hasMacroDraftChange(state, command.slot, command.events);
  if (command.kind === 'deleteMacro') return true;
  if (command.kind === 'macroBinding') {
    const capability = state!.buttonActions!;
    const button = capability.buttons.find(button => button.id === command.button)!;
    return button.current !== capability.macro!.actionId || button.macro?.slot !== command.binding.slot || button.macro?.mode !== command.binding.mode || button.macro?.repeat !== command.binding.repeat;
  }
  if (command.kind === 'keyboardBinding') {
    const capability = state!.buttonActions!;
    const button = capability.buttons.find(button => button.id === command.button)!;
    return button.current !== capability.keyboard!.actionId || button.keyboard?.usage !== command.binding.usage || button.keyboard?.modifiers !== command.binding.modifiers;
  }
  if (command.kind === 'dpiColor') {
    const current = state!.dpiColors!.colors[command.stage - 1];
    return current.r !== command.color.r || current.g !== command.color.g || current.b !== command.color.b;
  }
  if (command.kind === 'settingGroup') {
    return state!.settingGroups!.find(group => group.id === command.groupId)!.fields.some(field => command.values[field.key] !== field.current);
  }
  const current = state!.telemetry!.dpiStages!;
  return current.length !== command.stages.length || command.stages.some((stage, index) => stage.x !== current[index]?.x || stage.y !== current[index]?.y);
}

export function canDispatchHardwareCommand(state: DeviceRuntimeState | null, session: MouseSession | null, command: HardwareCommand): boolean {
  if (!session || !hasHardwareCommandChange(state, command)) return false;
  if (command.kind === 'macro') return typeof session.setMacro === 'function';
  if (command.kind === 'deleteMacro') return typeof session.deleteMacro === 'function';
  if (command.kind === 'macroBinding') return typeof session.setMacroBinding === 'function';
  if (command.kind === 'keyboardBinding') return typeof session.setKeyboardBinding === 'function';
  if (command.kind === 'buttonParameters') return typeof session.setButtonParameters === 'function';
  return command.kind === 'settingGroup' ? typeof session.setSettingGroup === 'function' : command.kind === 'dpiColor' ? typeof session.setDpiColor === 'function' : command.kind === 'buttonAction' ? typeof session.setButtonAction === 'function' : typeof session.setDpiTable === 'function';
}

/** Adapters re-read and validate their allowlisted settings before writing to hardware. */
export function performHardwareCommand(session: MouseSession, command: HardwareCommand): Promise<DeviceRuntimeState> {
  if (command?.kind === 'buttonParameters' && integer(command.button) && command.button >= 1 && command.button <= 32
    && typeof command.actionId === 'string' && command.actionId.length > 0 && command.actionId.length <= 100
    && record(command.values) && Object.keys(command.values).length > 0 && Object.values(command.values).every(finite)
    && typeof session.setButtonParameters === 'function') {
    return session.setButtonParameters(command.button, command.actionId, { ...command.values }, { confirm: true });
  }
  if (command?.kind === 'macro' && integer(command.slot) && command.slot >= 1 && command.slot <= 0xffff
    && Array.isArray(command.events) && command.events.length > 0 && command.events.every(isMacroEvent) && typeof session.setMacro === 'function') {
    return session.setMacro(command.slot, command.events.map(event => ({ ...event })), { confirm: true });
  }
  if (command?.kind === 'deleteMacro' && integer(command.slot) && command.slot >= 1 && command.slot <= 0xffff && typeof session.deleteMacro === 'function') {
    return session.deleteMacro(command.slot, { confirm: true });
  }
  if (command?.kind === 'macroBinding' && integer(command.button) && command.button >= 1 && command.button <= 32
    && record(command.binding) && integer(command.binding.slot) && command.binding.slot >= 1 && command.binding.slot <= 0xffff
    && ['repeat', 'hold', 'toggle'].includes(command.binding.mode) && integer(command.binding.repeat) && command.binding.repeat >= 1
    && typeof session.setMacroBinding === 'function') {
    return session.setMacroBinding(command.button, { slot: command.binding.slot, mode: command.binding.mode, repeat: command.binding.repeat }, { confirm: true });
  }
  if (command?.kind === 'keyboardBinding' && integer(command.button) && command.button >= 1 && command.button <= 32
    && validKeyboardBinding(command.binding) && typeof session.setKeyboardBinding === 'function') {
    return session.setKeyboardBinding(command.button, { usage: command.binding.usage, modifiers: command.binding.modifiers }, { confirm: true });
  }
  if (command?.kind === 'buttonAction' && integer(command.button) && command.button >= 1 && command.button <= 32
    && typeof command.actionId === 'string' && command.actionId.length > 0 && command.actionId.length <= 100 && typeof session.setButtonAction === 'function') {
    return session.setButtonAction(command.button, command.actionId, { confirm: true });
  }
  if (command?.kind === 'dpiColor' && integer(command.stage) && command.stage >= 1 && command.stage <= 32 && validColor(command.color) && typeof session.setDpiColor === 'function') {
    return session.setDpiColor(command.stage, { r: command.color.r, g: command.color.g, b: command.color.b }, { confirm: true });
  }
  if (command?.kind === 'settingGroup' && typeof command.groupId === 'string' && command.groupId.length > 0
    && record(command.values) && Object.keys(command.values).length > 0 && Object.values(command.values).every(finite)
    && typeof session.setSettingGroup === 'function') {
    return session.setSettingGroup(command.groupId, { ...command.values }, { confirm: true });
  }
  if (command?.kind === 'dpiTable' && Array.isArray(command.stages) && command.stages.length >= 1 && command.stages.length <= 32
    && command.stages.every(stage => !!stage && integer(stage.x) && stage.x > 0 && integer(stage.y) && stage.y > 0)
    && typeof session.setDpiTable === 'function') {
    return session.setDpiTable(command.stages.map(stage => ({ x: stage.x, y: stage.y })), { confirm: true });
  }
  return Promise.reject(new Error('当前会话尚未提供此设置操作，或设置内容无效。'));
}
