// One owner per selected browser HID device, independent of any React view.
//
// The view used to own the MouseSession, so unmounting it (switching tabs,
// picking another interface, connecting from the catalog) cancelled writes that
// were still in flight. A host keeps the session, a single-flight operation
// lock (overlapping requests are refused, not queued) and a JSON-safe record of
// each write in page memory. Views only subscribe to it.
//
// The host never changes what a session sends. It only decides when to call
// connect/read/write/cancel/disconnect, so device I/O stays the protocol
// session's responsibility.

import { DpiOperationConflict } from '../protocols/dpi-operations';
import { hidDeviceIncludes, hidDevicesOverlap } from '../protocols/hid-feature-group';
import type { DeviceRuntimeState, MouseSession } from '../protocols/runtime';
import { closeRetainedMouseSessions, retainedMouseSessionsFor } from '../protocols/session-cleanup';
import { observeWriteProgress, type DeviceWritePhase } from '../protocols/write-progress';
import type { HidDevice } from '../hid-browser';

export type HostOperation = 'connect' | 'read' | 'write' | 'close';

export type HostPhase =
  | { kind: 'idle' }
  | { kind: 'busy'; operation: HostOperation; step: DeviceWritePhase | null }
  | { kind: 'ready' }
  /** The last read or write failed but the session is still open. Read before writing again. */
  | { kind: 'needs-read' }
  | { kind: 'closed'; by: 'user' | 'failure' | 'session-ended' | 'unplugged' | 'released' };

/** The latest event the view must explain. It keeps the original error for localized text. */
export type HostEvent =
  | { kind: 'failed'; operation: 'connect' | 'read' | 'write'; cause: unknown; conflict: boolean }
  | { kind: 'session-ended'; detail: unknown; interruptedWrite: boolean }
  | { kind: 'closed'; interruptedWrite: boolean }
  | { kind: 'close-failed'; cause: unknown }
  | { kind: 'unplugged'; interruptedWrite: boolean };

export interface OperationLabel { kind: string; value?: number; stage?: number }

/** Plain data taken from an error. Records hold this, never the error object. */
export interface ErrorSummary {
  name: string;
  message: string;
  code?: string;
  setting?: string;
  expected?: number | string;
  observed?: number | string;
}

export type OperationOutcome =
  /** The session's write method returned without an error. */
  | { kind: 'confirmed' }
  /** The device baseline changed first; this write was not sent. */
  | { kind: 'conflict'; cause: ErrorSummary }
  /** The write may have taken effect. `terminal` means the session is gone. */
  | { kind: 'uncertain'; cause: ErrorSummary; terminal: boolean };

/** JSON-safe: `JSON.parse(JSON.stringify(record))` is deep-equal to the record. */
export interface OperationRecord {
  /** Monotonic per host, which is also the execution order. */
  readonly id: number;
  /** The session that ran the write. Drafts are reviewed against it. */
  readonly sessionId: string;
  readonly label: OperationLabel;
  readonly outcome: OperationOutcome;
  readonly startedAt: number;
  readonly settledAt: number;
  /** No view was observing the host when the write settled. */
  readonly settledWhileUnobserved: boolean;
  readonly seen: boolean;
}

export interface WriteResult {
  readonly record: OperationRecord;
  /** The state the session published, when the write was confirmed. */
  readonly state: DeviceRuntimeState | null;
}

export interface HostSnapshot {
  readonly phase: HostPhase;
  /** The last state a session published. It may be stale; see `phase` and `event`. */
  readonly state: DeviceRuntimeState | null;
  /** 'unread' until the first successful read of a session. */
  readonly sessionId: string;
  readonly event: HostEvent | null;
  /** Newest first. */
  readonly outcomes: readonly OperationRecord[];
}

export type SessionFactory = (device: HidDevice) => MouseSession;

/** Module loading yields a synchronous factory, so cancelled loads create no session. */
export type SessionFactorySource = SessionFactory | { load: (device: HidDevice) => Promise<SessionFactory> };

const OUTCOME_LIMIT = 20;

/**
 * Another host still holds a raw interface this selection needs, because its
 * close failed. Retrying the connect retries that close first.
 */
export class OverlappingInterfaceOpen extends Error {
  readonly code = 'OVERLAPPING_INTERFACE_OPEN';
  constructor() {
    super('Another selection of this device could not close its connection. Read again to retry closing it.');
    this.name = 'OverlappingInterfaceOpen';
  }
}
const idle: HostPhase = { kind: 'idle' };

