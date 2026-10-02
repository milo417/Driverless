/** S-center Ss/Ra: information replies use the existing report-8 envelope. */
export function decodeScyroxInfoReply(view: DataView, request: Uint8Array): Uint8Array {
  if (![4, 18].includes(request[0]) || !(view instanceof DataView) || view.byteLength !== 16)
    throw Error('Invalid Scyrox information frame.');
  const raw = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if (raw[0] !== request[0] || raw[4] > 10 || (raw.reduce((sum, byte) => sum + byte, 8) & 255) !== 85)
    throw Error('Scyrox information command, length or checksum mismatch.');
  // A correlated rejection carries no usable information.
  return raw[1] === 0 ? raw.slice(5, 5 + raw[4]) : new Uint8Array();
}

export function decodeScyroxBattery(raw: Uint8Array): { batteryPercent?: number; charging?: boolean } {
  if (raw.length < 4) return {};
  return {
    ...(raw[0] <= 100 ? { batteryPercent: raw[0] } : {}),
    ...([0, 1].includes(raw[1]) ? { charging: raw[1] === 1 } : {})
  };
}

export function decodeScyroxFirmware(raw: Uint8Array): string | undefined {
  return raw.length >= 2 ? `v${raw[0]}.${raw[1].toString(16).padStart(2, '0')}` : undefined;
}
