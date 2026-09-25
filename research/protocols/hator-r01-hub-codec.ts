import { HatorFormatError, bytes, integer, requireKnownKeys, tuple } from './hator-r01-common.ts';

export const HUB_ORDINARY_MIN_BYTES = 0xbb;
export const HUB_CODEC_STATUS = Object.freeze({ transport: 'none', registration: 'none', hardwareValidated: false });
export const HUB_HIDUSB_X64_SHA256 = 'abbc0a8175fe91471ae6e082abacd69137ac725f22079104478e6ff0b7a9e6e1';

export type HubRateHz = 125 | 250 | 500 | 1000 | 2000 | 4000 | 8000;
const rateCodes: Readonly<Record<HubRateHz, number>> = Object.freeze({ 125: 8, 250: 4, 500: 2, 1000: 1, 2000: 16, 4000: 32, 8000: 64 });
const rateValues: Readonly<Record<number, HubRateHz>> = Object.freeze({ 8: 125, 4: 250, 2: 500, 1: 1000, 16: 2000, 32: 4000, 64: 8000 });

export interface CheckedHubRecord {
  readonly offset: number;
  readonly data: Uint8Array;
  readonly checksum: number;
  readonly checksumValid: boolean;
}

export interface HubOrdinaryImage {
  readonly raw: Uint8Array;
  readonly rateCode: number;
  readonly rateHz: HubRateHz | undefined;
  readonly stageCount: number | undefined;
  readonly currentStage: number | undefined;
  readonly scalars: readonly CheckedHubRecord[];
  readonly dpi: readonly CheckedHubRecord[];
  readonly colors: readonly CheckedHubRecord[];
  readonly keys: readonly CheckedHubRecord[];
  readonly issues: readonly string[];
}

// HIDUsb.dll RVA f060: subtract the byte sum from 0x55.
export function hubChecksum(data: Uint8Array): number {
  bytes(data, 0, 65536, 'checksum data');
  let result = 0x55;
  for (const value of data) result = (result - value) & 255;
  return result;
}

function record(raw: Uint8Array, offset: number, length: number): CheckedHubRecord {
  const data = Uint8Array.from(raw.subarray(offset, offset + length));
  const checksum = raw[offset + length]!;
  return { offset, data, checksum, checksumValid: hubChecksum(data) === checksum };
}

export function parseHubOrdinaryImage(input: Uint8Array): HubOrdinaryImage {
  bytes(input, HUB_ORDINARY_MIN_BYTES, 65536, 'ordinary image');
  const raw = Uint8Array.from(input);
  const scalars = [0, 2, 4, 6, 8, 10, 0xa9, 0xab, 0xad, 0xaf, 0xb1, 0xb3, 0xb5, 0xb7, 0xb9].map((offset) => record(raw, offset, 1));
  const dpi = Array.from({ length: 8 }, (_, i) => record(raw, 0x0c + i * 4, 3));
  const colors = Array.from({ length: 8 }, (_, i) => record(raw, 0x2c + i * 4, 3));
  const keys = Array.from({ length: 16 }, (_, i) => record(raw, 0x60 + i * 4, 3));
  const issues: string[] = [];
  for (const entry of [...scalars, ...dpi, ...colors, ...keys]) {
    if (!entry.checksumValid) issues.push(`checksum@${entry.offset.toString(16)}`);
  }
  const rateCode = raw[0]!;
  const rateHz = scalars[0]!.checksumValid ? rateValues[rateCode] : undefined;
  if (scalars[0]!.checksumValid && rateHz === undefined) issues.push('unknown-rate-code');
  const count = raw[2]!;
  const stageCount = scalars[1]!.checksumValid && count >= 1 && count <= 8 ? count : undefined;
  if (scalars[1]!.checksumValid && stageCount === undefined) issues.push('invalid-stage-count');
  const current = raw[4]!;
  const currentStage = scalars[2]!.checksumValid && stageCount !== undefined && current < stageCount ? current : undefined;
  if (scalars[2]!.checksumValid && currentStage === undefined) issues.push('invalid-current-stage');
  return { raw, rateCode, rateHz, stageCount, currentStage, scalars, dpi, colors, keys, issues };
}

