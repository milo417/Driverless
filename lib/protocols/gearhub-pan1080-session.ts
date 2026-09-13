import {
  decodeGearhubIdentity, decodePanVersion, decodePanOptions, decodePanDpi,
  equalBytes, payload64, panReadRequest, panRateWrite, panDpiWrite, panButtonWrite,
  type PanReadKind, type PanDpiPatch, type PanMouseButton,
} from "./gearhub-pan1080-codec.ts";

export interface Pan1080Transport {
  readonly source: "synthetic";
  readonly connection: "usb";
  readonly epoch: string;
  readonly descriptor: { vendorId: number; productId: number; usagePage: number; usage: number };
  read(request: Uint8Array, signal?: AbortSignal): Promise<Uint8Array>;
  write(request: Uint8Array, signal?: AbortSignal): Promise<void>;
  settle(signal?: AbortSignal): Promise<void>;
}

type Profile = { dpi: ReturnType<typeof decodePanDpi>; keys: Uint8Array };
type State = {
  epoch: string;
  identity: ReturnType<typeof decodeGearhubIdentity>;
  firmware: ReturnType<typeof decodePanVersion>;
  options: ReturnType<typeof decodePanOptions>;
  profiles: Profile[];
};
export type Pan1080Snapshot = Readonly<State & {
  revision: number;
  coverage: "ordinary-configuration-all-eight-profiles";
  validation: "synthetic-only";
}>;

const queues = new WeakMap<Pan1080Transport, Promise<void>>();
async function exclusive<T>(io: Pan1080Transport, action: () => Promise<T>): Promise<T> {
  const previous = queues.get(io) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const tail = previous.then(() => gate);
  queues.set(io, tail);
  await previous;
  try { return await action(); }
  finally {
    release();
    if (queues.get(io) === tail) queues.delete(io);
  }
}

function sameState(a: State, b: State): boolean {
  return a.epoch === b.epoch && equalBytes(a.identity.raw, b.identity.raw)
    && equalBytes(a.firmware.raw, b.firmware.raw) && equalBytes(a.options.raw, b.options.raw)
    && a.profiles.length === b.profiles.length
    && a.profiles.every((p, i) => equalBytes(p.dpi.raw, b.profiles[i].dpi.raw)
      && equalBytes(p.keys, b.profiles[i].keys));
}

export class GearhubPan1080Session {
  readonly #io: Pan1080Transport;
  #revision = 0;
  #current?: Pan1080Snapshot;
  #baseline?: State;
  #status: "idle" | "reading" | "ready" | "writing" | "uncertain" = "idle";

  constructor(io: Pan1080Transport) {
    this.#io = io;
    this.#check(io.epoch);
  }

