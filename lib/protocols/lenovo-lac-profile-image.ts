export type LenovoLacImageModel = 'M300' | 'M300S' | 'M500';

export interface LenovoLacImageBinding {
  readonly id: string;
  readonly model: LenovoLacImageModel;
  readonly softwareVersion: '2.0.9.10231';
  readonly uiSha256: string;
  readonly pluginSha256: string;
  readonly profileBytes: number;
  readonly dpiUnit: number;
  readonly visibleDpiSlots: number;
  readonly rateCodesByUiIndex: readonly number[];
}

const UI_SHA = '7d048159ed33ad0f737c76537b981c7f2ee0f6f947f66657a9026869e3478105';

export const LENOVO_LAC_IMAGE_BINDINGS = Object.freeze({
  M300: Object.freeze({
    id: 'lac-2.0.9.10231-m300-profile',
    model: 'M300',
    softwareVersion: '2.0.9.10231',
    uiSha256: UI_SHA,
    pluginSha256: '3e99be9226b8fd8a4554fd1300506868caee02a029966bb19b95a56e860e2156',
    profileBytes: 129,
    dpiUnit: 100,
    visibleDpiSlots: 3,
    rateCodesByUiIndex: Object.freeze([8, 4, 2, 0]),
  } satisfies LenovoLacImageBinding),
  M500: Object.freeze({
    id: 'lac-2.0.9.10231-m500-profile',
    model: 'M500',
    softwareVersion: '2.0.9.10231',
    uiSha256: UI_SHA,
    pluginSha256: 'e5c06632e3b9b0bde7e0165be88def18bfd20e7ffb2836c4a0073597cc714f7a',
    profileBytes: 154,
    dpiUnit: 50,
    visibleDpiSlots: 5,
    rateCodesByUiIndex: Object.freeze([4, 2, 0]),
  } satisfies LenovoLacImageBinding),
  M300S: Object.freeze({
    id: 'lac-2.0.9.10231-m300s-profile',
    model: 'M300S',
    softwareVersion: '2.0.9.10231',
    uiSha256: UI_SHA,
    pluginSha256: '40dde14d7329e5201a318f10ca297daf4ef64d5ff5a8e5a31530e4c89402503a',
    profileBytes: 129,
    dpiUnit: 100,
    visibleDpiSlots: 4,
    rateCodesByUiIndex: Object.freeze([8, 4, 2, 0]),
  } satisfies LenovoLacImageBinding),
});

export interface LenovoLacProfileImageInput {
  readonly kind: 'lac-profile-image';
  readonly model: LenovoLacImageModel;
  readonly softwareVersion: string;
  readonly uiSha256: string;
  readonly pluginSha256: string;
  readonly bytes: Uint8Array;
}

export class LenovoLacImageError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'LenovoLacImageError';
    this.code = code;
  }
}

export interface LenovoLacProfileImage {
  readonly binding: LenovoLacImageBinding;
  readonly validation: 'source-bound-structural-only';
  readonly hardwareIdentityVerified: false;
  readonly persistenceVerified: false;
  readonly canWrite: false;
  readonly reservedPrefix: readonly number[];
  readonly nameBytes: readonly number[];
  readonly buttonRecords: readonly (readonly number[])[];
  readonly dpi: readonly Readonly<{ xUnits: number; yUnits: number; xDpi: number; yDpi: number }>[];
  readonly reportRate: Readonly<{ rawCode: number; uiIndex: number | null; hertz: null }>;
  readonly activeDpiIndexRaw: number;
  readonly defaultDpiIndexRaw: number;
  readonly dpiCountRaw: number;
  readonly decodedDpiCount: number;
  readonly dpiCountWithinStorage: boolean;
  readonly activeDpiIndexWithinStorage: boolean;
  readonly lockBytes: readonly number[];
  readonly surfaceBytes: readonly number[];
  readonly unusedBytes: readonly number[];
  readonly lightingLevelRaw: number | null;
  readonly lightingChannels: readonly (readonly number[])[];
}

const imageBytes = new WeakMap<LenovoLacProfileImage, Uint8Array>();
const fail = (code: string, message: string): never => { throw new LenovoLacImageError(code, message); };
const frozenSlice = (bytes: Uint8Array, start: number, end: number): readonly number[] =>
  Object.freeze(Array.from(bytes.subarray(start, end)));

export function lenovoLacImageBinding(model: LenovoLacImageModel): LenovoLacImageBinding {
  if (model !== 'M300' && model !== 'M300S' && model !== 'M500') return fail('identity', 'Unsupported image model');
  return LENOVO_LAC_IMAGE_BINDINGS[model];
}

