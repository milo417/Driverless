export const BLOODY_WORKSHOP8_IMAGE_SCOPE = Object.freeze({
  family: 'bloody-workshop8-v2026.0723',
  componentSha256: '0fe5cf964a220b697b750f9080afa59bcdfd85df5bf466d01131da375ef4ad26',
  layout: 'ordinary-sensitivity-image-256',
} as const);

export type BloodyWorkshop8ImageScope = typeof BLOODY_WORKSHOP8_IMAGE_SCOPE;

function scopeCheck(scope: BloodyWorkshop8ImageScope): void {
  if (
    !scope ||
    scope.family !== BLOODY_WORKSHOP8_IMAGE_SCOPE.family ||
    scope.componentSha256 !== BLOODY_WORKSHOP8_IMAGE_SCOPE.componentSha256 ||
    scope.layout !== BLOODY_WORKSHOP8_IMAGE_SCOPE.layout
  ) {
    throw new TypeError('Bloody WorkShop8 source scope mismatch');
  }
}

function snapshot(input: Uint8Array): Uint8Array {
  if (!(input instanceof Uint8Array) || input.byteLength !== 256) {
    throw new TypeError('Bloody WorkShop8 image must contain exactly 256 bytes');
  }
  return new Uint8Array(input);
}

function word(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function pollingHz(value: number): 125 | 250 | 500 | 1000 | 2000 | null {
  // Native image encoder: VA 0x450750..0x450778.
  switch (value) {
    case 8: return 125;
    case 4: return 250;
    case 2: return 500;
    case 1: return 1000;
    case 17: return 2000;
    default: return null;
  }
}

export function inspectBloodyWorkshop8Image(scope: BloodyWorkshop8ImageScope, input: Uint8Array) {
  scopeCheck(scope);
  const bytes = snapshot(input);
  let sum = 0;
  let weightedSum = 0;
  // Native checksum loop: VA 0x43c638..0x43c656.
  for (let index = 4; index < 128; index++) {
    const value = word(bytes, index * 2);
    sum = (sum + value) & 65535;
    weightedSum = (weightedSum + index * value) & 65535;
  }
  const countMinusOne = word(bytes, 8);
  const selectedSlot = word(bytes, 10);
  const rate = word(bytes, 60);
  const storedSum = word(bytes, 4);
  const storedWeightedSum = word(bytes, 6);
  const stages = Object.freeze(Array.from({ length: 5 }, (_, slot) => Object.freeze({
    slot,
    xWord: word(bytes, 12 + slot * 6),
    yWord: word(bytes, 14 + slot * 6),
    extraWord: word(bytes, 16 + slot * 6),
    units: 'unresolved-sensor-dependent' as const,
  })));
  return Object.freeze({
    scope: BLOODY_WORKSHOP8_IMAGE_SCOPE,
    status: 'experimental-offline-read-only' as const,
    hardwareQualified: false as const,
    persistenceVerified: false as const,
    headerWords: Object.freeze([word(bytes, 0), word(bytes, 2)]),
    countMinusOne,
    declaredStageCount: countMinusOne + 1,
    selectedSlot,
    observedUiStageRange: countMinusOne < 5 && selectedSlot <= countMinusOne,
    stages,
    polling: Object.freeze({
      word: rate,
      sourceFormulaHz: pollingHz(rate),
      modelCapabilityVerified: false as const,
    }),
    checksums: Object.freeze({
      storedSum,
      storedWeightedSum,
      computedSum: sum,
      computedWeightedSum: weightedSum,
      match: storedSum === sum && storedWeightedSum === weightedSum,
    }),
    rawBytes: () => new Uint8Array(bytes),
  });
}

export function diffBloodyWorkshop8Images(
  scope: BloodyWorkshop8ImageScope,
  before: Uint8Array,
  after: Uint8Array,
): readonly number[] {
  scopeCheck(scope);
  const left = snapshot(before);
  const right = snapshot(after);
  const offsets: number[] = [];
  for (let index = 0; index < 256; index++) {
    if (left[index] !== right[index]) offsets.push(index);
  }
  return Object.freeze(offsets);
}
