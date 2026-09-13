// Source map: docs/reverse-engineering/realforce-r01.md.
export const REALFORCE_R01_STATUS = Object.freeze({
  registered: false,
  hardwareVerified: false,
  mode: "offline-only" as const,
  physicalDpiScaleVerified: false,
});

export type SettingsVariant = "v120" | "v130";
export type ErrorCode = "argument" | "length" | "signature" | "command" |
  "status" | "fragment" | "busy" | "closed" | "timeout" | "disconnect" |
  "io" | "transcript" | "readback" | "evidence-gap" | "xml";

export class RealforceR01Error extends Error {
  readonly code: ErrorCode;
  readonly deviceStatus: number | undefined;
  constructor(code: ErrorCode, message: string, deviceStatus?: number) {
    super(message);
    this.name = "RealforceR01Error";
    this.code = code;
    this.deviceStatus = deviceStatus;
  }
}

export function integer(value: number, min: number, max: number, name: string): number {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RealforceR01Error("argument", `${name} must be an integer in ${min}..${max}`);
  }
  return value;
}

function boolean(value: boolean): boolean {
  if (typeof value !== "boolean") throw new RealforceR01Error("argument", "Expected boolean");
  return value;
}

function variantCommand(variant: SettingsVariant): number {
  if (variant === "v120") return 5;
  if (variant === "v130") return 6;
  throw new RealforceR01Error("argument", "Unknown settings layout");
}

function request(command: number, payload: number[] = []): Uint8Array {
  const result = new Uint8Array(65);
  result.set([0, 0xaa, 0xaa, command, 0, payload.length, ...payload]);
  return result;
}

export function encodeGetSettings(variant: SettingsVariant): Uint8Array {
  return request(variantCommand(variant));
}

export function encodeDpiStage(stage: number, enabled: boolean, dpiCode: number): Uint8Array {
  return request(0x50, [integer(stage, 0, 3, "stage"), boolean(enabled) ? 0 : 1,
    integer(dpiCode, 0, 119, "dpiCode")]);
}

// Native Mac buffer shape only; no IOHID report-ID conversion is implied.
export function encodeMacDpiBuffer(stage: number, enabled: boolean, dpiCode: number): Uint8Array {
  const result = encodeDpiStage(stage, enabled, dpiCode);
  result[0] = 0x12;
  return result;
}

export function encodeButtonSwap(swapped: boolean): Uint8Array {
  return request(0x10, [boolean(swapped) ? 1 : 0]);
}

export function encodeLiftOffDistance(mm: number): Uint8Array {
  if (mm !== 2 && mm !== 3) throw new RealforceR01Error("argument", "LoD must be 2 or 3 mm");
  return request(0x51, [mm]);
}

export function encodePollingRate(hz: number): Uint8Array {
  if (hz !== 1000 && hz !== 500 && hz !== 125) {
    throw new RealforceR01Error("argument", "Polling rate must be 1000, 500 or 125 Hz");
  }
  return request(0x52, [1000 / hz]);
}

// The source command exists; persistence remains unqualified.
export function encodeSaveCandidate(): Uint8Array {
  return request(4);
}

function response(bytes: Uint8Array, command: number, payloadLength: number): Uint8Array {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 65) {
    throw new RealforceR01Error("length", "Expected a 65-byte Windows logical buffer");
  }
  const raw = new Uint8Array(bytes);
  if (raw[0] !== 0 || raw[1] !== 0x55 || raw[2] !== 0x55) {
    throw new RealforceR01Error("signature", "Unexpected Windows response header");
  }
  if (raw[3] !== command) throw new RealforceR01Error("command", "Response command mismatch");
  if (raw[4] !== 0) throw new RealforceR01Error("status", "Device returned an error", raw[4]);
  if (raw[5] !== 0) throw new RealforceR01Error("fragment", "Fragmented responses are unsupported");
  if (raw[6] !== payloadLength) throw new RealforceR01Error("length", "Declared payload length mismatch");
  return raw;
}

export function parseAck(bytes: Uint8Array, command: number): Uint8Array {
  if (![4, 0x10, 0x50, 0x51, 0x52].includes(command)) {
    throw new RealforceR01Error("command", "Unsupported acknowledgement command");
  }
  return response(bytes, command, 0);
}

export function parseSettings(bytes: Uint8Array, variant: SettingsVariant) {
  const command = variantCommand(variant);
  const raw = response(bytes, command, variant === "v120" ? 21 : 50);
  const stages = Array.from({ length: 4 }, (_, stage) => {
    const enableCode = raw[17 + stage * 2];
    const dpiCode = raw[18 + stage * 2];
    return { stage, enableCode, dpiCode,
      enabled: enableCode === 0 ? true : enableCode === 1 ? false : undefined,
      displayStep: dpiCode <= 119 ? dpiCode + 1 : undefined };
  });
  const pollingCode = raw[27];
  const pollingHz = [1, 2, 8].includes(pollingCode) ? 1000 / pollingCode : undefined;
  return {
    variant, raw, stages, buttonsRaw: raw.slice(7, 13),
    ledRaw: raw.slice(13, 17), selectedStageRaw: raw[25],
    selectedStage: raw[25] <= 3 ? raw[25] : undefined,
    liftOffDistanceRaw: raw[26],
    liftOffDistanceMm: raw[26] === 2 || raw[26] === 3 ? raw[26] : undefined,
    pollingCode, pollingHz,
    extended: variant === "v130" ? {
      customKeysARaw: raw.slice(28, 36), buttonsBRaw: raw.slice(36, 42),
      customKeysBRaw: raw.slice(42, 50), mapSurfaceRaw: raw[50],
      macroEnabledRaw: raw[51], indicatorColorARaw: raw[52], indicatorColorBRaw: raw[53],
      idleLedColorRaw: raw[54], idleLedSecondsRaw: raw[55],
    } : undefined,
    // V120 custom-key reads exceed the declared 21 bytes in the supplier code.
    uninterpretedOffset: variant === "v120" ? 28 : 56,
    uninterpreted: raw.slice(variant === "v120" ? 28 : 56),
    hardwareVerified: false as const,
  };
}

export type MouseSettings = ReturnType<typeof parseSettings>;

export function sourceModelPlan(model: string, firmwareCompareHex: string) {
  if (model !== "M01U" && model !== "M02U") {
    throw new RealforceR01Error("evidence-gap", "Model is outside the two source profiles");
  }
  if (!/^[0-9a-fA-F]{1,4}$/.test(firmwareCompareHex)) {
    throw new RealforceR01Error("argument", "Expected a hexadecimal firmware comparison value");
  }
  return {
    variant: (Number.parseInt(firmwareCompareHex, 16) >= 0x103 ? "v130" : "v120") as SettingsVariant,
    pollingSelector: model === "M02U",
    hardwareQualified: false as const,
  };
}
