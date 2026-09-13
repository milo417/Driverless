import {
  cloneOrbitalRaw, describeOrbitalEndpoint, orbitalButtonValue, orbitalEndpointKey,
  orbitalPairedIdentity, orbitalPower, orbitalReadRequest, orbitalReplyMatches,
  orbitalSaveRequest, orbitalSettings, orbitalStateEqual, planOrbitalChanges,
} from "./orbital-dms-codec.ts";
import type { OrbitalChanges, OrbitalEndpoint, OrbitalRawState, OrbitalRequest } from "./orbital-dms-codec.ts";

export interface OrbitalSyntheticTransport {
  readonly mode: "synthetic";
  identity(): OrbitalEndpoint;
  subscribe(listener: (reportId: number, bytes: Uint8Array) => void): () => void;
  send(reportId: number, bytes: Uint8Array): Promise<void>;
}

export interface OrbitalSnapshot {
  revision: number;
  endpoint: OrbitalEndpoint;
  hardwareVerified: false;
  registered: false;
  settings: ReturnType<typeof orbitalSettings>;
  power: ReturnType<typeof orbitalPower>;
  buttons: number[];
  raw: OrbitalRawState;
}

interface PendingReply {
  request: OrbitalRequest;
  receive(bytes: Uint8Array): void;
  fail(error: Error): void;
}

const activeTransports = new WeakSet<OrbitalSyntheticTransport>();

export class OrbitalDmsSession {
  private readonly transport: OrbitalSyntheticTransport;
  private readonly endpoint: OrbitalEndpoint;
  private readonly identityKey: string;
  private readonly timeoutMs: number;
  private readonly unsubscribe: () => void;
  private pending: PendingReply | null = null;
  private ioActive = false;
  private busy = false;
  private closed = false;
  private revision = 0;
  private published: OrbitalRawState | null = null;
  private lastFailure: string | null = null;
  private writeOutcome: "none" | "uncertain" | "verified" = "none";

  constructor(transport: OrbitalSyntheticTransport, timeoutMs = 1800) {
    if (transport.mode !== "synthetic") throw new Error("Unregistered Orbital module accepts synthetic transports only");
    if (activeTransports.has(transport)) throw new Error("Orbital transport already has a session");
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error("Invalid response timeout");
    this.transport = transport;
    this.endpoint = { ...transport.identity() };
    this.identityKey = orbitalEndpointKey(this.endpoint);
    this.timeoutMs = timeoutMs;
    this.unsubscribe = transport.subscribe((reportId, bytes) => {
      const pending = this.pending;
      if (!pending) return;
      try {
        this.assertIdentity();
        if (orbitalReplyMatches(pending.request, reportId, bytes)) pending.receive(bytes.slice());
      } catch (error) {
        pending.fail(error instanceof Error ? error : new Error(String(error)));
      }
    });
    activeTransports.add(transport);
  }

  get status() {
    return { state: this.closed ? "closed" : this.published ? "ready" : "refresh-required",
      busy: this.busy, pending: this.pending !== null, ioActive: this.ioActive, revision: this.revision,
      lastFailure: this.lastFailure, writeOutcome: this.writeOutcome } as const;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.published = null;
    this.pending?.fail(new Error("Orbital session closed"));
    this.unsubscribe();
    if (!this.ioActive) activeTransports.delete(this.transport);
  }

