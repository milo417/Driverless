// AIRBLADER IcGM61 _getCurrentRPS and _setCurrentRPS. No HID framing or Hz inference.
export type CougarRpsEnum = 0x80 | 0x81 | 0x82 | 0x83;
export type CougarRpsValue =
  | { kind: 'known'; raw: number; nativeEnum: CougarRpsEnum }
  | { kind: 'unknown'; raw: number; nativeEnum: null };

const RAW = [0x00, 0x40, 0x90, 0xb0] as const;

function byte(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > 255) throw new RangeError('Expected an unsigned byte');
}

export function decodeCougarRps(raw: number): CougarRpsValue {
  byte(raw);
  const index = RAW.findIndex(value => value === raw);
  return index < 0 ? { kind: 'unknown', raw, nativeEnum: null } :
    { kind: 'known', raw, nativeEnum: (0x80 + index) as CougarRpsEnum };
}

export function encodeCougarRps(nativeEnum: CougarRpsEnum): number {
  if (!Number.isInteger(nativeEnum) || nativeEnum < 0x80 || nativeEnum > 0x83) {
    throw new RangeError('Unsupported native RPS enum');
  }
  return RAW[nativeEnum - 0x80];
}

export function replaceCougarRpsByte(image: Uint8Array, offset: number, nativeEnum: CougarRpsEnum): Uint8Array {
  if (!(image instanceof Uint8Array) || !Number.isSafeInteger(offset) || offset < 0 || offset >= image.length) {
    throw new RangeError('Invalid byte offset');
  }
  const raw = encodeCougarRps(nativeEnum);
  const copy = Uint8Array.from(image);
  copy[offset] = raw;
  return copy;
}
