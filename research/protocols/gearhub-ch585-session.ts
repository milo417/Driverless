import {
  CH585_SOURCE, CH585_SCALARS, ch585ReadRequest, normalizeCh585Report, validateCh585Reply,
  decodeCh585Ordinary, equalCh585State, ch585SettingPatch, ch585DpiPatch, ch585ButtonPatch,
  type Ch585Read, type Ch585Scalar, type Ch585Format, type Ch585RawState, type Ch585Setting,
} from './gearhub-ch585-codec.ts';
import { equalBytes, integer } from './gearhub-pan1080-codec.ts';

export type Ch585Exchange = Readonly<{ token: symbol; sequence: number; epoch: string; kind: Ch585Read; profile?: number }>;
export interface Ch585Reply {
  token: symbol;
  sequence: number;
  epoch: string;
  kind: Ch585Read;
  profile?: number;
  sourceVersion: typeof CH585_SOURCE;
  family: 'ch585';
  reportId: number;
  data: Uint8Array | DataView;
}
export interface Ch585Transport {
  readonly source: 'synthetic';
  readonly correlation: 'synthetic-per-exchange';
  readonly sourceVersion: typeof CH585_SOURCE;
  readonly family: 'ch585';
  readonly connection: 'usb';
  readonly leaseKey: object;
  readonly epoch: string;
  readonly reportFormat: Ch585Format;
  readonly descriptor: { vendorId: number; productId: number; usagePage: number; usage: number };
  read(request: Uint8Array, exchange: Ch585Exchange, signal: AbortSignal): Promise<Ch585Reply>;
  write(request: Uint8Array, signal: AbortSignal): Promise<unknown>;
  settle(signal: AbortSignal): Promise<void>;
}
type Lease = { tail: Promise<void>; revision: number; sequence: number; epoch?: string; pending: Set<Promise<unknown>>; closedEpochs: Set<string> };
const leases = new WeakMap<object, Lease>();
function getLease(key: object): Lease {
  let lease = leases.get(key);
  if (!lease) { lease = {tail: Promise.resolve(), revision: 0, sequence: 0, pending: new Set(), closedEpochs: new Set()}; leases.set(key, lease); }
  return lease;
}
async function exclusive<T>(lease: Lease, action: () => Promise<T>): Promise<T> {
  const before = lease.tail;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  lease.tail = before.then(() => gate);
  await before;
  try { return await action(); } finally { release(); }
}
export type Ch585Snapshot = Readonly<ReturnType<typeof decodeCh585Ordinary> & {
  revision: number; epoch: string; coverage: 'ordinary-eight-profiles'; validation: 'synthetic-only'; raw: Ch585RawState;
}>;

export class GearhubCh585Session {
  readonly #io: Ch585Transport;
  readonly #key: object;
  readonly #lease: Lease;
  readonly #firmware: number;
  readonly #timeout: number;
  readonly #format: Ch585Format;
  #current?: Ch585Snapshot;
  #baseline?: Ch585RawState;
  #status: 'idle' | 'reading' | 'ready' | 'writing' | 'uncertain' = 'idle';

