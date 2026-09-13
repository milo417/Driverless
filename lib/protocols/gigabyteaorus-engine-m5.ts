export const ENGINE_M5_SOURCE = Object.freeze({
  brand: 'gigabyteaorus',
  family: 'engine-m5',
  softwareVersion: '2.3.1.0 B251226',
  component: 'AORUS.exe',
  componentSha256: '77f2383cda9b88c8501f3ce63542a7daa6709f42eb4ca77955801ff8d0899e91',
  sourceEvidence: 'source-observed',
  hardwareEvidence: 'hardware-unverified',
  connectionMode: 'unresolved',
  firmwareRange: 'unresolved',
  transportImplemented: false,
  registered: false,
} as const);

export interface EngineM5SourceSelection {
  readonly brand: string;
  readonly family: string;
  readonly componentSha256: string;
  readonly vendorId: number;
  readonly productId: number;
  readonly usagePage: number;
}

export type EngineM5ReadQuery =
  | { readonly kind: 'dpi-slot'; readonly slot: number }
  | { readonly kind: 'current-dpi' }
  | { readonly kind: 'report-rate' };

export class EngineM5CodecError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(`ENGINE M5: ${code}`);
    this.code = code;
    this.name = 'EngineM5CodecError';
  }
}

// This selects a source interpretation, never a physical device.
function checkSource(selection: EngineM5SourceSelection): void {
  if (!selection || selection.brand !== ENGINE_M5_SOURCE.brand ||
      selection.family !== ENGINE_M5_SOURCE.family) {
    throw new EngineM5CodecError('source-family');
  }
  if (selection.componentSha256 !== ENGINE_M5_SOURCE.componentSha256) {
    throw new EngineM5CodecError('source-version');
  }
  if (selection.vendorId !== 0x1044 || selection.productId !== 0x7a36) {
    throw new EngineM5CodecError('source-identity');
  }
  if (selection.usagePage !== 0xff01) {
    throw new EngineM5CodecError('source-usage-page');
  }
}

function checkSlot(slot: number): void {
  if (!Number.isInteger(slot) || slot < 0 || slot > 3) {
    throw new EngineM5CodecError('slot');
  }
}

function commandFor(query: EngineM5ReadQuery): number {
  if (!query || typeof query !== 'object') throw new EngineM5CodecError('query');
  if (query.kind === 'dpi-slot') {
    checkSlot(query.slot);
    return 0xc5;
  }
  if (query.kind === 'current-dpi') return 0xb3;
  if (query.kind === 'report-rate') return 0xc1;
  throw new EngineM5CodecError('query');
}

// Nine-byte Windows Feature buffer, including its zero report prefix.
export function encodeEngineM5ReadQuery(
  selection: EngineM5SourceSelection,
  query: EngineM5ReadQuery,
): Uint8Array {
  checkSource(selection);
  const command = commandFor(query);
  return Uint8Array.of(0, command, query.kind === 'dpi-slot' ? query.slot : 0, 0, 0, 0, 0, 0, 0);
}

function copyFeature(buffer: Uint8Array | DataView): Uint8Array {
  if (!(buffer instanceof Uint8Array || buffer instanceof DataView) ||
      !(buffer.buffer instanceof ArrayBuffer)) {
    throw new EngineM5CodecError('buffer-type');
  }
  if (buffer.byteLength !== 9) throw new EngineM5CodecError('length');
  return Uint8Array.from(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength));
}

interface EngineObservationBase {
  readonly model: 'M5';
  readonly bytes: readonly number[];
  readonly equalsRequest: boolean;
  readonly deviceStateConfirmed: false;
  readonly savedStateConfirmed: false;
}

export type EngineM5ReadObservation = EngineObservationBase & (
  | {
      readonly kind: 'dpi-slot' | 'current-dpi';
      readonly slot: number;
      readonly rawX: number;
      readonly rawY: number;
      readonly legacyUiXDpi: number;
      readonly legacyUiYDpi: number;
      readonly ignoredBytes: readonly number[];
      readonly interpretation: 'legacy-low-byte-ui';
    }
  | {
      readonly kind: 'report-rate';
      readonly rawCode: number;
      readonly ignoredBytes: readonly number[];
      readonly hertz: null;
    }
);

// Structural checks cannot establish freshness or persistence.
export function decodeEngineM5ReadObservation(
  selection: EngineM5SourceSelection,
  query: EngineM5ReadQuery,
  buffer: Uint8Array | DataView,
): EngineM5ReadObservation {
  const request = encodeEngineM5ReadQuery(selection, query);
  const bytes = copyFeature(buffer);
  if (bytes[0] !== 0) throw new EngineM5CodecError('report-prefix');
  if (bytes[1] !== request[1]) throw new EngineM5CodecError('command');
  const common = {
    model: 'M5' as const,
    bytes: Object.freeze(Array.from(bytes)),
    equalsRequest: bytes.every((value, index) => value === request[index]),
    deviceStateConfirmed: false as const,
    savedStateConfirmed: false as const,
  };
  if (query.kind === 'report-rate') {
    return Object.freeze({ ...common, kind: query.kind, rawCode: bytes[2]!,
      ignoredBytes: Object.freeze(Array.from(bytes.subarray(3))), hertz: null });
  }
  const slot = bytes[2]!;
  checkSlot(slot);
  if (query.kind === 'dpi-slot' && slot !== query.slot) {
    throw new EngineM5CodecError('slot-association');
  }
  return Object.freeze({
    ...common, kind: query.kind, slot, rawX: bytes[3]!, rawY: bytes[4]!,
    legacyUiXDpi: bytes[3]! * 50, legacyUiYDpi: bytes[4]! * 50,
    ignoredBytes: Object.freeze(Array.from(bytes.subarray(5))),
    interpretation: 'legacy-low-byte-ui' as const,
  });
}
