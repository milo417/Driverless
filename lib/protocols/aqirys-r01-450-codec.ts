import { aqirys450Definition, aqirys450DefaultMatrix } from "./aqirys-r01-450-models.ts";
import type { Aqirys450Variant } from "./aqirys-r01-450-models.ts";

export class Aqirys450CodecError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = "Aqirys450CodecError";
  }
}

export type Aqirys450ReadKind = "options" | "dpi" | "matrix" | "profile";
export interface Aqirys450Draft {
  qualification: "offline-unfinalized";
  transportReady: false;
  variant: Aqirys450Variant;
  operation: string;
  checksumPolicy: "BIT7-native-unresolved";
  checksumEnum: 0;
  bytes: Uint8Array;
}

const rates: ReadonlyArray<readonly [number, number]> = [
  [125, 8], [250, 4], [500, 2], [1000, 1], [2000, 132], [4000, 130], [8000, 129],
];

function fail(code: string, message: string): never { throw new Aqirys450CodecError(code, message); }
function integer(value: number, min: number, max: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail("range", `Invalid ${name}`);
}
function image64(input: Uint8Array): Uint8Array {
  if (!(input instanceof Uint8Array) || input.length !== 64) fail("length", "Expected exactly 64 payload bytes");
  return Uint8Array.from(input);
}
function u16(bytes: Uint8Array, offset: number): number { return bytes[offset] | (bytes[offset + 1] << 8); }
function put16(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 255;
  bytes[offset + 1] = value >>> 8;
}
function draft(variant: Aqirys450Variant, operation: string, bytes: Uint8Array): Aqirys450Draft {
  aqirys450Definition(variant);
  return { qualification: "offline-unfinalized", transportReady: false, variant, operation,
    checksumPolicy: "BIT7-native-unresolved", checksumEnum: 0, bytes };
}

export function buildAqirys450ReadDraft(
  variant: Aqirys450Variant, kind: Aqirys450ReadKind, profile = 0,
): Aqirys450Draft {
  integer(profile, 0, 255, "profile byte");
  const commands = { options: 211, dpi: 212, matrix: 208, profile: 133 } as const;
  if (!Object.hasOwn(commands, kind)) fail("kind", "Unsupported read kind");
  const bytes = new Uint8Array(kind === "options" || kind === "dpi" ? 8 : 64);
  bytes[0] = commands[kind];
  if (kind === "dpi" || kind === "matrix") bytes[1] = profile;
  return draft(variant, `read-${kind}`, bytes);
}

// Header/checksum bytes remain opaque. This does not authenticate a response.
export function parseAqirys450DpiImage(input: Uint8Array) {
  const rawImage = image64(input);
  const currentStage = rawImage[2];
  const slotCount = rawImage[3];
  if (slotCount < 1 || slotCount > 8 || currentStage >= slotCount) fail("stages", "Invalid DPI stage header");
  return {
    rawImage, currentStage, slotCount, profileByteRaw: rawImage[1],
    xDpi: Array.from({ length: 8 }, (_, index) => u16(rawImage, 8 + index * 2)),
    yDpi: Array.from({ length: 8 }, (_, index) => u16(rawImage, 24 + index * 2)),
    colors: Array.from({ length: 8 }, (_, index) => (rawImage[40 + index * 3] << 16) |
      (rawImage[41 + index * 3] << 8) | rawImage[42 + index * 3]),
  };
}

export function parseAqirys450OptionsImage(input: Uint8Array) {
  const rawImage = image64(input);
  const flags = u16(rawImage, 12);
  return {
    rawImage, profile: rawImage[8], rateCode: rawImage[9],
    rateHz: rates.find((entry) => entry[1] === rawImage[9])?.[0],
    debounceRaw: rawImage[10], flagsRaw: flags, unknownFlags: flags & 0xffe0,
    lightOff: Boolean(flags & 1), wheelLightOff: Boolean(flags & 2),
    smooth: Boolean(flags & 4), ledSelect: Boolean(flags & 8), powerSaveMode: Boolean(flags & 16),
    buttonChangeRaw: rawImage[14], wheelToButtonRaw: rawImage[15], buttonToWheelRaw: rawImage[16],
    xSensitivityRaw: rawImage[50], ySensitivityRaw: rawImage[51],
    liftCutOffRaw: rawImage[52], angleSnapRaw: rawImage[53], chargingSwitchRaw: rawImage[60],
  };
}

