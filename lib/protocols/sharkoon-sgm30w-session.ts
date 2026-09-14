import {
  copySgm30wDescriptor, decodeSgm30wImage, decodeSgm30wReadFrame,
  makeSgm30wImageGets, makeSgm30wReadRequest, sgm30wBytesEqual,
} from './sharkoon-sgm30w.ts';
import type { Sgm30wDescriptor } from './sharkoon-sgm30w.ts';

export interface Sgm30wSyntheticReply {
  endpointKey: string;
  requestId: number;
  frame: Uint8Array;
}

// Host request IDs below are synthetic metadata, never wire sequence numbers.
export interface Sgm30wSyntheticTransport {
  mode: 'synthetic-only';
  endpointKey: string;
  describe(): Sgm30wDescriptor;
  exchange(request: Uint8Array, requestId: number, signal: AbortSignal): Promise<Sgm30wSyntheticReply>;
}

export interface Sgm30wSnapshot {
  readonly status: 'synthetic-read-only';
  readonly descriptor: Readonly<Sgm30wDescriptor>;
  readonly identityBytes: Uint8Array;
  readonly image: ReturnType<typeof decodeSgm30wImage>;
  readonly independentPasses: 2;
}

interface CompleteRead { raw: Uint8Array; identity: Uint8Array }
const endpointLeases = new Map<string, symbol>();

export class SharkoonSgm30wReadSession {
  readonly #transport: Sgm30wSyntheticTransport;
  readonly #descriptor: Readonly<Sgm30wDescriptor>;
  readonly #endpoint: string;
  readonly #timeoutMs: number;
  #state: 'ready' | 'tainted' | 'closed' = 'ready';
  #busy = false;
  #requestId = 0;
  #controller: AbortController | null = null;
  #issued = new WeakMap<Sgm30wSnapshot, CompleteRead>();

  constructor(transport: Sgm30wSyntheticTransport, timeoutMs = 3000) {
    if (!transport || transport.mode !== 'synthetic-only' || typeof transport.endpointKey !== 'string' ||
        !transport.endpointKey.trim() || typeof transport.describe !== 'function' || typeof transport.exchange !== 'function') {
      throw new Error('live-transport-not-admitted');
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new Error('invalid-timeout');
    this.#transport = transport;
    this.#endpoint = transport.endpointKey;
    this.#descriptor = copySgm30wDescriptor(transport.describe());
    this.#timeoutMs = timeoutMs;
  }

  get state(): string { return this.#state; }

  close(): void {
    this.#state = 'closed';
    this.#issued = new WeakMap();
    this.#controller?.abort();
  }

  #check(signal: AbortSignal): void {
    if (signal.aborted || this.#state !== 'ready') throw new Error(this.#state === 'closed' ? 'session-closed' : 'session-tainted');
    if (this.#transport.mode !== 'synthetic-only' || this.#transport.endpointKey !== this.#endpoint ||
        JSON.stringify(copySgm30wDescriptor(this.#transport.describe())) !== JSON.stringify(this.#descriptor)) {
      throw new Error('identity-changed');
    }
  }

  async #exchange(request: Uint8Array, signal: AbortSignal): Promise<Uint8Array> {
    this.#check(signal);
    const id = ++this.#requestId;
    const reply = await this.#transport.exchange(request.slice(), id, signal);
    this.#check(signal);
    if (!reply || reply.endpointKey !== this.#endpoint || reply.requestId !== id) throw new Error('unbound-response');
    return decodeSgm30wReadFrame(request, reply.frame).raw;
  }

  async #pass(signal: AbortSignal): Promise<CompleteRead> {
    if (this.#descriptor.productId === 0x1191) {
      const active = await this.#exchange(makeSgm30wReadRequest('active'), signal);
      if (active[6] !== 1) throw new Error('receiver-not-active');
    }
    const info = await this.#exchange(makeSgm30wReadRequest('device-info'), signal);
    const firmware = await this.#exchange(makeSgm30wReadRequest('firmware'), signal);
    const profile = await this.#exchange(makeSgm30wReadRequest('profile'), signal);
    const raw = new Uint8Array(193);
    for (const request of makeSgm30wImageGets()) {
      const response = await this.#exchange(request, signal);
      raw.set(response.subarray(6, 6 + request[5]), (request[3] << 8) | request[4]);
    }
    if (raw[0] === 0 && raw[2] === 0 && raw[4] === 0) throw new Error('empty-configuration');
    return { raw, identity: Uint8Array.of(info[10], info[11], info[12], firmware[6], firmware[7], profile[6]) };
  }

  async readFresh(): Promise<Sgm30wSnapshot> { return this.#read(); }

  async verifyUnchanged(baseline: Sgm30wSnapshot): Promise<Sgm30wSnapshot> {
    const privateBaseline = this.#issued.get(baseline);
    if (!privateBaseline) throw new Error('foreign-or-invalid-baseline');
    return this.#read(privateBaseline);
  }

  async #read(expected?: CompleteRead): Promise<Sgm30wSnapshot> {
    if (this.#state !== 'ready') throw new Error(`session-${this.#state}`);
    if (this.#busy || endpointLeases.has(this.#endpoint)) throw new Error('endpoint-busy');
    const lease = Symbol();
    endpointLeases.set(this.#endpoint, lease);
    this.#busy = true;
    const controller = new AbortController();
    this.#controller = controller;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.#timeoutMs);
    let abortHandler: () => void = () => {};
    const aborted = new Promise<never>((_, reject) => {
      abortHandler = () => reject(new Error(timedOut ? 'read-timeout' : 'session-closed'));
      controller.signal.addEventListener('abort', abortHandler, { once: true });
    });
    const work = Promise.resolve().then(async () => {
      const first = await this.#pass(controller.signal);
      const second = await this.#pass(controller.signal);
      if (!sgm30wBytesEqual(first.raw, second.raw) || !sgm30wBytesEqual(first.identity, second.identity)) throw new Error('independent-read-mismatch');
      if (expected && (!sgm30wBytesEqual(expected.raw, second.raw) || !sgm30wBytesEqual(expected.identity, second.identity))) throw new Error('external-change');
      this.#check(controller.signal);
      const snapshot: Sgm30wSnapshot = Object.freeze({
        status: 'synthetic-read-only', descriptor: this.#descriptor, identityBytes: second.identity.slice(),
        image: decodeSgm30wImage(second.raw), independentPasses: 2,
      });
      this.#issued.set(snapshot, { raw: second.raw.slice(), identity: second.identity.slice() });
      return snapshot;
    });
    const release = () => {
      if (endpointLeases.get(this.#endpoint) === lease) endpointLeases.delete(this.#endpoint);
      this.#busy = false;
    };
    // A timed-out transport keeps its lease until the pending call settles.
    void work.then(release, release);
    try {
      return await Promise.race([work, aborted]);
    } catch (error) {
      if (this.#state === 'ready') this.#state = 'tainted';
      this.#issued = new WeakMap();
      controller.abort();
      throw error;
    } finally {
      clearTimeout(timer);
      controller.signal.removeEventListener('abort', abortHandler);
      this.#controller = null;
    }
  }
}