export function summarizeError(cause: unknown): ErrorSummary {
  if (typeof cause === 'string') return { name: 'Error', message: cause };
  if (!cause || typeof cause !== 'object') return { name: 'Error', message: String(cause) };
  const source = cause as Record<string, unknown>;
  const summary: ErrorSummary = {
    name: typeof source.name === 'string' ? source.name : 'Error',
    message: typeof source.message === 'string' ? source.message : '',
  };
  if (typeof source.code === 'string') summary.code = source.code;
  if (typeof source.setting === 'string') summary.setting = source.setting;
  for (const key of ['expected', 'observed'] as const) {
    const value = source[key];
    if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) summary[key] = value;
  }
  return summary;
}

/** A listener failure is a view bug. Report it; never let it change device state. */
function reportListenerError(error: unknown): void {
  const report = (globalThis as { reportError?: (error: unknown) => void }).reportError;
  if (typeof report === 'function') report(error);
  else console.error(error);
}

function notifyAll(listeners: Iterable<() => void>): void {
  for (const listener of [...listeners]) {
    try { listener(); } catch (error) { reportListenerError(error); }
  }
}

/** The operation holding the lock. Interruptions record a write against it. */
interface InFlight {
  readonly token: number;
  readonly operation: 'connect' | 'read' | 'write';
  readonly write: { label: OperationLabel; sessionId: string; startedAt: number } | null;
}

export class DeviceSessionHost {
  readonly device: HidDevice;
  private readonly source: SessionFactorySource;
  private readonly now: () => number;
  private readonly closing: Set<MouseSession>;
  private readonly listeners = new Set<() => void>();
  private session: MouseSession | null = null;
  private sessionIdentity = 'unread';
  /** Bumped by every operation start and every interruption; stale work compares against it. */
  private generation = 0;
  private inFlight: InFlight | null = null;
  private closingNow = false;
  private releaseRequested = false;
  private observers = 0;
  private nextRecordId = 1;
  private snapshot: HostSnapshot = { phase: idle, state: null, sessionId: 'unread', event: null, outcomes: [] };

  constructor(device: HidDevice, source: SessionFactorySource, now: () => number = Date.now) {
    this.device = device;
    this.source = source;
    this.now = now;
    this.closing = retainedMouseSessionsFor(device);
  }

