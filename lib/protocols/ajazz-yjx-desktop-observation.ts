// Driver (Y) 1.0.5 package branch. No physical matcher or SET encoder.
export const AJAZZ_YJX_DESKTOP_STATUS = 'read-only-source-branch-unregistered' as const;
export type YjxDesktopBranch = 'other-product-name' | '3299-3311';
export interface YjxDesktopObservation {
  branch: YjxDesktopBranch;
  raw: Uint8Array;
  unknownMask: Uint8Array;
  lightRaw: number;
  reportRateRaw: number;
  activeDpiRaw: number;
  dpiCount: number;
  dpiRaw: number[];
  scrollRaw: number;
  lodRaw: number;
  sensorRaw: number;
  buttonResponseRaw: number;
  sleepRaw: number;
  highSpeedRaw: number;
  wakeRaw: number;
  wakeSourceByte: 54 | 55;
  moveLightRaw: null;
}
function checkBranch(branch: YjxDesktopBranch): void {
  if (branch !== 'other-product-name' && branch !== '3299-3311') throw new Error('unknown-yjx-desktop-branch');
}
export function yjxDesktopConfigurationRead(branch: YjxDesktopBranch): { reportId: 0; data: Uint8Array } {
  checkBranch(branch);
  const data = new Uint8Array(64);
  data.set([0x55, 0x0e, 0xa5, 0x0b, 46, 1, 1, 1]);
  return { reportId: 0, data };
}
export function observeYjxDesktopConfiguration(branch: YjxDesktopBranch, input: Uint8Array): YjxDesktopObservation {
  checkBranch(branch);
  if (!(input instanceof Uint8Array) || input.length !== 64) throw new Error('incomplete-yjx-desktop-configuration');
  const raw = input.slice();
  if ([0, 255].some(v => raw[13] === v && raw[14] === v && raw[15] === v)) throw new Error('uninitialized-yjx-desktop-configuration');
  if (raw[11] < 1 || raw[11] > 6 || raw[12] < 1 || raw[12] > raw[11]) throw new Error('invalid-yjx-desktop-dpi-identity');
  const wakeSourceByte = branch === '3299-3311' ? 55 : 54;
  // One bits mark uninterpreted data, including the selected byte's low nibble.
  const unknownMask = new Uint8Array(64).fill(255);
  unknownMask.fill(0, 9, 25); unknownMask.fill(0, 48, 54); unknownMask[wakeSourceByte] = 15;
  return { branch, raw, unknownMask, lightRaw: raw[9], reportRateRaw: raw[10], activeDpiRaw: raw[12], dpiCount: raw[11],
    dpiRaw: Array.from({ length: 6 }, (_, i) => raw[13 + 2 * i] | raw[14 + 2 * i] << 8),
    scrollRaw: raw[48], lodRaw: raw[49], sensorRaw: raw[50], buttonResponseRaw: raw[51],
    sleepRaw: raw[52], highSpeedRaw: raw[53], wakeRaw: raw[wakeSourceByte] >>> 4, wakeSourceByte, moveLightRaw: null };
}
export function yjxDesktopWriteAdmission(branch: YjxDesktopBranch): { admitted: false; reasons: readonly string[] } {
  checkBranch(branch);
  return { admitted: false, reasons: [
    'Bulk SET uses a zero-filled 65-byte array and does not preserve unknown regions.',
    branch === '3299-3311' ? 'Wake GET reads payload 55 high nibble; SET writes payload 54 high nibble.'
      : 'Wake SET overwrites payload 54 low nibble, which GET leaves uninterpreted.',
    'The URL productName query selects this source branch; hardware model and firmware admission remain unproven.',
  ] };
}
