// Offline inspection of serialized commands, never device-read confirmation.
export const HYPERX_UNIVERSAL_COMMAND_BYTES = 64;

export interface HyperxUniversalDpiCommand {
  readonly raw: Uint8Array;
  readonly routeBits: number;
  readonly applyProfileMask: number;
  readonly pollingCodeRaw: number;
  readonly enabledStageMask: number;
  readonly currentStageIndexRaw: number;
  readonly stages: readonly {
    readonly registerWord: number;
    readonly encodedResolution: number;
    readonly color: readonly [number, number, number];
  }[];
}

function integer(value: number, min: number, max: number, label: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new RangeError(`${label} must be an integer from ${min} to ${max}`);
  }
}

export function decodeUniversalDpiCommand(value: Uint8Array): HyperxUniversalDpiCommand {
  if (!(value instanceof Uint8Array) || value.length !== HYPERX_UNIVERSAL_COMMAND_BYTES) {
    throw new Error('Expected one complete 64-byte Universal command');
  }
  const raw = Uint8Array.from(value);
  if (raw[0] !== 0x32 || (raw[1]! & 0x3f) !== 1) {
    throw new Error('Expected a Universal DPI configuration command, not a read or ACK');
  }
  const mask = raw[5]!;
  if (mask === 0 || (mask & (mask + 1)) !== 0) {
    throw new Error('Expected the contiguous enabled-stage mask emitted by MouseDpiCMD');
  }
  const count = Math.log2(mask + 1);
  const stages = Array.from({ length: count }, (_, i) => {
    const offset = 7 + i * 5;
    const word = raw[offset]! | (raw[offset + 1]! << 8);
    const color: readonly [number, number, number] = Object.freeze([
      raw[offset + 2]!, raw[offset + 3]!, raw[offset + 4]!,
    ]);
    return Object.freeze({ registerWord: word, encodedResolution: (word + 1) * 50, color });
  });
  return Object.freeze({
    raw,
    routeBits: raw[1]! >>> 6,
    applyProfileMask: raw[2]! | (raw[3]! << 8),
    pollingCodeRaw: raw[4]!,
    enabledStageMask: mask,
    currentStageIndexRaw: raw[6]!,
    stages: Object.freeze(stages),
  });
}

export function patchUniversalDpiResolutionCandidate(
  template: Uint8Array,
  stage: number,
  encodedResolution: number,
): Uint8Array {
  const command = decodeUniversalDpiCommand(template);
  integer(stage, 0, command.stages.length - 1, 'DPI stage');
  integer(encodedResolution, 50, 0x10000 * 50, 'Wire-format resolution');
  if (encodedResolution % 50 !== 0) throw new RangeError('Wire-format resolution must be a multiple of 50');
  const word = encodedResolution / 50 - 1;
  const result = command.raw;
  result[7 + stage * 5] = word & 0xff;
  result[8 + stage * 5] = word >>> 8;
  return result;
}

export function buildUniversalDpiReadCandidate(routeBits: number): Uint8Array {
  integer(routeBits, 0, 3, 'Caller-established route bits');
  const result = new Uint8Array(HYPERX_UNIVERSAL_COMMAND_BYTES);
  result[0] = 0x32;
  result[1] = 2 | (routeBits << 6);
  return result;
}