  getSnapshot = (): HostSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  /** A visible view registers while it can show results. */
  observe(): () => void {
    this.observers += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.observers -= 1;
    };
  }

  get hasSession(): boolean { return this.session !== null; }

  /** The open session, for capability checks only. Run operations through the host. */
  get activeSession(): MouseSession | null { return this.session; }

  get busy(): boolean { return this.inFlight !== null || this.closingNow; }

  get writing(): boolean { return this.inFlight?.operation === 'write'; }

  /** Sessions whose close failed and must be closed again before this device reopens. */
  get retainedSessions(): number { return this.closing.size; }

  /** Open a session if needed, then run the session's connect handshake and read. */
  connect(): Promise<DeviceRuntimeState | undefined> {
    return this.run('connect', null, current => current.connect()).then(result => result?.state ?? undefined);
  }

  /** Read again on the open session, or reconnect when no session is open. */
  refresh(): Promise<DeviceRuntimeState | undefined> {
    if (!this.session) return this.connect();
    return this.run('read', null, current => current.read()).then(result => result?.state ?? undefined);
  }

  /**
   * Run one write. Writes are accepted only after a successful read on the open
   * session, so a write never starts from an unconfirmed baseline. Returns null
   * when the write was refused before it started or was interrupted (the
   * interruption is recorded in `outcomes`).
   */
  async write(label: OperationLabel, action: (session: MouseSession) => Promise<DeviceRuntimeState>): Promise<WriteResult | null> {
    if (this.busy || !this.session || this.snapshot.phase.kind !== 'ready') return null;
    const result = await this.run('write', label, action);
    return result?.record ? { record: result.record, state: result.state } : null;
  }

  /** User-initiated close. A write in flight is abandoned and reported as uncertain. */
  async close(by: 'user' | 'released' = 'user'): Promise<void> {
    if (this.closingNow) return;
    const interruptedWrite = this.writing;
    this.generation += 1;
    this.closingNow = true;
    const outcomes = this.interruptedOutcomes({ name: 'Interrupted', message: 'The session was closed during the write.' });
    this.detachSession();
    this.update({ phase: { kind: 'busy', operation: 'close', step: null }, state: null, event: { kind: 'closed', interruptedWrite }, outcomes });
    const token = this.generation;
    let failure: unknown = null;
    try { await closeRetainedMouseSessions(this.closing); } catch (cause) { failure = cause; }
    if (token !== this.generation) return;
    this.closingNow = false;
    this.releaseClaimIfIdle();
    this.update({ phase: { kind: 'closed', by }, ...(failure === null ? {} : { event: { kind: 'close-failed', cause: failure } }) });
  }

  /** The browser reported that this device (or one of its collections) went away. */
  unplugged(): void {
    const interruptedWrite = this.writing;
    this.generation += 1;
    this.closingNow = false;
    const outcomes = this.interruptedOutcomes({ name: 'Unplugged', message: 'The device was unplugged during the write.' });
    this.detachSession();
    this.releaseClaimIfIdle();
    this.update({ phase: { kind: 'closed', by: 'unplugged' }, state: null, event: { kind: 'unplugged', interruptedWrite }, outcomes });
  }

  /** After an unplug, selecting the device again starts from a clean idle host. */
  reviveAfterUnplug(): boolean {
    const phase = this.snapshot.phase;
    if (phase.kind !== 'closed' || phase.by !== 'unplugged') return false;
    this.update({ phase: idle, event: null });
    return true;
  }

  /** Mark every outcome as seen by the user. */
  markSeen(): void {
    if (!this.snapshot.outcomes.some(record => !record.seen)) return;
    this.update({ outcomes: this.snapshot.outcomes.map(record => record.seen ? record : { ...record, seen: true }) });
  }

  /** Close once the current operation settles. New operations are refused until `reclaim()`. */
  requestRelease(): Promise<void> {
    this.releaseRequested = true;
    if (!this.busy) return this.close('released');
    return new Promise(resolve => {
      const stop = this.subscribe(() => {
        if (this.busy) return;
        stop();
        if (this.releaseRequested) void this.close('released').then(resolve);
        else resolve();
      });
    });
  }

  /** The user selected this device again; a pending release no longer applies. */
  reclaim(): void { this.releaseRequested = false; }

  /** True while this host may still hold raw interfaces of its physical device. */
  get holdsClaim(): boolean { return claims.has(this); }

  /**
   * Wait until this host owns its physical device. Only a host without the
   * claim ever waits, and it waits only for claim holders. A holder's own
   * operation waits for device I/O, never for another host, so no wait cycle
   * can form, whatever observers do in between.
   */
  private async acquireClaim(token: number): Promise<boolean> {
    while (!claims.has(this)) {
      const holders = claimHolders(this);
      if (holders.length === 0) { claims.add(this); break; }
      await Promise.all(holders.map(holder => holder.requestRelease()));
      if (token !== this.generation || this.releaseRequested) return false;
      // A holder whose close failed still holds raw interfaces. Do not open over it.
      if (holders.some(holder => claims.has(holder))) throw new OverlappingInterfaceOpen();
    }
    return token === this.generation && !this.releaseRequested;
  }

  /** Drop the claim once nothing of this host can still hold an interface. */
  private releaseClaimIfIdle(): void {
    if (this.session || this.closing.size > 0 || this.busy || !claims.has(this)) return;
    claims.delete(this);
  }

  private async run(
    operation: 'connect' | 'read' | 'write',
    label: OperationLabel | null,
    action: (session: MouseSession) => Promise<DeviceRuntimeState>,
  ): Promise<{ state: DeviceRuntimeState | null; record: OperationRecord | null } | undefined> {
    if (this.busy || this.releaseRequested) return undefined;
    if (operation !== 'connect' && !this.session) return undefined;
    // Claim the physical device now, synchronously, so an observer that reacts
    // to the busy notification below already sees who owns it.
    if (!this.session) tryClaim(this);
    const token = ++this.generation;
    const write = label ? { label: structuredClone(label), sessionId: this.snapshot.sessionId, startedAt: this.now() } : null;
    this.inFlight = { token, operation, write };
    registerHost(this);
    let stopObserving: (() => void) | undefined;
    try {
      this.update({ phase: { kind: 'busy', operation, step: null }, event: null });
      if (!this.session) {
        if (!(await this.acquireClaim(token))) {
          // Released (or interrupted) before any session opened: nothing to close.
          if (token === this.generation) this.settle(token, { phase: { kind: 'closed', by: 'released' } }, null);
          this.releaseClaimIfIdle();
          return undefined;
        }
        await closeRetainedMouseSessions(this.closing);
        if (token !== this.generation) return undefined;
        const create = typeof this.source === 'function' ? this.source : await this.source.load(this.device);
        if (token !== this.generation) return undefined;
        if (typeof this.source !== 'function' && this.releaseRequested) {
          this.settle(token, { phase: { kind: 'closed', by: 'released' } }, null);
          return undefined;
        }
        this.attachSession(create(this.device));
      }
      const current = this.session!;
      if (operation === 'write') {
        stopObserving = observeWriteProgress(current, step => {
          if (this.inFlight?.token === token && this.session === current) this.update({ phase: { kind: 'busy', operation: 'write', step } });
        });
      }
      const next = await action(current);
      if (token !== this.generation) return undefined;
      const record = write ? this.makeRecord(write, { kind: 'confirmed' }) : null;
      this.settle(token, { phase: { kind: 'ready' }, state: next, sessionId: this.sessionIdentity, event: null }, record);
      return { state: next, record };
    } catch (cause) {
      if (token !== this.generation) return undefined;
      const conflict = cause instanceof DpiOperationConflict;
      const record = write ? this.makeRecord(write, conflict ? { kind: 'conflict', cause: summarizeError(cause) } : { kind: 'uncertain', cause: summarizeError(cause), terminal: false }) : null;
      const event: HostEvent = { kind: 'failed', operation, cause, conflict };
      if (operation === 'connect' && !conflict) {
        // A session that never finished connecting is not reused.
        this.detachSession();
        this.settle(token, { phase: { kind: 'closed', by: 'failure' }, event }, record);
      } else {
        // The session did not end itself (it would have dispatched 'disconnect'),
        // so it is still usable. Keep it and the drafts; require a fresh read.
        this.settle(token, { phase: { kind: 'needs-read' }, event }, record);
      }
      return { state: null, record };
    } finally {
      stopObserving?.();
      // Every path that still owns the lock releases it; an interruption already did.
      if (this.inFlight?.token === token) this.inFlight = null;
      this.releaseClaimIfIdle();
    }
  }

  /** Release the lock, record the write and publish the new phase as one change. */
  private settle(token: number, change: Partial<HostSnapshot>, record: OperationRecord | null): void {
    if (this.inFlight?.token !== token) return;
    this.inFlight = null;
    const outcomes = record ? [record, ...this.snapshot.outcomes].slice(0, OUTCOME_LIMIT) : this.snapshot.outcomes;
    this.update({ ...change, outcomes });
  }

  private makeRecord(write: NonNullable<InFlight['write']>, outcome: OperationOutcome): OperationRecord {
    return {
      id: this.nextRecordId++, sessionId: write.sessionId, label: write.label, outcome, startedAt: write.startedAt,
      settledAt: this.now(), settledWhileUnobserved: this.observers === 0, seen: false,
    };
  }

  /** Clear the lock for an interruption and return the outcome list with the abandoned write. */
  private interruptedOutcomes(cause: ErrorSummary): readonly OperationRecord[] {
    const write = this.inFlight?.write ?? null;
    this.inFlight = null;
    if (!write) return this.snapshot.outcomes;
    const record = this.makeRecord(write, { kind: 'uncertain', cause, terminal: true });
    return [record, ...this.snapshot.outcomes].slice(0, OUTCOME_LIMIT);
  }

  private attachSession(session: MouseSession): void {
    this.session = session;
    this.sessionIdentity = newSessionId();
    registerHost(this);
    session.addEventListener('disconnect', event => this.sessionEnded(session, event), { once: true });
  }

  /** The protocol session ended itself. That is the only signal for a terminal failure. */
  private sessionEnded(session: MouseSession, event: Event): void {
    if (this.session !== session) return;
    const interruptedWrite = this.writing;
    this.generation += 1;
    const detail = (event as CustomEvent<unknown>).detail;
    const outcomes = this.interruptedOutcomes(summarizeError(detail ?? 'The session ended during the write.'));
    this.closing.add(session);
    this.session = null;
    this.update({ phase: { kind: 'closed', by: 'session-ended' }, event: { kind: 'session-ended', detail, interruptedWrite }, outcomes });
  }

  private detachSession(): void {
    const previous = this.session;
    this.session = null;
    if (!previous) return;
    this.closing.add(previous);
    previous.cancel();
  }

  private update(change: Partial<HostSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...change };
    notifyAll(this.listeners);
    registryChanged();
  }
}

