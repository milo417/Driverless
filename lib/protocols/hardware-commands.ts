import type { WriteResult } from './write-result';
import type { DeviceRuntimeState, MouseSession } from './runtime';
import type {
  DeviceKeyboardBinding,
  DeviceMacroBinding,
  DeviceMacroEvent,
  DeviceSettingGroup
} from './settings-types';
import { canDeleteMacro, canReplaceMacro, hasMacroDraftChange, validMacroBinding } from './macro-actions';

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
const record = (value: unknown): value is Record<string, number> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const validColor = (color: { r: number; g: number; b: number } | undefined): boolean =>
  !!color && [color.r, color.g, color.b].every(value => integer(value) && value >= 0 && value <= 255);

type ButtonActions = NonNullable<DeviceRuntimeState['buttonActions']>;
function validKeyboardBinding(binding: DeviceKeyboardBinding | undefined): boolean {
  return (
    record(binding) &&
    Object.keys(binding).length === 2 &&
    Object.hasOwn(binding, 'usage') &&
    Object.hasOwn(binding, 'modifiers') &&
    integer(binding.usage) &&
    binding.usage >= 0 &&
    binding.usage <= 0xffff &&
    integer(binding.modifiers) &&
    binding.modifiers >= 0 &&
    binding.modifiers <= 0xff
  );
}

function supportsKeyboardBinding(
  keyboard: ButtonActions['keyboard'],
  binding: DeviceKeyboardBinding | undefined
): boolean {
  if (
    !keyboard ||
    !validKeyboardBinding(binding) ||
    typeof keyboard.actionId !== 'string' ||
    !keyboard.actionId ||
    (binding!.usage === 0 && binding!.modifiers === 0) ||
    !integer(keyboard.modifierMask) ||
    keyboard.modifierMask < 0 ||
    keyboard.modifierMask > 0xff ||
    !keyboard.usages.length ||
    !keyboard.usages.every(key => integer(key.usage) && key.usage >= 0 && key.usage <= 0xffff)
  )
    return false;
  const usages = keyboard.usages.map(key => key.usage);
  const modifiers = keyboard.modifierOptions;
  return (
    new Set(usages).size === usages.length &&
    usages.includes(binding!.usage) &&
    (binding!.modifiers & ~keyboard.modifierMask) === 0 &&
    (modifiers === undefined ||
      (modifiers.length > 0 &&
        new Set(modifiers).size === modifiers.length &&
        modifiers.every(
          value => integer(value) && value >= 0 && value <= 255 && (value & ~keyboard.modifierMask) === 0
        ) &&
        modifiers.includes(binding!.modifiers)))
  );
}

function supportsButtonParameters(capability: ButtonActions, actionId: string, values: unknown): boolean {
  const definitions = capability.parameters;
  if (
    !Array.isArray(definitions) ||
    !record(values) ||
    typeof actionId !== 'string' ||
    definitions.some(
      definition => !definition || typeof definition.actionId !== 'string' || !definition.actionId
    ) ||
    new Set(definitions.map(definition => definition.actionId)).size !== definitions.length ||
    definitions.some(
      definition =>
        definition.actionId === capability.keyboard?.actionId ||
        definition.actionId === capability.macro?.actionId
    )
  )
    return false;
  const fields = definitions.find(definition => definition.actionId === actionId)?.fields;
  if (
    !Array.isArray(fields) ||
    !fields.length ||
    fields.some(field => !field || typeof field.key !== 'string' || !field.key) ||
    new Set(fields.map(field => field.key)).size !== fields.length ||
    Object.keys(values).length !== fields.length
  )
    return false;
  return fields.every(field => Object.hasOwn(values, field.key) && validField(field, values[field.key]));
}

function buttonContext(state: DeviceRuntimeState, id: number) {
  const capability = state.buttonActions;
  if (!capability || !integer(id) || id < 1 || id > 32) return null;
  const buttons = capability.buttons.filter(button => button.id === id);
  const actions = capability.actions.map(action => action.id);
  if (
    buttons.length !== 1 ||
    new Set(actions).size !== actions.length ||
    typeof buttons[0].current !== 'string' ||
    !buttons[0].current
  )
    return null;
  // A raw current assignment may be outside the implemented action vocabulary.
  // It remains visible as an opaque value; only the requested replacement must
  // belong to the adapter's advertised actions and this button's permissions.
  const button = buttons[0];
  if (
    capability.parameters !== undefined &&
    (!Array.isArray(capability.parameters) ||
      capability.parameters.some(
        definition => !definition || typeof definition.actionId !== 'string' || !definition.actionId
      ))
  )
    return null;
  if (
    button.current === capability.keyboard?.actionId &&
    !supportsKeyboardBinding(capability.keyboard, button.keyboard)
  )
    return null;
  if (button.current === capability.macro?.actionId && !validMacroBinding(state, button.macro, false))
    return null;
  if (
    capability.parameters?.some(definition => definition.actionId === button.current) &&
    !supportsButtonParameters(capability, button.current, button.parameters)
  )
    return null;
  return { capability, button, actions };
}

