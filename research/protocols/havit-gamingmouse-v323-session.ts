import { HAVIT_V323_SOURCE, HavitV323Error, buildHavitV323Read, decodeHavitV323Dpi,
  decodeHavitV323Identity, decodeHavitV323Keys, decodeHavitV323Parameters,
  decodeHavitV323Profile, decodeHavitV323ReportRate, havitV323Command,
  havitV323Equal, havitV323Integer, normalizeHavitV323Report } from './havit-gamingmouse-v323-codec.ts';
import type { HavitV323ReadKind, HavitV323Bytes, HavitV323ReportLayout } from './havit-gamingmouse-v323-codec.ts';

export type HavitV323FixtureIdentity = Readonly<{
  kind: 'havit-v323-synthetic';
  family: typeof HAVIT_V323_SOURCE.family;
  sourceSha256: typeof HAVIT_V323_SOURCE.moduleSha256;
  endpointId: string;
  connectionEpoch: string;
  connection: 'usb';
  vendorId: number;
  productId: number;
  expectedInternalId: number;
  reportId: number;
  reportCount: 64;
  responseFormat: HavitV323ReportLayout['format'];
}>;

export type HavitV323ReadTicket = Readonly<{
  requestToken: symbol;
  sequence: number;
  connectionEpoch: string;
  command: number;
  kind: HavitV323ReadKind;
  profile?: number;
  reportId: number;
}>;

export type HavitV323ReadReply = Readonly<{
  ticket: HavitV323ReadTicket;
  origin: 'independent-synthetic-get';
  data: HavitV323Bytes;
}>;

// Ticket metadata is synthetic. It is never placed on the wire.
export interface HavitV323SyntheticTransport {
  describe(): HavitV323FixtureIdentity;
  sendRead(ticket: HavitV323ReadTicket, payload: Uint8Array, signal: AbortSignal): Promise<void>;
  receiveRead(ticket: HavitV323ReadTicket, signal: AbortSignal): Promise<HavitV323ReadReply>;
}

type Frame = { kind: HavitV323ReadKind; profile?: number; raw: Uint8Array };
type Sweep = { frames: Frame[] };
const usedTransports = new WeakSet<object>();
const usedEndpoints = new Set<string>();

export type HavitV323Snapshot = Readonly<{
  revision: symbol;
  compatibility: 'unverified';
  validation: 'synthetic-only';
  writable: false;
  identity: ReturnType<typeof decodeHavitV323Identity>;
  parameters: ReturnType<typeof decodeHavitV323Parameters>;
  currentProfile: ReturnType<typeof decodeHavitV323Profile>;
  reportRate: ReturnType<typeof decodeHavitV323ReportRate>;
  profiles: ReadonlyArray<Readonly<{
    index: number;
    dpi: ReturnType<typeof decodeHavitV323Dpi>;
    keys: ReturnType<typeof decodeHavitV323Keys>;
  }>>;
}>;

function pin(value: HavitV323FixtureIdentity): HavitV323FixtureIdentity {
  if (!value || value.kind !== 'havit-v323-synthetic') throw new HavitV323Error('SYNTHETIC_ONLY');
  if (value.family !== HAVIT_V323_SOURCE.family || value.sourceSha256 !== HAVIT_V323_SOURCE.moduleSha256)
    throw new HavitV323Error('WRONG_FAMILY');
  if (value.connection !== 'usb') throw new HavitV323Error('UNQUALIFIED_CONNECTION');
  if (typeof value.endpointId !== 'string' || !value.endpointId || typeof value.connectionEpoch !== 'string' || !value.connectionEpoch)
    throw new HavitV323Error('INVALID_ENDPOINT');
  havitV323Integer(value.vendorId, 65535, 'INVALID_VENDOR_ID');
  havitV323Integer(value.productId, 65535, 'INVALID_PRODUCT_ID');
  havitV323Integer(value.expectedInternalId, 0xfffffffe, 'INVALID_INTERNAL_ID');
  havitV323Integer(value.reportId, 255, 'WRONG_REPORT_ID');
  if (value.reportCount !== 64) throw new HavitV323Error('WRONG_REPORT_COUNT');
  if (!['payload-only', 'prefixed-report'].includes(value.responseFormat)) throw new HavitV323Error('WRONG_REPORT_FORMAT');
  return Object.freeze({ kind: value.kind, family: value.family, sourceSha256: value.sourceSha256,
    endpointId: value.endpointId, connectionEpoch: value.connectionEpoch, connection: value.connection,
    vendorId: value.vendorId, productId: value.productId, expectedInternalId: value.expectedInternalId,
    reportId: value.reportId, reportCount: value.reportCount, responseFormat: value.responseFormat });
}