let sessionCounter = 0;
function newSessionId(): string {
  sessionCounter += 1;
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function' ? crypto.randomUUID() : String(sessionCounter);
  return `session-${random}`;
}

// ---------------------------------------------------------------------------
// Registry. A host registers itself whenever it starts an operation or opens a
// session, so no outside call can hide a host that is about to hold a session.

const hosts = new WeakMap<object, DeviceSessionHost>();
const known = new Set<DeviceSessionHost>();
const registryListeners = new Set<() => void>();
let registryVersion = 0;

function registerHost(host: DeviceSessionHost): void {
  if (known.has(host)) return;
  known.add(host);
  registryChanged();
}

function registryChanged(): void {
  registryVersion += 1;
  notifyAll(registryListeners);
}

/** The same device object always returns the same host. Selecting it again cancels a pending release. */
export function deviceHostFor(device: HidDevice, source: SessionFactorySource): DeviceSessionHost {
  let host = hosts.get(device);
  if (!host) {
    host = new DeviceSessionHost(device, source);
    hosts.set(device, host);
  }
  host.reclaim();
  return host;
}

// Claims: at most one host owns the raw interfaces of a physical device.
const claims = new Set<DeviceSessionHost>();

function claimHolders(host: DeviceSessionHost): DeviceSessionHost[] {
  return [...claims].filter(other => other !== host && sharesPhysicalDevice(other.device, host.device));
}

