import {
  decodeLenovoLacProfileImage, lenovoLacImageBinding,
} from './lenovo-lac-profile-image.ts';
import type {
  LenovoLacImageBinding, LenovoLacImageModel, LenovoLacProfileImage,
} from './lenovo-lac-profile-image.ts';

export interface LenovoLacSyncImageInput {
  readonly kind: 'lac-sync-image';
  readonly model: LenovoLacImageModel;
  readonly softwareVersion: string;
  readonly uiSha256: string;
  readonly pluginSha256: string;
  readonly bytes: Uint8Array;
}

export interface LenovoLacSyncImage {
  readonly binding: LenovoLacImageBinding;
  readonly headerBytes: readonly number[];
  readonly profiles: readonly LenovoLacProfileImage[];
  readonly scope: 'offline-sync-class-image';
  readonly hardwareReadVerified: false;
  readonly firmwareCompatibilityVerified: false;
  readonly persistenceVerified: false;
  readonly canWrite: false;
}

export class LenovoLacSyncImageError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'LenovoLacSyncImageError';
    this.code = code;
  }
}

const retained = new WeakMap<LenovoLacSyncImage, Uint8Array>();
const fail = (code: string, message: string): never => { throw new LenovoLacSyncImageError(code, message); };

export function decodeLenovoLacSyncImage(input: LenovoLacSyncImageInput): LenovoLacSyncImage {
  if (!input || input.kind !== 'lac-sync-image') return fail('kind', 'An offline sync image is required');
  const binding = lenovoLacImageBinding(input.model);
  if (input.softwareVersion !== binding.softwareVersion || input.uiSha256 !== binding.uiSha256 ||
      input.pluginSha256 !== binding.pluginSha256) return fail('identity', 'Source binding mismatch');
  const payload = input.bytes;
  if (!(payload instanceof Uint8Array)) return fail('bytes', 'Expected Uint8Array');
  if (typeof SharedArrayBuffer !== 'undefined' && payload.buffer instanceof SharedArrayBuffer)
    return fail('shared-buffer', 'Shared image buffers are not accepted');
  const headerBytes = binding.model === 'M500' ? 6 : 3;
  const count = binding.model === 'M500' ? 4 : 1;
  const size = headerBytes + count * binding.profileBytes;
  if (payload.length !== size) return fail('length', 'Sync image length mismatch');
  const bytes = new Uint8Array(payload);
  const profiles = Array.from({ length: count }, (_, index) => {
    const offset = headerBytes + index * binding.profileBytes;
    return decodeLenovoLacProfileImage({ kind: 'lac-profile-image', model: binding.model,
      softwareVersion: binding.softwareVersion, uiSha256: binding.uiSha256, pluginSha256: binding.pluginSha256,
      bytes: bytes.subarray(offset, offset + binding.profileBytes) });
  });
  const image: LenovoLacSyncImage = Object.freeze({ binding,
    headerBytes: Object.freeze(Array.from(bytes.subarray(0, headerBytes))), profiles: Object.freeze(profiles),
    scope: 'offline-sync-class-image', hardwareReadVerified: false,
    firmwareCompatibilityVerified: false, persistenceVerified: false, canWrite: false });
  retained.set(image, bytes);
  return image;
}

export function copyLenovoLacSyncImage(image: LenovoLacSyncImage): Uint8Array {
  const bytes = retained.get(image);
  if (!bytes) return fail('image', 'Unknown sync image');
  return new Uint8Array(bytes);
}

export function compareLenovoLacSyncImages(before: LenovoLacSyncImage, after: LenovoLacSyncImage):
  readonly Readonly<{ offset: number; before: number; after: number }>[] {
  const a = retained.get(before);
  const b = retained.get(after);
  if (!a || !b) return fail('image', 'Unknown sync image');
  if (before.binding !== after.binding) return fail('identity', 'Sync image families differ');
  return Object.freeze(Array.from(a.keys()).filter((index) => a[index] !== b[index])
    .map((offset) => Object.freeze({ offset, before: a[offset], after: b[offset] })));
}
