// Fabricated envelope. No Redragon model or hardware admission.
export const fixtureKind = 'synthetic';
export function hubxBlocks() {
  const identity = Uint8Array.from({ length: 63 }, (_, i) => (i * 19 + 5) & 255);
  identity.set([2, 1, 0, 1, 0, 55, 0]);
  identity.set([0x11, 0x22, 0x33, 0x44, 0x55, 0x66], 9);
  const sensor = Uint8Array.from({ length: 55 }, (_, i) => (i * 23 + 9) & 255);
  sensor.set([1, 2, 0x17, 1, 0x8e, 0xd5]);
  return { identity, sensor };
}
export function hubxSensorReply(sensor) {
  const out = new Uint8Array(63);
  out.set([34, 33, 0, 1, 0, 55, 0]);
  out.set(sensor, 7);
  out[0] = out.slice(1).reduce((a, b) => a + b, 0) & 255;
  return out;
}
