/** Internal application record only. No HID transport binding. */
export const QUARTERMASTER_SYSTEM_RECORD_LENGTH = 12;

export interface QuarterMasterSystemRecord {
  doubleClickTime: number;
  mouseSpeed: number;
  pointerPrecision: number;
  scrollPage: number;
  wheelScrollLines: number;
  pollingIndexRaw: number;
}

const fields = [
  'doubleClickTime', 'mouseSpeed', 'pointerPrecision',
  'scrollPage', 'wheelScrollLines', 'pollingIndexRaw',
] as const;

export function decodeQuarterMasterSystemRecord(bytes: Uint8Array): QuarterMasterSystemRecord {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength !== QUARTERMASTER_SYSTEM_RECORD_LENGTH) {
    throw new RangeError('QuarterMaster internal record must be exactly 12 bytes');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    doubleClickTime: view.getUint16(0, true),
    mouseSpeed: view.getUint16(2, true),
    pointerPrecision: view.getUint16(4, true),
    scrollPage: view.getUint16(6, true),
    wheelScrollLines: view.getUint16(8, true),
    pollingIndexRaw: view.getUint16(10, true),
  };
}

export function encodeQuarterMasterSystemRecord(record: QuarterMasterSystemRecord): Uint8Array {
  if (!record || typeof record !== 'object') throw new TypeError('Expected internal record');
  const bytes = new Uint8Array(QUARTERMASTER_SYSTEM_RECORD_LENGTH);
  const view = new DataView(bytes.buffer);
  fields.forEach((field, index) => {
    const value = record[field];
    if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
      throw new RangeError(`${field} must be an unsigned 16-bit integer`);
    }
    view.setUint16(index * 2, value, true);
  });
  return bytes;
}

/** UI resource labels, with no per-device capability claim. */
export function quarterMasterPollingLabel(index: number): number | undefined {
  if (!Number.isInteger(index) || index < 0 || index > 4) return undefined;
  return [125, 250, 500, 1000, 2000][index];
}