// Verified 3950, range mode 0, paired axes, 50-DPI increments.
export function encodeHub3950LinearDpi(dpi: number): Uint8Array {
  integer(dpi, 50, 30000, '3950 linear DPI');
  if (dpi % 50 !== 0) throw new HatorFormatError('STEP', '3950 linear DPI requires a multiple of 50');
  const code = dpi / 50 - 1;
  return Uint8Array.of(code & 255, code & 255, (code >>> 8) * 0x44);
}

export function decodeHub3950LinearDpi(input: Uint8Array): number {
  bytes(input, 3, 3, 'DPI record');
  const flags = input[2]!;
  if ((flags & 0x33) !== 0 || input[0] !== input[1] || ((flags >>> 2) & 3) !== ((flags >>> 6) & 3)) {
    throw new HatorFormatError('MODE', 'DPI record is outside the verified paired linear mode');
  }
  const dpi = (input[0]! + (((flags >>> 2) & 3) << 8) + 1) * 50;
  return integer(dpi, 50, 30000, '3950 linear DPI');
}

export type HubImageChange =
  | { readonly kind: 'rate'; readonly hz: HubRateHz }
  | { readonly kind: 'stages'; readonly count: number; readonly current: number }
  | { readonly kind: 'dpi-raw'; readonly slot: number; readonly value: readonly number[] | Uint8Array }
  | { readonly kind: 'dpi-3950-linear50'; readonly slot: number; readonly dpi: number }
  | { readonly kind: 'key-raw'; readonly slot: number; readonly value: readonly number[] | Uint8Array }
  | { readonly kind: 'color'; readonly slot: number; readonly value: readonly number[] | Uint8Array };

export function patchHubOrdinaryImage(input: Uint8Array, changes: readonly HubImageChange[]): Uint8Array {
  const parsed = parseHubOrdinaryImage(input);
  if (!Array.isArray(changes)) throw new HatorFormatError('TYPE', 'Changes must be an array');
  if (changes.length > 64) throw new HatorFormatError('LENGTH', 'Too many ordinary changes');
  const output = Uint8Array.from(parsed.raw);
  const used = new Set<number>();
  function set(offset: number, values: readonly number[]): void {
    if (used.has(offset)) throw new HatorFormatError('AMBIGUOUS', `Conflicting changes at ${offset}`);
    used.add(offset);
    if (!record(parsed.raw, offset, values.length).checksumValid) {
      throw new HatorFormatError('CHECKSUM', `Refusing to overwrite an invalid source record at ${offset}`);
    }
    output.set(values, offset);
    output[offset + values.length] = hubChecksum(Uint8Array.from(values));
  }
  for (const change of changes as readonly HubImageChange[]) {
    if (!change || typeof change !== 'object' || Array.isArray(change)) throw new HatorFormatError('TYPE', 'Invalid change');
    switch (change.kind) {
      case 'rate': {
        requireKnownKeys(change, ['kind', 'hz']);
        if (typeof change.hz !== 'number' || !Object.hasOwn(rateCodes, change.hz)) throw new HatorFormatError('ENUM', 'Unknown report rate');
        set(0, [rateCodes[change.hz]]);
        break;
      }
      case 'stages': {
        requireKnownKeys(change, ['kind', 'count', 'current']);
        const count = integer(change.count, 1, 8, 'stage count');
        const current = integer(change.current, 0, count - 1, 'current stage');
        set(2, [count]);
        set(4, [current]);
        break;
      }
      case 'dpi-3950-linear50': {
        requireKnownKeys(change, ['kind', 'slot', 'dpi']);
        const slot = integer(change.slot, 0, 7, 'DPI storage slot');
        if ((parsed.raw[0x0e + slot * 4]! & 0x33) !== 0) throw new HatorFormatError('MODE', 'Existing DPI uses a different range mode');
        set(0x0c + slot * 4, Array.from(encodeHub3950LinearDpi(change.dpi)));
        break;
      }
      case 'dpi-raw':
      case 'color':
      case 'key-raw': {
        requireKnownKeys(change, ['kind', 'slot', 'value']);
        const key = change.kind === 'key-raw';
        const slot = integer(change.slot, 0, key ? 15 : 7, 'storage slot');
        const base = key ? 0x60 : change.kind === 'color' ? 0x2c : 0x0c;
        set(base + slot * 4, tuple(change.value, 3, 'record'));
        break;
      }
      default: throw new HatorFormatError('FIELD', 'Unsupported ordinary change');
    }
  }
  return output;
}
