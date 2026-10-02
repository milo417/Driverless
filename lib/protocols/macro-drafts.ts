import type { DeviceMacroEvent } from './settings-types';
import type { DeviceRuntimeState } from './runtime';
import type { HardwareCommand } from './hardware-commands';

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
