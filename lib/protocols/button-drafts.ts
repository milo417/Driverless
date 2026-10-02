import type { DeviceRuntimeState } from './runtime';
import type { DeviceKeyboardBinding, DeviceMacroBinding } from './settings-types';
import type { HardwareCommand } from './hardware-commands';
import { canApplyHardwareCommand, hasHardwareCommandChange } from './hardware-commands';
import { macroDraftScope } from './macro-drafts';

export type ButtonDraftSource = NonNullable<DeviceRuntimeState['buttonActions']>['buttons'][number];
export interface ButtonDraftValues {
  value: string;
  binding: DeviceKeyboardBinding;
  macroBinding: DeviceMacroBinding;
  parameterDrafts: Record<string, Record<string, number>>;
}
export interface ButtonDraft {
  baseline: string;
  scope: string;
  values: ButtonDraftValues;
}
export type ButtonDraftCache = Map<number, ButtonDraft>;
export const buttonDraftScope = macroDraftScope;
const retained = new WeakMap<object, ButtonDraftCache>();

/** Survives a panel remount for this HID object; identical USB IDs do not share it. */
export function retainedButtonDraftsFor(device: object): ButtonDraftCache {
  let cache = retained.get(device);
  if (!cache) {
    cache = new Map();
    retained.set(device, cache);
  }
  return cache;
}

export function buttonDraftBaseline(button: ButtonDraftSource): string {
  return JSON.stringify([button.current, button.keyboard, button.macro, button.parameters]);
}

export function buttonDraftValues(button: ButtonDraftSource): ButtonDraftValues {
  return {
    value: button.current,
    binding: button.keyboard ? { ...button.keyboard } : { usage: -1, modifiers: 0 },
    macroBinding: button.macro
      ? { ...button.macro }
      : { slot: button.macroSlots?.length === 1 ? button.macroSlots[0] : -1, mode: 'repeat', repeat: 1 },
    parameterDrafts: button.parameters ? { [button.current]: { ...button.parameters } } : {}
  };
}

export function rememberButtonDraft(
  cache: ButtonDraftCache,
  button: ButtonDraftSource,
  scope: string,
  values: ButtonDraftValues
): void {
  const previous = cache.get(button.id);
  cache.set(button.id, {
    baseline: previous?.baseline ?? buttonDraftBaseline(button),
    scope: previous?.scope ?? scope,
    values: structuredClone(values)
  });
}

export function buttonDraftHasConflict(
  draft: ButtonDraft | undefined,
  button: ButtonDraftSource,
  scope: string
): boolean {
  return !!draft && (draft.scope !== scope || draft.baseline !== buttonDraftBaseline(button));
}

/** This acknowledges the current target without sending any device command. */
export function reviewButtonDraft(cache: ButtonDraftCache, button: ButtonDraftSource, scope: string): void {
  const draft = cache.get(button.id);
  if (draft) cache.set(button.id, { ...draft, baseline: buttonDraftBaseline(button), scope });
}

/** Only the submitted revision may be cleared, after its own verified readback. */
export function confirmButtonDraftWrite(
  cache: ButtonDraftCache,
  button: number,
  submitted: ButtonDraft,
  command: HardwareCommand,
  next: DeviceRuntimeState,
  sessionId: string
): boolean {
  if (
    !('button' in command) ||
    command.button !== button ||
    cache.get(button) !== submitted ||
    submitted.scope !== buttonDraftScope(next, sessionId) ||
    !canApplyHardwareCommand(next, command) ||
    hasHardwareCommandChange(next, command)
  )
    return false;
  cache.delete(button);
  return true;
}
