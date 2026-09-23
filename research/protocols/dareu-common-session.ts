import {
  DareuCommonError, decodeDareuCommonAssignment, equalDareuAssignments,
  previewDareuMouseRemap, type DareuAssignment, type DareuMouseButton,
} from './dareu-common-codec.ts';

// Correlation below belongs to the synthetic harness, never to the wire.
export interface DareuSyntheticIdentity {
  readonly deviceType: 0;
  readonly fwType: 0 | 1 | 2;
  readonly pid: number;
  readonly firmware: number;
  readonly targetId: number;
  readonly wirelessFlag: number;
  readonly connectionEpoch: string;
}

export type DareuReadOperation = 'identity' | 'active-profile' | 'button-assignment';
export interface DareuSyntheticReadRequest {
  readonly operation: DareuReadOperation;
  readonly syntheticTag: object;
  readonly profileId?: number;
  readonly keyId?: number;
  readonly layer?: 0 | 1;
}

export interface DareuSyntheticReadResponse {
  readonly kind: 'independent-get-result';
  readonly syntheticTag: object;
  readonly operation: DareuReadOperation;
  readonly profileId?: number;
  readonly keyId?: number;
  readonly layer?: 0 | 1;
  readonly value: unknown;
}

export interface DareuSyntheticReadTransport {
  readonly scope: 'synthetic-only';
  exchange(request: DareuSyntheticReadRequest): Promise<DareuSyntheticReadResponse>;
}

export interface DareuButtonRow {
  readonly keyId: number;
  readonly layer: 0 | 1;
  readonly assignment: DareuAssignment;
}

export interface DareuButtonSnapshot {
  readonly scope: 'synthetic-common-button-table';
  readonly identity: DareuSyntheticIdentity;
  readonly profileId: number;
  readonly rows: readonly DareuButtonRow[];
  readonly revision: number;
}

interface Image {
  readonly identity: DareuSyntheticIdentity;
  readonly profileId: number;
  readonly rows: readonly DareuButtonRow[];
}

const usedTransports = new WeakSet<object>();
const identityKeys = ['deviceType', 'fwType', 'pid', 'firmware', 'targetId', 'wirelessFlag', 'connectionEpoch'] as const;

function integer(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
}

function identity(value: unknown): DareuSyntheticIdentity {
  if (!value || typeof value !== 'object') throw new DareuCommonError('IDENTITY', 'Identity required');
  const input = value as Record<string, unknown>;
  if (identityKeys.some(key => !Object.hasOwn(input, key)) || input.deviceType !== 0 ||
      !integer(input.fwType, 2) || !integer(input.pid, 65535) ||
      !integer(input.firmware, Number.MAX_SAFE_INTEGER) || !integer(input.targetId, 255) ||
      !integer(input.wirelessFlag, 2) || typeof input.connectionEpoch !== 'string' || !input.connectionEpoch) {
    throw new DareuCommonError('IDENTITY', 'Invalid synthetic mouse identity');
  }
  return Object.freeze({ deviceType: 0, fwType: input.fwType as 0 | 1 | 2, pid: input.pid,
    firmware: input.firmware, targetId: input.targetId, wirelessFlag: input.wirelessFlag,
    connectionEpoch: input.connectionEpoch });
}

function sameIdentity(a: DareuSyntheticIdentity, b: DareuSyntheticIdentity): boolean {
  return identityKeys.every(key => a[key] === b[key]);
}

function sameImage(a: Image, b: Image): boolean {
  return sameIdentity(a.identity, b.identity) && a.profileId === b.profileId && a.rows.length === b.rows.length &&
    a.rows.every((row, index) => row.keyId === b.rows[index].keyId && row.layer === b.rows[index].layer &&
      equalDareuAssignments(row.assignment, b.rows[index].assignment));
}

export class DareuCommonButtonSession {
  readonly #transport: DareuSyntheticReadTransport;
  readonly #expected: DareuSyntheticIdentity;
  readonly #keys: readonly number[];
  readonly #timeoutMs: number;
  readonly #maxAgeMs: number;
  readonly #now: () => number;
  #busy = false;
  #closed = false;
  #revision = 0;
  #pendingReads = 0;
  #cancel: ((reason: Error) => void) | undefined;
  #current: { snapshot: DareuButtonSnapshot; image: Image; at: number } | undefined;

