import type { DeviceRuntimeState } from '../runtime';
import type { SettingKey } from './device-error';

/** What a write changes: the setting, and for per-item settings the stage, button, macro slot or group id. */
export interface WriteTarget { setting: SettingKey; item?: number | string }

type Capability = (state: DeviceRuntimeState, item?: number | string) => boolean;

const hasButton = (state: DeviceRuntimeState, item?: number | string) =>
  item === undefined || !!state.buttonActions?.buttons.some(button => button.id === item);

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
  activeDpiStage: (state, item) => !!state.activeDpiStage && (item === undefined || state.activeDpiStage.options.some(stage => stage === item)),
  dpiStage: (state, item) => {
    if (state.dpiControl) return true;
    if (item === undefined) return !!(state.dpiStageControls || state.dpi?.editableStages?.length);
    return !!(state.dpiStageControls?.stages.some(row => row.stage === item) || state.dpi?.editableStages?.some(stage => stage === item));
  },
  motionSync: state => !!state.motionSync,
  angleSnapping: state => !!state.angleSnapping,
  angleTuning: state => !!state.angleTuning,
  sleepTimeout: state => !!state.sleepTimeout,
  buttonMapping: (state, item) => !!state.buttonMappings && (item === undefined || state.buttonMappings.buttons.some(button => button.id === item)),
  dpiTable: state => !!state.dpiTable,
  dpiColor: (state, item) => !!state.dpiColors && (item === undefined || typeof item === 'number' && item >= 1 && item <= state.dpiColors.colors.length),
  buttonAction: (state, item) => !!state.buttonActions && hasButton(state, item),
  keyboardBinding: (state, item) => !!state.buttonActions?.keyboard && hasButton(state, item),
  buttonParameters: (state, item) => !!state.buttonActions?.parameters && hasButton(state, item),
  macro: (state, item) => !!state.macros && (item === undefined || state.macros.slots.some(slot => slot.id === item)),
  macroBinding: (state, item) => !!state.buttonActions?.macro && hasButton(state, item),
  settingGroup: (state, item) => !!state.settingGroups && (item === undefined || state.settingGroups.some(group => group.id === item)),
};

/** Why a write must not send anything, or undefined when it may. */
export function writeRefusal(state: DeviceRuntimeState | undefined, target: WriteTarget): 'not-connected' | 'read-only' | 'unavailable' | undefined {
  if (!state) return 'not-connected';
  if (state.writeMode === 'read-only') return 'read-only';
  if (!SETTING_CAPABILITY[target.setting](state, target.item)) return 'unavailable';
  return undefined;
}
