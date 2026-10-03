export type FinalmouseFamily = 'ulx' | 'slx';
export type FinalmouseSetting =
  | 'dpi'
  | 'polling-rate'
  | 'lift-off-distance'
  | 'motion-sync'
  | 'bhop-mode'
  | 'bhop-passthrough'
  | 'indicator-mode';
export type FinalmouseTmrRead = 'click-mode' | 'tmr-actuation' | 'tmr-msp';
export type FinalmouseRead =
  FinalmouseSetting | FinalmouseTmrRead | 'indicator-color' | 'mouse-firmware' | 'battery-status';
export interface FinalmouseColor {
  r: number;
  g: number;
  b: number;
}
export interface FinalmouseClickModes {
  left: number;
  right: number;
}
export interface FinalmouseActuation {
  leftUm: number;
  rightUm: number;
  leftHysteresisUm: number;
  rightHysteresisUm: number;
}
export interface FinalmouseMsp {
  leftUm: number;
  rightUm: number;
}
export interface FinalmouseFirmware {
  /** Complete declared payload, including bytes after a terminating NUL. */
  raw: number[];
  version: [number, number, number] | null;
  /** Recognized firmware text, preserving the vendor's build suffix. */
  text: string | null;
}

export function finalmouseCommand(family: FinalmouseFamily, operation: FinalmouseRead): number {
  if (family !== 'ulx' && family !== 'slx') throw new Error('Unknown Finalmouse protocol family.');
  if (operation === 'dpi') return family === 'ulx' ? 0x03 : 0x10;
  if (operation === 'polling-rate') return family === 'ulx' ? 0x04 : 0x11;
  if (operation === 'lift-off-distance') return 0x15;
  if (operation === 'motion-sync') return 0x12;
  if (operation === 'bhop-mode') return 0x17;
  if (operation === 'bhop-passthrough') return 0x18;
  if (operation === 'indicator-mode') return 0x14;
  if (operation === 'indicator-color') return 0x36;
  if (operation === 'click-mode') return 0x1f;
  if (operation === 'tmr-actuation') return 0x35;
  if (operation === 'tmr-msp') return 0x37;
  if (operation === 'mouse-firmware') return 0x0c;
  if (operation === 'battery-status') return 0x26;
  throw new Error('Unsupported Finalmouse read command.');
}

export function encodeFinalmouseRead(
  family: FinalmouseFamily,
  operation: FinalmouseRead
): Uint8Array<ArrayBuffer> {
  const frame = new Uint8Array(63);
  frame.set([2, 0x80 | finalmouseCommand(family, operation), 0]);
  return frame;
}

function responseBytes(view: DataView, family: FinalmouseFamily, operation: FinalmouseRead): Uint8Array {
  const command = finalmouseCommand(family, operation);
  if (!(view instanceof DataView) || view.byteLength !== 63)
    throw new Error('Finalmouse input report must contain exactly 63 bytes.');
  const data = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  if ((data[1] & 0x7f) !== command) throw new Error('Finalmouse response command mismatch.');
  return data;
}

export function decodeFinalmouseValue(
  view: DataView,
  family: FinalmouseFamily,
  operation: FinalmouseSetting
): number {
  const data = responseBytes(view, family, operation);
  const scalar = operation !== 'dpi' && operation !== 'polling-rate';
  if (data[2] !== (scalar ? 1 : 2) || data[0] !== data[2] + 2)
    throw new Error('Finalmouse response length is invalid.');
  const value = scalar ? view.getUint8(3) : view.getUint16(3, true);
  if (!scalar && value === 0) throw new Error('Finalmouse returned an invalid zero value.');
  return operation === 'bhop-passthrough' ? value * 100 : value;
}

export function decodeFinalmouseBattery(view: DataView, family: FinalmouseFamily): number | undefined {
  const data = responseBytes(view, family, 'battery-status');
  if (data[2] < 3 || data[2] > 60 || data[0] !== data[2] + 2)
    throw new Error('Finalmouse battery response length is invalid.');
  return data[3] <= 100 ? data[3] : undefined;
}

export function decodeFinalmouseColor(view: DataView, family: FinalmouseFamily): FinalmouseColor {
  const data = responseBytes(view, family, 'indicator-color');
  if (data[2] !== 3 || data[0] !== 5)
    throw new Error('Finalmouse indicator color response length is invalid.');
  return { r: data[3], g: data[4], b: data[5] };
}

