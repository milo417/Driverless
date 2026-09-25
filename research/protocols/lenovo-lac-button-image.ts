import { lenovoLacImageBinding } from './lenovo-lac-profile-image.ts';
import type { LenovoLacImageModel } from './lenovo-lac-profile-image.ts';
import { lenovoLacM600Binding } from './lenovo-lac-m600-image.ts';
import type { LenovoLacM600Model } from './lenovo-lac-m600-image.ts';

export type LenovoLacButtonModel = LenovoLacImageModel | LenovoLacM600Model;

export interface LenovoLacButtonImageInput {
  readonly kind: 'lac-button-image';
  readonly model: LenovoLacButtonModel;
  readonly softwareVersion: string;
  readonly uiSha256: string;
  readonly pluginSha256: string;
  readonly bytes: Uint8Array;
}

export interface LenovoLacButtonImage {
  readonly model: LenovoLacButtonModel;
  readonly raw: readonly number[];
  readonly uiAction: string | null;
  readonly canonicalAction: string | null;
  readonly interpretation: 'ordinary-ui-prefix' | 'opaque-macro' | 'unknown';
  readonly unknownTailPresent: boolean;
  readonly hardwareReadVerified: false;
  readonly persistenceVerified: false;
  readonly canWrite: false;
}

export class LenovoLacButtonImageError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'LenovoLacButtonImageError';
    this.code = code;
  }
}

const actions: Readonly<Record<number, string>> = Object.freeze({
  0x00: 'disabled-0', 0x01: 'disabled-1',
  0x90: 'volume-up', 0x91: 'volume-down', 0x92: 'volume-mute',
  0x93: 'play-pause', 0x95: 'previous-track', 0x96: 'next-track',
  0xb0: 'left', 0xb1: 'right', 0xb2: 'middle', 0xb3: 'forward', 0xb4: 'backward',
  0xb5: 'scroll-up', 0xb6: 'scroll-down', 0xc1: 'dpi-cycle',
  0xc4: 'dpi-up', 0xc5: 'dpi-down', 0xca: 'profile-cycle', 0xd0: 'stealth',
});

// Each list is tied to its own MouseActionTable initializer.
const prefixes = Object.freeze({
  M300: Object.freeze([0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xc1, 0, 1, 0x93, 0x95, 0x96, 0x90, 0x91, 0x92]),
  M300S: Object.freeze([0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xc1, 0, 1, 0x93, 0x95, 0x96, 0x90, 0x91, 0x92]),
  M500: Object.freeze([0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xc5, 0xc4, 0xb5, 0xb6, 0xca, 0x93, 0x95, 0x96, 0x90, 0x91, 0x92]),
  M600: Object.freeze([0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xc1, 0xd0, 0, 1, 0x93, 0x95, 0x96, 0x90, 0x91, 0x92]),
  M600S: Object.freeze([0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xc1, 0, 1, 0x93, 0x95, 0x96, 0x90, 0x91, 0x92]),
  M600SQI: Object.freeze([0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xc1, 0, 1, 0x93, 0x95, 0x96, 0x90, 0x91, 0x92]),
});

const retained = new WeakMap<LenovoLacButtonImage, Uint8Array>();
const fail = (code: string, message: string): never => { throw new LenovoLacButtonImageError(code, message); };

export function decodeLenovoLacButtonImage(input: LenovoLacButtonImageInput): LenovoLacButtonImage {
  if (!input || input.kind !== 'lac-button-image') return fail('kind', 'A button image is required');
  const model = input.model;
  if (!Object.prototype.hasOwnProperty.call(prefixes, model)) return fail('identity', 'Unknown button model');
  const binding = model === 'M300' || model === 'M300S' || model === 'M500'
    ? lenovoLacImageBinding(model) : lenovoLacM600Binding(model);
  if (input.softwareVersion !== binding.softwareVersion || input.uiSha256 !== binding.uiSha256 ||
      input.pluginSha256 !== binding.pluginSha256) return fail('identity', 'Source binding mismatch');
  const bytes = input.bytes;
  if (!(bytes instanceof Uint8Array)) return fail('bytes', 'Expected Uint8Array');
  if (typeof SharedArrayBuffer !== 'undefined' && bytes.buffer instanceof SharedArrayBuffer)
    return fail('shared-buffer', 'Shared image buffers are not accepted');
  if (bytes.length !== 5) return fail('length', 'A button record must contain five bytes');
  const raw = new Uint8Array(bytes);
  const uiAction = prefixes[model].includes(raw[0]) ? actions[raw[0]] : null;
  const unknownTailPresent = raw.subarray(1).some((value) => value !== 0);
  const image: LenovoLacButtonImage = Object.freeze({
    model, raw: Object.freeze(Array.from(raw)), uiAction,
    canonicalAction: unknownTailPresent ? null : uiAction,
    interpretation: raw[0] === 0xf2 ? 'opaque-macro' : uiAction ? 'ordinary-ui-prefix' : 'unknown',
    unknownTailPresent, hardwareReadVerified: false, persistenceVerified: false, canWrite: false,
  });
  retained.set(image, raw);
  return image;
}

export function copyLenovoLacButtonImage(image: LenovoLacButtonImage): Uint8Array {
  const bytes = retained.get(image);
  if (!bytes) return fail('image', 'Unknown button image');
  return new Uint8Array(bytes);
}