function sameSweep(left: Sweep, right: Sweep): boolean {
  return left.frames.length === right.frames.length && left.frames.every((frame, index) => {
    const other = right.frames[index];
    return frame.kind === other.kind && frame.profile === other.profile && havitV323Equal(frame.raw, other.raw);
  });
}

export class HavitV323ReadOnlySession {
  #transport: HavitV323SyntheticTransport;
  #identity: HavitV323FixtureIdentity;
  #identityKey: string;
  #timeoutMs: number;
  #tail: Promise<void> = Promise.resolve();
  #closed = false;
  #lifetime = new AbortController();
  #sequence = 0;
  #baseline: { revision: symbol; sweep: Sweep } | undefined;
  #send: HavitV323SyntheticTransport['sendRead'];
  #receive: HavitV323SyntheticTransport['receiveRead'];

  constructor(transport: HavitV323SyntheticTransport, options: { timeoutMs?: number } = {}) {
    if (!transport || typeof transport.describe !== 'function' || typeof transport.sendRead !== 'function' || typeof transport.receiveRead !== 'function')
      throw new HavitV323Error('INVALID_TRANSPORT');
    const timeout = options.timeoutMs ?? 250;
    havitV323Integer(timeout, 60000, 'INVALID_TIMEOUT');
    if (timeout === 0) throw new HavitV323Error('INVALID_TIMEOUT');
    const identity = pin(transport.describe());
    const endpoint = JSON.stringify([identity.endpointId, identity.connectionEpoch]);
    if (usedTransports.has(transport) || usedEndpoints.has(endpoint)) throw new HavitV323Error('TRANSPORT_ALREADY_BOUND');
    usedTransports.add(transport);
    usedEndpoints.add(endpoint);
    this.#transport = transport;
    this.#identity = identity;
    this.#identityKey = JSON.stringify(identity);
    this.#timeoutMs = timeout;
    this.#send = transport.sendRead.bind(transport);
    this.#receive = transport.receiveRead.bind(transport);
  }

  get closed(): boolean { return this.#closed; }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#baseline = undefined;
    this.#lifetime.abort(new HavitV323Error('CLOSED'));
  }

  writeSettings(_change: unknown): never {
    void _change;
    throw new HavitV323Error('WRITES_DISABLED', 'Firmware admission and wire response association remain unverified.');
  }

