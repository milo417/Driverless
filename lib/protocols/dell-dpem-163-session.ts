import {
  DELL_DPEM_SOURCE_VERSION,
  DellDpemError,
  decodeDellDpemIdentity,
  decodeDellMs5120wBluetoothDpi,
  dellDpemBluetoothDpiQuery,
  dellDpemIdentityQuery,
  dellDpemReceiveSeed,
  equalDellDpemReports,
} from './dell-dpem-163-codec.ts';
import type {
  DellDpemDirectDialect,
  DellDpemDpiObservation,
  DellDpemIdentity,
} from './dell-dpem-163-codec.ts';

export type DellDpemReadCandidate = 'MS3220-wired' | 'MS5120W-bluetooth';

export interface DellDpemEndpointDescription {
  readonly vendorId: number;
  readonly productId: number;
  readonly connection: DellDpemDirectDialect;
  readonly connectionId: string;
}

// Full reports include byte zero. No HID adapter is supplied.
export interface DellDpemReadTransport {
  readonly endpointKey: object;
  describe(): DellDpemEndpointDescription;
  sendFeatureQuery(report: Uint8Array, signal: AbortSignal): Promise<void>;
  receiveFeatureReport(seed: Uint8Array, signal: AbortSignal): Promise<Uint8Array>;
}

export type DellDpemReadRole = 'identity-before' | 'dpi-first' | 'dpi-repeat' | 'identity-after';

export interface DellDpemReadExchange {
  // Local order only; no wire transaction ID is established.
  readonly ordinal: number;
  readonly role: DellDpemReadRole;
  readonly request: Uint8Array;
  readonly receiveSeed: Uint8Array;
  readonly response: Uint8Array;
}

export interface DellDpemReadSnapshot {
  readonly sourceSoftwareVersion: typeof DELL_DPEM_SOURCE_VERSION;
  readonly candidate: DellDpemReadCandidate;
  readonly binding: DellDpemEndpointDescription;
  readonly mode: 'experimental-readonly';
  readonly firmwareCompatibility: 'unestablished';
  readonly completeDeviceConfiguration: false;
  readonly responseCorrelation: 'report-and-command-only';
  readonly freshness: 'unproven';
  readonly cacheExclusion: 'unproven';
  readonly writeBaselineEligible: false;
  readonly exchanges: readonly DellDpemReadExchange[];
  readonly dpiReadCount: 0 | 2;
  readonly identityBefore: DellDpemIdentity;
  readonly dpi: DellDpemDpiObservation | null;
  readonly dpiReadState: 'observed' | 'unknown-level' | 'capability-absent' | 'not-exposed-by-plugin';
  readonly identityAfter: DellDpemIdentity;
}

interface EndpointState {
  owner: symbol | null;
  quarantined: boolean;
}

const ENDPOINTS = new WeakMap<object, EndpointState>();

function candidateBinding(candidate: DellDpemReadCandidate): { connection: DellDpemDirectDialect; productId: number } {
  if (candidate === 'MS3220-wired') return { connection: 'wired', productId: 0x250e };
  if (candidate === 'MS5120W-bluetooth') return { connection: 'bluetooth', productId: 0x250c };
  throw new DellDpemError('argument', 'Candidate is outside the reviewed DPeM branch');
}

function copyBinding(value: DellDpemEndpointDescription): DellDpemEndpointDescription {
  if (!value || typeof value.connectionId !== 'string' || value.connectionId.trim().length === 0) {
    throw new DellDpemError('identity', 'A stable, nonempty connection identity is required');
  }
  return Object.freeze({
    vendorId: value.vendorId,
    productId: value.productId,
    connection: value.connection,
    connectionId: value.connectionId,
  });
}

function sameBinding(a: DellDpemEndpointDescription, b: DellDpemEndpointDescription): boolean {
  return a.vendorId === b.vendorId && a.productId === b.productId
    && a.connection === b.connection && a.connectionId === b.connectionId;
}

function abortError(signal: AbortSignal): DellDpemError {
  return signal.reason instanceof DellDpemError ? signal.reason : new DellDpemError('aborted', 'Read was aborted');
}

