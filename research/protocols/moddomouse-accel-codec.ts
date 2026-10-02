import { decodeModdoIdentity, moddoBytes, moddoFeature } from './moddomouse-codec.ts';
import type { ModdoBytes } from './moddomouse-codec.ts';

export const MODDO_ACCEL_SOURCE_SHA256 = 'b2b161b35648171429d4672ef9c4fdfc5365fdd4cf498fea1b6b3249eb7d738a';
export const MODDO_ACCEL_REPORT_ID = 15;
export const MODDO_ACCEL_PAYLOAD_SIZE = 25;
export const MODDO_ACCEL_WRITE_BLOCK = 'moddoMOUSE report 15 is read-only: firmware/board/connection compatibility is unproven';
export type ModdoAccelFloat = 'p0' | 'p1' | 'p2' | 'p3' | 'sensitivity' | 'smoothingAlpha';
const floatFields: readonly ModdoAccelFloat[] = ['p0', 'p1', 'p2', 'p3', 'sensitivity', 'smoothingAlpha'];
const modeNames: Readonly<Record<number, string>> = {
  0: 'Off', 1: 'Linear', 2: 'Natural', 3: 'Inverse (wire CLASSIC)', 5: 'Boost', 6: 'Exponential',
};

export function decodeModdoAccelPayload(value: ModdoBytes) {
  const raw = moddoBytes(value);
  if (raw.length !== MODDO_ACCEL_PAYLOAD_SIZE) throw new Error('moddoMOUSE: unknown acceleration payload length');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const values = {} as Record<ModdoAccelFloat, number>;
  const words = {} as Record<ModdoAccelFloat, number>;
  floatFields.forEach((key, index) => {
    values[key] = view.getFloat32(1 + index * 4, true);
    words[key] = view.getUint32(1 + index * 4, true);
  });
  return {
    curveId: raw[0], modeName: modeNames[raw[0]] ?? null, reservedLut: raw[0] === 4,
    values, words, raw: Array.from(raw), nonFiniteFields: floatFields.filter(key => !Number.isFinite(values[key])),
    interpretation: 'pinned-web-layout' as const, firmwareCompatibility: 'unverified' as const,
  };
}

export function decodeModdoAccelFeature(value: ModdoBytes) {
  return decodeModdoAccelPayload(moddoFeature(value, MODDO_ACCEL_REPORT_ID, MODDO_ACCEL_PAYLOAD_SIZE));
}

export function decodeModdoAccelIdentity(value: ModdoBytes) {
  const raw = moddoBytes(value);
  if (raw.length !== 23) throw new Error('moddoMOUSE: complete 23-byte identity required for acceleration research');
  const { writeLayoutEligible: _ordinaryWriteGate, ...identity } = decodeModdoIdentity(raw);
  void _ordinaryWriteGate;
  if (!identity.mousePresent || identity.mouseProductCode !== 0xa001
      || (identity.receiverPresent && identity.rxProductCode !== 0xa002)) {
    throw new Error('moddoMOUSE: foreign or disconnected acceleration product');
  }
  return {
    ...identity, extraInfoRaw: raw[22], sleeping: !!(raw[22] & 1),
    accelerationFirmwareCompatibility: 'unverified' as const, accelerationWritable: false as const,
  };
}

// Inspect precision without generating a device command.
export function inspectModdoAccelFloat32(value: number) {
  if (!Number.isFinite(value)) throw new Error('moddoMOUSE: finite float required');
  const wireValue = Math.fround(value);
  if (!Number.isFinite(wireValue)) throw new Error('moddoMOUSE: float32 overflow');
  const buffer = new ArrayBuffer(4), view = new DataView(buffer);
  view.setFloat32(0, wireValue, true);
  return { value, wireValue, exact: Object.is(value, wireValue), bytes: Array.from(new Uint8Array(buffer)) };
}

export function inspectModdoAccelDamping(percent: number) {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error('moddoMOUSE: damping UI range');
  const alpha = percent <= 0 ? 0 : 1 - 0.95 * (percent / 100);
  return { uiPercent: percent, ...inspectModdoAccelFloat32(alpha) };
}

export function displayModdoAccelDamping(alpha: number) {
  if (!Number.isFinite(alpha) || alpha < 0) throw new Error('moddoMOUSE: alpha has no valid damping projection');
  const percent = alpha <= 0 ? 0 : Math.round(((1 - alpha) / 0.95) * 100);
  const withinUiRange = percent >= 0 && percent <= 100;
  const roundTripExact = withinUiRange && Object.is(inspectModdoAccelDamping(percent).wireValue, alpha);
  return { percent, withinUiRange, roundTripExact, displayOnly: true as const };
}