  #guard(): void {
    if (this.#closed) throw new HavitV323Error('CLOSED');
    let current: string;
    try { current = JSON.stringify(pin(this.#transport.describe())); }
    catch { this.close(); throw new HavitV323Error('IDENTITY_CHANGED'); }
    if (current !== this.#identityKey) { this.close(); throw new HavitV323Error('IDENTITY_CHANGED'); }
  }

  #enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#tail.then(async () => { this.#guard(); return work(); });
    this.#tail = result.then(() => undefined, () => undefined);
    return result;
  }

  async #wait<T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> {
    this.#guard();
    const operation = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onClose: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
      onClose = () => { const error = new HavitV323Error('CLOSED'); operation.abort(error); reject(error); };
      this.#lifetime.signal.addEventListener('abort', onClose, { once: true });
      timer = setTimeout(() => {
        const error = new HavitV323Error('TIMEOUT');
        reject(error);
        operation.abort(error);
        this.close();
      }, this.#timeoutMs);
    });
    try {
      const result = await Promise.race([Promise.resolve().then(() => {
        this.#guard();
        return work(operation.signal);
      }), cancelled]);
      this.#guard();
      return result;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      if (onClose) this.#lifetime.signal.removeEventListener('abort', onClose);
      operation.abort();
    }
  }

  async #read(kind: HavitV323ReadKind, profile?: number): Promise<Frame> {
    this.#guard();
    const ticket: HavitV323ReadTicket = Object.freeze({ requestToken: Symbol('havit-read'), sequence: ++this.#sequence,
      connectionEpoch: this.#identity.connectionEpoch, kind, profile,
      command: havitV323Command(kind), reportId: this.#identity.reportId });
    const request = buildHavitV323Read(kind, profile);
    await this.#wait(signal => this.#send(ticket, request.slice(), signal));
    const reply = await this.#wait(signal => this.#receive(ticket, signal));
    this.#guard();
    const associated = reply?.ticket;
    if (!associated || associated.requestToken !== ticket.requestToken || associated.sequence !== ticket.sequence ||
        associated.connectionEpoch !== ticket.connectionEpoch || associated.command !== ticket.command ||
        associated.kind !== ticket.kind || associated.profile !== ticket.profile || associated.reportId !== ticket.reportId)
      throw new HavitV323Error('RESPONSE_ASSOCIATION');
    if (reply.origin !== 'independent-synthetic-get') throw new HavitV323Error('UNQUALIFIED_RESPONSE');
    const raw = normalizeHavitV323Report(reply.data, { reportId: this.#identity.reportId,
      reportCount: 64, format: this.#identity.responseFormat });
    if (havitV323Equal(raw, request)) throw new HavitV323Error('REQUEST_ECHO');
    if (kind === 'identity' && decodeHavitV323Identity(raw).internalId !== this.#identity.expectedInternalId)
      throw new HavitV323Error('WRONG_INTERNAL_ID');
    return { kind, profile, raw };
  }

  async #sweep(): Promise<Sweep> {
    const frames: Frame[] = [];
    for (const kind of ['identity', 'parameters', 'profile', 'report-rate'] as const) frames.push(await this.#read(kind));
    for (let profile = 0; profile < 8; profile++) {
      frames.push(await this.#read('dpi', profile));
      frames.push(await this.#read('keys', profile));
    }
    const parameters = decodeHavitV323Parameters(frames[1].raw);
    const profile = decodeHavitV323Profile(frames[2].raw);
    havitV323Integer(parameters.profile, 7, 'INVALID_PROFILE');
    if (parameters.profile !== profile.profile) throw new HavitV323Error('PROFILE_MISMATCH');
    if (parameters.currentReportRate.raw !== decodeHavitV323ReportRate(frames[3].raw).value.raw)
      throw new HavitV323Error('RATE_MISMATCH');
    return { frames };
  }

  async #fresh(): Promise<Sweep> {
    const first = await this.#sweep();
    const second = await this.#sweep();
    this.#guard();
    if (!sameSweep(first, second)) throw new HavitV323Error('UNSTABLE_SNAPSHOT');
    return second;
  }

  #publish(sweep: Sweep): HavitV323Snapshot {
    this.#guard();
    const revision = Symbol('havit-snapshot');
    this.#baseline = { revision, sweep };
    return Object.freeze({ revision, compatibility: 'unverified', validation: 'synthetic-only', writable: false,
      identity: decodeHavitV323Identity(sweep.frames[0].raw), parameters: decodeHavitV323Parameters(sweep.frames[1].raw),
      currentProfile: decodeHavitV323Profile(sweep.frames[2].raw), reportRate: decodeHavitV323ReportRate(sweep.frames[3].raw),
      profiles: Object.freeze(Array.from({ length: 8 }, (_, index) => Object.freeze({ index,
        dpi: decodeHavitV323Dpi(sweep.frames[4 + index * 2].raw),
        keys: decodeHavitV323Keys(sweep.frames[5 + index * 2].raw) }))) });
  }

  refresh(): Promise<HavitV323Snapshot> {
    return this.#enqueue(async () => {
      this.#baseline = undefined;
      try { return this.#publish(await this.#fresh()); }
      catch (error) { this.close(); throw error; }
    });
  }

  verifyUnchanged(snapshot: HavitV323Snapshot): Promise<HavitV323Snapshot> {
    return this.#enqueue(async () => {
      const baseline = this.#baseline;
      if (!baseline || snapshot?.revision !== baseline.revision) throw new HavitV323Error('FOREIGN_OR_STALE_SNAPSHOT');
      this.#baseline = undefined;
      try {
        const fresh = await this.#fresh();
        if (!sameSweep(baseline.sweep, fresh)) throw new HavitV323Error('EXTERNAL_CHANGE');
        return this.#publish(fresh);
      } catch (error) { this.close(); throw error; }
    });
  }
}
