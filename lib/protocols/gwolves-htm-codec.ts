export const HTM_COMMAND_REPORT = 5;
export const HTM_DATA_REPORT = 6;
export const HTM_PROFILE_BYTES = 500;
export const HTM_DEFINED_PROFILE_BYTES = 158;
export const HTM_RATES = [125, 250, 500, 1000] as const;

export interface HtmProfile {
  bytes: Uint8Array;
  sensorTag: number;
  pollingRate?: number;
  dpi?: { activeStage: number; stages: { x: number; y?: number }[] };
  issues: { feature: 'dpi' | 'polling-rate'; message: string }[];
}

function feature(view: DataView, id: number, length: number): Uint8Array {
  if (!(view instanceof DataView)) throw new Error('Malformed HTM Feature response.');
  const offset = view.byteLength === length + 1 && view.getUint8(0) === id ? 1 : 0;
  if (view.byteLength !== length + offset)
    throw new Error('Invalid HTM Feature response length or report ID.');
  return Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset + offset, length));
}

export function encodeHtmActiveProfileRead(): Uint8Array<ArrayBuffer> {
  return Uint8Array.of(2, 0, 0, 0, 0);
}

/**
 * Tolerant read of the active-profile reply.
 *
 * The report id and the five-byte length stay fatal; both are framing. The profile number
 * degrades, and the vendor's own native reader is the reason. At 0x4152b0 in the 2024 HTM
 * application it ends:
 *
 *   mov al, byte ptr [esp+5]       ; the profile byte out of the reply
 *   cmp al, 1 / je   / cmp al, 2 / je / cmp al, 3 / je
 *   or  al, 0xff                   ; anything else becomes 0xFF
 *   ret
 *
 * So the 1-3 set is the vendor's, and it does apply it on the read - but its answer is a
 * sentinel, not an abort. The caller at 0x414785 stores the 0xFF and carries on. This build
 * does the same thing with a named issue instead of a magic number, and never reports 255
 * as a profile. Evidence: audits/gwolves-htm/AUDIT.json.
 */
export function readHtmActiveProfile(view: DataView): {
  profile: number | null;
  raw: number;
  issue?: { feature: 'profile'; message: string };
} {
  const profile = feature(view, HTM_COMMAND_REPORT, 5)[1];
  if (profile < 1 || profile > 3)
    return {
      profile: null,
      raw: profile,
      issue: {
        feature: 'profile',
        message: `HTM active profile ${profile} is not one of the three the vendor's own reader accepts; the raw byte is preserved, no profile is assumed and no stored profile is read.`
      }
    };
  return { profile, raw: profile };
}

export function encodeHtmProfileRead(profile: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(profile) || profile < 1 || profile > 3)
    throw new Error('Invalid HTM stored profile.');
  return Uint8Array.of(profile * 16 + 1, 0, 0, 0, 0);
}

export function decodeHtmProfile(view: DataView): HtmProfile {
  // Native GetFeature copies 500 bytes starting after the seven-byte payload header.
  const bytes = feature(view, HTM_DATA_REPORT, 519).slice(7, 7 + HTM_PROFILE_BYTES);
  const result: HtmProfile = { bytes, sensorTag: bytes[1] & 63, issues: [] };
  const rate = bytes[2] & 15;
  if (rate >= 1 && rate <= 4) result.pollingRate = HTM_RATES[rate - 1];
  else
    result.issues.push({ feature: 'polling-rate', message: 'HTM returned an undecoded polling-rate code.' });
  if (result.sensorTag !== 6) {
    result.issues.push({
      feature: 'dpi',
      message:
        result.sensorTag === 15
          ? 'HTM 3389 DPI tables differ between reviewed distributions; DPI is left undecoded.'
          : 'HTM DPI conversion is not established for this sensor tag.'
    });
    return result;
  }
  const count = bytes[3] & 15,
    activeStage = bytes[3] >> 4;
  if (count < 1 || count > 7 || activeStage < 1 || activeStage > count) {
    result.issues.push({ feature: 'dpi', message: 'HTM returned an undecoded DPI stage selection.' });
    return result;
  }
  const stages: { x: number; y?: number }[] = [];
  for (let index = 0; index < count; index++) {
    const x = bytes[5 + index] | (bytes[15 + index] << 8);
    const y = bytes[25 + index] | (bytes[35 + index] << 8);
    if (x > 119 || ((bytes[2] & 128) !== 0 && y > 119)) {
      result.issues.push({
        feature: 'dpi',
        message: 'HTM DPI is outside the reviewed 3360 conversion table.'
      });
      return result;
    }
    // The 3360 table maps zero to 100 DPI. Disabled Y bytes have no value semantics.
    stages.push({ x: (x + 1) * 100, ...(bytes[2] & 128 ? { y: (y + 1) * 100 } : {}) });
  }
  result.dpi = { activeStage, stages };
  return result;
}

export function sameHtmProfile(a: HtmProfile, b: HtmProfile): boolean {
  return (
    a.bytes.length === HTM_PROFILE_BYTES &&
    b.bytes.length === HTM_PROFILE_BYTES &&
    a.bytes.subarray(0, HTM_DEFINED_PROFILE_BYTES).every((value, index) => value === b.bytes[index])
  );
}
