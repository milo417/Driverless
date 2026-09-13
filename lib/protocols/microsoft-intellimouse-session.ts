import {
  cloneMicrosoftRaw, microsoftDecodeReply, microsoftFields, microsoftIdentityKey,
  microsoftRawEqual, microsoftReadRequest, microsoftSettings, planMicrosoftChanges,
} from "./microsoft-intellimouse-codec.ts";
import type { MicrosoftChanges, MicrosoftEndpoint, MicrosoftRawState, MicrosoftRequest } from "./microsoft-intellimouse-codec.ts";

export interface MicrosoftSyntheticTransport {
  readonly mode: "synthetic";
  identity(): MicrosoftEndpoint;
  sendFeatureReport(reportId: number, data: Uint8Array, signal: AbortSignal): Promise<void>;
  getInputReport(reportId: number, dataBytes: number, signal: AbortSignal): Promise<{ reportId: number; data: Uint8Array }>;
}

export interface MicrosoftSnapshot {
  revision: number;
  endpoint: MicrosoftEndpoint;
  hardwareVerified: false;
  registered: false;
  scope: "complete-confirmed-query-set";
  settings: ReturnType<typeof microsoftSettings>;
  raw: MicrosoftRawState;
}

const owners = new WeakSet<MicrosoftSyntheticTransport>();

export class MicrosoftIntelliMouseSession {
  private readonly transport: MicrosoftSyntheticTransport;
  private readonly endpoint: MicrosoftEndpoint;
  private readonly identityKey: string;
  private readonly timeoutMs: number;
  private controller: AbortController | null = null;
  private ioActive = false;
  private busy = false;
  private closed = false;
  private revision = 0;
  private baseline: MicrosoftRawState | null = null;
  private lastFailure: string | null = null;
  private writeOutcome: "none" | "uncertain" | "verified" = "none";

  constructor(transport: MicrosoftSyntheticTransport, timeoutMs = 1800) {
    if (transport.mode !== "synthetic") throw new Error("Unregistered Microsoft module accepts synthetic transports only");
    if (owners.has(transport)) throw new Error("Microsoft transport is already owned or draining");
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30000) throw new Error("Invalid Microsoft timeout");
    this.transport = transport;
    this.endpoint = { ...transport.identity() };
    this.identityKey = microsoftIdentityKey(this.endpoint);
    this.timeoutMs = timeoutMs;
    owners.add(transport);
  }

  get status() {
    return { state: this.closed ? "closed" : this.baseline ? "ready" : "refresh-required",
      busy: this.busy, ioActive: this.ioActive, revision: this.revision,
      lastFailure: this.lastFailure, writeOutcome: this.writeOutcome } as const;
  }

  close(): void {
    this.closed = true;
    this.baseline = null;
    this.controller?.abort(new Error("Microsoft session closed"));
    if (!this.ioActive) owners.delete(this.transport);
  }

  private assertIdentity(): void {
    if (this.closed) throw new Error("Microsoft session closed");
    if (this.transport.mode !== "synthetic" || microsoftIdentityKey(this.transport.identity()) !== this.identityKey) {
      throw new Error("Microsoft endpoint or configuration identity changed");
    }
  }

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (this.busy || this.ioActive) throw new Error("Microsoft operation is busy or draining");
    this.busy = true;
    try {
      this.assertIdentity();
      return await operation();
    } catch (error) {
      this.baseline = null;
      this.lastFailure = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      this.busy = false;
    }
  }

  private async exchange(query: MicrosoftRequest): Promise<Uint8Array> {
    this.assertIdentity();
    if (this.ioActive) throw new Error("Overlapping Microsoft I/O");
    const controller = new AbortController();
    this.controller = controller;
    this.ioActive = true;
    const abort = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
    });
    const timer = setTimeout(() => controller.abort(new Error(`Microsoft timeout: ${query.field}`)), this.timeoutMs);
    const operation = (async () => {
      try {
        controller.signal.throwIfAborted();
        await this.transport.sendFeatureReport(query.featureReportId, query.featureData.slice(), controller.signal);
        controller.signal.throwIfAborted();
        this.assertIdentity();
        const reply = await this.transport.getInputReport(query.inputReportId, query.inputDataBytes, controller.signal);
        controller.signal.throwIfAborted();
        this.assertIdentity();
        return microsoftDecodeReply(query, reply.reportId, reply.data);
      } finally {
        this.ioActive = false;
        this.controller = null;
        if (this.closed) owners.delete(this.transport);
      }
    })();
    try {
      return await Promise.race([operation, abort]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async readAll(): Promise<MicrosoftRawState> {
    const read = async () => {
      const state: MicrosoftRawState = {};
      for (const field of microsoftFields(this.endpoint)) {
        state[field] = await this.exchange(microsoftReadRequest(this.endpoint, field));
      }
      microsoftSettings(this.endpoint, state);
      return state;
    };
    const first = await read();
    const second = await read();
    if (!microsoftRawEqual(this.endpoint, first, second)) throw new Error("Microsoft state changed during complete reads");
    return second;
  }

  private publish(raw: MicrosoftRawState): MicrosoftSnapshot {
    this.assertIdentity();
    this.baseline = cloneMicrosoftRaw(raw);
    this.revision++;
    this.lastFailure = null;
    return { revision: this.revision, endpoint: { ...this.endpoint }, hardwareVerified: false,
      registered: false, scope: "complete-confirmed-query-set", settings: microsoftSettings(this.endpoint, raw),
      raw: cloneMicrosoftRaw(raw) };
  }

  refresh(): Promise<MicrosoftSnapshot> {
    return this.exclusive(async () => this.publish(await this.readAll()));
  }

  async apply(expectedRevision: number, changes: MicrosoftChanges): Promise<MicrosoftSnapshot> {
    if (this.busy || this.ioActive) throw new Error("Microsoft operation is busy or draining");
    if (!this.baseline || expectedRevision !== this.revision) throw new Error("Fresh Microsoft snapshot required");
    const baseline = cloneMicrosoftRaw(this.baseline);
    const steps = planMicrosoftChanges(this.endpoint, baseline, changes);
    return this.exclusive(async () => {
      let expected = baseline;
      let observed = await this.readAll();
      if (!microsoftRawEqual(this.endpoint, expected, observed)) throw new Error("Microsoft stale snapshot; no write sent");
      this.writeOutcome = "none";
      for (let index = 0; index < steps.length; index++) {
        if (index > 0) observed = await this.readAll();
        if (!microsoftRawEqual(this.endpoint, expected, observed)) throw new Error("Microsoft state changed before next write");
        const step = steps[index];
        this.writeOutcome = "uncertain";
        await this.exchange(step.request);
        observed = await this.readAll();
        if (!microsoftRawEqual(this.endpoint, step.expected, observed)) throw new Error(`Microsoft independent readback mismatch: ${step.request.field}`);
        expected = step.expected;
      }
      if (steps.length) this.writeOutcome = "verified";
      return this.publish(observed);
    });
  }
}
