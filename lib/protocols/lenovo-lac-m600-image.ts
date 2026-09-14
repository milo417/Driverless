export type LenovoLacM600Model = 'M600' | 'M600S' | 'M600SQI';
export type LenovoLacM600ImageKind = 'lac-m600-profile-image' | 'lac-m600-sync-image';

export interface LenovoLacM600Binding {
  readonly model: LenovoLacM600Model;
  readonly softwareVersion: '2.0.9.10231';
  readonly uiSha256: string;
  readonly pluginSha256: string;
  readonly dpiEncoding: 'literal-table' | 'plus-one-times-100';
}

const uiSha256 = '7d048159ed33ad0f737c76537b981c7f2ee0f6f947f66657a9026869e3478105';
export const LENOVO_LAC_M600_BINDINGS = Object.freeze({
  M600: Object.freeze({ model: 'M600', softwareVersion: '2.0.9.10231', uiSha256,
    pluginSha256: '3f26250721bfeec9504b0fa8df10375bc156fec5e77ec5ed90c782dbe4615dca',
    dpiEncoding: 'literal-table' } satisfies LenovoLacM600Binding),
  M600S: Object.freeze({ model: 'M600S', softwareVersion: '2.0.9.10231', uiSha256,
    pluginSha256: 'f6c39a30d9f487450280ada5bbbe98fc5cbf22dc5a79ec24728ae136cb20bf70',
    dpiEncoding: 'plus-one-times-100' } satisfies LenovoLacM600Binding),
  M600SQI: Object.freeze({ model: 'M600SQI', softwareVersion: '2.0.9.10231', uiSha256,
    pluginSha256: '99b32a4739faee1ad147c6f3fc0690b636a1c54f0c1fb9ade99b268572b00855',
    dpiEncoding: 'plus-one-times-100' } satisfies LenovoLacM600Binding),
});

// LAC UI token 06000413, RVA 0x18784, Index2DPI literals.
const M600_CODES_BY_100_DPI: readonly number[] = Object.freeze([
  0, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 16, 17, 18,
  19, 20, 22, 23, 24, 25, 26, 27, 29, 30, 31, 32, 33, 35, 37, 38,
  39, 40, 41, 42, 44, 45, 46, 47, 48, 50, 51, 52, 53, 54, 56, 57,
  58, 59, 60, 62, 63, 64, 65, 66, 68, 69, 70, 71, 72, 74, 75, 76,
  77, 78, 80, 81, 82, 83, 84, 86, 87, 88, 89, 90, 92, 93, 94, 95,
  96, 98, 99, 100, 101, 102, 104, 105, 106, 107, 108, 110, 111, 112, 113, 114,
  116, 117, 118, 119, 120, 122, 123, 124, 125, 126, 128, 129, 130, 131, 132, 134,
  135, 136, 137, 138, 140, 141, 142, 143, 144, 146, 147, 148, 149, 150, 152, 153,
  154, 155, 156, 158, 159, 160, 161, 162, 164, 165, 166, 167, 168, 170, 171, 172,
  173, 174, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188, 189,
]);

export class LenovoLacM600ImageError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'LenovoLacM600ImageError';
    this.code = code;
  }
}

export interface LenovoLacM600ImageInput {
  readonly kind: LenovoLacM600ImageKind;
  readonly model: LenovoLacM600Model;
  readonly softwareVersion: string;
  readonly uiSha256: string;
  readonly pluginSha256: string;
  readonly bytes: Uint8Array;
}

interface ImageEvidence {
  readonly binding: LenovoLacM600Binding;
  readonly scope: 'offline-source-bound-image';
  readonly hardwareReadVerified: false;
  readonly connectionIdentity: 'unproven';
  readonly firmwareCompatibilityVerified: false;
  readonly persistenceVerified: false;
  readonly canWrite: false;
}

export interface LenovoLacM600ProfileImage extends ImageEvidence {
  readonly kind: 'lac-m600-profile-image';
  readonly reservedPrefix: readonly number[];
  readonly nameBytes: readonly number[];
  readonly buttonRecords: readonly (readonly number[])[];
  readonly dpi: readonly Readonly<{ xRaw: number; yRaw: number; xDpi: number | null; yDpi: number | null }>[];
  readonly rate: Readonly<{ rawCode: number; uiIndex: number | null; hertz: null }>;
  readonly activeDpiIndexRaw: number;
  readonly defaultDpiIndexRaw: number;
  readonly dpiCountRaw: number;
  readonly decodedDpiCount: number;
  readonly activeDpiIndexWithinStorage: boolean;
  readonly dpiCountWithinStorage: boolean;
  readonly lockBytes: readonly number[];
  readonly surfaceBytes: readonly number[];
  readonly unusedBytes: readonly number[];
  readonly lightingChannels: readonly (readonly number[])[];
}

export interface LenovoLacM600SyncImage extends ImageEvidence {
  readonly kind: 'lac-m600-sync-image';
  readonly headerBytes: readonly number[];
  readonly currentProfileIndexRaw: number;
  readonly profileIndexWithinStorage: boolean;
  readonly stealthRaw: number;
  readonly profiles: readonly LenovoLacM600ProfileImage[];
}

export type LenovoLacM600Image = LenovoLacM600ProfileImage | LenovoLacM600SyncImage;
const rawImages = new WeakMap<LenovoLacM600Image, Uint8Array>();
const fail = (code: string, message: string): never => { throw new LenovoLacM600ImageError(code, message); };
const slice = (bytes: Uint8Array, start: number, end: number): readonly number[] =>
  Object.freeze(Array.from(bytes.subarray(start, end)));