  get status() { return this.#status; }

  #check(epoch: string, signal?: AbortSignal): void {
    const { descriptor: d } = this.#io;
    if (this.#io.source !== "synthetic" || this.#io.connection !== "usb")
      throw new Error("Only isolated synthetic direct transport is admitted");
    if (!d || d.vendorId !== 0x3151 || d.productId !== 0x4026 || d.usagePage !== 0xffff || d.usage !== 2)
      throw new Error("Unadmitted transport tuple");
    if (!epoch || this.#io.epoch !== epoch) throw new Error("Transport epoch changed");
    signal?.throwIfAborted();
  }

  async #read(kind: PanReadKind, epoch: string, signal?: AbortSignal, profile?: number) {
    this.#check(epoch, signal);
    const request = panReadRequest(kind, profile);
    const response = await this.#io.read(request.slice(), signal);
    this.#check(epoch, signal);
    const raw = payload64(response);
    if (equalBytes(raw, request)) throw new Error("Request echo is not a state response");
    return raw;
  }

  async #once(epoch: string, signal?: AbortSignal): Promise<State> {
    const identity = decodeGearhubIdentity(await this.#read("identity", epoch, signal));
    if (identity.evidence.kind !== "r2-desktop") throw new Error("Model identity lacks unambiguous R2 desktop evidence");
    const firmware = decodePanVersion(await this.#read("version", epoch, signal));
    const options = decodePanOptions(await this.#read("options", epoch, signal));
    const profiles: Profile[] = [];
    for (let profile = 0; profile < 8; profile++) {
      const dpi = decodePanDpi(await this.#read("dpi", epoch, signal, profile), profile);
      const keys = await this.#read("keys", epoch, signal, profile);
      profiles.push({ dpi, keys });
    }
    const endOptions = await this.#read("options", epoch, signal);
    const endIdentity = await this.#read("identity", epoch, signal);
    const endFirmware = await this.#read("version", epoch, signal);
    if (!equalBytes(options.raw, endOptions) || !equalBytes(identity.raw, endIdentity)
      || !equalBytes(firmware.raw, endFirmware)) throw new Error("State changed during collection");
    return { epoch, identity, firmware, options, profiles };
  }

  async #capture(epoch: string, signal?: AbortSignal): Promise<State> {
    const first = await this.#once(epoch, signal);
    const second = await this.#once(epoch, signal);
    if (!sameState(first, second)) throw new Error("Repeated full state reads disagree");
    return second;
  }

  #publish(state: State, signal?: AbortSignal): Pan1080Snapshot {
    this.#check(state.epoch, signal);
    this.#baseline = structuredClone(state);
    const snapshot = Object.freeze({ ...structuredClone(state), revision: ++this.#revision,
      coverage: "ordinary-configuration-all-eight-profiles" as const, validation: "synthetic-only" as const });
    this.#current = snapshot;
    this.#status = "ready";
    return snapshot;
  }

  #invalidate(): void {
    this.#current = undefined;
    this.#baseline = undefined;
    this.#status = "uncertain";
  }

  async refresh(signal?: AbortSignal): Promise<Pan1080Snapshot> {
    return exclusive(this.#io, async () => {
      this.#status = "reading";
      try { return this.#publish(await this.#capture(this.#io.epoch, signal), signal); }
      catch (error) { this.#invalidate(); throw error; }
    });
  }

  async #update(snapshot: Pan1080Snapshot, plan: (state: State) => { command: Uint8Array; expected: State }, signal?: AbortSignal) {
    return exclusive(this.#io, async () => {
      if (snapshot !== this.#current || !this.#baseline || this.#status !== "ready")
        throw new Error("A fresh snapshot from this session is required");
      const baseline = this.#baseline;
      this.#status = "reading";
      try {
        const before = await this.#capture(baseline.epoch, signal);
        if (!sameState(baseline, before)) throw new Error("Stale snapshot; no configuration was written");
        const { command, expected } = plan(structuredClone(before));
        if (sameState(before, expected)) return this.#publish(before, signal);
        this.#check(before.epoch, signal);
        this.#status = "writing";
        await this.#io.write(command.slice(), signal);
        this.#check(before.epoch, signal);
        await this.#io.settle(signal);
        this.#check(before.epoch, signal);
        const after = await this.#capture(before.epoch, signal);
        if (!sameState(expected, after)) throw new Error("Independent readback disagrees; device state is uncertain");
        return this.#publish(after, signal);
      } catch (error) {
        this.#invalidate();
        throw error;
      }
    });
  }

  setReportRate(snapshot: Pan1080Snapshot, hz: number, signal?: AbortSignal) {
    return this.#update(snapshot, expected => {
      const command = panRateWrite(expected.options.profile, hz);
      expected.options.raw[9] = command[2];
      return { command, expected };
    }, signal);
  }

  setDpiSlot(snapshot: Pan1080Snapshot, profile: number, slot: number, patch: PanDpiPatch, signal?: AbortSignal) {
    // Capture caller input before entering the queue.
    const changes = structuredClone(patch);
    return this.#update(snapshot, expected => {
      if (!Number.isInteger(profile) || profile < 0 || profile > 7) throw new RangeError("Invalid profile");
      const result = panDpiWrite(expected.profiles[profile].dpi.raw, profile, slot, changes);
      expected.profiles[profile].dpi.raw = result.expected;
      return { command: result.command, expected };
    }, signal);
  }

  remapMouseButton(snapshot: Pan1080Snapshot, profile: number, index: number, button: PanMouseButton, signal?: AbortSignal) {
    return this.#update(snapshot, expected => {
      if (!Number.isInteger(profile) || profile < 0 || profile > 7) throw new RangeError("Invalid profile");
      const result = panButtonWrite(expected.profiles[profile].keys, profile, index, button);
      expected.profiles[profile].keys = result.expected;
      return { command: result.command, expected };
    }, signal);
  }
}
