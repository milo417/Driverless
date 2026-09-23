export const DELL_DPEM_SOURCE_VERSION = '1.6.3' as const;
export const DELL_MS5120W_DPI_VALUES = Object.freeze([1000, 1600, 2400, 4000] as const);

export type DellDpemDialect = 'wired' | 'bluetooth' | 'dongle';
export type DellDpemDirectDialect = Exclude<DellDpemDialect, 'dongle'>;
export type DellDpemErrorCode =
  | 'argument' | 'length' | 'report' | 'command' | 'signature' | 'slot'
  | 'identity' | 'echo' | 'changed' | 'busy' | 'closed' | 'timeout'
  | 'aborted' | 'quarantined' | 'transport';

export class DellDpemError extends Error {
  readonly code: DellDpemErrorCode;

  constructor(code: DellDpemErrorCode, message: string) {
    super(message);
    this.name = 'DellDpemError';
    this.code = code;
  }
}

export interface DellDpemFrameLayout {
  readonly reportId: number;
  readonly reportBytes: number;
}

export interface DellDpemIdentity {
  readonly dialect: DellDpemDirectDialect;
  readonly firmwareWord: number;
  readonly capabilityByte: number;
  readonly rfPairedId: number | null;
  readonly rawReport: Uint8Array;
}

export interface DellDpemDpiObservation {
  readonly wireLevel: number;
  readonly knownDpi: number | null;
  readonly slot: number | null;
  readonly rawReport: Uint8Array;
}

const DELL_SIGNATURE = [0x3f, 0x52, 0xc5, 0x86, 0xb7, 0xb8] as const;

export function dellDpemLayout(dialect: DellDpemDialect): DellDpemFrameLayout {
  if (dialect === 'bluetooth') return Object.freeze({ reportId: 0x12, reportBytes: 16 });
  if (dialect === 'wired' || dialect === 'dongle') {
    return Object.freeze({ reportId: 8, reportBytes: 32 });
  }
  throw new DellDpemError('argument', 'Unknown DPeM transport dialect');
}

function byte(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new DellDpemError('argument', `${label} must be an unsigned byte`);
  }
  return value;
}

function frame(dialect: DellDpemDialect, command: number): Uint8Array {
  const layout = dellDpemLayout(dialect);
  const result = new Uint8Array(layout.reportBytes);
  result[0] = layout.reportId;
  result[1] = command;
  return result;
}

export function dellDpemReceiveSeed(dialect: DellDpemDialect): Uint8Array {
  return frame(dialect, 0);
}

export function dellDpemIdentityQuery(dialect: DellDpemDirectDialect): Uint8Array {
  if (dialect !== 'wired' && dialect !== 'bluetooth') {
    throw new DellDpemError('argument', 'Receiver identity uses a separate layout');
  }
  return frame(dialect, 1);
}

export function dellDpemBluetoothDpiQuery(): Uint8Array {
  return frame('bluetooth', 0x12);
}

export function dellDpemDongleDpiQuery(slot: number): Uint8Array {
  const result = frame('dongle', 0x12);
  result[2] = byte(slot, 'slot');
  return result;
}

export function equalDellDpemReports(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function checkedReport(dialect: DellDpemDialect, raw: Uint8Array, command: number): Uint8Array {
  const layout = dellDpemLayout(dialect);
  if (!(raw instanceof Uint8Array) || !(raw.buffer instanceof ArrayBuffer)) {
    throw new DellDpemError('argument', 'A non-shared Uint8Array full report is required');
  }
  if (raw.byteLength !== layout.reportBytes) {
    throw new DellDpemError('length', `Expected ${layout.reportBytes} bytes including the report ID`);
  }
  const copy = Uint8Array.from(raw);
  if (copy[0] !== layout.reportId) throw new DellDpemError('report', 'Unexpected report ID');
  if (copy[1] !== command) throw new DellDpemError('command', 'Unexpected response command');
  return copy;
}

export function decodeDellDpemIdentity(
  dialect: DellDpemDirectDialect,
  raw: Uint8Array,
): DellDpemIdentity {
  if (dialect !== 'wired' && dialect !== 'bluetooth') {
    throw new DellDpemError('argument', 'Receiver identity uses a separate layout');
  }
  const copy = checkedReport(dialect, raw, 1);
  if (!DELL_SIGNATURE.every((value, index) => copy[index + 5] === value)) {
    throw new DellDpemError('signature', 'Dell identity signature did not match');
  }
  return Object.freeze({
    dialect,
    firmwareWord: copy[2] | (copy[3] << 8),
    capabilityByte: copy[4],
    rfPairedId: dialect === 'bluetooth' ? copy[11] | (copy[12] << 8) | (copy[13] << 16) : null,
    get rawReport(): Uint8Array { return Uint8Array.from(copy); },
  });
}

function dpiObservation(copy: Uint8Array, index: number, slot: number | null): DellDpemDpiObservation {
  const wireLevel = copy[index];
  return Object.freeze({
    wireLevel,
    knownDpi: wireLevel >= 1 && wireLevel <= DELL_MS5120W_DPI_VALUES.length
      ? DELL_MS5120W_DPI_VALUES[wireLevel - 1] : null,
    slot,
    get rawReport(): Uint8Array { return Uint8Array.from(copy); },
  });
}

export function decodeDellMs5120wBluetoothDpi(raw: Uint8Array): DellDpemDpiObservation {
  return dpiObservation(checkedReport('bluetooth', raw, 0x12), 2, null);
}

export function decodeDellMs5120wDongleDpi(raw: Uint8Array, expectedSlot: number): DellDpemDpiObservation {
  byte(expectedSlot, 'slot');
  const copy = checkedReport('dongle', raw, 0x12);
  if (copy[2] !== expectedSlot) throw new DellDpemError('slot', 'Response belongs to another receiver slot');
  return dpiObservation(copy, 3, expectedSlot);
}
