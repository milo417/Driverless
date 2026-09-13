export type AkitsuModel = "TD006" | "Akitsu_M_3950";
export type AkitsuConnection = "wired" | "wireless";
export type AkitsuProtocolLayout = "new" | "legacy";

export class ArbiterStudioR01Error extends Error {
  readonly code: string;
  readonly raw?: Uint8Array;

  constructor(code: string, message: string, raw?: Uint8Array) {
    super(message);
    this.name = "ArbiterStudioR01Error";
    this.code = code;
    this.raw = raw?.slice();
  }
}

export interface AkitsuModelDeclaration {
  readonly name: string;
  readonly vid: number;
  readonly wiredPid: number;
  readonly wirelessPid: number;
  readonly dpiMax: number;
  readonly maxStages: number;
  readonly lod: readonly number[];
  readonly physicalButtons: readonly number[];
  readonly tracking20k: boolean;
  readonly independentXY: false;
}

// Model declarations are not device admission evidence.
export const AKITSU_MODELS: Readonly<Record<AkitsuModel, AkitsuModelDeclaration>> = Object.freeze({
  TD006: Object.freeze({
    name: "Akitsu Small 3395", vid: 0x373e, wiredPid: 0x0009, wirelessPid: 0x000a,
    dpiMax: 26000, maxStages: 5, lod: Object.freeze([1, 2]),
    physicalButtons: Object.freeze([1, 2, 3, 4, 5, 35, 28]),
    tracking20k: false, independentXY: false as const,
  }),
  Akitsu_M_3950: Object.freeze({
    name: "Akitsu Medium 3950", vid: 0x373e, wiredPid: 0x0066, wirelessPid: 0x0067,
    dpiMax: 30000, maxStages: 5, lod: Object.freeze([0.7, 1, 2]),
    physicalButtons: Object.freeze([1, 2, 3, 4, 5]),
    tracking20k: true, independentXY: false as const,
  }),
});

export const AKITSU_POLLING_HZ = Object.freeze({
  wired: Object.freeze([500, 1000]),
  wireless: Object.freeze([500, 1000, 2000, 4000, 8000]),
});

export function akitsuModel(model: AkitsuModel): AkitsuModelDeclaration {
  if (model !== "TD006" && model !== "Akitsu_M_3950") {
    throw new ArbiterStudioR01Error("MODEL", "Model is outside this family allocation");
  }
  return AKITSU_MODELS[model];
}

export function boundedInteger(value: number, min: number, max: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new ArbiterStudioR01Error("RANGE", `${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}

export interface AkitsuContext {
  readonly model: AkitsuModel;
  readonly connection: AkitsuConnection;
  readonly protocol: AkitsuProtocolLayout;
  readonly profile: number;
  readonly observedPollingHz?: number;
}

export function checkedAkitsuContext(context: AkitsuContext): Readonly<AkitsuContext> {
  akitsuModel(context.model);
  if (context.connection !== "wired" && context.connection !== "wireless") {
    throw new ArbiterStudioR01Error("ENUM", "Explicit wired or wireless declaration required");
  }
  if (context.protocol !== "new" && context.protocol !== "legacy") {
    throw new ArbiterStudioR01Error("ENUM", "Explicit protocol layout required");
  }
  if (context.protocol === "legacy" && context.model !== "TD006") {
    throw new ArbiterStudioR01Error("UNSUPPORTED", "Legacy layout is only evidenced for TD006");
  }
  boundedInteger(context.profile, 1, 3, "profile");
  if (context.observedPollingHz !== undefined && !AKITSU_POLLING_HZ[context.connection].includes(context.observedPollingHz)) {
    throw new ArbiterStudioR01Error("ENUM", "Observed polling rate is outside the model declaration");
  }
  return Object.freeze({ ...context });
}

export function declaredAkitsuCandidate(vid: number, pid: number) {
  boundedInteger(vid, 0, 65535, "VID");
  boundedInteger(pid, 0, 65535, "PID");
  for (const model of ["TD006", "Akitsu_M_3950"] as const) {
    const entry = AKITSU_MODELS[model];
    if (vid === entry.vid && (pid === entry.wiredPid || pid === entry.wirelessPid)) {
      return Object.freeze({ model, connection: pid === entry.wiredPid ? "wired" as const : "wireless" as const,
        evidence: "declaration-only" as const, hardwareValidated: false as const });
    }
  }
  return undefined;
}