function abortable<T>(signal: AbortSignal, operation: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const finish = (succeeded: boolean, value: unknown): void => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      if (!succeeded) reject(value);
      else resolve(value as T);
    };
    const onAbort = (): void => finish(false, abortError(signal));
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    Promise.resolve().then(() => {
      if (signal.aborted) throw abortError(signal);
      return operation();
    }).then(value => finish(true, value), error => finish(false, error));
  });
}

export class DellDpem163ReadSession {
  #candidate: DellDpemReadCandidate;
  #binding: DellDpemEndpointDescription;
  #transport: DellDpemReadTransport;
  #endpointKey: object;
  #endpoint: EndpointState;
  #owner = Symbol('dell-dpem-read');
  #closed = false;
  #active: AbortController | null = null;
  #timeoutMs: number;

  constructor(transport: DellDpemReadTransport, candidate: DellDpemReadCandidate, timeoutMs = 3000) {
    const expected = candidateBinding(candidate);
    if (!transport || !transport.endpointKey || typeof transport.endpointKey !== 'object'
      || typeof transport.describe !== 'function' || typeof transport.sendFeatureQuery !== 'function'
      || typeof transport.receiveFeatureReport !== 'function') {
      throw new DellDpemError('argument', 'An explicit read transport and shared endpoint key are required');
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) {
      throw new DellDpemError('argument', 'Timeout must be an integer from 1 to 30000 milliseconds');
    }
    const binding = copyBinding(transport.describe());
    if (binding.vendorId !== 0x413c || binding.productId !== expected.productId
      || binding.connection !== expected.connection) {
      throw new DellDpemError('identity', 'Endpoint does not match the reviewed catalog candidate');
    }
    this.#candidate = candidate;
    this.#binding = binding;
    this.#transport = transport;
    this.#endpointKey = transport.endpointKey;
    this.#endpoint = ENDPOINTS.get(this.#endpointKey) ?? { owner: null, quarantined: false };
    ENDPOINTS.set(this.#endpointKey, this.#endpoint);
    this.#timeoutMs = timeoutMs;
    Object.freeze(this);
  }

  get candidate(): DellDpemReadCandidate { return this.#candidate; }
  get binding(): DellDpemEndpointDescription { return this.#binding; }
  get mode(): 'experimental-readonly' { return 'experimental-readonly'; }
  get isClosed(): boolean { return this.#closed; }
  get isQuarantined(): boolean { return this.#endpoint.quarantined; }

  #assertBinding(): void {
    if (this.#transport.endpointKey !== this.#endpointKey
      || !sameBinding(this.binding, copyBinding(this.#transport.describe()))) {
      throw new DellDpemError('identity', 'Endpoint identity changed');
    }
  }

  #assertActive(signal: AbortSignal): void {
    if (signal.aborted) throw abortError(signal);
    if (this.#closed) throw new DellDpemError('closed', 'Session is closed');
    this.#assertBinding();
  }

  async #query(
    request: Uint8Array,
    signal: AbortSignal,
    role: DellDpemReadRole,
    exchanges: DellDpemReadExchange[],
  ): Promise<Uint8Array> {
    this.#assertActive(signal);
    const query = Uint8Array.from(request);
    const seed = dellDpemReceiveSeed(this.binding.connection);
    await abortable(signal, () => this.#transport.sendFeatureQuery(Uint8Array.from(query), signal));
    this.#assertActive(signal);
    const raw = await abortable(signal, () => this.#transport.receiveFeatureReport(
      Uint8Array.from(seed), signal,
    ));
    this.#assertActive(signal);
    if (!(raw instanceof Uint8Array) || !(raw.buffer instanceof ArrayBuffer)) {
      throw new DellDpemError('transport', 'Transport did not return a non-shared full byte report');
    }
    const copy = Uint8Array.from(raw);
    if (equalDellDpemReports(query, copy)) throw new DellDpemError('echo', 'Request echo is not an independent observation');
    exchanges.push(Object.freeze({
      ordinal: exchanges.length + 1,
      role,
      get request(): Uint8Array { return Uint8Array.from(query); },
      get receiveSeed(): Uint8Array { return Uint8Array.from(seed); },
      get response(): Uint8Array { return Uint8Array.from(copy); },
    }));
    return copy;
  }

  async readState(signal?: AbortSignal): Promise<DellDpemReadSnapshot> {
    if (signal !== undefined && !(signal instanceof AbortSignal)) {
      throw new DellDpemError('argument', 'An AbortSignal is required');
    }
    if (this.#closed) throw new DellDpemError('closed', 'Session is closed');
    if (this.#endpoint.quarantined) throw new DellDpemError('quarantined', 'Endpoint requires a new external connection lifecycle');
    if (this.#endpoint.owner !== null) throw new DellDpemError('busy', 'A read already owns this endpoint');
    if (signal?.aborted) throw new DellDpemError('aborted', 'Read was aborted before transport use');
    this.#assertBinding();
    this.#endpoint.owner = this.#owner;
    const controller = new AbortController();
    this.#active = controller;
    const onAbort = (): void => controller.abort(new DellDpemError('aborted', 'Read was aborted'));
    signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(new DellDpemError('timeout', 'Read timed out')), this.#timeoutMs);
    const exchanges: DellDpemReadExchange[] = [];
    let ioStarted = false;
    try {
      this.#assertActive(controller.signal);
      const dialect = this.binding.connection;
      ioStarted = true;
      const identityBefore = decodeDellDpemIdentity(dialect,
        await this.#query(dellDpemIdentityQuery(dialect), controller.signal, 'identity-before', exchanges));
      let dpi: DellDpemDpiObservation | null = null;
      let dpiReadState: DellDpemReadSnapshot['dpiReadState'] = 'not-exposed-by-plugin';
      if (this.candidate === 'MS5120W-bluetooth') {
        dpiReadState = 'capability-absent';
        if ((identityBefore.capabilityByte & 2) !== 0) {
          dpi = decodeDellMs5120wBluetoothDpi(
            await this.#query(dellDpemBluetoothDpiQuery(), controller.signal, 'dpi-first', exchanges),
          );
          const secondDpi = decodeDellMs5120wBluetoothDpi(
            await this.#query(dellDpemBluetoothDpiQuery(), controller.signal, 'dpi-repeat', exchanges),
          );
          if (!equalDellDpemReports(dpi.rawReport, secondDpi.rawReport)) {
            throw new DellDpemError('changed', 'Full DPI reports changed between separate queries');
          }
          dpiReadState = dpi.knownDpi === null ? 'unknown-level' : 'observed';
        }
      }
      const identityAfter = decodeDellDpemIdentity(dialect,
        await this.#query(dellDpemIdentityQuery(dialect), controller.signal, 'identity-after', exchanges));
      if (!equalDellDpemReports(identityBefore.rawReport, identityAfter.rawReport)) {
        throw new DellDpemError('changed', 'Full identity reports changed during the observation');
      }
      this.#assertActive(controller.signal);
      return Object.freeze({
        sourceSoftwareVersion: DELL_DPEM_SOURCE_VERSION,
        candidate: this.candidate,
        binding: this.binding,
        mode: this.mode,
        firmwareCompatibility: 'unestablished',
        completeDeviceConfiguration: false,
        responseCorrelation: 'report-and-command-only',
        freshness: 'unproven',
        cacheExclusion: 'unproven',
        writeBaselineEligible: false,
        exchanges: Object.freeze(exchanges),
        dpiReadCount: dpi === null ? 0 : 2,
        identityBefore,
        dpi,
        dpiReadState,
        identityAfter,
      });
    } catch (error) {
      if (ioStarted) this.#endpoint.quarantined = true;
      if (error instanceof DellDpemError) throw error;
      throw new DellDpemError('transport', 'Transport failed; no observation was accepted');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (this.#endpoint.owner === this.#owner) this.#endpoint.owner = null;
      this.#active = null;
    }
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#active?.abort(new DellDpemError('closed', 'Session closed during the read'));
  }
}