function validField(field: Omit<DeviceSettingGroup['fields'][number], 'current'>, value: unknown): boolean {
  if (!finite(value)) return false;
  if (field.kind === 'boolean')
    return (
      (value === 0 || value === 1) &&
      (!field.options ||
        (field.options.length > 0 &&
          field.options.every(option => option === 0 || option === 1) &&
          field.options.includes(value)))
    );
  if (field.kind !== 'number') return false;
  if (field.options)
    return field.options.length > 0 && field.options.every(finite) && field.options.includes(value);
  if (
    !finite(field.min) ||
    !finite(field.max) ||
    !finite(field.step) ||
    field.step <= 0 ||
    field.min > field.max
  )
    return false;
  const steps = (value - field.min) / field.step;
  return value >= field.min && value <= field.max && Math.abs(steps - Math.round(steps)) < 1e-8;
}

/** Validate complete semantic payloads against the most recent device capabilities. */
export function canApplyHardwareCommand(state: DeviceRuntimeState | null, command: HardwareCommand): boolean {
  if (!state || state.writeMode === 'read-only' || !command) return false;
  if (command.kind === 'buttonAction') {
    const context = buttonContext(state, command.button);
    return (
      !!context &&
      typeof command.actionId === 'string' &&
      command.actionId !== context.capability.keyboard?.actionId &&
      command.actionId !== context.capability.macro?.actionId &&
      !context.capability.parameters?.some(definition => definition.actionId === command.actionId) &&
      context.actions.includes(command.actionId) &&
      context.button.options.includes(command.actionId)
    );
  }
  if (command.kind === 'buttonParameters') {
    const context = buttonContext(state, command.button);
    return (
      !!context &&
      context.actions.includes(command.actionId) &&
      context.button.options.includes(command.actionId) &&
      supportsButtonParameters(context.capability, command.actionId, command.values)
    );
  }
  if (command.kind === 'keyboardBinding') {
    const context = buttonContext(state, command.button);
    const keyboard = context?.capability.keyboard;
    return (
      !!context &&
      !!keyboard &&
      context.actions.includes(keyboard.actionId) &&
      context.button.options.includes(keyboard.actionId) &&
      supportsKeyboardBinding(keyboard, command.binding)
    );
  }
  if (command.kind === 'macro') return canReplaceMacro(state, command.slot, command.events);
  if (command.kind === 'deleteMacro') return canDeleteMacro(state, command.slot);
  if (command.kind === 'macroBinding') {
    const context = buttonContext(state, command.button);
    const macro = context?.capability.macro;
    return (
      !!context &&
      !!macro &&
      context.actions.includes(macro.actionId) &&
      context.button.options.includes(macro.actionId) &&
      (!context.button.macroSlots || context.button.macroSlots.includes(command.binding.slot)) &&
      validMacroBinding(state, command.binding, true)
    );
  }
  if (command.kind === 'dpiColor') {
    const colors = state.dpiColors?.colors;
    return (
      !!colors?.length &&
      colors.length <= 32 &&
      colors.every(validColor) &&
      integer(command.stage) &&
      command.stage >= 1 &&
      command.stage <= colors.length &&
      validColor(command.color)
    );
  }
  if (command.kind === 'settingGroup') {
    if (typeof command.groupId !== 'string' || !record(command.values)) return false;
    const matches = state.settingGroups?.filter(group => group.id === command.groupId);
    if (matches?.length !== 1) return false;
    const fields = matches[0].fields;
    const keys = Object.keys(command.values);
    return (
      fields.length > 0 &&
      keys.length === fields.length &&
      new Set(fields.map(field => field.key)).size === fields.length &&
      fields.every(
        field =>
          Object.hasOwn(command.values, field.key) &&
          validField(field, field.current) &&
          validField(field, command.values[field.key])
      )
    );
  }
  if (command.kind === 'dpiTable') {
    const range = state.dpiTable;
    const current = state.telemetry?.dpiStages;
    const stages = command.stages;
    if (
      !range ||
      !Array.isArray(stages) ||
      !current?.length ||
      !integer(range.min) ||
      !integer(range.max) ||
      !integer(range.step) ||
      range.min <= 0 ||
      range.min > range.max ||
      range.step <= 0 ||
      !integer(range.minStages) ||
      !integer(range.maxStages) ||
      range.minStages < 1 ||
      range.maxStages < range.minStages ||
      range.maxStages > 32 ||
      !['independent', 'linked'].includes(range.axes)
    )
      return false;
    const validAxis = (value: unknown) =>
      integer(value) && value >= range.min && value <= range.max && (value - range.min) % range.step === 0;
    const validRows = (rows: { x: number; y: number }[]) =>
      rows.length >= range.minStages &&
      rows.length <= range.maxStages &&
      rows.every(
        row =>
          !!row && validAxis(row.x) && validAxis(row.y) && (range.axes === 'independent' || row.x === row.y)
      );
    const active = state.activeDpiStage?.current ?? state.telemetry?.activeStage;
    return (
      validRows(current) &&
      validRows(stages) &&
      integer(active) &&
      active >= 1 &&
      active <= current.length &&
      active <= stages.length
    );
  }
  return false;
}

