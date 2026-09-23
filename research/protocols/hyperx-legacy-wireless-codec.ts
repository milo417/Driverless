// NGENUITY 2.38 Helper buffers include the leading Windows report byte.
export const LEGACY_HASTE_WIRELESS_BUFFER_SIZE = 65;
export const LEGACY_HASTE_WIRELESS_STAGE_COUNT = 5;

export type HyperxRgb = readonly [number, number, number];
export type HyperxLegacyQuery = 'profile' | 'firmware' | 'product-color' | 'dpi-opaque';

export interface HyperxLegacyProfile {
  readonly raw: Uint8Array;
  readonly wheelEffect: number;
  readonly logoEffect: number;
  readonly dpiCountRaw: number;
  readonly dpiClutchRaw: Uint8Array;
  readonly dpiWordsRaw: readonly number[];
  readonly stageColors: readonly HyperxRgb[];
  readonly buttonsRaw: readonly Uint8Array[];
  readonly pollingRateRaw: number;
}

export function hyperxInteger(value: number, min: number, max: number, label: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer from ${min} to ${max}`);
  }
}

export function hyperxEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function report(bytes: readonly number[]): Uint8Array {
  const value = new Uint8Array(LEGACY_HASTE_WIRELESS_BUFFER_SIZE);
  value.set(bytes, 1);
  return value;
}

function stageIndex(stage: number): void {
  hyperxInteger(stage, 0, LEGACY_HASTE_WIRELESS_STAGE_COUNT - 1, 'DPI stage');
}

export function hyperxRgb(color: HyperxRgb): HyperxRgb {
  if (!Array.isArray(color) || color.length !== 3) throw new TypeError('RGB requires three channels');
  for (const channel of color) hyperxInteger(channel, 0, 255, 'RGB channel');
  return Object.freeze([color[0], color[1], color[2]]);
}

export function copyLegacyWirelessReply(value: Uint8Array, opcode: number): Uint8Array {
  if (!(value instanceof Uint8Array) || value.length !== LEGACY_HASTE_WIRELESS_BUFFER_SIZE) {
    throw new Error('Expected a complete 65-byte legacy Windows buffer');
  }
  if (value[0] !== 0 || value[1] !== opcode) throw new Error('Unexpected legacy reply envelope');
  return Uint8Array.from(value);
}

export function buildLegacyWirelessQuery(kind: HyperxLegacyQuery): Uint8Array {
  switch (kind) {
    case 'profile': return report([0x50, 3]);
    case 'firmware': return report([0x50, 0]);
    case 'product-color': return report([0x50, 4]);
    case 'dpi-opaque': return report([0x53, 0, 0]);
    default: throw new Error('Unknown legacy query');
  }
}

export function decodeLegacyWirelessProfile(value: Uint8Array): HyperxLegacyProfile {
  const raw = copyLegacyWirelessReply(value, 0x50);
  const dpiWordsRaw = Array.from({ length: 5 }, (_, i) => raw[10 + i * 2]! | (raw[11 + i * 2]! << 8));
  const stageColors = Array.from({ length: 5 }, (_, i) =>
    hyperxRgb([raw[20 + i * 3]!, raw[21 + i * 3]!, raw[22 + i * 3]!]));
  return Object.freeze({
    raw,
    wheelEffect: raw[5]!,
    logoEffect: raw[6]!,
    dpiCountRaw: raw[7]!,
    dpiClutchRaw: raw.slice(8, 10),
    dpiWordsRaw: Object.freeze(dpiWordsRaw),
    stageColors: Object.freeze(stageColors),
    buttonsRaw: Object.freeze(Array.from({ length: 6 }, (_, i) => raw.slice(35 + i * 3, 38 + i * 3))),
    pollingRateRaw: raw[53]!,
  });
}

export function decodeLegacyWirelessFirmware(value: Uint8Array): number {
  const raw = copyLegacyWirelessReply(value, 0x50);
  const digits = raw.slice(9, 13);
  for (const digit of digits) hyperxInteger(digit, 0, 9, 'Firmware decimal digit');
  return digits[0]! + digits[1]! * 10 + digits[2]! * 100 + digits[3]! * 1000;
}

export function buildLegacyWirelessStageColor(stage: number, color: HyperxRgb): Uint8Array {
  stageIndex(stage);
  const rgb = hyperxRgb(color);
  return report([0xd3, 3, stage, 3, ...rgb]);
}

export function patchLegacyWirelessStageColor(value: Uint8Array, stage: number, color: HyperxRgb): Uint8Array {
  stageIndex(stage);
  const rgb = hyperxRgb(color);
  const raw = copyLegacyWirelessReply(value, 0x50);
  raw.set(rgb, 20 + stage * 3);
  return raw;
}

export function buildLegacyWirelessSaveDpi(): Uint8Array {
  return report([0xde, 3]);
}

// Offline command candidates. No execution or readback claim is attached.
export function buildLegacyWirelessStageRegisterCandidate(stage: number, register: number): Uint8Array {
  stageIndex(stage);
  hyperxInteger(register, 0, 255, 'DPI register byte');
  return report([0xd3, 2, stage, 2, register, 0]);
}

export function buildLegacyWirelessStageSelectionCandidate(stage: number): Uint8Array {
  stageIndex(stage);
  return report([0xd3, 0, 0, 1, stage]);
}

export function buildLegacyWirelessStageCountCandidate(count: number): Uint8Array {
  hyperxInteger(count, 1, 5, 'Enabled stage count');
  return report([0xd3, 1, 0, 1, (1 << count) - 1]);
}

export function buildLegacyWirelessLodCandidate(distance: 1 | 2): Uint8Array {
  hyperxInteger(distance, 1, 2, 'LOD code');
  return report([0xd3, 5, 0, 1, distance, distance]);
}

export function buildLegacyWirelessPollingCandidate(code: number): Uint8Array {
  hyperxInteger(code, 0, 3, 'Polling code');
  return report([0xd0, 0, 0, 1, code]);
}
