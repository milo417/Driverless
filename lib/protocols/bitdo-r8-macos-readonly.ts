export const BITDO_R8_MACOS_READONLY_SOURCE = Object.freeze({
  software: "Ultimate Software V2",
  version: "1.0.20",
  architecture: "arm64",
  sha256: "0f2cc44f77e84c6008492de8417ebd1ced05f446746b840b2809995de4f6f255",
  status: "experimental-offline-body-parser",
  hardwareVerified: false,
  deviceAdmission: false,
  writesImplemented: false,
} as const);

export interface BitdoR8MacosDpiCallbackBody {
  readonly kind: "dpi-callback-body";
  readonly prefixWordLE: number;
  readonly rawValuesLE: readonly number[];
  copyBytes(): Uint8Array;
}

export interface BitdoR8MacosRateCallbackBody {
  readonly kind: "rate-callback-body";
  readonly countByte: number;
  readonly prefixByte1: number;
  readonly rawValuesLE: readonly number[];
  copyBytes(): Uint8Array;
}

function snapshot(body: Uint8Array, minimum: number): Uint8Array {
  if (!(body instanceof Uint8Array)) {
    throw new TypeError("Expected a callback body as Uint8Array");
  }
  if (body.byteLength < minimum) {
    throw new RangeError(`Callback body requires at least ${minimum} bytes`);
  }
  return new Uint8Array(body);
}

function wordLE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

// Body only. No HID identity, header, units or state verification.
export function parseBitdoR8MacosDpiCallbackBody(
  body: Uint8Array,
): BitdoR8MacosDpiCallbackBody {
  const raw = snapshot(body, 18);
  const values = Array.from({ length: 6 }, (_, index) => wordLE(raw, 4 + 2 * index));
  return Object.freeze({
    kind: "dpi-callback-body" as const,
    prefixWordLE: wordLE(raw, 0),
    rawValuesLE: Object.freeze(values),
    copyBytes: () => new Uint8Array(raw),
  });
}

// The 126 bound reflects byte-offset overflow in the source helper.
export function parseBitdoR8MacosRateCallbackBody(
  body: Uint8Array,
): BitdoR8MacosRateCallbackBody {
  const raw = snapshot(body, 16);
  const count = raw[0]!;
  if (count > 126) {
    throw new RangeError("Count exceeds the source helper's byte-offset bound");
  }
  if (4 + 2 * count > raw.byteLength) {
    throw new RangeError("Rate values exceed the callback body");
  }
  const values = Array.from({ length: count }, (_, index) => wordLE(raw, 4 + 2 * index));
  return Object.freeze({
    kind: "rate-callback-body" as const,
    countByte: count,
    prefixByte1: raw[1]!,
    rawValuesLE: Object.freeze(values),
    copyBytes: () => new Uint8Array(raw),
  });
}
