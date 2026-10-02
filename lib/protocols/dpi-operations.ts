import type { DeviceRuntimeState } from './runtime';

export type DpiDomain =
  | { kind: 'grid'; min: number; max: number; step: number; origin: number }
  | { kind: 'values'; values: number[] };

export interface DpiBankTarget {
  kind: 'stored-bank';
  /** Unique to the adapter instance, never derived from VID/PID alone. */
  sessionId: string;
  /** Adapter-reported identity; not necessarily a unique physical-device ID. */
  deviceId: string;
  linkId: string;
  profileId: string;
  bankId: string;
}

export interface DpiSlot {
  id: string;
  stage: number;
  x: number;
  y?: number;
}
export interface DpiBankObservation {
  target: DpiBankTarget;
  enabledSlots: DpiSlot[];
  /** Missing means unknown; it must not default to the first stored slot. */
  activeSlotId?: string;
}
export type DpiScalarAxes = 'x-only' | 'linked-xy';
export interface DpiSlotRule {
  slotId: string;
  axes: DpiScalarAxes;
  domain: DpiDomain;
}
export interface DpiRevision {
  config: string;
  capability: string;
}
export interface DpiEditSlotOffer {
  kind: 'editSlot';
  id: string;
  target: DpiBankTarget;
  expected: DpiRevision;
  rule: DpiSlotRule;
  availability: { kind: 'ready' } | { kind: 'blocked'; reason: string };
}
/** Only stored-slot editing is migrated. Other DPI intents keep their own APIs. */
export interface DpiProjection {
  observed: DpiBankObservation | null;
  operations: DpiEditSlotOffer[];
}
export interface DpiOperationRequest {
  kind: 'editSlot';
  operationId: string;
  target: DpiBankTarget;
  expected: DpiRevision;
  args: { kind: 'x-only'; x: number } | { kind: 'linked-xy'; value: number };
  confirm: true;
}
/** The adapter may confirm only after independently reading and comparing the
 * requested changes and all preserved protocol fields. This makes no claim
 * about retention across a power cycle. */
export type DpiOperationResult =
  | { kind: 'confirmed'; state: DeviceRuntimeState; mutation: 'noop' | 'issued' }
  | { kind: 'rejected' | 'conflict'; reason: string }
  | { kind: 'uncertain'; reason: string; phase: 'write' | 'readback' };
export interface DpiOperationPort {
  describe(): DpiProjection;
  execute(request: DpiOperationRequest): Promise<DpiOperationResult>;
}
export class DpiOperationConflict extends Error {}

export function dpiTargetKey(target: DpiBankTarget): string {
  return JSON.stringify([
    target.sessionId,
    target.deviceId,
    target.linkId,
    target.kind,
    target.profileId,
    target.bankId
  ]);
}
export function dpiDomainContains(domain: DpiDomain, value: number): boolean {
  if (!Number.isInteger(value) || value <= 0) return false;
  if (domain.kind === 'values') return domain.values.includes(value);
  return (
    [domain.min, domain.max, domain.origin, domain.step].every(Number.isFinite) &&
    domain.step > 0 &&
    value >= domain.min &&
    value <= domain.max &&
    Number.isInteger((value - domain.origin) / domain.step)
  );
}
export function dpiRequestValue(request: DpiOperationRequest): number {
  return request.args.kind === 'x-only' ? request.args.x : request.args.value;
}
export function makeDpiSlotRequest(offer: DpiEditSlotOffer, value: number): DpiOperationRequest {
  return structuredClone({
    kind: 'editSlot',
    operationId: offer.id,
    target: offer.target,
    expected: offer.expected,
    args: offer.rule.axes === 'x-only' ? { kind: 'x-only', x: value } : { kind: 'linked-xy', value },
    confirm: true
  });
}
export function dpiRequestMatches(offer: DpiEditSlotOffer, request: DpiOperationRequest): boolean {
  return (
    request?.kind === 'editSlot' &&
    request.confirm === true &&
    request.operationId === offer.id &&
    request.target?.kind === 'stored-bank' &&
    dpiTargetKey(request.target) === dpiTargetKey(offer.target) &&
    request.expected?.config === offer.expected.config &&
    request.expected?.capability === offer.expected.capability &&
    offer.availability.kind === 'ready' &&
    request.args?.kind === offer.rule.axes &&
    dpiDomainContains(offer.rule.domain, dpiRequestValue(request))
  );
}
export function dpiSlotForOffer(projection: DpiProjection, offer: DpiEditSlotOffer): DpiSlot | undefined {
  const bank = projection.observed;
  return bank && dpiTargetKey(bank.target) === dpiTargetKey(offer.target)
    ? bank.enabledSlots.find(slot => slot.id === offer.rule.slotId)
    : undefined;
}
export function dpiSlotOffer(projection: DpiProjection, stage: number): DpiEditSlotOffer | undefined {
  const matches = projection.operations.filter(offer => dpiSlotForOffer(projection, offer)?.stage === stage);
  return matches.length === 1 ? matches[0] : undefined;
}
export function dpiSlotHasChange(projection: DpiProjection, offer: DpiEditSlotOffer, value: number): boolean {
  const slot = dpiSlotForOffer(projection, offer);
  return !!slot && (slot.x !== value || (offer.rule.axes === 'linked-xy' && slot.y !== value));
}

interface DpiRegistrationSnapshot {
  observed: DpiBankObservation;
  revision: DpiRevision;
  rules: DpiSlotRule[];
  blockedReason?: string;
}
/** A single registration generates offers, validates requests, and binds the
 * required transaction. The adapter calls revalidate inside its existing queue;
 * this layer never owns another HID lock or reconstructs raw protocol bytes. */
export function createDpiOperationRegistry(registration: {
  snapshot: () => DpiRegistrationSnapshot | null;
  write: (request: DpiOperationRequest, revalidate: () => DpiEditSlotOffer) => Promise<DpiOperationResult>;
}): DpiOperationPort {
  if (typeof registration.write !== 'function')
    throw new Error('A DPI operation requires a bound transaction.');
  const describe = (): DpiProjection => {
    const snapshot = registration.snapshot();
    if (!snapshot) return { observed: null, operations: [] };
    const { observed, revision, rules, blockedReason } = snapshot;
    const operations: DpiEditSlotOffer[] = rules
      .filter(rule => {
        const slots = observed.enabledSlots.filter(slot => slot.id === rule.slotId);
        return (
          slots.length === 1 &&
          Number.isInteger(slots[0].x) &&
          (rule.axes === 'x-only' || Number.isInteger(slots[0].y))
        );
      })
      .map(rule => ({
        kind: 'editSlot',
        id: `editSlot:${rule.slotId}`,
        target: observed.target,
        expected: revision,
        rule,
        availability: blockedReason ? { kind: 'blocked', reason: blockedReason } : { kind: 'ready' }
      }));
    if (new Set(operations.map(offer => offer.id)).size !== operations.length)
      throw new Error('Duplicate DPI operation IDs.');
    return structuredClone({ observed, operations });
  };
  const validate = (request: DpiOperationRequest): DpiEditSlotOffer => {
    const offer = describe().operations.find(offer => offer.id === request?.operationId);
    if (!offer || !dpiRequestMatches(offer, request))
      throw new DpiOperationConflict(
        'The DPI target, value or settings changed. Read and review this edit again.'
      );
    return offer;
  };
  return {
    describe,
    async execute(input) {
      const request = structuredClone(input);
      try {
        validate(request);
      } catch (error) {
        return { kind: 'conflict', reason: String(error instanceof Error ? error.message : error) };
      }
      return registration.write(request, () => validate(request));
    }
  };
}