export function hasHardwareCommandChange(
  state: DeviceRuntimeState | null,
  command: HardwareCommand
): boolean {
  if (!canApplyHardwareCommand(state, command)) return false;
  if (command.kind === 'buttonAction')
    return (
      state!.buttonActions!.buttons.find(button => button.id === command.button)!.current !== command.actionId
    );
  if (command.kind === 'buttonParameters') {
    const button = state!.buttonActions!.buttons.find(button => button.id === command.button)!;
    return (
      button.current !== command.actionId ||
      Object.entries(command.values).some(([key, value]) => button.parameters?.[key] !== value)
    );
  }
  if (command.kind === 'macro') return hasMacroDraftChange(state, command.slot, command.events);
  if (command.kind === 'deleteMacro') return true;
  if (command.kind === 'macroBinding') {
    const capability = state!.buttonActions!;
    const button = capability.buttons.find(button => button.id === command.button)!;
    return (
      button.current !== capability.macro!.actionId ||
      button.macro?.slot !== command.binding.slot ||
      button.macro?.mode !== command.binding.mode ||
      button.macro?.repeat !== command.binding.repeat
    );
  }
  if (command.kind === 'keyboardBinding') {
    const capability = state!.buttonActions!;
    const button = capability.buttons.find(button => button.id === command.button)!;
    return (
      button.current !== capability.keyboard!.actionId ||
      button.keyboard?.usage !== command.binding.usage ||
      button.keyboard?.modifiers !== command.binding.modifiers
    );
  }
  if (command.kind === 'dpiColor') {
    const current = state!.dpiColors!.colors[command.stage - 1];
    return current.r !== command.color.r || current.g !== command.color.g || current.b !== command.color.b;
  }
  if (command.kind === 'settingGroup') {
    return state!
      .settingGroups!.find(group => group.id === command.groupId)!
      .fields.some(field => command.values[field.key] !== field.current);
  }
  const current = state!.telemetry!.dpiStages!;
  return (
    current.length !== command.stages.length ||
    command.stages.some((stage, index) => stage.x !== current[index]?.x || stage.y !== current[index]?.y)
  );
}

export function canDispatchHardwareCommand(
  state: DeviceRuntimeState | null,
  session: MouseSession | null,
  command: HardwareCommand
): boolean {
  if (!session || !hasHardwareCommandChange(state, command)) return false;
  if (command.kind === 'macro') return typeof session.setMacro === 'function';
  if (command.kind === 'deleteMacro') return typeof session.deleteMacro === 'function';
  if (command.kind === 'macroBinding') return typeof session.setMacroBinding === 'function';
  if (command.kind === 'keyboardBinding') return typeof session.setKeyboardBinding === 'function';
  if (command.kind === 'buttonParameters') return typeof session.setButtonParameters === 'function';
  return command.kind === 'settingGroup'
    ? typeof session.setSettingGroup === 'function'
    : command.kind === 'dpiColor'
      ? typeof session.setDpiColor === 'function'
      : command.kind === 'buttonAction'
        ? typeof session.setButtonAction === 'function'
        : typeof session.setDpiTable === 'function';
}

/** Call the one setter the command names. Adapters re-read and validate their allowlisted settings before writing to hardware. */
export function performHardwareCommand(
  session: MouseSession,
  command: HardwareCommand
): Promise<WriteResult> {
  const consent = { confirm: true } as const;
  const unsupported = () => Promise.reject(new Error('当前会话尚未提供此设置操作。'));
  switch (command.kind) {
    case 'settingGroup':
      return session.setSettingGroup
        ? session.setSettingGroup(command.groupId, command.values, consent)
        : unsupported();
    case 'dpiTable':
      return session.setDpiTable ? session.setDpiTable(command.stages, consent) : unsupported();
    case 'dpiColor':
      return session.setDpiColor ? session.setDpiColor(command.stage, command.color, consent) : unsupported();
    case 'buttonAction':
      return session.setButtonAction
        ? session.setButtonAction(command.button, command.actionId, consent)
        : unsupported();
    case 'keyboardBinding':
      return session.setKeyboardBinding
        ? session.setKeyboardBinding(command.button, command.binding, consent)
        : unsupported();
    case 'buttonParameters':
      return session.setButtonParameters
        ? session.setButtonParameters(command.button, command.actionId, command.values, consent)
        : unsupported();
    case 'macro':
      return session.setMacro ? session.setMacro(command.slot, command.events, consent) : unsupported();
    case 'deleteMacro':
      return session.deleteMacro ? session.deleteMacro(command.slot, consent) : unsupported();
    case 'macroBinding':
      return session.setMacroBinding
        ? session.setMacroBinding(command.button, command.binding, consent)
        : unsupported();
  }
}
