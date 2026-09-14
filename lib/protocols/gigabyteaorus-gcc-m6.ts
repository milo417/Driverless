export const GCC_M6_SOURCE = Object.freeze({
  brand: 'gigabyteaorus',
  family: 'gcc-m6',
  pluginVersion: '26.8.24.1',
  component: 'GvPeripheral.dll',
  componentSha256: '11cd6007e8db72aab88f4eef54ff3b327c4156acb65432e6662c53750f9946f0',
  pluginSha256: '431e0339f411acd58849c4481902f2d43d5fc5476942a5db46e40276c388c61d',
  sourceEvidence: 'source-observed',
  hardwareEvidence: 'hardware-unverified',
  connectionMode: 'unresolved',
  firmwareRange: 'unresolved',
  transportImplemented: false,
  registered: false,
} as const);

export interface GccM6SourceSelection {
  readonly brand: string;
  readonly family: string;
  readonly componentSha256: string;
  readonly pluginSha256: string;
  readonly vendorId: number;
  readonly productId: number;
  readonly usagePage: number;
}

export type GccM6ReadQuery =
  | { readonly kind: 'dpi-slot'; readonly slot: number }
  | { readonly kind: 'report-rate' };

export class GccM6CodecError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`GCC M6: ${code}`);
    this.code = code;
    this.name = 'GccM6CodecError';
  }
}

function checkSource(selection: GccM6SourceSelection): void {
  if (!selection || selection.brand !== GCC_M6_SOURCE.brand ||
      selection.family !== GCC_M6_SOURCE.family) throw new GccM6CodecError('source-family');
  if (selection.componentSha256 !== GCC_M6_SOURCE.componentSha256 ||
      selection.pluginSha256 !== GCC_M6_SOURCE.pluginSha256) {
    throw new GccM6CodecError('source-version');
  }
  if (selection.vendorId !== 0x0414 ||
      (selection.productId !== 0x7a55 && selection.productId !== 0x7a56)) {
    throw new GccM6CodecError('source-identity');
  }
  if (selection.usagePage !== 0xff03) throw new GccM6CodecError('source-usage-page');
}

function slotValue(slot: number): number {
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) throw new GccM6CodecError('slot');
  return slot;
}

export function encodeGccM6ReadQuery(
  selection: GccM6SourceSelection,
  query: GccM6ReadQuery,
): Uint8Array {
  checkSource(selection);
  if (!query || typeof query !== 'object') throw new GccM6CodecError('query');
  if (query.kind === 'dpi-slot') return Uint8Array.of(0, 0xc5, slotValue(query.slot), 0, 0, 0, 0, 0, 0);
  if (query.kind === 'report-rate') return Uint8Array.of(0, 0xc1, 0, 0, 0, 0, 0, 0, 0);
  throw new GccM6CodecError('query');
}

interface GccM6ObservationBase {
  readonly model: 'M6';
  readonly bytes: readonly number[];
  readonly deviceStateConfirmed: false;
  readonly savedStateConfirmed: false;
}

export type GccM6ReadObservation = GccM6ObservationBase & (
  | {
      readonly kind: 'dpi-slot';
      readonly slot: number;
      readonly rawX: number;
      readonly rawY: number;
      readonly observedUiDpi: number;
      readonly xWithinObservedUiRange: boolean;
      readonly ignoredBytes: readonly number[];
      readonly interpretation: 'm6-big-endian-getter';
    }
  | {
      readonly kind: 'report-rate';
      readonly rawCode: number;
      readonly equalsRequest: boolean;
      readonly ignoredBytes: readonly number[];
      readonly hertz: null;
    }
);

// Decode a supplied buffer only; native cached getters are not fresh reads.
export function decodeGccM6ReadObservation(
  selection: GccM6SourceSelection,
  query: GccM6ReadQuery,
  buffer: Uint8Array | DataView,
): GccM6ReadObservation {
  const request = encodeGccM6ReadQuery(selection, query);
  if (!(buffer instanceof Uint8Array || buffer instanceof DataView) ||
      !(buffer.buffer instanceof ArrayBuffer)) throw new GccM6CodecError('buffer-type');
  if (buffer.byteLength !== 9) throw new GccM6CodecError('length');
  const bytes = Uint8Array.from(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength));
  if (bytes[0] !== 0) throw new GccM6CodecError('report-prefix');
  if (bytes[1] !== request[1]) throw new GccM6CodecError('command');
  const common = {
    model: 'M6' as const, bytes: Object.freeze(Array.from(bytes)),
    deviceStateConfirmed: false as const, savedStateConfirmed: false as const,
  };
  if (query.kind === 'report-rate') {
    if (bytes[2] === 0xff) throw new GccM6CodecError('native-invalid-rate');
    return Object.freeze({ ...common, kind: query.kind, rawCode: bytes[2]!,
      equalsRequest: bytes.every((value, index) => value === request[index]),
      ignoredBytes: Object.freeze(Array.from(bytes.subarray(3))), hertz: null });
  }
  const slot = slotValue(bytes[2]!);
  if (slot !== query.slot) throw new GccM6CodecError('slot-association');
  const rawX = (bytes[3]! << 8) | bytes[4]!;
  const rawY = (bytes[5]! << 8) | bytes[6]!;
  if (rawX === 0 || rawY === 0) throw new GccM6CodecError('native-zero-dpi');
  return Object.freeze({
    ...common, kind: query.kind, slot, rawX, rawY, observedUiDpi: rawX * 50,
    xWithinObservedUiRange: rawX <= 520,
    ignoredBytes: Object.freeze(Array.from(bytes.subarray(7))),
    interpretation: 'm6-big-endian-getter' as const,
  });
}