export function decodeFinalmouseClickModes(view: DataView, family: FinalmouseFamily): FinalmouseClickModes {
  const data = responseBytes(view, family, 'click-mode');
  if (data[2] !== 2 || data[0] !== 4) throw new Error('Finalmouse click-mode response length is invalid.');
  return { right: data[3], left: data[4] };
}

export function decodeFinalmouseActuation(view: DataView, family: FinalmouseFamily): FinalmouseActuation {
  const data = responseBytes(view, family, 'tmr-actuation');
  if (data[2] !== 8 || data[0] !== 10)
    throw new Error('Finalmouse TMR actuation response length is invalid.');
  return {
    rightUm: view.getUint16(3, true),
    leftUm: view.getUint16(5, true),
    rightHysteresisUm: view.getUint16(7, true),
    leftHysteresisUm: view.getUint16(9, true)
  };
}

export function decodeFinalmouseMsp(view: DataView, family: FinalmouseFamily): FinalmouseMsp {
  const data = responseBytes(view, family, 'tmr-msp');
  if (data[2] !== 4 || data[0] !== 6) throw new Error('Finalmouse TMR MSP response length is invalid.');
  return { rightUm: view.getUint16(3, true), leftUm: view.getUint16(5, true) };
}

export function decodeFinalmouseFirmware(view: DataView, family: FinalmouseFamily): FinalmouseFirmware {
  const data = responseBytes(view, family, 'mouse-firmware');
  if (data[2] < 1 || data[2] > 60 || data[0] !== data[2] + 2)
    throw new Error('Finalmouse firmware response length is invalid.');
  const raw = Array.from(data.subarray(3, 3 + data[2]));
  const zero = raw.indexOf(0);
  let version: FinalmouseFirmware['version'] = null;
  let firmwareText: string | null = null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(zero < 0 ? raw : raw.slice(0, zero))
    );
    // XPanel strips a build suffix before comparing the three version numbers.
    // Compare numeric components; removing dots and comparing strings misorders 8.0.10.
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?$/.exec(text);
    if (match) {
      const parts = match.slice(1, 4).map(Number);
      if (parts.every(Number.isSafeInteger)) {
        version = parts as [number, number, number];
        firmwareText = text;
      }
    }
  } catch {
    /* Preserve unrecognized raw firmware without inventing a version. */
  }
  return { raw, version, text: firmwareText };
}

export function finalmouseFirmwareSupportsBhop(firmware: FinalmouseFirmware | undefined): boolean {
  const version = firmware?.version;
  if (!version) return false;
  const minimum = [8, 0, 3];
  for (let i = 0; i < minimum.length; i++) {
    if (version[i] !== minimum[i]) return version[i] > minimum[i];
  }
  return true;
}

// Official XPanel setters use 0x10/0x11 for BOTH families; ULX GET differs.
export const FINALMOUSE_DPI_LIMITS = { min: 400, max: 12800, step: 100 } as const;
export const FINALMOUSE_BASE_RATES = [500, 1000, 2000, 4000] as const;
export const FINALMOUSE_BHOP_MODES = [0, 1, 2, 3] as const;
export const FINALMOUSE_BHOP_WINDOWS_MS = [100, 500, 1000, 1500] as const;
export const FINALMOUSE_ULX_LED_MODES = [0, 1, 2] as const;
export const FINALMOUSE_SLX_LED_MODES = [0, 1, 2, 4] as const;
export function encodeFinalmouseWrite(operation: FinalmouseSetting, value: number): Uint8Array<ArrayBuffer> {
  const allowed =
    operation === 'dpi'
      ? value >= 400 && value <= 12800 && value % 100 === 0
      : operation === 'polling-rate'
        ? [...FINALMOUSE_BASE_RATES, 8000].includes(value)
        : operation === 'lift-off-distance'
          ? [1, 2].includes(value)
          : operation === 'motion-sync'
            ? [0, 1].includes(value)
            : operation === 'bhop-mode'
              ? (FINALMOUSE_BHOP_MODES as readonly number[]).includes(value)
              : operation === 'bhop-passthrough'
                ? (FINALMOUSE_BHOP_WINDOWS_MS as readonly number[]).includes(value)
                : operation === 'indicator-mode' &&
                  (FINALMOUSE_SLX_LED_MODES as readonly number[]).includes(value);
  if (!Number.isInteger(value) || !allowed) throw new Error('Unsupported Finalmouse setting value.');
  const frame = new Uint8Array(63);
  const length = operation === 'dpi' || operation === 'polling-rate' ? 2 : 1;
  frame.set([length + 2, finalmouseCommand('slx', operation) | 0x80, length]);
  if (length === 2) new DataView(frame.buffer).setUint16(3, value, true);
  else frame[3] = operation === 'bhop-passthrough' ? value / 100 : value;
  return frame;
}

