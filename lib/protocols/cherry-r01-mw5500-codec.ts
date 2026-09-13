export const cherryMw5500Evidence = Object.freeze({
  sourceSha256: "45497637ba41e7c1f0db993fa17657bb5090e9c001ebeb33d94b25dc544a4f16",
  branch: 2,
  status: "offline-only",
  hardwareVerified: false,
  registered: false,
} as const);

export interface CherryFeatureCandidate {
  reportId: 0;
  data: Uint8Array;
  logical: Uint8Array;
  effect: "setting-candidate" | "read-request";
}

export type CherryReadBlock = "identity" | "runtime" | "parameters-0" | "parameters-64";
export type CherryRateCode = 1 | 2 | 4 | 8 | 33 | 65 | 129;

function integer(value: number, max: number, name: string): number {
  if (!Number.isInteger(value) || value < 0 || value > max) {
    throw new RangeError(`${name} must be an integer from 0 to ${max}`);
  }
  return value;
}

function packet(command: number, address: number, length: number, values: readonly number[]): CherryFeatureCandidate {
  const logical = new Uint8Array(9);
  logical.set([0, command, address, length]);
  logical.set(values, 4);
  return { reportId: 0, logical, data: logical.slice(1), effect: "setting-candidate" };
}

export function buildCherryReadRequest(block: CherryReadBlock): CherryFeatureCandidate {
  const logical = new Uint8Array(65);
  switch (block) {
    case "identity": logical[1] = 0x81; break;
    case "runtime": logical[1] = 0x82; break;
    case "parameters-0": logical.set([0x83, 0, 0x40], 1); break;
    case "parameters-64": logical.set([0x83, 0x40, 0x40], 1); break;
    default: throw new RangeError("Unknown read block");
  }
  // The vendor queue keeps nine bytes, then removes the first byte.
  return { reportId: 0, logical, data: logical.slice(1, 9), effect: "read-request" };
}

export function encodeCherryDpi(index: number, value: number): CherryFeatureCandidate {
  integer(index, 5, "DPI slot");
  integer(value, 0xffff, "DPI field");
  return packet(3, 9 + 2 * index, 2, [value & 255, value >>> 8]);
}

export function encodeCherryDpiColor(index: number, rgb: readonly number[]): CherryFeatureCandidate {
  integer(index, 5, "DPI slot");
  if (!Array.isArray(rgb) || rgb.length !== 3) throw new RangeError("RGB requires three bytes");
  return packet(3, 0x1c + 3 * index, 3, rgb.map((v) => integer(v, 255, "RGB channel")));
}

export function encodeCherryDpiIndex(index: number): CherryFeatureCandidate {
  return packet(2, 1, 1, [integer(index, 5, "DPI slot")]);
}

export function encodeCherryRateCode(code: CherryRateCode): CherryFeatureCandidate {
  if (![1, 2, 4, 8, 33, 65, 129].includes(code)) throw new RangeError("Unknown rate code");
  return packet(2, 0, 1, [code]);
}

export type CherryByteSetting = "keyResponseCode" | "lodCode" | "sleepTimeCode" | "moveWakeup";

export function encodeCherryByteSetting(name: CherryByteSetting, value: number): CherryFeatureCandidate {
  const addresses = { keyResponseCode: 0, lodCode: 0x19, sleepTimeCode: 0x1a, moveWakeup: 0x1b };
  if (!Object.hasOwn(addresses, name)) throw new RangeError("Unknown byte setting");
  integer(value, name === "moveWakeup" ? 1 : 255, name);
  return packet(3, addresses[name], 1, [value]);
}

export interface CherryCallingPatch {
  button5?: boolean;
  button6?: boolean;
}

function booleanPatch(prior: number, patch: object, masks: Readonly<Record<string, number>>): number {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) throw new TypeError("Expected a flag patch");
  let value = integer(prior, 255, "Prior flags");
  for (const [name, enabled] of Object.entries(patch)) {
    if (!Object.hasOwn(masks, name)) throw new RangeError(`Unknown flag ${name}`);
    if (typeof enabled !== "boolean") throw new TypeError(`${name} must be boolean`);
    const mask = masks[name];
    value = enabled ? value | mask : value & ~mask;
  }
  return value;
}

export function encodeCherryCallingMode(prior: number, patch: CherryCallingPatch): CherryFeatureCandidate {
  return packet(1, 2, 0, [booleanPatch(prior, patch, { button5: 1, button6: 2 })]);
}

export interface CherrySensorPatch {
  motionSync?: boolean;
  angleSnapping?: boolean;
  ripple?: boolean;
  highSpeed?: boolean;
  longDistance?: boolean;
  mode?: 0 | 1 | 2;
}

export function encodeCherrySensorFlags(prior: number, patch: CherrySensorPatch): CherryFeatureCandidate {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) throw new TypeError("Expected a sensor patch");
  const { mode, ...flags } = patch;
  let value = booleanPatch(prior, flags, { motionSync: 1, angleSnapping: 2, ripple: 4, highSpeed: 8, longDistance: 0x20 });
  if (Object.hasOwn(patch, "mode")) {
    if (mode !== 0 && mode !== 1 && mode !== 2) throw new RangeError("Unknown sensor mode");
    value = (value & 0x3f) | (mode << 6);
  }
  return packet(3, 2, 1, [value]);
}

export interface CherrySettingObservation {
  kind: "dpi" | "dpiColor" | "dpiIndex" | "rateCode" | "callingMode" | "sensorFlags" | CherryByteSetting | "unknown";
  raw: Uint8Array;
  index?: number;
  value?: number;
  rgb?: readonly number[];
}

export function inspectCherrySettingFrame(input: Uint8Array | DataView): CherrySettingObservation {
  if (!(input instanceof Uint8Array) && !(input instanceof DataView)) throw new TypeError("Expected bytes");
  if (input.byteLength !== 9) throw new RangeError("Expected nine logical bytes");
  const raw = new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice();
  if (raw[0] !== 0) throw new RangeError("Expected logical report ID zero");
  const unknown: CherrySettingObservation = { kind: "unknown", raw };
  const [op, address, length, value] = raw.slice(1, 5);
  if (op === 1 && address === 2 && length === 0) return { kind: "callingMode", raw, value };
  if (op === 2 && length === 1 && address === 0) return { kind: "rateCode", raw, value };
  if (op === 2 && length === 1 && address === 1) return { kind: "dpiIndex", raw, value };
  if (op !== 3) return unknown;
  if (length === 2 && address >= 9 && address <= 19 && (address - 9) % 2 === 0) {
    return { kind: "dpi", raw, index: (address - 9) / 2, value: raw[4] | (raw[5] << 8) };
  }
  if (length === 3 && address >= 0x1c && address <= 0x2b && (address - 0x1c) % 3 === 0) {
    return { kind: "dpiColor", raw, index: (address - 0x1c) / 3, rgb: Array.from(raw.slice(4, 7)) };
  }
  if (length !== 1) return unknown;
  const names: Readonly<Record<number, CherrySettingObservation["kind"]>> = {
    0: "keyResponseCode", 2: "sensorFlags", 25: "lodCode", 26: "sleepTimeCode", 27: "moveWakeup",
  };
  return { kind: names[address] ?? "unknown", raw, value };
}