  constructor(transport: DareuSyntheticReadTransport, options: {
    expectedIdentity: DareuSyntheticIdentity;
    keyIds: readonly number[];
    timeoutMs?: number;
    maxAgeMs?: number;
    now?: () => number;
  }) {
    if (!transport || transport.scope !== 'synthetic-only' || typeof transport.exchange !== 'function') {
      throw new DareuCommonError('SYNTHETIC_ONLY', 'No hardware transport is admitted');
    }
    this.#expected = identity(options.expectedIdentity);
    const keys = options.keyIds;
    if (!Array.isArray(keys) || keys.length === 0 || keys.length > 19 ||
        new Set(keys).size !== keys.length) throw new DareuCommonError('KEYS', 'Explicit unique key IDs required');
    for (let index = 0; index < keys.length; index++) {
      if (!Object.hasOwn(keys, index) || !integer(keys[index], 19) || keys[index] === 0) {
        throw new DareuCommonError('KEYS', 'Invalid common button index');
      }
    }
    this.#keys = Object.freeze([...keys].sort((a, b) => a - b));
    this.#timeoutMs = options.timeoutMs ?? 1000;
    this.#maxAgeMs = options.maxAgeMs ?? 30_000;
    if (!Number.isFinite(this.#timeoutMs) || this.#timeoutMs <= 0 || this.#timeoutMs > 60_000 ||
        !Number.isFinite(this.#maxAgeMs) || this.#maxAgeMs <= 0) {
      throw new DareuCommonError('HOST_TIMING', 'Invalid host timeout or freshness limit');
    }
    this.#now = options.now ?? (() => performance.now());
    if (typeof this.#now !== 'function') throw new DareuCommonError('CLOCK', 'Host clock required');
    if (usedTransports.has(transport)) throw new DareuCommonError('TRANSPORT_BOUND', 'Transport has already been bound');
    usedTransports.add(transport);
    this.#transport = transport;
  }

  get status(): Readonly<{ state: 'idle' | 'reading' | 'ready' | 'closed'; pendingReads: number }> {
    return Object.freeze({ state: this.#closed ? 'closed' : this.#busy ? 'reading' : this.#current ? 'ready' : 'idle',
      pendingReads: this.#pendingReads });
  }

  close(): void {
    this.#stop(new DareuCommonError('CLOSED', 'Session closed'));
  }

  #stop(reason: Error): void {
    this.#closed = true;
    this.#current = undefined;
    this.#cancel?.(reason);
  }

  #assertOpen(): void {
    if (this.#closed) throw new DareuCommonError('CLOSED', 'Session closed');
  }

  #clock(): number {
    const now = this.#now();
    if (!Number.isFinite(now)) throw new DareuCommonError('CLOCK', 'Invalid host clock');
    return now;
  }

  #baseline(snapshot: DareuButtonSnapshot): Image {
    this.#assertOpen();
    if (this.#busy) throw new DareuCommonError('BUSY', 'Another read is in flight');
    if (!this.#current || this.#current.snapshot !== snapshot) {
      throw new DareuCommonError('SNAPSHOT', 'Foreign or superseded snapshot');
    }
    const age = this.#clock() - this.#current.at;
    if (age < 0 || age > this.#maxAgeMs) {
      this.#current = undefined;
      throw new DareuCommonError('STALE', 'Snapshot expired or clock moved backwards');
    }
    return this.#current.image;
  }

  async #read(operation: DareuReadOperation, fields: { profileId?: number; keyId?: number; layer?: 0 | 1 } = {}): Promise<unknown> {
    this.#assertOpen();
    const request = Object.freeze({ operation, syntheticTag: Object.freeze({}), ...fields });
    this.#pendingReads++;
    let response: DareuSyntheticReadResponse;
    try {
      response = await this.#transport.exchange(request);
    } finally {
      this.#pendingReads--;
    }
    this.#assertOpen();
    if (!response || response.kind !== 'independent-get-result' || response.syntheticTag !== request.syntheticTag ||
        response.operation !== operation || response.profileId !== request.profileId ||
        response.keyId !== request.keyId || response.layer !== request.layer) {
      throw new DareuCommonError('SYNTHETIC_CORRELATION', 'Mismatched synthetic read envelope');
    }
    return response.value;
  }

  async #readIdentity(): Promise<DareuSyntheticIdentity> {
    const value = identity(await this.#read('identity'));
    if (!sameIdentity(value, this.#expected)) throw new DareuCommonError('IDENTITY', 'Pinned identity changed');
    return value;
  }

  async #profile(): Promise<number> {
    const value = await this.#read('active-profile');
    if (!integer(value, 255) || value === 0) throw new DareuCommonError('PROFILE', 'Invalid synthetic profile');
    return value;
  }

  async #round(): Promise<Image> {
    const before = await this.#readIdentity();
    const profileId = await this.#profile();
    const rows: DareuButtonRow[] = [];
    for (const keyId of this.#keys) {
      for (const layer of [0, 1] as const) {
        const raw = await this.#read('button-assignment', { profileId, keyId, layer });
        rows.push(Object.freeze({ keyId, layer, assignment: decodeDareuCommonAssignment(raw) }));
      }
    }
    const finalProfile = await this.#profile();
    const after = await this.#readIdentity();
    if (finalProfile !== profileId || !sameIdentity(before, after)) {
      throw new DareuCommonError('UNSTABLE', 'Identity or active profile changed during capture');
    }
    return Object.freeze({ identity: after, profileId, rows: Object.freeze(rows) });
  }

  async #capture(): Promise<Image> {
    const first = await this.#round();
    const second = await this.#round();
    if (!sameImage(first, second)) throw new DareuCommonError('UNSTABLE', 'Independent table reads differ');
    return second;
  }

  async #run(work: () => Promise<Image>): Promise<DareuButtonSnapshot> {
    this.#assertOpen();
    if (this.#busy) throw new DareuCommonError('BUSY', 'Another read is in flight');
    this.#busy = true;
    this.#current = undefined;
    this.#revision++;
    const cancellation = new Promise<never>((_, reject) => { this.#cancel = reject; });
    const timer = setTimeout(() => this.#stop(new DareuCommonError('TIMEOUT', 'Host read deadline exceeded')), this.#timeoutMs);
    try {
      const image = await Promise.race([work(), cancellation]);
      this.#assertOpen();
      const at = this.#clock();
      this.#assertOpen();
      const snapshot: DareuButtonSnapshot = Object.freeze({ scope: 'synthetic-common-button-table',
        identity: image.identity, profileId: image.profileId, rows: image.rows, revision: this.#revision });
      this.#current = { snapshot, image, at };
      return snapshot;
    } catch (error) {
      this.#current = undefined;
      if (!(error instanceof DareuCommonError) || !['STALE', 'UNSTABLE'].includes(error.code)) {
        this.#stop(error instanceof Error ? error : new Error('Read failed'));
      }
      throw error;
    } finally {
      clearTimeout(timer);
      this.#cancel = undefined;
      this.#busy = false;
    }
  }

  async refresh(): Promise<DareuButtonSnapshot> {
    return this.#run(() => this.#capture());
  }

  async verifyUnchanged(snapshot: DareuButtonSnapshot): Promise<DareuButtonSnapshot> {
    const baseline = this.#baseline(snapshot);
    return this.#run(async () => {
      const fresh = await this.#capture();
      if (!sameImage(baseline, fresh)) throw new DareuCommonError('STALE', 'Complete logical table changed');
      return fresh;
    });
  }

  async previewMouseRemap(snapshot: DareuButtonSnapshot, keyId: number, layer: 0 | 1, button: DareuMouseButton): Promise<Readonly<{
    kind: 'pure-memory-preview'; snapshot: DareuButtonSnapshot; keyId: number; layer: 0 | 1;
    before: DareuAssignment; after: DareuAssignment; writes: 0;
  }>> {
    const baseline = this.#baseline(snapshot);
    const row = baseline.rows.find(row => row.keyId === keyId && row.layer === layer);
    if (!row) throw new DareuCommonError('KEY', 'Key and layer outside the explicit table');
    const after = previewDareuMouseRemap(row.assignment, button);
    const fresh = await this.verifyUnchanged(snapshot);
    this.#baseline(fresh);
    return Object.freeze({ kind: 'pure-memory-preview', snapshot: fresh, keyId, layer,
      before: row.assignment, after, writes: 0 });
  }

  async write(): Promise<never> {
    throw new DareuCommonError('READ_ONLY', 'Wire framing, response provenance and firmware compatibility are unverified');
  }
}
