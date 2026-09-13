import {
  decodeModdoConfig, decodeModdoIdentity, moddoFeature, patchModdoConfig,
  patchModdoExpansion, patchModdoClick,
} from './moddomouse-codec.ts';
import type { ModdoBytes, ModdoConfigPatch, ModdoClickBinding } from './moddomouse-codec.ts';

export interface ModdoResearchTransport {
  readFeature(id: 2 | 3 | 10 | 13): Promise<ModdoBytes>;
  writeFeature(id: 2 | 10 | 13, payload: Uint8Array): Promise<void>;
}
type State = { identity: Uint8Array; config: Uint8Array; clicks: Uint8Array; expansion: Uint8Array };
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export class ModdoResearchSession {
  #port: ModdoResearchTransport;
  #busy = false;
  #closed = false;
  #uncertain = false;
  #saved?: { state: State; revision: string; time: number };
  #owner = globalThis.crypto.randomUUID();
  #revision = 0;
  #cancel?: () => void;
  #timeout: number;
  #maxAge: number;

  constructor(port: ModdoResearchTransport, options: { timeoutMs?: number; maxAgeMs?: number } = {}) {
    this.#port = port;
    this.#timeout = options.timeoutMs ?? 1500;
    this.#maxAge = options.maxAgeMs ?? 5000;
    if (![this.#timeout, this.#maxAge].every(x => Number.isFinite(x) && x > 0)) throw new Error('moddoMOUSE: invalid deadline');
  }

  get status() { return { registered: false, busy: this.#busy, closed: this.#closed, uncertain: this.#uncertain }; }
  close() { this.#closed = true; this.#saved = undefined; this.#cancel?.(); }

  async #io<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#closed) throw new Error('moddoMOUSE: session closed');
    return new Promise<T>((resolve, reject) => {
      let finished = false;
      const finish = (error?: unknown, value?: T) => {
        if (finished) return;
        finished = true; clearTimeout(timer); this.#cancel = undefined;
        if (error !== undefined) reject(error); else resolve(value as T);
      };
      const timer = setTimeout(() => {
        this.#closed = true; this.#saved = undefined;
        finish(new Error('moddoMOUSE: timeout, replace transport before recovery'));
      }, this.#timeout);
      this.#cancel = () => finish(new Error('moddoMOUSE: session closed'));
      Promise.resolve().then(() => {
        if (this.#closed) throw new Error('moddoMOUSE: session closed');
        return operation();
      }).then(value => finish(undefined, value), error => finish(error ?? new Error('moddoMOUSE: transport rejected without reason')));
    });
  }

  async #exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (this.#closed) throw new Error('moddoMOUSE: session closed');
    if (this.#busy) throw new Error('moddoMOUSE: operation already in progress');
    this.#busy = true;
    try { return await action(); }
    catch (error) { this.#saved = undefined; throw error; }
    finally { this.#busy = false; }
  }

  async #get(id: 2 | 3 | 10 | 13, size?: number) {
    return moddoFeature(await this.#io(() => this.#port.readFeature(id)), id, size);
  }

  async #capture(): Promise<State> {
    const identity = await this.#get(3), info = decodeModdoIdentity(identity);
    if (!info.mousePresent || info.mouseProductCode !== 0xa001 || (info.receiverPresent && info.rxProductCode !== 0xa002)) {
      throw new Error('moddoMOUSE: foreign or disconnected product');
    }
    const config = await this.#get(2, 11), clicks = await this.#get(13, 15), expansion = await this.#get(10, 128);
    decodeModdoConfig(config);
    if (!equal(identity, await this.#get(3))) throw new Error('moddoMOUSE: identity changed during read');
    return { identity, config, clicks, expansion };
  }

  #publish(state: State) {
    const revision = `${this.#owner}:${++this.#revision}`;
    this.#saved = { state, revision, time: Date.now() };
    return {
      revision, identity: decodeModdoIdentity(state.identity), config: decodeModdoConfig(state.config),
      clicks: Array.from(state.clicks), expansion: Array.from(state.expansion),
      verification: 'synthetic-or-injected-transport' as const, persistence: 'unproven' as const,
    };
  }

  read() {
    return this.#exclusive(async () => {
      const state = await this.#capture(); this.#uncertain = false;
      return this.#publish(state);
    });
  }

  async #change(revision: string, key: 'config' | 'clicks' | 'expansion', make: (bytes: Uint8Array) => Uint8Array) {
    return this.#exclusive(async () => {
      const saved = this.#saved;
      if (!saved || this.#uncertain || saved.revision !== revision || Date.now() - saved.time > this.#maxAge) {
        throw new Error('moddoMOUSE: fresh snapshot required');
      }
      if (!decodeModdoIdentity(saved.state.identity).writeLayoutEligible) throw new Error('moddoMOUSE: firmware or identity layout is read-only');
      const next = make(saved.state[key]);
      const fresh = await this.#capture();
      if (!(Object.keys(fresh) as (keyof State)[]).every(k => equal(fresh[k], saved.state[k]))) {
        throw new Error('moddoMOUSE: stale snapshot');
      }
      if (equal(next, fresh[key])) return { status: 'unchanged' as const, snapshot: this.#publish(fresh) };
      const report = { config: 2, clicks: 13, expansion: 10 } as const;
      this.#uncertain = true;
      await this.#io(() => this.#port.writeFeature(report[key], next.slice()));
      const observed = await this.#capture(), expected = { ...fresh, [key]: next };
      if (!(Object.keys(observed) as (keyof State)[]).every(k => equal(observed[k], expected[k]))) {
        throw new Error('moddoMOUSE: independent readback mismatch');
      }
      this.#uncertain = false;
      return { status: 'readback-confirmed' as const, snapshot: this.#publish(observed) };
    });
  }

  writeConfig(revision: string, patch: ModdoConfigPatch) {
    const copy = { ...patch };
    return this.#change(revision, 'config', bytes => patchModdoConfig(bytes, copy));
  }
  writeExpansion(revision: string, board: 'front' | 'back', slot: number, modifiers: number, usage: number) {
    return this.#change(revision, 'expansion', bytes => patchModdoExpansion(bytes, board, slot, modifiers, usage));
  }
  writeClick(revision: string, slot: number, binding: ModdoClickBinding) {
    const copy = { ...binding };
    return this.#change(revision, 'clicks', bytes => patchModdoClick(bytes, slot, copy));
  }
}
