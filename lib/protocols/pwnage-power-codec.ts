import { encodePwnageRead, PwnageReadUnavailable } from './pwnage-codec';
export interface PwnagePower {
  light: number;
  deep?: number;
}
export interface PwnagePowerDraft {
  lightSeconds: number;
  deepEnabled: number;
  deepSeconds: number;
}
export const PWNAGE_LIGHT_MAX = 64800,
  PWNAGE_DEEP_MAX = 64801,
  PWNAGE_DEEP_DISABLED = 65535;
export function encodePwnagePowerRead(field: 'light' | 'deep', profile: number): Uint8Array<ArrayBuffer> {
  if (field !== 'light' && field !== 'deep') throw new Error('Unknown Pwnage sleep field.');
  const packet = encodePwnageRead('sleep', profile);
  if (field === 'light') {
    packet[3] = 4;
    packet[5] = 0x96;
  }
  return packet;
}
export function decodePwnagePowerValue(field: 'light' | 'deep', bytes: Uint8Array): number {
  if (bytes.length !== 64) throw new PwnageReadUnavailable('Pwnage sleep reply is truncated.');
  const value = (bytes[7] << 8) | bytes[8];
  if (field === 'deep' && value === PWNAGE_DEEP_DISABLED) return value;
  if (value < (field === 'light' ? 1 : 2) || value > (field === 'light' ? PWNAGE_LIGHT_MAX : PWNAGE_DEEP_MAX))
    throw new PwnageReadUnavailable('Pwnage sleep timeout is outside the native range.');
  return value;
}
export function validatePwnagePowerDraft(value: Record<string, number>): PwnagePowerDraft {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 3 ||
    !['lightSeconds', 'deepEnabled', 'deepSeconds'].every(
      k => Object.hasOwn(value, k) && Number.isInteger(value[k])
    )
  )
    throw new Error('Invalid Pwnage sleep draft.');
  const { lightSeconds, deepEnabled, deepSeconds } = value;
  if (
    lightSeconds < 1 ||
    lightSeconds > PWNAGE_LIGHT_MAX ||
    ![0, 1].includes(deepEnabled) ||
    deepSeconds < 2 ||
    deepSeconds > PWNAGE_DEEP_MAX ||
    (deepEnabled === 1 && deepSeconds <= lightSeconds)
  )
    throw new Error('Deep sleep must follow light sleep within the native ranges.');
  return { lightSeconds, deepEnabled, deepSeconds };
}
export function planPwnagePower(
  profile: number,
  draft: Record<string, number>
): { expected: Required<PwnagePower>; packets: Uint8Array<ArrayBuffer>[] } {
  const values = validatePwnagePowerDraft(draft),
    expected = {
      light: values.lightSeconds,
      deep: values.deepEnabled ? values.deepSeconds : PWNAGE_DEEP_DISABLED
    };
  const packets = (['light', 'deep'] as const).map(field => {
    const packet = encodePwnagePowerRead(field, profile);
    packet[5] &= 0x7f;
    new DataView(packet.buffer).setUint16(7, expected[field]);
    return packet;
  });
  return { expected, packets };
}
export function samePwnagePower(a: PwnagePower, b: PwnagePower): boolean {
  return a.light === b.light && (a.deep === undefined || b.deep === undefined || a.deep === b.deep);
}
