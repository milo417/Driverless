import {
  copyLight2Descriptor, decodeLight2Configuration, decodeLight2Identity,
  light2BytesEqual, makeLight2ReadRequest,
} from './sharkoon-light2-200.ts';
import type { Light2Descriptor } from './sharkoon-light2-200.ts';

export interface Light2SyntheticTransport {
  mode: 'synthetic-only';
  endpointKey: string;
  describe(): Light2Descriptor;
  exchange(request: Uint8Array, requestId: number, signal: AbortSignal): Promise<{
    endpointKey: string;
    requestId: number;
    frames: readonly Uint8Array[];
  }>;
}

export interface Light2Snapshot {
  readonly status: 'synthetic-read-only';
  readonly descriptor: Readonly<Light2Descriptor>;
  readonly identity: ReturnType<typeof decodeLight2Identity>;
  readonly image: ReturnType<typeof decodeLight2Configuration>;
  readonly independentPasses: 2;
}

interface Baseline { raw: Uint8Array; version: Uint8Array }
const leases = new Map<string, symbol>();

export class SharkoonLight2ReadSession {
  readonly #transport: Light2SyntheticTransport;
  readonly #descriptor: Readonly<Light2Descriptor>;
  readonly #endpoint: string;
  readonly #timeout: number;
  #state: 'ready' | 'tainted' | 'closed' = 'ready';
  #requestId = 0;
  #controller: AbortController | null = null;
  #issued = new WeakMap<Light2Snapshot, Baseline>();

  constructor(transport: Light2SyntheticTransport, timeoutMs = 3000) {
    if (!transport || transport.mode !== 'synthetic-only' || typeof transport.endpointKey !== 'string' ||
        !transport.endpointKey.trim() || typeof transport.describe !== 'function' || typeof transport.exchange !== 'function') {
      throw new Error('live-transport-not-admitted');
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new Error('invalid-timeout');
    this.#transport = transport;
    this.#endpoint = transport.endpointKey;
    this.#descriptor = copyLight2Descriptor(transport.describe());
    this.#timeout = timeoutMs;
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
        JSON.stringify(copyLight2Descriptor(this.#transport.describe())) !== JSON.stringify(this.#descriptor)) throw new Error('identity-changed');
  }

  async #exchange(kind: 'identity' | 'configuration', signal: AbortSignal): Promise<readonly Uint8Array[]> {
    this.#check(signal);
    const requestId = ++this.#requestId;
    const reply = await this.#transport.exchange(makeLight2ReadRequest(kind), requestId, signal);
    this.#check(signal);
    // Request IDs are host test metadata, never a proven wire sequence field.
    if (!reply || reply.endpointKey !== this.#endpoint || reply.requestId !== requestId) throw new Error('unbound-response');
    if (!Array.isArray(reply.frames) || reply.frames.length !== (kind === 'identity' ? 1 : 2)) throw new Error('incomplete-or-extra-response');
    return reply.frames;
  }

  async #pass(signal: AbortSignal) {
    const identity = decodeLight2Identity((await this.#exchange('identity', signal))[0]);
    const image = decodeLight2Configuration(await this.#exchange('configuration', signal));
    return { identity, image };
  }

  async readFresh(): Promise<Light2Snapshot> { return this.#read(); }

  async verifyUnchanged(snapshot: Light2Snapshot): Promise<Light2Snapshot> {
    const baseline = this.#issued.get(snapshot);
    if (!baseline) throw new Error('foreign-or-invalid-baseline');
    return this.#read(baseline);
  }

  async #read(expected?: Baseline): Promise<Light2Snapshot> {
    if (this.#state !== 'ready') throw new Error(`session-${this.#state}`);
    if (leases.has(this.#endpoint)) throw new Error('endpoint-busy');
    const lease = Symbol();
    leases.set(this.#endpoint, lease);
    const controller = new AbortController();
    this.#controller = controller;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.#timeout);
    let abortHandler: () => void = () => {};
    const aborted = new Promise<never>((_, reject) => {
      abortHandler = () => reject(new Error(timedOut ? 'read-timeout' : 'session-closed'));
      controller.signal.addEventListener('abort', abortHandler, { once: true });
    });
    const work = Promise.resolve().then(async () => {
      const first = await this.#pass(controller.signal);
      const second = await this.#pass(controller.signal);
      if (!light2BytesEqual(first.image.raw, second.image.raw) ||
          !light2BytesEqual(first.identity.versionBytes, second.identity.versionBytes)) throw new Error('independent-read-mismatch');
      if (expected && (!light2BytesEqual(expected.raw, second.image.raw) ||
          !light2BytesEqual(expected.version, second.identity.versionBytes))) throw new Error('external-change');
      this.#check(controller.signal);
      const snapshot: Light2Snapshot = Object.freeze({
        status: 'synthetic-read-only', descriptor: this.#descriptor,
        identity: second.identity, image: second.image, independentPasses: 2,
      });
      this.#issued.set(snapshot, { raw: second.image.raw.slice(), version: second.identity.versionBytes.slice() });
      return snapshot;
    });
    const release = () => { if (leases.get(this.#endpoint) === lease) leases.delete(this.#endpoint); };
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
