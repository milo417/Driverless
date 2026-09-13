export const BLOODY_ESPORTS_IMAGE_SCOPE = Object.freeze({
  family: 'bloody-esports-v2026.0525',
  componentSha256: '27b50cd17b9e35be686b2539f456e53abb88b48613dcb37eae1267460e50d471',
  layout: 'sensitivity-image-256',
} as const);

export type BloodyEsportsImageScope = typeof BLOODY_ESPORTS_IMAGE_SCOPE;
export type BloodyEsportsPollingHz = 125 | 250 | 500 | 1000 | 2000;

export interface BloodyEsportsImageInspection {
  readonly scope: BloodyEsportsImageScope;
  readonly status: 'experimental-offline-read-only';
  readonly hardwareQualified: false;
  readonly persistenceVerified: false;
  readonly markerWord: number;
  readonly secondHeaderWord: number;
  readonly stageCountMinusOne: number;
  readonly declaredStageCount: number;
  readonly selectedStageWord: number;
  readonly observedUiStageRange: boolean;
  readonly stages: readonly {
    readonly slot: number;
    readonly xWord: number;
    readonly yWord: number;
    readonly extraWord: number;
    readonly units: 'unresolved-sensor-dependent';
  }[];
  readonly polling: {
    readonly word: number;
    readonly sourceFormulaHz: BloodyEsportsPollingHz | null;
    readonly modelCapabilityVerified: false;
  };
  readonly checksums: {
    readonly storedSum: number;
    readonly storedWeightedSum: number;
    readonly computedSum: number;
    readonly computedWeightedSum: number;
    readonly match: boolean;
  };
  readonly rawBytes: () => Uint8Array;
}

function assertScope(scope: BloodyEsportsImageScope): void {
  if (
    !scope ||
    scope.family !== BLOODY_ESPORTS_IMAGE_SCOPE.family ||
    scope.componentSha256 !== BLOODY_ESPORTS_IMAGE_SCOPE.componentSha256 ||
    scope.layout !== BLOODY_ESPORTS_IMAGE_SCOPE.layout
  ) {
    throw new TypeError('Bloody ES source scope mismatch');
  }
}

function copyImage(input: Uint8Array): Uint8Array {
  if (!(input instanceof Uint8Array) || input.byteLength !== 256) {
    throw new TypeError('Bloody ES sensitivity image must contain exactly 256 bytes');
  }
  return new Uint8Array(input);
}

function wordAt(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

export function interpretBloodyEsportsPollingWord(word: number): BloodyEsportsPollingHz | null {
  if (!Number.isInteger(word) || word < 0 || word > 0xffff) {
    throw new RangeError('Polling word must be an unsigned 16-bit integer');
  }
  switch (word) {
    case 8: return 125;
    case 4: return 250;
    case 2: return 500;
    case 1: return 1000;
    case 0x11: return 2000;
    default: return null;
  }
}

export function inspectBloodyEsportsSensitivityImage(
  scope: BloodyEsportsImageScope,
  input: Uint8Array,
): BloodyEsportsImageInspection {
  assertScope(scope);
  const bytes = copyImage(input);
  let sum = 0;
  let weighted = 0;
  // Native checksum loop: VA 0x416a34, words 4..127.
  for (let index = 4; index < 128; index++) {
    const word = wordAt(bytes, index * 2);
    sum = (sum + word) & 0xffff;
    weighted = (weighted + word * index) & 0xffff;
  }
  const count = wordAt(bytes, 8);
  const selected = wordAt(bytes, 10);
  const pollingWord = wordAt(bytes, 0x3c);
  const stages = Array.from({ length: 5 }, (_, slot) => {
    const offset = 12 + slot * 6;
    return Object.freeze({
      slot,
      xWord: wordAt(bytes, offset),
      yWord: wordAt(bytes, offset + 2),
      extraWord: wordAt(bytes, offset + 4),
      units: 'unresolved-sensor-dependent' as const,
    });
  });
  const storedSum = wordAt(bytes, 4);
  const storedWeightedSum = wordAt(bytes, 6);
  return Object.freeze({
    scope: BLOODY_ESPORTS_IMAGE_SCOPE,
    status: 'experimental-offline-read-only' as const,
    hardwareQualified: false as const,
    persistenceVerified: false as const,
    markerWord: wordAt(bytes, 0),
    secondHeaderWord: wordAt(bytes, 2),
    stageCountMinusOne: count,
    declaredStageCount: count + 1,
    selectedStageWord: selected,
    observedUiStageRange: count < 5 && selected <= count,
    stages: Object.freeze(stages),
    polling: Object.freeze({
      word: pollingWord,
      sourceFormulaHz: interpretBloodyEsportsPollingWord(pollingWord),
      modelCapabilityVerified: false as const,
    }),
    checksums: Object.freeze({
      storedSum,
      storedWeightedSum,
      computedSum: sum,
      computedWeightedSum: weighted,
      match: storedSum === sum && storedWeightedSum === weighted,
    }),
    rawBytes: () => new Uint8Array(bytes),
  });
}

export function diffBloodyEsportsSensitivityImages(
  scope: BloodyEsportsImageScope,
  before: Uint8Array,
  after: Uint8Array,
): readonly number[] {
  assertScope(scope);
  const left = copyImage(before);
  const right = copyImage(after);
  const changed: number[] = [];
  for (let index = 0; index < 256; index++) {
    if (left[index] !== right[index]) changed.push(index);
  }
  return Object.freeze(changed);
}
