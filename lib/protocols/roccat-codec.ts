/** Independently implemented Kone EMP feature-report codec. See roccat-candidates.ts. */
export const ROCCAT_SETTINGS_LENGTH = 41;
export const ROCCAT_POLLING_RATES = [125, 250, 500, 1000] as const;
export interface RoccatSettings {
  profile: number;
  enabledMask: number;
  active: number;
  stages: {x: number; y: number}[];
  pollingRate: number;
}

/** Native source includes report IDs; normalize the two unambiguous WebHID lengths. */
export function roccatFeature(value: DataView, reportId: number, payloadBytes: number): Uint8Array<ArrayBuffer> {
  if (!(value instanceof DataView)) throw new Error('ROCCAT returned no feature data.');
  const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (bytes.length === payloadBytes + 1 && bytes[0] === reportId) return Uint8Array.from(bytes);
  if (bytes.length === payloadBytes) return Uint8Array.from([reportId, ...bytes]);
  throw new Error('ROCCAT feature length or report ID is invalid.');
}

export function roccatProfile(bytes: Uint8Array): number {
  if (bytes.length !== 4 || bytes[0] !== 5 || bytes[1] !== 4 || bytes[2] > 4) {
    throw new Error('ROCCAT returned an invalid active profile.');
  }
  return bytes[2];
}

/** The remaining identity byte is opaque and must be compared as part of the full packet. */
export function roccatFirmware(bytes: Uint8Array): '1.17' {
  if (bytes.length !== 6 || bytes[0] !== 9 || bytes[1] !== 6 || bytes[2] !== 117 || bytes[4] !== 6 || bytes[5] !== 1) {
    throw new Error('Unsupported ROCCAT Kone EMP firmware identity.');
  }
  return '1.17';
}

export function roccatStatus(bytes: Uint8Array): number {
  if (bytes.length !== 3 || bytes[0] !== 4 || bytes[1] > 3 || bytes[2] !== 0) {
    throw new Error('ROCCAT returned an invalid ready status.');
  }
  return bytes[1];
}

/** Sum all report bytes before the final little-endian checksum, including ID 6. */
export function roccatSettingsChecksum(bytes: Uint8Array): number {
  if (bytes.length !== ROCCAT_SETTINGS_LENGTH) throw new Error('Invalid ROCCAT settings length.');
  return bytes.subarray(0, 39).reduce((sum, value) => sum + value, 0) & 0xffff;
}

export function decodeRoccatSettings(bytes: Uint8Array, profile?: number): RoccatSettings {
  if (bytes.length !== ROCCAT_SETTINGS_LENGTH || bytes[0] !== 6 || bytes[1] !== 0x29 || bytes[2] > 4
    || (profile !== undefined && bytes[2] !== profile)
    || roccatSettingsChecksum(bytes) !== (bytes[39] | bytes[40] << 8)) {
    throw new Error('ROCCAT settings header, profile or checksum is invalid.');
  }
  const enabledMask = bytes[6], active = bytes[17];
  if (!enabledMask || (enabledMask & ~0x1f) || active > 4 || !(enabledMask & (1 << active)) || bytes[18] > 3) {
    throw new Error('ROCCAT DPI selection or polling rate is invalid.');
  }
  const stages = Array.from({length: 5}, (_, index) => {
    if ((enabledMask & (1 << index)) && (bytes[7 + index] > 119 || bytes[12 + index] > 119)) {
      throw new Error('ROCCAT enabled DPI stage is outside the Kone EMP range.');
    }
    return {x: (bytes[7 + index] + 1) * 100, y: (bytes[12 + index] + 1) * 100};
  });
  return {profile: bytes[2], enabledMask, active, stages, pollingRate: ROCCAT_POLLING_RATES[bytes[18]]};
}

export function validRoccatDpi(value: number): boolean {
  return Number.isInteger(value) && value >= 100 && value <= 12000 && value % 100 === 0;
}

export type RoccatChange = {field: 'dpi'; stage: number; value: number}
  | {field: 'active'; stage: number} | {field: 'polling'; value: number};

/** Stage numbers are one-based; only the selected bytes and checksum are changed. */
export function patchRoccatSettings(original: Uint8Array, change: RoccatChange): Uint8Array<ArrayBuffer> {
  const decoded = decodeRoccatSettings(original);
  const bytes = Uint8Array.from(original);
  if (change.field === 'polling') {
    const index = (ROCCAT_POLLING_RATES as readonly number[]).indexOf(change.value);
    if (index < 0) throw new Error('Unsupported ROCCAT polling rate.');
    bytes[18] = index;
  } else {
    if (!Number.isInteger(change.stage) || change.stage < 1 || change.stage > 5
      || !(decoded.enabledMask & (1 << (change.stage - 1)))) throw new Error('ROCCAT DPI stage is disabled or invalid.');
    const index = change.stage - 1;
    if (change.field === 'active') bytes[17] = index;
    else {
      if (!validRoccatDpi(change.value)) throw new Error('ROCCAT DPI must be 100–12,000 in steps of 100.');
      bytes[7 + index] = change.value / 100 - 1;
      // Preserve the second stored axis when different; equal stored values continue together.
      // This preservation policy does not establish independent Y hardware behavior.
      if (decoded.stages[index].x === decoded.stages[index].y) bytes[12 + index] = change.value / 100 - 1;
    }
  }
  const checksum = roccatSettingsChecksum(bytes);
  bytes[39] = checksum & 255; bytes[40] = checksum >> 8;
  return bytes;
}
