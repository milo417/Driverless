export const GCC_CLASSIC_SOURCE = Object.freeze({
  brand: 'gigabyteaorus',
  family: 'gcc-classic',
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

const SOURCE_MODELS: Readonly<Record<string, string>> = Object.freeze({
  '4164:31286': 'M5',
  '1044:31296': 'M2',
  '4164:31296': 'M2',
  '4164:31272': 'M3',
  '1044:31295': 'M4',
  '4164:31295': 'M4',
});

export interface GccClassicSourceSelection {
  readonly brand: string;
  readonly family: string;
  readonly componentSha256: string;
  readonly pluginSha256: string;
  readonly vendorId: number;
  readonly productId: number;
  readonly usagePage: number;
}

export type GccClassicReadQuery =
  | { readonly kind: 'dpi-slot'; readonly slot: number }
  | { readonly kind: 'report-rate' };

export class GccClassicCodecError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`GCC classic: ${code}`);
    this.code = code;
    this.name = 'GccClassicCodecError';
  }
}

function sourceModel(selection: GccClassicSourceSelection): string {
  if (!selection || selection.brand !== GCC_CLASSIC_SOURCE.brand ||
      selection.family !== GCC_CLASSIC_SOURCE.family) throw new GccClassicCodecError('source-family');
  if (selection.componentSha256 !== GCC_CLASSIC_SOURCE.componentSha256 ||
      selection.pluginSha256 !== GCC_CLASSIC_SOURCE.pluginSha256) {
    throw new GccClassicCodecError('source-version');
  }
  if (!Number.isInteger(selection.vendorId) || !Number.isInteger(selection.productId)) {
    throw new GccClassicCodecError('source-identity');
  }
  const model = SOURCE_MODELS[`${selection.vendorId}:${selection.productId}`];
  if (!model) throw new GccClassicCodecError('source-identity');
  if (selection.usagePage !== 0xff01) throw new GccClassicCodecError('source-usage-page');
  return model;
}

function slotValue(slot: number): number {
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) throw new GccClassicCodecError('slot');
  return slot;
}

export function encodeGccClassicReadQuery(
  selection: GccClassicSourceSelection,
  query: GccClassicReadQuery,
): Uint8Array {
  sourceModel(selection);
  if (!query || typeof query !== 'object') throw new GccClassicCodecError('query');
  if (query.kind === 'dpi-slot') return Uint8Array.of(0, 0xc5, slotValue(query.slot), 0, 0, 0, 0, 0, 0);
  if (query.kind === 'report-rate') return Uint8Array.of(0, 0xc1, 0, 0, 0, 0, 0, 0, 0);
  throw new GccClassicCodecError('query');
}

interface GccClassicObservationBase {
  readonly model: string;
  readonly bytes: readonly number[];
  readonly equalsRequest: boolean;
  readonly deviceStateConfirmed: false;
  readonly savedStateConfirmed: false;
}

export type GccClassicReadObservation = GccClassicObservationBase & (
  | {
      readonly kind: 'dpi-slot';
      readonly slot: number;
      readonly rawX: number;
      readonly rawY: number;
      readonly observedUiDpi: number;
      readonly ignoredBytes: readonly number[];
      readonly interpretation: 'classic-low-byte-getter';
    }
  | {
      readonly kind: 'report-rate';
      readonly rawCode: number;
      readonly ignoredBytes: readonly number[];
      readonly hertz: null;
    }
);

// The selected records describe software paths, not hardware admission.
export function decodeGccClassicReadObservation(
  selection: GccClassicSourceSelection,
  query: GccClassicReadQuery,
  buffer: Uint8Array | DataView,
): GccClassicReadObservation {
  const request = encodeGccClassicReadQuery(selection, query);
  const model = sourceModel(selection);
  if (!(buffer instanceof Uint8Array || buffer instanceof DataView) ||
      !(buffer.buffer instanceof ArrayBuffer)) throw new GccClassicCodecError('buffer-type');
  if (buffer.byteLength !== 9) throw new GccClassicCodecError('length');
  const bytes = Uint8Array.from(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength));
  if (bytes[0] !== 0) throw new GccClassicCodecError('report-prefix');
  if (bytes[1] !== request[1]) throw new GccClassicCodecError('command');
  const common = {
    model, bytes: Object.freeze(Array.from(bytes)),
    equalsRequest: bytes.every((value, index) => value === request[index]),
    deviceStateConfirmed: false as const, savedStateConfirmed: false as const,
  };
  if (query.kind === 'report-rate') {
    return Object.freeze({ ...common, kind: query.kind, rawCode: bytes[2]!,
      ignoredBytes: Object.freeze(Array.from(bytes.subarray(3))), hertz: null });
  }
  const slot = slotValue(bytes[2]!);
  if (slot !== query.slot) throw new GccClassicCodecError('slot-association');
  return Object.freeze({
    ...common, kind: query.kind, slot, rawX: bytes[3]!, rawY: bytes[4]!,
    observedUiDpi: bytes[3]! * 50,
    ignoredBytes: Object.freeze(Array.from(bytes.subarray(5))),
    interpretation: 'classic-low-byte-getter' as const,
  });
}
