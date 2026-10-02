import { moddoFeature } from './moddomouse-codec.ts';
import type { ModdoBytes } from './moddomouse-codec.ts';
import { decodeModdoAccelIdentity, decodeModdoAccelPayload, MODDO_ACCEL_WRITE_BLOCK } from './moddomouse-accel-codec.ts';

export type ModdoAccelConnection = { generation: string; vendorId: number; usagePage: number; usage: number };
export interface ModdoAccelReadTransport {
  readonly connection: ModdoAccelConnection;
  readFeature(id: 3 | 15): Promise<ModdoBytes>;
}
type Image = { identity: Uint8Array; acceleration: Uint8Array };
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const claimedTransports = new WeakSet<ModdoAccelReadTransport>();

export class ModdoAccelResearchSession {
  #port: ModdoAccelReadTransport;
  #connection: ModdoAccelConnection;
  #owner = globalThis.crypto.randomUUID();
  #sequence = 0;
  #closed = false;
  #busy = false;
  #timeout: number;
  #maxAge: number;
  #cancel?: () => void;
  #saved?: { image: Image; revision: string; time: number };

  constructor(port: ModdoAccelReadTransport, options: { timeoutMs?: number; maxAgeMs?: number } = {}) {
    if (claimedTransports.has(port)) throw new Error('moddoMOUSE: replace the already-bound acceleration transport');
    this.#port = port;
    this.#connection = { ...port.connection };
    this.#timeout = options.timeoutMs ?? 1500;
    this.#maxAge = options.maxAgeMs ?? 5000;
    if (![this.#timeout, this.#maxAge].every(v => Number.isFinite(v) && v > 0 && v <= 2147483647)) {
      throw new Error('moddoMOUSE: invalid acceleration deadline');
    }
    const c = this.#connection;
    if (typeof c.generation !== 'string' || !c.generation.length || c.vendorId !== 0x2fe3
        || c.usagePage !== 0xff || ![1, 2].includes(c.usage)) {
      throw new Error('moddoMOUSE: unverified acceleration endpoint');
    }
    claimedTransports.add(port);
  }

  get status() {
    return { registered: false, writable: false, busy: this.#busy, closed: this.#closed,
      published: this.#sequence, writeBlock: MODDO_ACCEL_WRITE_BLOCK };
  }

  close() { this.#closed = true; this.#saved = undefined; this.#cancel?.(); }

  #checkConnection() {
    if (this.#closed) throw new Error('moddoMOUSE: acceleration session closed');
    let current: ModdoAccelConnection;
    try { current = { ...this.#port.connection }; }
    catch (error) { this.close(); throw error; }
    if (current.generation !== this.#connection.generation || current.vendorId !== this.#connection.vendorId
        || current.usagePage !== this.#connection.usagePage || current.usage !== this.#connection.usage) {
      this.close();
      throw new Error('moddoMOUSE: acceleration connection generation or endpoint changed');
    }
  }

  async #io<T>(action: () => Promise<T>): Promise<T> {
    this.#checkConnection();
    return new Promise<T>((resolve, reject) => {
      let finished = false;
      const finish = (error?: unknown, value?: T) => {
        if (finished) return;
        finished = true; clearTimeout(timer); this.#cancel = undefined;
        if (error !== undefined) reject(error); else resolve(value as T);
      };
      const timer = setTimeout(() => {
        this.#closed = true; this.#saved = undefined;
        finish(new Error('moddoMOUSE: acceleration timeout; replace transport before recovery'));
      }, this.#timeout);
      this.#cancel = () => finish(new Error('moddoMOUSE: acceleration session closed'));
      Promise.resolve().then(() => { this.#checkConnection(); return action(); }).then(value => {
        if (finished) return;
        try { this.#checkConnection(); finish(undefined, value); }
        catch (error) { finish(error); }
      }, error => finish(error ?? new Error('moddoMOUSE: acceleration transport rejected without reason')));
    });
  }

  async #exclusive<T>(action: () => Promise<T>): Promise<T> {
    this.#checkConnection();
    if (this.#busy) throw new Error('moddoMOUSE: acceleration operation already in progress');
    this.#busy = true;
    try { return await action(); }
    catch (error) { this.#saved = undefined; throw error; }
    finally { this.#busy = false; }
  }

  async #get(id: 3 | 15, size: number) {
    return moddoFeature(await this.#io(() => this.#port.readFeature(id)), id, size);
  }

  async #capture(): Promise<Image> {
    const identity = await this.#get(3, 23);
    const info = decodeModdoAccelIdentity(identity);
    if (info.sleeping) throw new Error('moddoMOUSE: sleeping mouse is not an acceleration read candidate');
    const acceleration = await this.#get(15, 25);
    decodeModdoAccelPayload(acceleration);
    if (!equal(identity, await this.#get(3, 23))) throw new Error('moddoMOUSE: acceleration identity changed during read');
    this.#checkConnection();
    return { identity, acceleration };
  }

  #publish(image: Image) {
    this.#checkConnection();
    const revision = `${this.#owner}:${this.#connection.generation}:${++this.#sequence}`;
    this.#saved = { image, revision, time: performance.now() };
    return {
      revision, identity: decodeModdoAccelIdentity(image.identity), identityRaw: Array.from(image.identity),
      acceleration: decodeModdoAccelPayload(image.acceleration), connection: { ...this.#connection },
      verification: 'synthetic-or-injected-independent-get' as const,
      persistence: 'unproven' as const, writable: false as const,
    };
  }

  #snapshot(revision: string) {
    const saved = this.#saved;
    if (!saved || saved.revision !== revision || performance.now() - saved.time > this.#maxAge) {
      throw new Error('moddoMOUSE: fresh instance-bound acceleration revision required');
    }
    return saved;
  }

  read() { return this.#exclusive(async () => this.#publish(await this.#capture())); }

  verifyUnchanged(revision: string) {
    return this.#exclusive(async () => {
      const saved = this.#snapshot(revision), fresh = await this.#capture();
      if (!equal(saved.image.identity, fresh.identity) || !equal(saved.image.acceleration, fresh.acceleration)) {
        throw new Error('moddoMOUSE: stale acceleration image');
      }
      return { status: 'unchanged-read-only' as const, snapshot: this.#publish(fresh) };
    });
  }

  write(revision: string, _patch: unknown): Promise<never> {
    void _patch;
    return this.#exclusive(async () => {
      this.#snapshot(revision);
      throw new Error(MODDO_ACCEL_WRITE_BLOCK);
    });
  }
}
