import type { DeviceRuntimeState } from './runtime';
import type { DeviceSettingGroup } from './settings-types';
import { macroDraftScope } from './macro-drafts';

export interface SettingDraft {
  scope: string;
  baseline: string;
  value: unknown;
}
export type SettingDraftCache = Map<string, SettingDraft>;
const retained = new WeakMap<object, SettingDraftCache>();
/** Retain input when reconnecting the same granted HID object, never just matching IDs. */
export function retainedSettingDraftsFor(device: object): SettingDraftCache {
  let cache = retained.get(device);
  if (!cache) {
    cache = new Map();
    retained.set(device, cache);
  }
  return cache;
}
export const settingDraftScope = macroDraftScope;
export const settingDraftBaseline = (value: unknown): string => JSON.stringify(value);

export function settingGroupDraftState(
  state: DeviceRuntimeState,
  group: DeviceSettingGroup
): DeviceRuntimeState {
  if (group.draftScope !== 'device') return state;
  return { ...state, settingsTarget: undefined, telemetry: { ...state.telemetry, activeProfile: undefined } };
}

export function rememberSettingDraft(
  cache: SettingDraftCache,
  key: string,
  scope: string,
  baseline: unknown,
  value: unknown
): void {
  const previous = cache.get(key);
  const source = settingDraftBaseline(baseline);
  if (
    (!previous || (previous.scope === scope && previous.baseline === source)) &&
    settingDraftBaseline(value) === source
  )
    cache.delete(key);
  else
    cache.set(key, {
      scope: previous?.scope ?? scope,
      baseline: previous?.baseline ?? source,
      value: structuredClone(value)
    });
}
export function settingDraftHasConflict(
  draft: SettingDraft | undefined,
  scope: string,
  baseline: unknown
): boolean {
  return !!draft && (draft.scope !== scope || draft.baseline !== settingDraftBaseline(baseline));
}
export function reviewSettingDraft(
  cache: SettingDraftCache,
  key: string,
  scope: string,
  baseline: unknown
): void {
  const draft = cache.get(key);
  if (draft) cache.set(key, { ...draft, scope, baseline: settingDraftBaseline(baseline) });
}
/** An independently confirmed write may consume only the draft object it submitted. */
export function confirmSettingDraft(
  cache: SettingDraftCache,
  key: string,
  submitted: SettingDraft | undefined,
  next: DeviceRuntimeState,
  sessionId: string,
  matches: boolean
): boolean {
  if (
    !submitted ||
    cache.get(key) !== submitted ||
    submitted.scope !== settingDraftScope(next, sessionId) ||
    !matches
  )
    return false;
  cache.delete(key);
  return true;
}