export function patchAqirys450RateDraft(
  variant: Aqirys450Variant, input: Uint8Array, rateHz: number,
): Aqirys450Draft {
  const def = aqirys450Definition(variant);
  if (!def.reportRates.includes(rateHz)) fail("rate", "Rate is not declared for this source variant");
  const bytes = parseAqirys450OptionsImage(input).rawImage;
  bytes[0] = 83;
  bytes[9] = rates.find((entry) => entry[0] === rateHz)![1];
  return draft(variant, "patch-options-rate", bytes);
}

export interface Aqirys450DpiPatch {
  currentStage?: number;
  slotCount?: number;
  stages?: ReadonlyArray<{ slot: number; dpi: number }>;
}

export function patchAqirys450DpiDraft(
  variant: Aqirys450Variant, input: Uint8Array, patch: Aqirys450DpiPatch,
): Aqirys450Draft {
  const def = aqirys450Definition(variant);
  const parsed = parseAqirys450DpiImage(input);
  const bytes = parsed.rawImage;
  const count = patch.slotCount ?? parsed.slotCount;
  const current = patch.currentStage ?? parsed.currentStage;
  integer(count, 1, def.declaredSlots, "declared stage count");
  integer(current, 0, count - 1, "current stage");
  const seen = new Set<number>();
  for (const { slot, dpi } of patch.stages ?? []) {
    integer(slot, 0, count - 1, "stage slot");
    if (seen.has(slot)) fail("duplicate", "DPI slot occurs twice");
    seen.add(slot);
    integer(dpi, 0, def.maxDpi, "DPI");
    if (dpi !== 0 && (dpi < 50 || dpi % 50 !== 0)) fail("dpi", "DPI must be zero or a multiple of 50");
    put16(bytes, 8 + slot * 2, dpi);
    put16(bytes, 24 + slot * 2, dpi);
  }
  if (u16(bytes, 8 + current * 2) === 0 || u16(bytes, 24 + current * 2) === 0)
    fail("disabled-stage", "The selected DPI stage is disabled");
  bytes[0] = 84;
  bytes[2] = current;
  bytes[3] = count;
  return draft(variant, "patch-dpi-image", bytes);
}

export function parseAqirys450MatrixImage(variant: Aqirys450Variant, input: Uint8Array) {
  const rawImage = image64(input);
  const defaults = aqirys450DefaultMatrix(variant);
  return {
    rawImage,
    entries: Array.from({ length: 16 }, (_, slot) => {
      const tuple = rawImage.slice(slot * 4, slot * 4 + 4);
      return { slot, tuple, matchesSourceDefault: tuple.every((byte, index) => byte === defaults[slot * 4 + index]) };
    }),
  };
}

export function buildAqirys450ButtonRestoreDraft(
  variant: Aqirys450Variant, profile: number, slot: number,
): Aqirys450Draft {
  integer(profile, 0, 255, "profile byte");
  integer(slot, 0, 15, "matrix slot");
  const defaults = aqirys450DefaultMatrix(variant);
  const bytes = new Uint8Array(64);
  bytes[0] = 80;
  bytes[1] = profile;
  bytes[2] = slot;
  bytes.set(defaults.slice(slot * 4, slot * 4 + 4), 8);
  return draft(variant, "restore-source-default-button", bytes);
}

export type Aqirys450OfflineReadOutcome =
  | { status: "image"; bytes: Uint8Array }
  | { status: "missing" }
  | { status: "disconnected" }
  | { status: "error"; detail?: string };

// Synthetic adapter boundary; no vendor status code is inferred.
export function parseAqirys450ReadOutcome(
  variant: Aqirys450Variant, kind: Aqirys450ReadKind, outcome: Aqirys450OfflineReadOutcome,
) {
  aqirys450Definition(variant);
  if (!outcome || outcome.status !== "image") {
    if (outcome?.status === "disconnected") fail("disconnected", "Read source disconnected");
    if (outcome?.status === "missing") fail("missing-response", "No read image was returned");
    if (outcome?.status === "error") fail("read-error", "Read source returned an error");
    fail("outcome", "Invalid offline read outcome");
  }
  switch (kind) {
    case "dpi": return parseAqirys450DpiImage(outcome.bytes);
    case "options": return parseAqirys450OptionsImage(outcome.bytes);
    case "matrix": return parseAqirys450MatrixImage(variant, outcome.bytes);
    case "profile": { const rawImage = image64(outcome.bytes); return { rawImage, profileByteRaw: rawImage[1] }; }
    default: fail("kind", "Unsupported read kind");
  }
}
