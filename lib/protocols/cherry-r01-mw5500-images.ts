export type CherryImageBytes = Uint8Array | DataView;

function image64(input: CherryImageBytes): Uint8Array {
  if (!(input instanceof Uint8Array) && !(input instanceof DataView)) throw new TypeError("Expected bytes");
  if (input.byteLength !== 64) throw new RangeError("Expected a normalized 64-byte image");
  return new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice();
}

export function decodeCherrySensorFlags(raw: number) {
  if (!Number.isInteger(raw) || raw < 0 || raw > 255) throw new RangeError("Expected a flag byte");
  const modeBits = raw >>> 6;
  return {
    raw,
    motionSync: Boolean(raw & 1),
    angleSnapping: Boolean(raw & 2),
    ripple: Boolean(raw & 4),
    highSpeed: Boolean(raw & 8),
    longDistance: Boolean(raw & 0x20),
    deviceDependentBit4: Boolean(raw & 0x10),
    mode: modeBits === 3 ? undefined : modeBits,
    modeBits,
  };
}

// Inputs are vendor-sliced images, not authenticated HID responses.
export function decodeCherryParameterImage(input: CherryImageBytes) {
  const raw = image64(input);
  const dpiValues = Array.from({ length: 6 }, (_, i) => raw[9 + 2 * i] | (raw[10 + 2 * i] << 8));
  const dpiColors = Array.from({ length: 6 }, (_, i) => Array.from(raw.slice(0x1c + 3 * i, 0x1f + 3 * i)));
  return {
    raw,
    keyResponseCode: raw[0],
    sensorFlags: decodeCherrySensorFlags(raw[2]),
    dpiCountCode: raw[3],
    dpiValues,
    lodCode: raw[0x19],
    sleepTimeCode: raw[0x1a],
    moveWakeupCode: raw[0x1b],
    dpiColors,
  };
}

export function decodeCherryRuntimeImage(input: CherryImageBytes) {
  const raw = image64(input);
  const batteryCode = raw[7] & 0x7f;
  return {
    raw,
    rateCode: raw[0],
    dpiIndexCode: raw[1],
    lightEffectCode: raw[2],
    brightnessCode: raw[3],
    speedCode: raw[4],
    batteryCode,
    batteryPercent: batteryCode <= 100 ? batteryCode : undefined,
    charging: Boolean(raw[7] & 0x80),
  };
}

export function decodeCherryKeyImage(input: CherryImageBytes) {
  const raw = image64(input);
  const keys = Array.from({ length: 7 }, (_, index) => {
    const offset = 12 + 4 * index;
    return { index, code3: raw[offset], code2: raw[offset + 1], code1: raw[offset + 2], type: raw[offset + 3] };
  });
  return { raw, keys, sensorAngleCode: (raw[0x34] << 24) >> 24 };
}
