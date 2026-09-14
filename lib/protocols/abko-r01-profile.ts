import { AbkoR01Error, abkoR01CopyBytes, abkoR01ParseConfig, type AbkoR01Bytes } from './abko-r01-codec.ts';

export interface AbkoR01Profile {
  image: Uint8Array;
  envelope: Record<string, unknown>;
  dataFields: readonly ('rawData' | 'data')[];
}

function arrayImage(value: unknown): Uint8Array {
  if (!Array.isArray(value) || value.length !== 256) throw new AbkoR01Error('profile-length', 'Profile image must contain 256 bytes');
  for (let i = 0; i < value.length; i++) {
    if (!Number.isInteger(value[i]) || value[i] < 0 || value[i] > 255) throw new AbkoR01Error('profile-byte', `Invalid profile byte at ${i}`);
  }
  return Uint8Array.from(value);
}

export function abkoR01ParseProfile(text: string): AbkoR01Profile {
  if (typeof text !== 'string' || text.length > 1048576) throw new AbkoR01Error('profile-size', 'Invalid or oversized profile text');
  let envelope: unknown;
  try { envelope = JSON.parse(text); }
  catch { throw new AbkoR01Error('profile-json', 'Invalid profile JSON'); }
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) throw new AbkoR01Error('profile-object', 'Expected a profile object');
  const document = envelope as Record<string, unknown>;
  const dataFields = (['rawData', 'data'] as const).filter(field => Object.hasOwn(document, field));
  if (dataFields.length === 0) throw new AbkoR01Error('profile-data', 'Profile has no rawData or data');
  const image = arrayImage(document[dataFields[0]]);
  for (const field of dataFields.slice(1)) {
    const other = arrayImage(document[field]);
    if (other.some((byte, index) => image[index] !== byte)) throw new AbkoR01Error('profile-conflict', 'Conflicting rawData and data fields');
  }
  return { image, envelope: document, dataFields };
}

export function abkoR01SerializeProfile(profile: AbkoR01Profile): string {
  const image = abkoR01CopyBytes(profile.image, 256);
  const original = abkoR01ParseProfile(JSON.stringify(profile.envelope));
  if (image.some((byte, index) => byte !== original.image[index])) {
    throw new AbkoR01Error('profile-stale-summary', 'Use a new raw profile after editing; the vendor summary may be stale');
  }
  return JSON.stringify(original.envelope, null, 2);
}

export function abkoR01CreateRawProfile(input: AbkoR01Bytes, version: string, timestamp: number): string {
  if (typeof version !== 'string' || version.length > 128 || !Number.isSafeInteger(timestamp) || timestamp < 0) throw new AbkoR01Error('profile-metadata', 'Invalid version or timestamp');
  const image = abkoR01CopyBytes(input, 256);
  return JSON.stringify({ version, timestamp, rawData: Array.from(image) }, null, 2);
}

export function abkoR01ParseProfileConfig(text: string) {
  const profile = abkoR01ParseProfile(text);
  return { profile, config: abkoR01ParseConfig(profile.image) };
}