export function decodeLenovoLacProfileImage(input: LenovoLacProfileImageInput): LenovoLacProfileImage {
  if (!input || input.kind !== 'lac-profile-image') return fail('kind', 'A profile image is required');
  const binding = lenovoLacImageBinding(input.model);
  if (input.softwareVersion !== binding.softwareVersion || input.uiSha256 !== binding.uiSha256 ||
      input.pluginSha256 !== binding.pluginSha256) return fail('identity', 'Source binding mismatch');
  const payload = input.bytes;
  if (!(payload instanceof Uint8Array)) return fail('bytes', 'Expected Uint8Array');
  if (typeof SharedArrayBuffer !== 'undefined' && payload.buffer instanceof SharedArrayBuffer)
    return fail('shared-buffer', 'Shared image buffers are not accepted');
  if (payload.byteLength !== binding.profileBytes) return fail('length', 'Profile image length mismatch');
  const bytes = new Uint8Array(payload);
  const view = new DataView(bytes.buffer);
  const buttons = Array.from({ length: 10 }, (_, i) => frozenSlice(bytes, 32 + i * 5, 37 + i * 5));
  const dpi = Array.from({ length: 5 }, (_, i) => {
    const xUnits = view.getUint16(82 + i * 4, true);
    const yUnits = view.getUint16(84 + i * 4, true);
    return Object.freeze({ xUnits, yUnits, xDpi: xUnits * binding.dpiUnit, yDpi: yUnits * binding.dpiUnit });
  });
  const rateIndex = binding.rateCodesByUiIndex.indexOf(bytes[102]);
  const lightingStart = binding.model === 'M500' ? 118 : 117;
  const lightingCount = binding.model === 'M500' ? 3 : 1;
  const result: LenovoLacProfileImage = Object.freeze({
    binding,
    validation: 'source-bound-structural-only',
    hardwareIdentityVerified: false,
    persistenceVerified: false,
    canWrite: false,
    reservedPrefix: frozenSlice(bytes, 0, 2),
    nameBytes: frozenSlice(bytes, 2, 32),
    buttonRecords: Object.freeze(buttons),
    dpi: Object.freeze(dpi),
    reportRate: Object.freeze({ rawCode: bytes[102], uiIndex: rateIndex < 0 ? null : rateIndex, hertz: null }),
    activeDpiIndexRaw: bytes[103],
    defaultDpiIndexRaw: bytes[104],
    dpiCountRaw: bytes[105],
    decodedDpiCount: bytes[105] + 1,
    dpiCountWithinStorage: bytes[105] < 5,
    activeDpiIndexWithinStorage: bytes[103] < 5,
    lockBytes: frozenSlice(bytes, 106, 112),
    surfaceBytes: frozenSlice(bytes, 112, 114),
    unusedBytes: frozenSlice(bytes, 114, 117),
    lightingLevelRaw: binding.model === 'M500' ? bytes[117] : null,
    lightingChannels: Object.freeze(Array.from({ length: lightingCount }, (_, i) =>
      frozenSlice(bytes, lightingStart + i * 12, lightingStart + (i + 1) * 12))),
  });
  imageBytes.set(result, bytes);
  return result;
}

export function copyLenovoLacProfileImage(image: LenovoLacProfileImage): Uint8Array {
  const bytes = imageBytes.get(image);
  if (!bytes) return fail('image', 'Unknown profile image');
  return Uint8Array.from(bytes);
}

export interface LenovoLacImageDifference {
  readonly start: number;
  readonly endExclusive: number;
  readonly before: readonly number[];
  readonly after: readonly number[];
}

export function compareLenovoLacProfileImages(
  before: LenovoLacProfileImage, after: LenovoLacProfileImage,
): readonly LenovoLacImageDifference[] {
  const a = imageBytes.get(before);
  const b = imageBytes.get(after);
  if (!a || !b) return fail('image', 'Unknown profile image');
  if (before.binding.id !== after.binding.id) return fail('identity', 'Image families differ');
  const differences: LenovoLacImageDifference[] = [];
  for (let i = 0; i < a.length;) {
    if (a[i] === b[i]) { i++; continue; }
    const start = i;
    while (i < a.length && a[i] !== b[i]) i++;
    differences.push(Object.freeze({ start, endExclusive: i,
      before: frozenSlice(a, start, i), after: frozenSlice(b, start, i) }));
  }
  return Object.freeze(differences);
}