  private assertIdentity(): void {
    if (this.closed) throw new Error("Orbital session closed");
    if (this.transport.mode !== "synthetic") throw new Error("Orbital transport mode changed");
    if (orbitalEndpointKey(this.transport.identity()) !== this.identityKey) throw new Error("Orbital endpoint identity changed");
  }

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (this.busy) throw new Error("Orbital operation already in progress");
    if (this.ioActive) throw new Error("Orbital send is still draining");
    this.busy = true;
    try {
      this.assertIdentity();
      return await operation();
    } catch (error) {
      this.published = null;
      this.lastFailure = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      this.busy = false;
    }
  }

  private exchange(query: OrbitalRequest): Promise<Uint8Array> {
    this.assertIdentity();
    if (this.pending || this.ioActive) throw new Error("Overlapping Orbital request");
    this.ioActive = true;
    const releaseSend = () => {
      this.ioActive = false;
      if (this.closed) activeTransports.delete(this.transport);
    };
    return new Promise((resolve, reject) => {
      let done = false;
      let sent = false;
      let response: Uint8Array | null = null;
      const finish = (error?: Error) => {
        if (done || (!error && (!sent || !response))) return;
        done = true;
        clearTimeout(timer);
        this.pending = null;
        if (error) reject(error);
        else resolve(response!);
      };
      const timer = setTimeout(() => finish(new Error(`Orbital timeout: ${query.label}`)), this.timeoutMs);
      this.pending = {
        request: query,
        receive: bytes => { response = bytes; finish(); },
        fail: error => finish(error),
      };
      Promise.resolve().then(() => {
        this.assertIdentity();
        return this.transport.send(query.reportId, query.data.slice());
      }).then(() => {
        releaseSend();
        this.assertIdentity();
        sent = true;
        finish();
      }).catch(error => {
        releaseSend();
        finish(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  private async readRaw(): Promise<OrbitalRawState> {
    this.assertIdentity();
    const definition = describeOrbitalEndpoint(this.endpoint);
    const read = (target: Parameters<typeof orbitalReadRequest>[1], index = 0) =>
      this.exchange(orbitalReadRequest(this.endpoint, target, index));
    const identity = await read("identity");
    orbitalPairedIdentity(this.endpoint, identity);
    const before = orbitalPower(this.endpoint, await read("power"));
    const base = await read("base");
    const system = definition.family === "dms-v2" ? await read("system") : null;
    const buttons: Uint8Array[] = [];
    for (let index = 0; index < 6; index++) buttons.push(await read("button", index));
    const receiverLight = definition.receiver ? await read("receiver-light") : null;
    const mouseLight: Uint8Array[] = [];
    if (definition.family === "dms-v2" && this.endpoint.source !== "mac-0.3.0") {
      mouseLight.push(await read("mouse-light", 0), await read("mouse-light", 1));
    }
    const power = await read("power");
    if (before.profile !== orbitalPower(this.endpoint, power).profile) throw new Error("Profile changed during full read");
    this.assertIdentity();
    const state = { identity, power, base, system, buttons, receiverLight, mouseLight };
    orbitalSettings(this.endpoint, state);
    return state;
  }

  private publish(state: OrbitalRawState): OrbitalSnapshot {
    this.assertIdentity();
    this.published = cloneOrbitalRaw(state);
    this.revision++;
    this.lastFailure = null;
    const raw = cloneOrbitalRaw(state);
    return {
      revision: this.revision, endpoint: { ...this.endpoint }, hardwareVerified: false, registered: false,
      settings: orbitalSettings(this.endpoint, raw), power: orbitalPower(this.endpoint, raw.power),
      buttons: raw.buttons.map(orbitalButtonValue), raw,
    };
  }

  refresh(): Promise<OrbitalSnapshot> {
    return this.exclusive(async () => this.publish(await this.readRaw()));
  }

  async apply(expectedRevision: number, changes: OrbitalChanges): Promise<OrbitalSnapshot> {
    if (this.busy) throw new Error("Orbital operation already in progress");
    if (this.ioActive) throw new Error("Orbital send is still draining");
    if (!this.published || expectedRevision !== this.revision) throw new Error("Fresh Orbital snapshot is required");
    const baseline = cloneOrbitalRaw(this.published);
    const steps = planOrbitalChanges(this.endpoint, baseline, changes);
    return this.exclusive(async () => {
      let expected = baseline;
      let observed = await this.readRaw();
      if (!orbitalStateEqual(this.endpoint, expected, observed)) throw new Error("Orbital stale snapshot; no write sent");
      this.writeOutcome = "none";
      for (let index = 0; index < steps.length; index++) {
        const step = steps[index];
        if (index > 0) observed = await this.readRaw();
        if (!orbitalStateEqual(this.endpoint, expected, observed)) throw new Error("Orbital state changed before next write");
        this.writeOutcome = "uncertain";
        await this.exchange(step.request);
        if (step.save) await this.exchange(orbitalSaveRequest(this.endpoint));
        observed = await this.readRaw();
        if (!orbitalStateEqual(this.endpoint, step.expected, observed)) throw new Error(`Orbital readback mismatch: ${step.request.label}`);
        expected = step.expected;
      }
      if (steps.length) this.writeOutcome = "verified";
      return this.publish(observed);
    });
  }
}
