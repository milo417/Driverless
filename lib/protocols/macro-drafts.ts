import type { DeviceMacroEvent } from './settings-types';
import type { DeviceRuntimeState } from './runtime';
import type { HardwareCommand } from './hardware-commands';
import { isMacroEvent } from './macro-actions';

export interface MacroDraft {
  /** The source events the user started from, never a current device snapshot. */
  baseline: DeviceMacroEvent[];
  events: DeviceMacroEvent[];
  /** Session and configuration target of the source; never exported as user events. */
  scope?: string;
}
export type MacroDraftCache = Map<number, MacroDraft>;
const retained = new WeakMap<object, MacroDraftCache>();
const copyEvents = (events: DeviceMacroEvent[]): DeviceMacroEvent[] => events.map(event => ({ ...event }));
export const MAX_MACRO_DRAFT_FILE_BYTES = 1024 * 1024;
const MAX_IMPORTED_EVENTS = 4096;
export interface ImportedMacroDrafts {
  drafts: { slot: number; baseline: DeviceMacroEvent[]; events: DeviceMacroEvent[] }[];
  demo: boolean;
}

/** Own-format user intent only. No identity, scope, capability or write permission is imported. */
export function parseMacroDrafts(text: string): ImportedMacroDrafts {
  if (typeof text !== 'string' || text.length > MAX_MACRO_DRAFT_FILE_BYTES) throw new Error('size');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('format');
  }
  const exact = (value: unknown, keys: string[]): value is Record<string, unknown> =>
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every(key => Object.hasOwn(value, key));
  const demo = exact(value, ['schemaVersion', 'kind', 'drafts', 'demo', 'deviceWrite']);
  if (
    !exact(
      value,
      demo ? ['schemaVersion', 'kind', 'drafts', 'demo', 'deviceWrite'] : ['schemaVersion', 'kind', 'drafts']
    )
  )
    throw new Error('format');
  if (
    value.schemaVersion !== 1 ||
    value.kind !== 'driverless-macro-drafts' ||
    (demo && (value.demo !== true || value.deviceWrite !== false)) ||
    !Array.isArray(value.drafts) ||
    !value.drafts.length ||
    value.drafts.length > 256
  )
    throw new Error('format');
  const slots = new Set<number>();
  const drafts = value.drafts.map(draft => {
    if (
      !exact(draft, ['slot', 'baseline', 'events']) ||
      typeof draft.slot !== 'number' ||
      !Number.isSafeInteger(draft.slot) ||
      draft.slot < 1 ||
      draft.slot > 0xffff ||
      slots.has(draft.slot) ||
      !Array.isArray(draft.baseline) ||
      !Array.isArray(draft.events) ||
      draft.baseline.length > MAX_IMPORTED_EVENTS ||
      draft.events.length > MAX_IMPORTED_EVENTS ||
      !draft.baseline.every(isMacroEvent) ||
      !draft.events.every(isMacroEvent)
    )
      throw new Error('format');
    slots.add(draft.slot);
    return {
      slot: draft.slot,
      baseline: copyEvents(draft.baseline),
      events: copyEvents(draft.events)
    };
  });
  return { drafts, demo };
}

/** Stage only after explicit selection/overwrite acknowledgement; fresh review is still required. */
export function stageImportedMacroDraft(
  cache: MacroDraftCache,
  targetSlot: number,
  draft: ImportedMacroDrafts['drafts'][number]
): void {
  cache.set(targetSlot, {
    baseline: copyEvents(draft.baseline),
    events: copyEvents(draft.events)
  });
}
export const sameMacroEvents = (
  left: DeviceMacroEvent[] | undefined,
  right: DeviceMacroEvent[] | undefined
): boolean => JSON.stringify(left) === JSON.stringify(right);

/** Profile is a real storage bank on some adapters. Keep it separate from the
 * optional target label, and require review after reconnecting the same HID. */
export function macroDraftScope(state: DeviceRuntimeState, sessionId: string): string {
  return JSON.stringify([
    sessionId,
    state.adapterId,
    state.model,
    state.connection ?? null,
    state.settingsTarget ?? null,
    state.telemetry?.activeProfile ?? null
  ]);
}

export function macroDraftHasConflict(
  draft: MacroDraft | undefined,
  current: DeviceMacroEvent[] | undefined,
  scope: string
): boolean {
  return !!draft && (draft.scope !== scope || !sameMacroEvents(draft.baseline, current));
}

/** In-memory only; reconnecting another object with the same IDs does not inherit a draft. */
export function retainedMacroDraftsFor(device: object): MacroDraftCache {
  let cache = retained.get(device);
  if (!cache) {
    cache = new Map();
    retained.set(device, cache);
  }
  return cache;
}

/** Called only by a user edit. Keep the original baseline across further edits. */
export function rememberMacroDraft(
  cache: MacroDraftCache,
  slot: number,
  baseline: DeviceMacroEvent[],
  events: DeviceMacroEvent[],
  current: DeviceMacroEvent[] = baseline,
  scope?: string
): void {
  const previous = cache.get(slot);
  if (sameMacroEvents(events, current) && (!previous || previous.scope === scope)) {
    cache.delete(slot);
    return;
  }
  const sourceScope = previous ? previous.scope : scope;
  cache.set(slot, {
    baseline: copyEvents(previous?.baseline ?? baseline),
    events: copyEvents(events),
    ...(sourceScope === undefined ? {} : { scope: sourceScope })
  });
}

/** Explicitly acknowledge a newly read source before replacing it with a retained draft. */
export function reviewMacroDraft(
  cache: MacroDraftCache,
  slot: number,
  current: DeviceMacroEvent[],
  scope?: string
): void {
  const draft = cache.get(slot);
  if (!draft) return;
  if (sameMacroEvents(current, draft.events)) cache.delete(slot);
  else
    cache.set(slot, {
      baseline: copyEvents(current),
      events: copyEvents(draft.events),
      ...(scope === undefined ? {} : { scope })
    });
}

/** Run only after the active session accepts an independently verified write result. */
export function confirmMacroDraftWrite(
  cache: MacroDraftCache,
  command: HardwareCommand,
  state: DeviceRuntimeState,
  sessionId?: string
): void {
  if (command.kind !== 'macro' && command.kind !== 'deleteMacro') return;
  const draft = cache.get(command.slot),
    scope = sessionId === undefined ? undefined : macroDraftScope(state, sessionId);
  if (draft && draft.scope !== scope) return;
  const saved = state.macros?.slots.find(slot => slot.id === command.slot);
  if (!saved || !Array.isArray(saved.events)) return;
  if (command.kind === 'deleteMacro') {
    if (saved.byteLength === 0 && saved.events.length === 0) cache.delete(command.slot);
  } else {
    if (
      draft &&
      sameMacroEvents(draft.events, command.events) &&
      sameMacroEvents(saved.events, command.events)
    )
      cache.delete(command.slot);
  }
}

/** Export user drafts only: no hardware identity, telemetry or current firmware state. */
export function exportMacroDrafts(cache: MacroDraftCache, slots?: number[]) {
  return {
    schemaVersion: 1,
    kind: 'driverless-macro-drafts',
    drafts: [...cache]
      .filter(([slot]) => !slots || slots.includes(slot))
      .map(([slot, draft]) => ({
        slot,
        baseline: copyEvents(draft.baseline),
        events: copyEvents(draft.events)
      }))
  };
}
