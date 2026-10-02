export type PwnageSetting =
  'motion-sync' | 'sleep' | 'polling-rate' | 'lod' | 'angle-snapping' | 'ripple-control';
export type PwnageRead = PwnageSetting | 'profile';
const spec = {
  profile: [1, 0, 0x85],
  'motion-sync': [2, 1, 0x89],
  sleep: [3, 0, 0x87],
  'polling-rate': [2, 1, 0x80],
  lod: [2, 1, 0x88],
  'angle-snapping': [2, 1, 0x84],
  'ripple-control': [2, 1, 0x8a]
} as const;
export const PWNAGE_RATES = [125, 250, 500, 1000, 2000, 4000, 8000] as const;
export const PWNAGE_LODS = [0.7, 1, 2] as const;
const rateCodes = [8, 4, 2, 1, 32, 64, 128];
const lodCodes = [0x87, 1, 2];
export class PwnageReadUnavailable extends Error {}

export function encodePwnageRead(kind: PwnageRead, profile?: number): Uint8Array<ArrayBuffer> {
  if (!Object.hasOwn(spec, kind)) throw new Error('Unknown Pwnage read.');
  if (kind !== 'profile' && (!Number.isInteger(profile) || profile! < 0 || profile! > 254))
    throw new Error('Invalid Pwnage profile.');
  const bytes = new Uint8Array(64);
  bytes.set([0, 0, 2, ...spec[kind]]);
  if (kind !== 'profile') bytes[6] = profile! + 1;
  return bytes;
}
export function validPwnageValue(kind: PwnageSetting, value: number): boolean {
  if (kind === 'polling-rate') return PWNAGE_RATES.some(rate => rate === value);
  if (kind === 'lod') return PWNAGE_LODS.some(lod => lod === value);
  return ['motion-sync', 'angle-snapping', 'ripple-control'].includes(kind)
    ? [0, 1].includes(value)
    : kind === 'sleep' && Number.isInteger(value) && value >= 1 && value <= 65025;
}
export function encodePwnageWrite(
  kind: PwnageSetting,
  profile: number,
  value: number
): Uint8Array<ArrayBuffer> {
  if (!validPwnageValue(kind, value)) throw new Error('Invalid Pwnage setting.');
  const bytes = encodePwnageRead(kind, profile);
  bytes[5] &= 0x7f;
  if (kind === 'sleep') new DataView(bytes.buffer).setUint16(7, value);
  else if (kind === 'polling-rate') bytes[7] = rateCodes[PWNAGE_RATES.findIndex(rate => rate === value)];
  else if (kind === 'lod') bytes[7] = lodCodes[PWNAGE_LODS.findIndex(lod => lod === value)];
  else bytes[7] = value;
  return bytes;
}
export function decodePwnageReply(view: DataView, request: Uint8Array): Uint8Array<ArrayBuffer> {
  if (!(view instanceof DataView) || view.byteLength !== 64)
    throw new PwnageReadUnavailable('Pwnage reply must contain 64 bytes.');
  const bytes = Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  if (
    bytes[0] !== 0xa1 ||
    bytes[2] !== request[2] ||
    bytes[3] !== request[3] ||
    bytes[4] !== request[4] ||
    bytes[5] !== request[5]
  )
    throw new PwnageReadUnavailable('Pwnage command was unavailable or its reply did not match.');
  if (request[6] && bytes[6] !== request[6])
    throw new PwnageReadUnavailable('Pwnage reply targets a different profile.');
  return bytes;
}
export function decodePwnageValue(kind: PwnageRead, bytes: Uint8Array): number {
  if (bytes.length !== 64) throw new PwnageReadUnavailable('Truncated Pwnage setting.');
  if (kind === 'profile') {
    if (bytes[6] === 0) throw new PwnageReadUnavailable('Pwnage active profile is unavailable.');
    return bytes[6] - 1;
  }
  const value =
    kind === 'sleep'
      ? (bytes[7] << 8) | bytes[8]
      : kind === 'polling-rate'
        ? PWNAGE_RATES[rateCodes.indexOf(bytes[7])]
        : kind === 'lod'
          ? PWNAGE_LODS[lodCodes.indexOf(bytes[7])]
          : bytes[7];
  if (!validPwnageValue(kind, value))
    throw new PwnageReadUnavailable('Pwnage setting has an uneditable value.');
  return value;
}
