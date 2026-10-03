import type { DeviceRuntimeState } from './runtime';

/** Successful writes carry observations and, when established by the operation,
 * proof of an implicit target transition. Reads remain plain runtime state. */
export interface WriteResult<T = DeviceRuntimeState> {
  state: T;
  transition?: VerifiedTargetTransition;
}
export type TransitionIntent =
  | { kind: 'scalar'; setting: 'dpi'; value: number }
  | { kind: 'settingGroup'; groupId: string; values: Record<string, number> };
export interface VerifiedTargetTransition {
  intent: TransitionIntent;
  /** The first fresh observation, before this operation changed the target. */
  before: DeviceRuntimeState;
  fromTarget: string;
  /** Adapter-authored destination, not inferred from the final observation. */
  toTarget: string;
}

export function sameWriteIdentity(before: DeviceRuntimeState, after: DeviceRuntimeState): boolean {
  return (
    before.adapterId === after.adapterId &&
    before.model === after.model &&
    before.connection === after.connection
  );
}
function sameIntent(left: TransitionIntent, right: TransitionIntent): boolean {
  if (left.kind === 'scalar')
    return right.kind === 'scalar' && left.setting === right.setting && left.value === right.value;
  return (
    right.kind === 'settingGroup' &&
    left.groupId === right.groupId &&
    Object.keys(left.values).length === Object.keys(right.values).length &&
    Object.entries(left.values).every(
      ([key, value]) => Object.hasOwn(right.values, key) && right.values[key] === value
    )
  );
}
/** Shared causal proof. Draft owners additionally compare their captured source
 * rules/baseline and exact submitted input; unrelated telemetry is immaterial. */
export function verifiedWriteTransition(
  result: WriteResult,
  intent: TransitionIntent
): DeviceRuntimeState | undefined {
  const proof = result.transition;
  if (
    !proof ||
    !sameIntent(proof.intent, intent) ||
    !sameWriteIdentity(proof.before, result.state) ||
    proof.fromTarget !== proof.before.settingsTarget ||
    proof.toTarget !== result.state.settingsTarget ||
    proof.fromTarget === proof.toTarget
  )
    return undefined;
  return proof.before;
}
