export const DELL_DPEM_CORE_SOURCE_VERSION = '2.2.2.188' as const;
export const DELL_DPEM_CORE_BLUETOOTH_SOURCE_SHA256 =
  '0a03915876b541a560dfd064d4182fed4fdc963fdbf6e39e84fa7361693d4515' as const;

export type DellCoreDpiErrorCode = 'argument' | 'length' | 'report' | 'command' | 'echo';

export class DellCoreDpiError extends Error {
  readonly code: DellCoreDpiErrorCode;

  constructor(code: DellCoreDpiErrorCode, message: string) {
    super(message);
    this.name = 'DellCoreDpiError';
    this.code = code;
  }
}

export interface DellCoreGen3DpiObservation {
  readonly sourceSoftwareVersion: typeof DELL_DPEM_CORE_SOURCE_VERSION;
  readonly mode: 'experimental-codec-only';
  readonly modelAdmission: 'unestablished';
  readonly firmwareCompatibility: 'unestablished';
  readonly completeDeviceConfiguration: false;
  readonly responseCorrelation: 'report-and-command-only';
  readonly units: 'vendor-dpi-words';
  readonly dpiValueWord: number;
  readonly dpiMinimumWord: number;
  readonly dpiMaximumWord: number;
  readonly dpiDeltaWord: number;
  readonly rawReport: Uint8Array;
}

// Source: Bluetooth 0x5250, 0x68e0, 0x7010; MS900 0x72a0, 0x9c90.
export function dellCore222188BluetoothGen3DpiQuery(): Uint8Array {
  const report = new Uint8Array(16);
  report[0] = 0x12;
  report[1] = 0x34;
  return report;
}

export function decodeDellCore222188BluetoothGen3Dpi(raw: Uint8Array): DellCoreGen3DpiObservation {
  if (!(raw instanceof Uint8Array) || !(raw.buffer instanceof ArrayBuffer)) {
    throw new DellCoreDpiError('argument', 'A non-shared full byte report is required');
  }
  if (raw.byteLength !== 16) {
    throw new DellCoreDpiError('length', 'Expected 16 bytes including the report ID');
  }
  const copy = Uint8Array.from(raw);
  if (copy[0] !== 0x12) throw new DellCoreDpiError('report', 'Unexpected Bluetooth report ID');
  if (copy[1] !== 0x34) throw new DellCoreDpiError('command', 'Expected the Gen3 DPI read response');
  if (copy.subarray(2).every(value => value === 0)) {
    throw new DellCoreDpiError('echo', 'An exact query echo cannot establish a DPI observation');
  }
  const word = (offset: number): number => copy[offset] | (copy[offset + 1] << 8);
  return Object.freeze({
    sourceSoftwareVersion: DELL_DPEM_CORE_SOURCE_VERSION,
    mode: 'experimental-codec-only',
    modelAdmission: 'unestablished',
    firmwareCompatibility: 'unestablished',
    completeDeviceConfiguration: false,
    responseCorrelation: 'report-and-command-only',
    units: 'vendor-dpi-words',
    dpiValueWord: word(2),
    dpiMinimumWord: word(4),
    dpiMaximumWord: word(6),
    dpiDeltaWord: word(8),
    get rawReport(): Uint8Array { return Uint8Array.from(copy); },
  });
}
