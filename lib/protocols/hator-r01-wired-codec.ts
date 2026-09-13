import { HatorFormatError, bytes, integer, requireKnownKeys, tuple } from './hator-r01-common.ts';

export const WIRED_QML_P0_BYTES = 7;
export const WIRED_QML_P1_BYTES = 192;
export const WIRED_CODEC_STATUS = Object.freeze({ input: 'qml-logical-arrays', transport: 'none', registration: 'none', hardwareValidated: false });
export type WiredRateHz = 125 | 250 | 500 | 1000;
const rateCodes: Readonly<Record<WiredRateHz, number>> = Object.freeze({ 125: 8, 250: 4, 500: 2, 1000: 1 });
const rateValues: Readonly<Record<number, WiredRateHz>> = Object.freeze({ 8: 125, 4: 250, 2: 500, 1: 1000 });

export interface WiredQmlParameters {
  readonly p0: Uint8Array;
  readonly p1: Uint8Array;
  readonly rateCode: number;
  readonly rateHz: WiredRateHz | undefined;
  readonly stageCount: number | undefined;
  readonly currentStage: number | undefined;
  readonly lodRaw: number;
  readonly dpi: readonly { readonly x: number; readonly y: number }[];
  readonly colors: readonly Uint8Array[];
  readonly keys: readonly Uint8Array[];
  readonly issues: readonly string[];
}

function word(raw: Uint8Array, offset: number): number {
  return raw[offset]! | (raw[offset + 1]! << 8);
}

// main.qml o_saveData0/o_saveData1, before native transport wrapping.
export function parseWiredQmlParameters(p0Input: Uint8Array, p1Input: Uint8Array): WiredQmlParameters {
  bytes(p0Input, WIRED_QML_P0_BYTES, WIRED_QML_P0_BYTES, 'QML parameter_0');
  bytes(p1Input, WIRED_QML_P1_BYTES, WIRED_QML_P1_BYTES, 'QML parameter_1');
  const p0 = Uint8Array.from(p0Input);
  const p1 = Uint8Array.from(p1Input);
  const rateCode = p0[0]!;
  const rateHz = rateValues[rateCode];
  const count = p1[4]!;
  const stageCount = count >= 1 && count <= 8 ? count : undefined;
  const currentStage = stageCount !== undefined && p0[1]! < stageCount ? p0[1] : undefined;
  const issues: string[] = [];
  if (rateHz === undefined) issues.push('unknown-rate-code');
  if (stageCount === undefined) issues.push('invalid-stage-count');
  if (currentStage === undefined) issues.push('invalid-current-stage');
  return {
    p0, p1, rateCode, rateHz, stageCount, currentStage, lodRaw: p1[3]!, issues,
    dpi: Array.from({ length: 8 }, (_, i) => ({ x: word(p1, 9 + i * 2), y: word(p1, 25 + i * 2) })),
    colors: Array.from({ length: 8 }, (_, i) => Uint8Array.from(p1.subarray(88 + i * 3, 91 + i * 3))),
    keys: Array.from({ length: 16 }, (_, i) => Uint8Array.from(p1.subarray(128 + i * 4, 132 + i * 4))),
  };
}

export type WiredQmlChange =
  | { readonly kind: 'rate'; readonly hz: WiredRateHz }
  | { readonly kind: 'stages'; readonly count: number; readonly current: number }
  | { readonly kind: 'dpi-paired'; readonly slot: number; readonly dpi: number }
  | { readonly kind: 'key-raw'; readonly slot: number; readonly value: readonly number[] | Uint8Array }
  | { readonly kind: 'color'; readonly slot: number; readonly value: readonly number[] | Uint8Array };

export function patchWiredQmlParameters(p0: Uint8Array, p1: Uint8Array, changes: readonly WiredQmlChange[]): { p0: Uint8Array; p1: Uint8Array } {
  const parsed = parseWiredQmlParameters(p0, p1);
  if (!Array.isArray(changes)) throw new HatorFormatError('TYPE', 'Changes must be an array');
  if (changes.length > 64) throw new HatorFormatError('LENGTH', 'Too many ordinary changes');
  if (changes.length && parsed.issues.length) throw new HatorFormatError('STATE', `Unknown source state: ${parsed.issues.join(', ')}`);
  const output0 = Uint8Array.from(parsed.p0);
  const output1 = Uint8Array.from(parsed.p1);
  const used = new Set<string>();
  function once(key: string): void {
    if (used.has(key)) throw new HatorFormatError('AMBIGUOUS', `Conflicting changes for ${key}`);
    used.add(key);
  }
  for (const change of changes as readonly WiredQmlChange[]) {
    if (!change || typeof change !== 'object' || Array.isArray(change)) throw new HatorFormatError('TYPE', 'Invalid change');
    switch (change.kind) {
      case 'rate':
        requireKnownKeys(change, ['kind', 'hz']);
        once('rate');
        if (typeof change.hz !== 'number' || !Object.hasOwn(rateCodes, change.hz)) throw new HatorFormatError('ENUM', 'Unknown wired report rate');
        output0[0] = rateCodes[change.hz];
        break;
      case 'stages': {
        requireKnownKeys(change, ['kind', 'count', 'current']);
        once('stages');
        const count = integer(change.count, 1, 8, 'stage count');
        output1[4] = count;
        output0[1] = integer(change.current, 0, count - 1, 'current stage');
        break;
      }
      case 'dpi-paired': {
        requireKnownKeys(change, ['kind', 'slot', 'dpi']);
        const slot = integer(change.slot, 0, 7, 'DPI storage slot');
        once(`dpi:${slot}`);
        const dpi = integer(change.dpi, 1, 65535, 'DPI word');
        for (const offset of [9 + slot * 2, 25 + slot * 2]) {
          output1[offset] = dpi & 255;
          output1[offset + 1] = dpi >>> 8;
        }
        break;
      }
      case 'key-raw':
      case 'color': {
        requireKnownKeys(change, ['kind', 'slot', 'value']);
        const key = change.kind === 'key-raw';
        const slot = integer(change.slot, 0, key ? 15 : 7, 'storage slot');
        once(`${change.kind}:${slot}`);
        output1.set(tuple(change.value, key ? 4 : 3, 'record'), (key ? 128 : 88) + slot * (key ? 4 : 3));
        break;
      }
      default: throw new HatorFormatError('FIELD', 'Unsupported wired ordinary change');
    }
  }
  return { p0: output0, p1: output1 };
}
