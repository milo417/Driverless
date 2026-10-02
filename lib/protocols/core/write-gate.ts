import type { DeviceRuntimeState } from '../runtime';
import type { SettingKey } from './device-error';

/** What a write changes: the setting, and for per-item settings the stage, button, macro slot or group id. */
export interface WriteTarget {
  setting: SettingKey;
  item?: number | string;
}

export type WriteRefusal = 'not-connected' | 'read-only' | 'unavailable';

type Item = number | string | undefined;
type Capability = (state: DeviceRuntimeState, item?: Item) => boolean;

/** True when no item is named, or when the named item is one of `ids`. */
function hasItem(ids: readonly (number | string)[], item: Item): boolean {
  return item === undefined || ids.some(id => id === item);
}

const idsOf = (rows: readonly { id: number | string }[]) => rows.map(row => row.id);

const buttonIds = (state: DeviceRuntimeState) => idsOf(state.buttonActions?.buttons ?? []);

/** True when no item is named, or when it is a stage number from 1 to `count` (DPI stage colors). */
function hasStageNumber(item: Item, count: number): boolean {
  return item === undefined || (typeof item === 'number' && item >= 1 && item <= count);
}

/** A DPI stage: any stage when the device takes a free DPI value, otherwise a listed or editable stage. */
function hasDpiStage(state: DeviceRuntimeState, item: Item): boolean {
  if (state.dpiControl) return true;
  const listed = state.dpiStageControls?.stages.map(row => row.stage) ?? [];
  const editable = state.dpi?.editableStages ?? [];
  if (item === undefined) return !!state.dpiStageControls || editable.length > 0;
  return hasItem(listed, item) || hasItem(editable, item);
}

/**
 * Whether the last shown state offers a setting, and the item when one is named.
 * Presence only: value ranges stay with control-actions.ts, hardware-commands.ts
 * and the family. These mirror the capabilities those two files read.
 */
export const SETTING_CAPABILITY: Record<SettingKey, Capability> = {
  dpi: state => !!(state.dpi || state.dpiControl),
  pollingRate: state => !!state.pollingRate,
  liftOffDistance: state => !!state.liftOffDistance,
  debounce: state => !!state.debounce,
  activeDpiStage: (state, item) => !!state.activeDpiStage && hasItem(state.activeDpiStage.options, item),
  dpiStage: hasDpiStage,
  motionSync: state => !!state.motionSync,
  angleSnapping: state => !!state.angleSnapping,
  angleTuning: state => !!state.angleTuning,
  sleepTimeout: state => !!state.sleepTimeout,
  buttonMapping: (state, item) =>
    !!state.buttonMappings && hasItem(idsOf(state.buttonMappings.buttons), item),
  dpiTable: state => !!state.dpiTable,
  dpiColor: (state, item) => !!state.dpiColors && hasStageNumber(item, state.dpiColors.colors.length),
  buttonAction: (state, item) => !!state.buttonActions && hasItem(buttonIds(state), item),
  keyboardBinding: (state, item) => !!state.buttonActions?.keyboard && hasItem(buttonIds(state), item),
  buttonParameters: (state, item) => !!state.buttonActions?.parameters && hasItem(buttonIds(state), item),
  macro: (state, item) => !!state.macros && hasItem(idsOf(state.macros.slots), item),
  macroBinding: (state, item) => !!state.buttonActions?.macro && hasItem(buttonIds(state), item),
  settingGroup: (state, item) => !!state.settingGroups && hasItem(idsOf(state.settingGroups), item)
};

/** Why a write must not send anything, or undefined when it may. */
export function writeRefusal(
  state: DeviceRuntimeState | undefined,
  target: WriteTarget
): WriteRefusal | undefined {
  if (!state) return 'not-connected';
  if (state.writeMode === 'read-only') return 'read-only';
  if (!SETTING_CAPABILITY[target.setting](state, target.item)) return 'unavailable';
  return undefined;
}
