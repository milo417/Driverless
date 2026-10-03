import { verifiedWriteTransition, type WriteResult } from './write-result';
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
  matches: boolean,
  context?: { result: WriteResult; group: DeviceSettingGroup; values: Record<string, number> }
): boolean {
  if (!submitted || cache.get(key) !== submitted || !matches) return false;
  if (submitted.scope !== settingDraftScope(next, sessionId)) {
    if (!context || key !== `group:${context.group.id}`) return false;
    const before = verifiedWriteTransition(context.result, {
      kind: 'settingGroup',
      groupId: context.group.id,
      values: context.values
    });
    const beforeGroup = before?.settingGroups?.find(group => group.id === context.group.id);
    const afterGroup = context.result.state.settingGroups?.find(group => group.id === context.group.id);
    if (
      !before ||
      !beforeGroup ||
      !afterGroup ||
      settingDraftScope(next, sessionId) !== settingDraftScope(context.result.state, sessionId) ||
      submitted.scope !== settingDraftScope(settingGroupDraftState(before, beforeGroup), sessionId) ||
      submitted.baseline !== settingDraftBaseline(settingGroupDraftBaseline(beforeGroup)) ||
      settingDraftBaseline(submitted.value) !== settingDraftBaseline(settingGroupDraftBaseline(afterGroup)) ||
      settingGroupRule(context.group) !== settingGroupRule(beforeGroup) ||
      settingGroupRule(beforeGroup) !== settingGroupRule(afterGroup) ||
      Object.keys(context.values).length !== afterGroup.fields.length ||
      !afterGroup.fields.every(field => context.values[field.key] === field.current)
    )
      return false;
  }
  cache.delete(key);
  return true;
}

export function groupColorKeys(group: DeviceSettingGroup): string[] | null {
  if (!group.color) return null;
  const keys = [group.color.r, group.color.g, group.color.b];
  return new Set(keys).size === 3 &&
    keys.every(key => {
      const fields = group.fields.filter(field => field.key === key);
      const field = fields[0];
      return (
        fields.length === 1 &&
        field.kind === 'number' &&
        !field.options &&
        field.min === 0 &&
        field.max === 255 &&
        field.step === 1 &&
        Number.isInteger(field.current) &&
        field.current >= 0 &&
        field.current <= 255
      );
    })
    ? keys
    : null;
}

export const fieldsToHex = (values: Record<string, number>, keys: string[]) =>
  `#${keys.map(key => values[key].toString(16).padStart(2, '0')).join('')}`;

export function settingGroupDraftBaseline(group: DeviceSettingGroup) {
  const fields = Object.fromEntries(group.fields.map(field => [field.key, field.current]));
  const colorKeys = groupColorKeys(group);
  return { fields, color: colorKeys ? fieldsToHex(fields, colorKeys) : '' };
}

function settingGroupRule(group: DeviceSettingGroup): string {
  return JSON.stringify({
    id: group.id,
    draftScope: group.draftScope,
    color: group.color,
    fields: group.fields.map(({ key, kind, min, max, step, unit, options }) => ({
      key,
      kind,
      min,
      max,
      step,
      unit,
      options
    }))
  });
}