export function encodeFinalmouseColorWrite(color: FinalmouseColor): Uint8Array<ArrayBuffer> {
  if (
    !color ||
    typeof color !== 'object' ||
    Array.isArray(color) ||
    Object.keys(color).length !== 3 ||
    !(['r', 'g', 'b'] as const).every(
      key => Number.isInteger(color[key]) && color[key] >= 0 && color[key] <= 255
    )
  ) {
    throw new Error('Unsupported Finalmouse indicator color.');
  }
  const frame = new Uint8Array(63);
  frame.set([5, finalmouseCommand('slx', 'indicator-color') | 0x80, 3, color.r, color.g, color.b]);
  return frame;
}

export function encodeFinalmouseClickModesWrite(modes: FinalmouseClickModes): Uint8Array<ArrayBuffer> {
  if (
    !modes ||
    typeof modes !== 'object' ||
    Array.isArray(modes) ||
    Object.keys(modes).length !== 2 ||
    !(['left', 'right'] as const).every(key => modes[key] === 0 || modes[key] === 1)
  )
    throw new Error('Unsupported Finalmouse click modes.');
  const frame = new Uint8Array(63);
  frame.set([4, finalmouseCommand('slx', 'click-mode') | 0x80, 2, modes.right, modes.left]);
  return frame;
}

export function encodeFinalmouseActuationWrite(
  values: Pick<FinalmouseActuation, 'leftUm' | 'rightUm'>
): Uint8Array<ArrayBuffer> {
  if (
    !values ||
    typeof values !== 'object' ||
    Array.isArray(values) ||
    Object.keys(values).length !== 2 ||
    !(['leftUm', 'rightUm'] as const).every(
      key => Number.isInteger(values[key]) && values[key] >= 1 && values[key] <= 850
    )
  )
    throw new Error('Unsupported Finalmouse TMR actuation.');
  const frame = new Uint8Array(63),
    view = new DataView(frame.buffer);
  frame.set([6, finalmouseCommand('slx', 'tmr-actuation') | 0x80, 4]);
  view.setUint16(3, values.rightUm, true);
  view.setUint16(5, values.leftUm, true);
  return frame;
}

function finalmouseTmrScale(mspUm: number): { starUm: number; topUm: number } {
  if (!Number.isInteger(mspUm) || mspUm < 1 || mspUm > 0xffff)
    throw new Error('Unsupported Finalmouse TMR MSP.');
  const topUm = Math.max(90, mspUm);
  return { starUm: Math.min(topUm, Math.max(90, mspUm - 70)), topUm };
}

export function finalmouseActuationMmToUm(value: number, mspUm: number): number {
  const hundredths = Math.round(value * 100);
  if (
    !Number.isFinite(value) ||
    Math.abs(value * 100 - hundredths) > 1e-9 ||
    hundredths < 1 ||
    hundredths > 40
  )
    throw new Error('Unsupported Finalmouse TMR actuation distance.');
  const millimeters = hundredths / 100,
    { starUm, topUm } = finalmouseTmrScale(mspUm);
  const raw = Math.round(
    millimeters <= 0.3
      ? 90 + ((millimeters - 0.01) * (starUm - 90)) / 0.29
      : starUm + ((millimeters - 0.3) * (topUm - starUm)) / 0.1
  );
  return Math.min(850, Math.max(1, raw));
}

export function finalmouseActuationUmToMm(value: number, mspUm: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 850)
    throw new Error('Unsupported Finalmouse TMR actuation value.');
  const { starUm, topUm } = finalmouseTmrScale(mspUm);
  const raw =
    value <= starUm
      ? starUm === 90
        ? 0.01
        : 0.01 + (value - 90) / ((starUm - 90) / 0.29)
      : topUm === starUm
        ? 0.3
        : 0.3 + (value - starUm) / ((topUm - starUm) / 0.1);
  return Math.min(0.4, Math.max(0.01, Number((Math.round(raw / 0.01) * 0.01).toFixed(2))));
}
