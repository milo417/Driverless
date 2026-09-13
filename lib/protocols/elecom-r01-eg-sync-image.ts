// EG Tool 1.6.3 offline images. No HID framing or transport.
export const EG_TOOL_MOUSE_MODULES = Object.freeze([
  'RG66', 'MG638', 'MG638A', 'MG622AB', 'MG622A',
  'MG646A', 'MG647A', 'MG647AB', 'MG646AB',
] as const);

export type EgToolMouseModule = (typeof EG_TOOL_MOUSE_MODULES)[number];
export const EG_TOOL_SYNC_HEADER_BYTES = 3;
export const EG_TOOL_SYNC_PROFILE_BYTES = 142;
export const EG_TOOL_SYNC_MIN_BYTES = 287;
// Local allocation limit, not a device limit.
export const EG_TOOL_SYNC_MAX_BYTES = 65_536;

export type EgSyncImageErrorCode =
  | 'unsupported-module' | 'invalid-input' | 'invalid-length'
  | 'invalid-field' | 'capture-error' | 'disconnected';

export class EgSyncImageError extends Error {
  readonly code: EgSyncImageErrorCode;
  constructor(code: EgSyncImageErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'EgSyncImageError';
    this.code = code;
  }
}

export interface EgToolSyncImage {
  readonly module: EgToolMouseModule;
  readonly header: {
    readonly unknown0: number;
    readonly currentProfileIndexRaw: number;
    readonly stealthRaw: number;
  };
  readonly profiles: readonly [Uint8Array, Uint8Array];
  readonly trailing: Uint8Array;
}

// These tags belong to the caller, not the device protocol.
export type EgToolSyncObservation =
  | { readonly status: 'ok'; readonly image: Uint8Array }
  | { readonly status: 'error'; readonly error: unknown }
  | { readonly status: 'disconnected' };

function requireModule(value: unknown): EgToolMouseModule {
  if (typeof value !== 'string' ||
      !(EG_TOOL_MOUSE_MODULES as readonly string[]).includes(value)) {
    throw new EgSyncImageError('unsupported-module', 'An explicit source-backed EG mouse module is required.');
  }
  return value as EgToolMouseModule;
}

function requireBytes(value: unknown, name: string): asserts value is Uint8Array {
  if (!(value instanceof Uint8Array)) {
    throw new EgSyncImageError('invalid-input', `${name} must be a Uint8Array.`);
  }
}

function requireLength(length: number): void {
  if (length < EG_TOOL_SYNC_MIN_BYTES || length > EG_TOOL_SYNC_MAX_BYTES) {
    throw new EgSyncImageError('invalid-length', `Image length must be ${EG_TOOL_SYNC_MIN_BYTES}..${EG_TOOL_SYNC_MAX_BYTES} bytes.`);
  }
}

function requireByte(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 255) {
    throw new EgSyncImageError('invalid-field', `${name} must be an unsigned byte.`);
  }
  return value;
}

export function parseEgToolSyncImage(module: EgToolMouseModule, bytes: Uint8Array): EgToolSyncImage {
  const verifiedModule = requireModule(module);
  requireBytes(bytes, 'image');
  requireLength(bytes.byteLength);
  // Copy Buffer inputs too; Buffer.slice would alias the caller.
  const raw = Uint8Array.from(bytes);
  return Object.freeze({
    module: verifiedModule,
    header: Object.freeze({
      unknown0: raw[0]!,
      currentProfileIndexRaw: raw[1]!,
      stealthRaw: raw[2]!,
    }),
    profiles: Object.freeze([
      raw.slice(3, 145),
      raw.slice(145, 287),
    ] as [Uint8Array, Uint8Array]),
    trailing: raw.slice(287),
  });
}

// Lossless offline serialization. It does not prepare a device write.
export function serializeEgToolSyncImage(image: EgToolSyncImage): Uint8Array {
  if (!image || typeof image !== 'object') {
    throw new EgSyncImageError('invalid-input', 'An offline image is required.');
  }
  requireModule(image.module);
  if (!image.header || !Array.isArray(image.profiles) || image.profiles.length !== 2) {
    throw new EgSyncImageError('invalid-input', 'The image needs a header and two opaque profiles.');
  }
  const h = image.header;
  const header = [
    requireByte(h.unknown0, 'unknown0'),
    requireByte(h.currentProfileIndexRaw, 'currentProfileIndexRaw'),
    requireByte(h.stealthRaw, 'stealthRaw'),
  ];
  for (const profile of image.profiles) {
    requireBytes(profile, 'profile');
    if (profile.byteLength !== EG_TOOL_SYNC_PROFILE_BYTES) {
      throw new EgSyncImageError('invalid-length', 'Each opaque profile must have 142 bytes.');
    }
  }
  requireBytes(image.trailing, 'trailing');
  const length = EG_TOOL_SYNC_MIN_BYTES + image.trailing.byteLength;
  requireLength(length);
  const raw = new Uint8Array(length);
  raw.set(header, 0);
  raw.set(image.profiles[0], 3);
  raw.set(image.profiles[1], 145);
  raw.set(image.trailing, 287);
  return raw;
}

export function parseEgToolSyncObservation(
  module: EgToolMouseModule,
  observation: EgToolSyncObservation,
): EgToolSyncImage {
  requireModule(module);
  if (!observation || typeof observation !== 'object') {
    throw new EgSyncImageError('invalid-input', 'A caller-tagged observation is required.');
  }
  switch (observation.status) {
    case 'ok': return parseEgToolSyncImage(module, observation.image);
    case 'error':
      throw new EgSyncImageError('capture-error', 'The caller reported an unsuccessful capture.', { cause: observation.error });
    case 'disconnected':
      throw new EgSyncImageError('disconnected', 'No image may be accepted after a reported disconnect.');
    default:
      throw new EgSyncImageError('invalid-input', 'Unknown observation status.');
  }
}
