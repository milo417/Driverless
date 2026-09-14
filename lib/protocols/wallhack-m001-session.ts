import {
  decodeWallhackIdentity, decodeWallhackSettings, patchWallhackButton,
  patchWallhackSettings, wallhackFrame, wallhackResponse, encodeWallhackCustomCurve, decodeWallhackCustomCurve,
} from './wallhack-m001-codec.ts';
import type { WallhackButton, WallhackCommand, WallhackPatch } from './wallhack-m001-codec.ts';
import { createWallhackMacroImage, planWallhackMacroPatch, sameWallhackMacroImage } from './wallhack-m001-macros.ts';
import type { WallhackMacroImage, WallhackMacroStep } from './wallhack-m001-macros.ts';

// A future adapter must isolate each reply; this interface never opens HID.
export interface WallhackResearchTransport {
  exchange(reportId: 4, request: Uint8Array): Promise<{ reportId: number; data: Uint8Array }>;
  settle(milliseconds: number): Promise<void>;
}
type State = {
  basic: Uint8Array; version: Uint8Array; profile: Uint8Array; dpi: Uint8Array;
  settings: Uint8Array; keys: Uint8Array; dpiRank: Uint8Array; pollingRank: Uint8Array; customCurve: Uint8Array;
};
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const same = (a: State, b: State) => (Object.keys(a) as (keyof State)[]).every(k => equal(a[k], b[k]));

export class WallhackResearchSession {
  #port: WallhackResearchTransport;
  #closed = false;
  #busy = false;
  #uncertain = false;
  #revision = 0;
  #saved?: { state: State; revision: string; time: number };
  #macroSaved?: { image: WallhackMacroImage; revision: string; time: number };
  #owner = globalThis.crypto.randomUUID();
  #cancel?: () => void;
  #timeout: number;
  #maxAge: number;