/** Take the claim if nobody else holds it. Never waits. */
function tryClaim(host: DeviceSessionHost): void {
  if (!claims.has(host) && claimHolders(host).length === 0) claims.add(host);
}

// Chromium groups one requestDevice() result by physical device, so objects
// returned together are interfaces of one device. getDevices() lists every
// authorized device and must never be registered here.
const physicalDevices = new WeakMap<object, Set<HidDevice>>();

/** Record the objects of one chooser result as interfaces of the same physical device. */
export function markSamePhysicalDevice(devices: readonly HidDevice[]): void {
  const merged = new Set<HidDevice>(devices);
  for (const device of devices) for (const known of physicalDevices.get(device) ?? []) merged.add(known);
  for (const device of merged) physicalDevices.set(device, merged);
}

/** Two selections must not hold sessions at once: same raw interface, or the same physical device. */
export function sharesPhysicalDevice(a: HidDevice, b: HidDevice): boolean {
  if (hidDevicesOverlap(a, b)) return true;
  const group = physicalDevices.get(a);
  return !!group && (group.has(b) || [...group].some(member => hidDevicesOverlap(member, b)));
}

/** Look up a host without creating it or reclaiming a pending release. */
export function existingDeviceHost(device: HidDevice): DeviceSessionHost | null {
  return hosts.get(device) ?? null;
}

/** Hosts that hold a session or are running an operation. */
export function activeDeviceHosts(): DeviceSessionHost[] {
  return [...known].filter(host => host.hasSession || host.busy);
}

export function writesInFlight(): number {
  return [...known].filter(host => host.writing).length;
}

export function subscribeDeviceHosts(listener: () => void): () => void {
  registryListeners.add(listener);
  return () => { registryListeners.delete(listener); };
}

export function deviceHostsVersion(): number { return registryVersion; }

/** Route a browser HID disconnect event to every host whose device it covers. */
export function notifyDeviceUnplugged(device: HidDevice): void {
  for (const host of [...known]) if (hidDeviceIncludes(host.device, device)) host.unplugged();
}

/**
 * Close a host when the user moves to another interface of the same physical
 * device. The operation in flight (connect, read or write) settles first.
 */
export function releaseDeviceHost(host: DeviceSessionHost): Promise<void> {
  return host.requestRelease();
}

/** Test-only reset of the module registry. */
export function resetDeviceHostsForTest(): void {
  known.clear();
  claims.clear();
  registryChanged();
}