export function lenovoLacM600Binding(model: LenovoLacM600Model): LenovoLacM600Binding {
  if (model !== 'M600' && model !== 'M600S' && model !== 'M600SQI')
    return fail('identity', 'Unsupported M600 image model');
  return LENOVO_LAC_M600_BINDINGS[model];
}

export function decodeLenovoLacM600Dpi(model: LenovoLacM600Model, raw: number): number | null {
  const binding = lenovoLacM600Binding(model);
  if (!Number.isInteger(raw) || raw < 0 || raw > 65535) return fail('dpi-raw', 'Expected a uint16 DPI value');
  if (binding.dpiEncoding === 'plus-one-times-100') return (raw + 1) * 100;
  const index = M600_CODES_BY_100_DPI.indexOf(raw);
  return index < 0 ? null : (index + 1) * 100;
}

function sourceBytes(input: LenovoLacM600ImageInput, kind: LenovoLacM600ImageKind): {
  binding: LenovoLacM600Binding; bytes: Uint8Array;
} {
  if (!input || input.kind !== kind) return fail('kind', 'Unexpected image kind');
  const binding = lenovoLacM600Binding(input.model);
  if (input.softwareVersion !== binding.softwareVersion || input.uiSha256 !== binding.uiSha256 ||
      input.pluginSha256 !== binding.pluginSha256) return fail('identity', 'Source binding mismatch');
  const bytes = input.bytes;
  if (!(bytes instanceof Uint8Array)) return fail('bytes', 'Expected Uint8Array');
  if (typeof SharedArrayBuffer !== 'undefined' && bytes.buffer instanceof SharedArrayBuffer)
    return fail('shared-buffer', 'Shared image buffers are not accepted');
  const expected = kind === 'lac-m600-profile-image' ? 142 : 287;
  if (bytes.byteLength !== expected) return fail('length', 'Image length mismatch');
  return { binding, bytes: new Uint8Array(bytes) };
}

function evidence(binding: LenovoLacM600Binding): ImageEvidence {
  return { binding, scope: 'offline-source-bound-image', hardwareReadVerified: false,
    connectionIdentity: 'unproven', firmwareCompatibilityVerified: false,
    persistenceVerified: false, canWrite: false };
}

function profile(binding: LenovoLacM600Binding, bytes: Uint8Array): LenovoLacM600ProfileImage {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const dpi = Array.from({ length: 4 }, (_, i) => {
    const xRaw = view.getUint16(87 + i * 4, true);
    const yRaw = view.getUint16(89 + i * 4, true);
    return Object.freeze({ xRaw, yRaw, xDpi: decodeLenovoLacM600Dpi(binding.model, xRaw),
      yDpi: decodeLenovoLacM600Dpi(binding.model, yRaw) });
  });
  const rateIndex = [8, 4, 2, 0].indexOf(bytes[103]);
  const image: LenovoLacM600ProfileImage = Object.freeze({
    ...evidence(binding), kind: 'lac-m600-profile-image',
    reservedPrefix: slice(bytes, 0, 2), nameBytes: slice(bytes, 2, 32),
    buttonRecords: Object.freeze(Array.from({ length: 11 }, (_, i) => slice(bytes, 32 + i * 5, 37 + i * 5))),
    dpi: Object.freeze(dpi), rate: Object.freeze({ rawCode: bytes[103], uiIndex: rateIndex < 0 ? null : rateIndex, hertz: null }),
    activeDpiIndexRaw: bytes[104], defaultDpiIndexRaw: bytes[105], dpiCountRaw: bytes[106],
    decodedDpiCount: bytes[106] + 1, activeDpiIndexWithinStorage: bytes[104] < 4,
    dpiCountWithinStorage: bytes[106] < 4,
    lockBytes: slice(bytes, 107, 113), surfaceBytes: slice(bytes, 113, 115),
    unusedBytes: slice(bytes, 115, 118),
    lightingChannels: Object.freeze([slice(bytes, 118, 130), slice(bytes, 130, 142)]),
  });
  rawImages.set(image, new Uint8Array(bytes));
  return image;
}

export function decodeLenovoLacM600ProfileImage(input: LenovoLacM600ImageInput): LenovoLacM600ProfileImage {
  const { binding, bytes } = sourceBytes(input, 'lac-m600-profile-image');
  return profile(binding, bytes);
}

export function decodeLenovoLacM600SyncImage(input: LenovoLacM600ImageInput): LenovoLacM600SyncImage {
  const { binding, bytes } = sourceBytes(input, 'lac-m600-sync-image');
  const image: LenovoLacM600SyncImage = Object.freeze({
    ...evidence(binding), kind: 'lac-m600-sync-image', headerBytes: slice(bytes, 0, 3),
    currentProfileIndexRaw: bytes[1], profileIndexWithinStorage: bytes[1] < 2, stealthRaw: bytes[2],
    profiles: Object.freeze([profile(binding, bytes.subarray(3, 145)), profile(binding, bytes.subarray(145, 287))]),
  });
  rawImages.set(image, bytes);
  return image;
}

export function copyLenovoLacM600Image(image: LenovoLacM600Image): Uint8Array {
  const bytes = rawImages.get(image);
  if (!bytes) return fail('image', 'Unknown M600 image');
  return new Uint8Array(bytes);
}

export function compareLenovoLacM600Images(before: LenovoLacM600Image, after: LenovoLacM600Image):
  readonly Readonly<{ offset: number; before: number; after: number }>[] {
  const a = rawImages.get(before);
  const b = rawImages.get(after);
  if (!a || !b) return fail('image', 'Unknown M600 image');
  if (before.kind !== after.kind || before.binding !== after.binding)
    return fail('identity', 'Image families or kinds differ');
  return Object.freeze(Array.from(a.keys()).filter((i) => a[i] !== b[i])
    .map((offset) => Object.freeze({ offset, before: a[offset], after: b[offset] })));
}