  constructor(port: WallhackResearchTransport, options: { timeoutMs?: number; maxAgeMs?: number } = {}) {
    this.#port = port; this.#timeout = options.timeoutMs ?? 2000; this.#maxAge = options.maxAgeMs ?? 5000;
    if (![this.#timeout, this.#maxAge].every(x => Number.isFinite(x) && x > 0)) throw new Error('WALLHACK: invalid deadline');
  }

  get status() { return { registered: false, closed: this.#closed, busy: this.#busy, uncertain: this.#uncertain, macroWritesEnabled: false }; }
  close() { this.#closed = true; this.#saved = undefined; this.#macroSaved = undefined; this.#cancel?.(); }

  async #io<T>(operation: () => Promise<T>): Promise<T> {
    if (this.#closed) throw new Error('WALLHACK: session closed');
    return new Promise<T>((resolve, reject) => {
      let finished = false;
      const finish = (error?: unknown, value?: T) => {
        if (finished) return;
        finished = true; clearTimeout(timer); this.#cancel = undefined;
        if (error !== undefined) reject(error); else resolve(value as T);
      };
      const timer = setTimeout(() => {
        this.#closed = true; this.#saved = undefined; this.#macroSaved = undefined;
        finish(new Error('WALLHACK: timeout, replace transport before recovery'));
      }, this.#timeout);
      this.#cancel = () => finish(new Error('WALLHACK: session closed'));
      Promise.resolve().then(() => {
        if (this.#closed) throw new Error('WALLHACK: session closed');
        return operation();
      }).then(value => finish(undefined, value), error => finish(error ?? new Error('WALLHACK: transport rejected without reason')));
    });
  }

  async #exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (this.#closed) throw new Error('WALLHACK: session closed');
    if (this.#busy) throw new Error('WALLHACK: operation already in progress');
    this.#busy = true;
    try { return await action(); }
    catch (error) { this.#saved = undefined; this.#macroSaved = undefined; throw error; }
    finally { this.#busy = false; }
  }

  async #request(command: WallhackCommand, address = 0, length = 0, payload?: Uint8Array) {
    const request = wallhackFrame(command, address, length, payload);
    const response = await this.#io(() => this.#port.exchange(4, request.slice()));
    return wallhackResponse(response.reportId, response.data, request);
  }

  async #area(address: number, length: number) {
    return (await this.#request(0xa4, address, length)).slice(0, length);
  }

  async #capture(includeCustomCurve = false): Promise<State> {
    const basic = (await this.#request(0xa3)).slice(0, 30);
    const version = (await this.#request(0xbc)).slice(0, 6);
    const info = decodeWallhackIdentity(basic, version);
    if (info.vendorId !== 0x3879 || info.productId !== 0x1110 || info.matrixSize !== 8) {
      throw new Error('WALLHACK: foreign identity or unconfirmed matrix');
    }
    const profile = await this.#area(0, 1), dpi = await this.#area(77, 9), settings = await this.#area(104, 16);
    const keys = (await this.#request(0xa7, 0, 24)).slice(0, 24);
    const dpiRank = await this.#area(12, 1), pollingRank = await this.#area(10, 1);
    let customCurve = new Uint8Array(0);
    if (includeCustomCurve) {
      if (!info.writeLayoutEligible) throw new Error('WALLHACK: custom curve firmware is unconfirmed');
      customCurve = await this.#area(670, 20);
      decodeWallhackCustomCurve(customCurve);
    }
    decodeWallhackSettings(dpi, settings);
    if (dpiRank[0] > 7 || pollingRank[0] > 7) throw new Error('WALLHACK: invalid dial rank');
    if (!equal(basic, (await this.#request(0xa3)).slice(0, 30))
      || !equal(version, (await this.#request(0xbc)).slice(0, 6))
      || !equal(profile, await this.#area(0, 1))) throw new Error('WALLHACK: identity changed during read');
    return { basic, version, profile, dpi, settings, keys, dpiRank, pollingRank, customCurve };
  }

  #publish(state: State) {
    if (this.#closed) throw new Error('WALLHACK: session closed');
    this.#macroSaved = undefined;
    const revision = `${this.#owner}:${++this.#revision}`;
    this.#saved = { state, revision, time: performance.now() };
    return {
      revision, identity: decodeWallhackIdentity(state.basic, state.version), profile: state.profile[0],
      settings: decodeWallhackSettings(state.dpi, state.settings), keys: Array.from(state.keys),
      customDpiSelected: state.dpiRank[0] === 7, customPollingSelected: state.pollingRank[0] === 7,
      customCurve: state.customCurve.length ? decodeWallhackCustomCurve(state.customCurve) : null,
      verification: 'synthetic-or-injected-transport' as const, persistence: 'power-cycle-unproven' as const,
    };
  }

  read(options: { customCurve?: boolean } = {}) {
    const includeCustomCurve = options.customCurve === true;
    return this.#exclusive(async () => {
      const state = await this.#capture(includeCustomCurve); this.#uncertain = false;
      return this.#publish(state);
    });
  }

  #change(revision: string, make: (state: State) => { expected: State; commands: Uint8Array[] }) {
    return this.#exclusive(async () => {
      const saved = this.#saved;
      if (!saved || this.#uncertain || revision !== saved.revision || performance.now() - saved.time > this.#maxAge) throw new Error('WALLHACK: fresh snapshot required');
      if (!decodeWallhackIdentity(saved.state.basic, saved.state.version).writeLayoutEligible) throw new Error('WALLHACK: firmware tuple is read-only');
      const plan = make(saved.state), fresh = await this.#capture(saved.state.customCurve.length > 0);
      if (!same(fresh, saved.state)) throw new Error('WALLHACK: stale snapshot');
      if (same(fresh, plan.expected)) return { status: 'unchanged' as const, snapshot: this.#publish(fresh) };
      let committed = false;
      this.#uncertain = true;
      try {
        await this.#request(0xa1);
        for (const frame of plan.commands) {
          const response = await this.#io(() => this.#port.exchange(4, frame.slice()));
          wallhackResponse(response.reportId, response.data, frame);
        }
        await this.#request(0xa2); committed = true;
        await this.#io(() => this.#port.settle(500));
        const observed = await this.#capture(saved.state.customCurve.length > 0);
        if (!same(observed, plan.expected)) throw new Error('WALLHACK: independent readback mismatch');
        this.#uncertain = false;
        return { status: 'readback-confirmed' as const, snapshot: this.#publish(observed) };
      } catch (error) {
        if (!committed) this.#closed = true;
        throw error;
      }
    });
  }

  writeSettings(revision: string, patch: WallhackPatch) {
    const copy = { ...patch };
    return this.#change(revision, state => {
      const plan = patchWallhackSettings(state.dpi, state.settings, copy);
      return {
        expected: { ...state, dpi: plan.dpi, settings: plan.settings },
        commands: plan.writes.map(write => wallhackFrame(0xa5, write.address, write.bytes.length, write.bytes)),
      };
    });
  }

  writeButton(revision: string, slot: number, binding: WallhackButton) {
    const copy = { ...binding };
    return this.#change(revision, state => {
      const plan = patchWallhackButton(state.keys, slot, copy);
      return { expected: { ...state, keys: plan.keys }, commands: [wallhackFrame(0xa8, plan.address, 3, plan.payload)] };
    });
  }

  writeCustomCurve(revision: string, points: readonly { speed: number; gain: number }[]) {
    const copy = points.map(point => ({ ...point }));
    return this.#change(revision, state => {
      if (state.customCurve.length !== 20) throw new Error('WALLHACK: fresh custom curve snapshot required');
      const bytes = encodeWallhackCustomCurve(copy);
      return { expected: { ...state, customCurve: bytes }, commands: [wallhackFrame(0xa5, 670, 20, bytes)] };
    });
  }

  async #macroRange(address: number, length: number) {
    const chunks: Uint8Array[] = [];
    for (let offset = 0; offset < length; offset += 24) {
      const size = Math.min(24, length - offset);
      chunks.push((await this.#request(0xac, address + offset, size)).slice(0, size));
    }
    return Uint8Array.from(chunks.flatMap(chunk => Array.from(chunk)));
  }

  async #captureMacroImage() {
    const before = await this.#capture();
    const info = decodeWallhackIdentity(before.basic, before.version);
    if (!info.writeLayoutEligible || info.macroSpaceBytes < 544) throw new Error('WALLHACK macro: unconfirmed firmware or capacity');
    const index = await this.#macroRange(16, 8), arena = await this.#macroRange(32, 512);
    const secondIndex = await this.#macroRange(16, 8), secondArena = await this.#macroRange(32, 512);
    const after = await this.#capture();
    if (this.#closed) throw new Error('WALLHACK: session closed');
    if (!same(before, after) || !equal(index, secondIndex) || !equal(arena, secondArena)) {
      throw new Error('WALLHACK macro: image changed during independent reads');
    }
    return createWallhackMacroImage({ basic: before.basic, version: before.version, profile: before.profile, keys: before.keys, index, arena });
  }

  readMacroImage() {
    return this.#exclusive(async () => {
      this.#saved = undefined; this.#macroSaved = undefined;
      if (this.#uncertain) throw new Error('WALLHACK macro: ordinary state recovery required');
      const image = await this.#captureMacroImage();
      if (this.#closed) throw new Error('WALLHACK: session closed');
      const revision = `${this.#owner}:macro:${++this.#revision}`;
      this.#macroSaved = { image, revision, time: performance.now() };
      return Object.freeze({ revision, image, verification: 'synthetic-or-injected-transport' as const, macroWritesEnabled: false as const });
    });
  }

  previewMacro(revision: string, slot: number, steps: readonly WallhackMacroStep[]) {
    return this.#exclusive(async () => {
      const saved = this.#macroSaved;
      if (!saved || this.#uncertain || revision !== saved.revision || performance.now() - saved.time > this.#maxAge) {
        throw new Error('WALLHACK macro: fresh instance-bound image required');
      }
      const plan = planWallhackMacroPatch(saved.image, slot, steps);
      const fresh = await this.#captureMacroImage();
      if (this.#closed) throw new Error('WALLHACK: session closed');
      if (!sameWallhackMacroImage(fresh, saved.image)) throw new Error('WALLHACK macro: stale image');
      return Object.freeze({ ...plan, basedOnRevision: revision, independentlyRevalidated: true as const });
    });
  }
}