  constructor(io: Ch585Transport, options: { expectedSyntheticFirmware: number; timeoutMs?: number }) {
    integer(options.expectedSyntheticFirmware, 1, 65534, 'synthetic firmware pin');
    integer(options.timeoutMs ?? 1000, 1, 60000, 'operation timeout');
    if (!io.leaseKey || typeof io.leaseKey !== 'object') throw new Error('Shared channel lease key required');
    this.#io = io; this.#key = io.leaseKey; this.#lease = getLease(io.leaseKey);
    this.#firmware = options.expectedSyntheticFirmware; this.#timeout = options.timeoutMs ?? 1000;
    this.#format = io.reportFormat; this.#check(io.epoch);
  }
  get status() { return this.#lease.closedEpochs.has(this.#io.epoch) ? 'closed' : this.#status; }

  #check(epoch: string, signal?: AbortSignal): void {
    const d = this.#io.descriptor;
    if (this.#io.source !== 'synthetic' || this.#io.correlation !== 'synthetic-per-exchange'
      || this.#io.family !== 'ch585' || this.#io.sourceVersion !== CH585_SOURCE || this.#io.connection !== 'usb')
      throw new Error('Only source-bound, correlated synthetic CH585 direct transport is admitted');
    if (!d || d.vendorId !== 0x3151 || d.productId !== 0x5043 || d.usagePage !== 0xffff || d.usage !== 2)
      throw new Error('Wrong CH585 synthetic descriptor');
    if (!epoch || this.#io.epoch !== epoch || this.#io.leaseKey !== this.#key) throw new Error('Connection lease changed');
    if (this.#io.reportFormat !== this.#format || !['payload64','report65'].includes(this.#format))
      throw new Error('Report format changed or unsupported');
    if (this.#lease.closedEpochs.has(epoch)) throw new Error('Timed-out/cancelled epoch is closed; use a new drained synthetic connection');
    signal?.throwIfAborted();
  }

  #invalidate(): void { this.#current = undefined; this.#baseline = undefined; this.#status = 'uncertain'; }

  async #step<T>(epoch: string, action: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    this.#check(epoch, signal);
    if (this.#lease.pending.size) throw new Error('Previous exchange is still draining');
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
      const close = (error: Error) => {
        this.#lease.closedEpochs.add(epoch); this.#lease.revision++; this.#invalidate();
        controller.abort(error); reject(error);
      };
      timer = setTimeout(() => close(new Error('CH585 operation timed out')), this.#timeout);
      onAbort = () => close(new Error('CH585 operation cancelled'));
      signal?.addEventListener('abort', onAbort, {once: true});
    });
    const work = Promise.resolve().then(() => { controller.signal.throwIfAborted(); return action(controller.signal); });
    this.#lease.pending.add(work);
    work.then(() => this.#lease.pending.delete(work), () => this.#lease.pending.delete(work));
    try {
      const result = await Promise.race([work, cancelled]);
      this.#check(epoch, signal);
      return result;
    } finally {
      clearTimeout(timer);
      if (onAbort) signal?.removeEventListener('abort', onAbort);
    }
  }

  async #read(kind: Ch585Read, epoch: string, signal?: AbortSignal, profile?: number) {
    const exchange: Ch585Exchange = Object.freeze({token: Symbol('ch585-exchange'), sequence: ++this.#lease.sequence, epoch, kind, profile});
    const response = await this.#step(epoch, async s => {
      const reply = await this.#io.read(ch585ReadRequest(kind, profile), exchange, s);
      if (!reply || reply.token !== exchange.token || reply.sequence !== exchange.sequence || reply.epoch !== epoch
        || reply.kind !== kind || reply.profile !== profile || reply.family !== 'ch585' || reply.sourceVersion !== CH585_SOURCE)
        throw new Error('Uncorrelated, late or cross-family response');
      return normalizeCh585Report(reply.data, reply.reportId, this.#format);
    }, signal);
    return validateCh585Reply(response, kind, profile);
  }

  async #once(epoch: string, signal?: AbortSignal): Promise<Ch585RawState> {
    const identity = await this.#read('identity', epoch, signal);
    if (new DataView(identity.buffer).getUint32(1, true) !== 3016 || (identity[5] | identity[6] << 8) !== this.#firmware)
      throw new Error('Wrong identity or pinned firmware');
    const options = await this.#read('options', epoch, signal);
    const scalars = {} as Record<Ch585Scalar, Uint8Array>;
    for (const field of Object.keys(CH585_SCALARS) as Ch585Scalar[]) scalars[field] = await this.#read(field, epoch, signal);
    const profiles = [];
    for (let i = 0; i < 8; i++) profiles.push({dpi: await this.#read('dpi', epoch, signal, i), keys: await this.#read('keys', epoch, signal, i)});
    const endOptions = await this.#read('options', epoch, signal);
    const endIdentity = await this.#read('identity', epoch, signal);
    const endProfile = await this.#read('profile', epoch, signal);
    if (!equalBytes(options, endOptions) || !equalBytes(identity, endIdentity) || !equalBytes(scalars.profile, endProfile))
      throw new Error('Identity/profile/configuration changed during collection');
    const raw = {identity, options, scalars, profiles};
    decodeCh585Ordinary(raw, this.#firmware);
    return raw;
  }

  async #capture(epoch: string, signal?: AbortSignal) {
    const first = await this.#once(epoch, signal), second = await this.#once(epoch, signal);
    if (!equalCh585State(first, second)) throw new Error('Complete ordinary scans disagree');
    return second;
  }

  #publish(raw: Ch585RawState, epoch: string, signal?: AbortSignal): Ch585Snapshot {
    this.#check(epoch, signal);
    const decoded = decodeCh585Ordinary(raw, this.#firmware);
    this.#baseline = structuredClone(raw);
    const snapshot = Object.freeze({...decoded, revision: this.#lease.revision, epoch,
      coverage: 'ordinary-eight-profiles' as const, validation: 'synthetic-only' as const, raw: structuredClone(raw)});
    this.#current = snapshot; this.#status = 'ready'; return snapshot;
  }

  async refresh(signal?: AbortSignal): Promise<Ch585Snapshot> {
    return exclusive(this.#lease, async () => {
      const epoch = this.#io.epoch; this.#status = 'reading';
      try {
        this.#check(epoch, signal);
        if (this.#lease.pending.size) throw new Error('Previous exchange is still draining');
        if (this.#lease.epoch !== epoch) {
          if (this.#lease.epoch !== undefined) {
            this.#lease.closedEpochs.add(this.#lease.epoch);
            this.#lease.revision++;
          }
          this.#lease.epoch = epoch;
        }
        return this.#publish(await this.#capture(epoch, signal), epoch, signal);
      }
      catch (error) { this.#invalidate(); throw error; }
    });
  }

  async #update(snapshot: Ch585Snapshot, plan: (raw: Ch585RawState) => {command: Uint8Array; expected: Ch585RawState}, signal?: AbortSignal) {
    return exclusive(this.#lease, async () => {
      if (snapshot !== this.#current || !this.#baseline || this.#status !== 'ready') throw new Error('Fresh local snapshot required');
      try {
        this.#check(snapshot.epoch, signal);
        if (snapshot.revision !== this.#lease.revision) throw new Error('Cross-instance revision changed');
        this.#status = 'reading';
        const before = await this.#capture(snapshot.epoch, signal);
        if (!equalCh585State(before, this.#baseline)) throw new Error('Stale snapshot; zero writes');
        const {command, expected} = plan(structuredClone(before));
        if (equalCh585State(before, expected)) return this.#publish(before, snapshot.epoch, signal);
        this.#check(snapshot.epoch, signal);
        this.#lease.revision++; this.#status = 'writing';
        await this.#step(snapshot.epoch, s => this.#io.write(command, s), signal);
        await this.#step(snapshot.epoch, s => this.#io.settle(s), signal);
        const after = await this.#capture(snapshot.epoch, signal);
        if (!equalCh585State(after, expected)) throw new Error('Independent complete GET disagrees; state uncertain');
        return this.#publish(after, snapshot.epoch, signal);
      } catch (error) { this.#invalidate(); throw error; }
    });
  }

  setSetting(snapshot: Ch585Snapshot, field: Ch585Setting, value: number | boolean, signal?: AbortSignal) {
    return this.#update(snapshot, raw => ch585SettingPatch(raw, field, value), signal);
  }
  setDpiSlot(snapshot: Ch585Snapshot, profile: number, slot: number, patch: {x?: number; y?: number; rgb?: number}, signal?: AbortSignal) {
    const changes = structuredClone(patch);
    return this.#update(snapshot, raw => ch585DpiPatch(raw, profile, slot, changes), signal);
  }
  remapActiveMouseButton(snapshot: Ch585Snapshot, index: number, button: 'left' | 'right' | 'middle' | 'forward' | 'back', signal?: AbortSignal) {
    return this.#update(snapshot, raw => ch585ButtonPatch(raw, index, button), signal);
  }
}
