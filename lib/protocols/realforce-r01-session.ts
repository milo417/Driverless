import { encodeDpiStage, encodeGetSettings, encodeLiftOffDistance, encodePollingRate,
  integer, parseAck, parseSettings, RealforceR01Error, sourceModelPlan } from "./realforce-r01-codec.ts";
import type { MouseSettings, SettingsVariant } from "./realforce-r01-codec.ts";

export type ReplayStep = {
  request: Uint8Array;
  response?: Uint8Array;
  delayMs?: number;
  fault?: "timeout" | "disconnect" | "io";
};

type State = "ready" | "busy" | "faulted" | "closed";

// Accepts transcript data only. No device or transport callback can be attached.
export class RealforceR01ReplaySession {
  readonly mode = "offline-replay";
  readonly hardwareVerified = false;
  readonly persisted = false;
  readonly #steps: ReplayStep[];
  readonly #variant: SettingsVariant;
  readonly #pollingSelector: boolean;
  readonly #timeoutMs: number;
  #cursor = 0;
  #state: State = "ready";
  #cancel: ((error: RealforceR01Error) => void) | undefined;

  constructor(model: "M01U" | "M02U", firmwareCompareHex: string,
    transcript: readonly ReplayStep[], timeoutMs = 1000) {
    const plan = sourceModelPlan(model, firmwareCompareHex);
    this.#variant = plan.variant;
    this.#pollingSelector = plan.pollingSelector;
    this.#timeoutMs = integer(timeoutMs, 1, 60000, "timeoutMs");
    if (!Array.isArray(transcript) || transcript.length > 4096) {
      throw new RealforceR01Error("argument", "Invalid transcript");
    }
    this.#steps = transcript.map(step => {
      if (!(step.request instanceof Uint8Array) || step.request.length !== 65 ||
          (step.response !== undefined && !(step.response instanceof Uint8Array)) ||
          (step.fault !== undefined && !["timeout", "disconnect", "io"].includes(step.fault))) {
        throw new RealforceR01Error("argument", "Invalid transcript step");
      }
      const delayMs = integer(step.delayMs ?? 0, 0, 60000, "delayMs");
      return { request: new Uint8Array(step.request),
        response: step.response === undefined ? undefined : new Uint8Array(step.response),
        delayMs, fault: step.fault };
    });
  }

  get state(): State { return this.#state; }
  get consumedSteps(): number { return this.#cursor; }

  close(): void {
    this.#state = "closed";
    this.#cancel?.(new RealforceR01Error("disconnect", "Replay session closed"));
  }

  saveSettings(): never {
    throw new RealforceR01Error("evidence-gap", "Persistent saves are disabled without hardware evidence");
  }

  #exchange(request: Uint8Array): Promise<Uint8Array> {
    const step = this.#steps[this.#cursor];
    if (!step || request.some((byte, i) => step.request[i] !== byte)) {
      return Promise.reject(new RealforceR01Error("transcript", "Request does not match the next source transcript step"));
    }
    this.#cursor++;
    return new Promise((resolve, reject) => {
      let finished = false;
      let completion: ReturnType<typeof setTimeout> | undefined;
      const finish = (error?: RealforceR01Error) => {
        if (finished) return;
        finished = true;
        clearTimeout(deadline);
        if (completion !== undefined) clearTimeout(completion);
        this.#cancel = undefined;
        if (error) reject(error);
        else resolve(new Uint8Array(step.response!));
      };
      const deadline = setTimeout(() => finish(new RealforceR01Error("timeout", "Replay response timed out")), this.#timeoutMs);
      this.#cancel = finish;
      if (step.fault !== "timeout") {
        completion = setTimeout(() => {
          if (step.fault) finish(new RealforceR01Error(step.fault, "Replay transport failure"));
          else if (step.response === undefined) finish(new RealforceR01Error("transcript", "Missing replay response"));
          else finish();
        }, step.delayMs);
      }
    });
  }

  async #operation<T>(body: () => Promise<T>): Promise<T> {
    if (this.#state === "busy") throw new RealforceR01Error("busy", "Replay operation already in flight");
    if (this.#state !== "ready") throw new RealforceR01Error("closed", "Replay session is unavailable");
    this.#state = "busy";
    try {
      const result = await body();
      if (this.#state !== "busy") throw new RealforceR01Error("closed", "Replay session was closed");
      this.#state = "ready";
      return result;
    } catch (error) {
      if (this.#state === "busy") this.#state = "faulted";
      throw error;
    }
  }

  readSettings(): Promise<MouseSettings> {
    return this.#operation(async () => parseSettings(
      await this.#exchange(encodeGetSettings(this.#variant)), this.#variant));
  }

  #writeAndRead(request: Uint8Array, verify: (settings: MouseSettings) => boolean) {
    return this.#operation(async () => {
      parseAck(await this.#exchange(request), request[3]);
      const settings = parseSettings(await this.#exchange(encodeGetSettings(this.#variant)), this.#variant);
      if (!verify(settings)) throw new RealforceR01Error("readback", "Independent replay GET does not confirm the requested field");
      return { settings, verification: "replayed-independent-get" as const,
        hardwareVerified: false as const, persisted: false as const };
    });
  }

  setDpiStage(stage: number, enabled: boolean, dpiCode: number) {
    const request = encodeDpiStage(stage, enabled, dpiCode);
    return this.#writeAndRead(request, settings =>
      settings.stages[stage].dpiCode === dpiCode && settings.stages[stage].enabled === enabled);
  }

  setLiftOffDistance(mm: number) {
    return this.#writeAndRead(encodeLiftOffDistance(mm), settings => settings.liftOffDistanceMm === mm);
  }

  setPollingRate(hz: number) {
    if (!this.#pollingSelector) throw new RealforceR01Error("evidence-gap", "M01U source disables polling selection");
    return this.#writeAndRead(encodePollingRate(hz), settings => settings.pollingHz === hz);
  }
}
